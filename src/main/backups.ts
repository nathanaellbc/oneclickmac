import { createHash } from 'crypto'
import { createReadStream, existsSync, readdirSync, statSync } from 'fs'
import { basename, join } from 'path'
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
