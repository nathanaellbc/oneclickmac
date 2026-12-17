import { createHash } from 'crypto'
import { copyFileSync, createReadStream, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'fs'
import { basename, dirname, join } from 'path'
import type { Backup } from '../shared/types'

export interface FileEntry { path: string; size: number; sha256: string }
export type Manifest = Map<string, FileEntry>
const SKIP = new Set(['system volume information', '$recycle.bin'])

function hash(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = createHash('sha256')
    createReadStream(file).on('data', (c) => h.update(c)).on('error', reject).on('end', () => resolve(h.digest('hex')))
  })
}

export const MANIFEST = 'manifest.sha256'

/** Every file under root, forward-slash relative paths. */
export const walkFiles = (root: string): string[] => walk(root)

function walk(root: string, rel = ''): string[] {
  let out: string[] = []
  let entries: import('fs').Dirent[]
  try { entries = readdirSync(join(root, rel), { withFileTypes: true }) } catch { return out }
  for (const e of entries) {
    if (!rel && SKIP.has(e.name.toLowerCase())) continue
    const r = rel ? `${rel}/${e.name}` : e.name
    if (e.isDirectory()) out = out.concat(walk(root, r))
    else if (e.isFile()) out.push(r)
  }
  return out
}

/** Every file under root with its SHA-256, keyed by forward-slash path (case kept; FAT32 compares case-insensitively, so keys are lower-cased). */
export async function manifest(root: string): Promise<Manifest> {
  const m: Manifest = new Map()
  if (!root || !existsSync(root)) return m
  for (const rel of walk(root).sort()) {
    if (rel.toLowerCase() === MANIFEST) continue // oneclickmac's own list of the backup, never copied to a stick
    const full = join(root, rel)
    m.set(rel.toLowerCase(), { path: rel, size: statSync(full).size, sha256: await hash(full) })
  }
  return m
}

/** Files macOS and OpenCore add to any stick they touch: AppleDouble `._*`, Spotlight, fseventsd, OpenCore boot logs. */
const CLUTTER = /(^|\/)(\._[^/]*|\.DS_Store)$|^(\.Spotlight-V100|\.fseventsd|\.Trashes|\.TemporaryItems)\/|^opencore-[\d-]+\.txt$/i

/**
 * Every backup file must be on the stick, unchanged. A stick file the backup lacks counts only inside EFI/
 * (an extra kext or driver changes how the PC starts); clutter and loose files elsewhere do not.
 */
export function compare(stick: Manifest, backup: Manifest): { files: number; mismatched: string[] } {
  const mismatched: string[] = []
  for (const [key, b] of backup) {
    if (CLUTTER.test(b.path)) continue
    const a = stick.get(key)
    if (!a || a.sha256 !== b.sha256) mismatched.push(b.path)
  }
  for (const [key, a] of stick) {
    if (!backup.has(key) && !CLUTTER.test(a.path) && /^efi\//i.test(a.path)) mismatched.push(a.path)
  }
  return { files: [...backup.values()].filter((b) => !CLUTTER.test(b.path)).length, mismatched: mismatched.sort() }
}

export async function listBackups(sources: string[]): Promise<Backup[]> {
  const out: Backup[] = []
  for (const path of sources) {
    if (!existsSync(path)) continue
    // Sizes only: hashing happens once, when a backup is actually compared.
    const files = walk(path)
    const bytes = files.reduce((n, rel) => { try { return n + statSync(join(path, rel)).size } catch { return n } }, 0)
    const st = statSync(path)
    out.push({ id: createHash('sha1').update(path.toLowerCase()).digest('hex').slice(0, 12), path, label: basename(path) || path, createdAt: st.mtime.toISOString(), files: files.length, bytes })
  }
  return out
}


/** Copies every file under root into dest (made fresh), then writes manifest.sha256: "<sha256>  <path>" per line. */
export async function makeBackup(root: string, dest: string, onFile?: (rel: string, i: number, n: number) => void): Promise<number> {
  if (existsSync(dest)) throw new Error(`${dest} already exists`)
  const files = walk(root).filter((r) => r !== MANIFEST).sort()
  const lines: string[] = []
  for (const [i, rel] of files.entries()) {
    mkdirSync(dirname(join(dest, rel)), { recursive: true })
    copyFileSync(join(root, rel), join(dest, rel))
    lines.push(`${await hash(join(dest, rel))}  ${rel}`)
    onFile?.(rel, i + 1, files.length)
  }
  writeFileSync(join(dest, MANIFEST), lines.join('\n') + '\n')
  return files.length
}

/** Backups oneclickmac made itself: every folder under its backups folder. */
export function ownBackups(dir: string): string[] {
  try { return readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => join(dir, e.name)) } catch { return [] }
}
