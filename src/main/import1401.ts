import { createHash } from 'crypto'
import { execFile } from 'child_process'
import { copyFileSync, createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync } from 'fs'
import { Transform } from 'stream'
import { pipeline } from 'stream/promises'
import { join, relative, sep } from 'path'
import type { Engine1401 } from '../shared/types'
import { appError } from '../shared/envelope'
import type { Say } from './jobs'

/**
 * 1401 isn't inside oneclickmac's installer: NullMoth's NVIDIA driver package carries NVIDIA firmware whose licence
 * doesn't let others pass it on for macOS. The user downloads 1401 from NullMoth and oneclickmac adds it from that zip.
 * Only zips listed here are accepted: each was tested with oneclickmac. Size and SHA-256 are GitHub's own for the asset.
 */
export interface Known1401 { version: string; sha256: string; size: number }
export const KNOWN_1401: Known1401[] = [
  { version: '3.4.1', sha256: 'b7d029afd41fb7f82e1b1310b664053f8a77145c6bdc636b27018f4adc4f7045', size: 216637407 }
]
export const RELEASES_URL = 'https://github.com/nullmoth/1401/releases'
const STOPPED = 'Stopped. 1401 wasn’t added; the 1401 that was there before is unchanged.'
const zipName = (k: Known1401): string => `1401-Windows-${k.version}.zip`

/** Windows' own tar.exe unpacks zips (bsdtar). By full path, never from PATH. */
export function tarExtract(zip: string, dest: string, signal: AbortSignal): Promise<void> {
  const tar = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')
  return new Promise((ok, no) => execFile(tar, ['-xf', zip, '-C', dest], { windowsHide: true, signal, maxBuffer: 16 * 1024 * 1024 }, (e, _o, err) =>
    e ? no(signal.aborted ? appError(STOPPED) : appError(`Windows couldn’t unpack the zip: ${String(err || e.message).trim()}`)) : ok()))
}

const manifestVersion = (root: string): string | null => {
  try { const v = JSON.parse(readFileSync(join(root, 'BUILD-MANIFEST.json'), 'utf8')).version; return typeof v === 'string' ? v : null } catch { return null }
}

/** Is 1401 in `vendor/1401`, and which version. */
export function status1401(vendor: string, known: Known1401[] = KNOWN_1401): Engine1401 {
  const root = join(vendor, '1401')
  const installed = existsSync(join(root, 'engine', 'python', 'python.exe'))
  return { installed, version: installed ? manifestVersion(root) : null, supported: known[0].version }
}

async function sha256File(p: string, signal: AbortSignal): Promise<string> {
  const h = createHash('sha256')
  for await (const c of createReadStream(p, { signal })) h.update(c as Buffer)
  return h.digest('hex')
}

function walk(dir: string, root: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) walk(p, root, out)
    else out.push(relative(root, p).split(sep).join('/'))
  }
  return out
}

/**
 * Adds 1401 from the zip the user picked, into `vendor/1401` (inside Program Files when installed, which only an
 * administrator can change: oneclickmac runs 1401's Python as administrator).
 * The zip is copied in first and its SHA-256 taken from that copy, so the file can't be swapped after the check.
 * Then every unpacked file must match 1401's own BUILD-MANIFEST.json, with nothing extra. The old 1401 is replaced
 * only once the new one is complete; any failure leaves the old one as it was.
 */
