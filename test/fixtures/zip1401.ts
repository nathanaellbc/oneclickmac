import { createHash } from 'crypto'
import { execFileSync } from 'child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import type { Known1401 } from '../../src/main/import1401'

const sha = (b: Buffer | string): string => createHash('sha256').update(b).digest('hex')
const TAR = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')

/** A 1401-Windows zip laid out like the real one, with BUILD-MANIFEST.json listing every file. */
export function makeZip(o: { version?: string; files?: Record<string, string>; manifest?: (m: Record<string, string>) => Record<string, string>; skipManifest?: boolean } = {}): { zip: string; known: Known1401 } {
  const dir = mkdtempSync(join(tmpdir(), 'ocm-1401zip-'))
  const files: Record<string, string> = {
    'engine/python/python.exe': 'MZ fake python', 'engine/app/p1401/__init__.py': '', 'engine/app/NOTICE.md': '# NOTICE',
    'NullMoth/nullmoth-nvidia-3.4.1.tar.gz': 'driver', 'NullMoth/1401-Mac-3.4.1.zip': 'mac app', 'LICENSE.txt': 'PolyForm', ...o.files
  }
  for (const [rel, body] of Object.entries(files)) { const p = join(dir, '1401', rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, body) }
  let m = Object.fromEntries(Object.entries(files).map(([k, v]) => [k, sha(v)]))
  if (o.manifest) m = o.manifest(m)
  if (!o.skipManifest) writeFileSync(join(dir, '1401', 'BUILD-MANIFEST.json'), JSON.stringify({ version: o.version ?? '3.4.1', files: m }))
  const zip = join(dir, '1401-Windows-3.4.1.zip')
  execFileSync(TAR, ['-a', '-c', '-f', zip, '-C', dir, '1401'])
  const buf = readFileSync(zip)
  return { zip, known: { version: '3.4.1', sha256: sha(buf), size: buf.length } }
}