export async function import1401(o: {
  zip: string; vendor: string; known?: Known1401[]
  extract(zip: string, dest: string, signal: AbortSignal): Promise<void>
  freeBytes(path: string): number; say: Say; signal: AbortSignal
}): Promise<Engine1401> {
  const known = o.known ?? KNOWN_1401
  const want = known[0]
  const notKnown = (why: string): Error => appError(`This isn’t a 1401 for Windows zip oneclickmac knows (${why}). Download ${zipName(want)} from 1401’s releases on GitHub and pick that file.`)
  const size = statSync(o.zip).size
  const match = known.find((k) => k.size === size)
  if (!match) throw notKnown(`its size is ${size.toLocaleString('en-US')} bytes`)
  mkdirSync(o.vendor, { recursive: true })
  const need = size * 3
  if (o.freeBytes(o.vendor) < need) throw appError(`Not enough free space for 1401: it needs about ${Math.ceil(need / 1024 ** 2)} MB free next to oneclickmac.`)

  const stage = join(o.vendor, '1401.new'), target = join(o.vendor, '1401'), old = join(o.vendor, '1401.old')
  rmSync(stage, { recursive: true, force: true })
  rmSync(old, { recursive: true, force: true })
  const stopped = (): void => { if (o.signal.aborted) throw appError(STOPPED) }
  try {
    stopped()
    mkdirSync(stage, { recursive: true })
    o.say('step', 'Copying the zip and checking its SHA-256')
    const copy = join(stage, 'download.zip')
    const h = createHash('sha256')
    await pipeline(createReadStream(o.zip), new Transform({ transform(c, _e, cb) { h.update(c); cb(null, c) } }), createWriteStream(copy), { signal: o.signal })
    if (h.digest('hex') !== match.sha256) throw notKnown('its SHA-256 doesn’t match')
    o.say('ok', `It is 1401 ${match.version} for Windows, unchanged`)

    stopped()
    o.say('step', 'Unpacking')
    const out = join(stage, 'x')
    mkdirSync(out)
    await o.extract(copy, out, o.signal)
    rmSync(copy, { force: true })
    const root = join(out, '1401')
    if (!existsSync(root)) throw appError('The zip has no 1401 folder inside. Download 1401 again from its releases.')

    stopped()
    o.say('step', 'Checking every file against 1401’s BUILD-MANIFEST.json')
    let m: { version?: unknown; files?: unknown }
    try { m = JSON.parse(readFileSync(join(root, 'BUILD-MANIFEST.json'), 'utf8')) } catch { throw appError('1401’s BUILD-MANIFEST.json is missing or unreadable, so its files can’t be checked.') }
    if (m.version !== match.version) throw appError(`1401’s BUILD-MANIFEST.json says version ${String(m.version)}, not ${match.version}.`)
    const files = (m.files && typeof m.files === 'object' ? m.files : {}) as Record<string, unknown>
    for (const rel of Object.keys(files)) {
      if (!rel || rel.startsWith('/') || rel.includes('\\') || rel.includes(':') || rel.split('/').includes('..')) throw appError(`1401’s BUILD-MANIFEST.json lists a path outside its folder: ${rel}`)
    }
    const present = walk(root, root).filter((f) => f !== 'BUILD-MANIFEST.json')
    const extra = present.find((f) => !(f in files))
    if (extra) throw appError(`${extra} is not in 1401’s BUILD-MANIFEST.json. Download 1401 again from its releases.`)
    let n = 0
    for (const [rel, want256] of Object.entries(files)) {
      stopped()
      const p = join(root, ...rel.split('/'))
      if (!existsSync(p) || (await sha256File(p, o.signal)) !== want256) throw appError(`${rel} doesn’t match 1401’s BUILD-MANIFEST.json. Download 1401 again from its releases.`)
      if (++n % 50 === 0) o.say('progress', `${n} of ${Object.keys(files).length} files checked`, Math.round((n / Object.keys(files).length) * 100))
    }
    for (const need1 of ['engine/python/python.exe', 'engine/app/p1401/__init__.py', 'LICENSE.txt']) {
      if (!(need1 in files)) throw appError(`1401’s zip has no ${need1}.`)
    }
    o.say('ok', `${n} files match`)
    // The credits travel with the licence, as 1401 ships them in the app folder.
    if (existsSync(join(root, 'engine', 'app', 'NOTICE.md'))) copyFileSync(join(root, 'engine', 'app', 'NOTICE.md'), join(root, 'NOTICE.md'))

    stopped()
    if (existsSync(target)) renameSync(target, old)
    try { renameSync(root, target) } catch (e) { if (existsSync(old) && !existsSync(target)) renameSync(old, target); throw e }
    o.say('ok', `1401 ${match.version} added`)
  } catch (e) {
    rmSync(stage, { recursive: true, force: true })
    if (o.signal.aborted) throw appError(STOPPED)
    throw e
  }
  rmSync(stage, { recursive: true, force: true })
  rmSync(old, { recursive: true, force: true })
  return status1401(o.vendor, known)
}
