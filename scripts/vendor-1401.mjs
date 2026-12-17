// For developers: puts 1401 into resources/vendor/1401 from the official 1401 Windows zip, the same as the app's
// "Add 1401" panel does on first run. The folder is never in git or in the installer (see src/main/import1401.ts).
// Usage: node scripts/vendor-1401.mjs <path to 1401-Windows-3.4.1.zip>
import { createHash } from 'crypto'
import { createReadStream, cpSync, mkdtempSync, rmSync } from 'fs'
import { execFileSync } from 'child_process'
import { tmpdir } from 'os'
import { join } from 'path'

const ZIP_SHA256 = 'b7d029afd41fb7f82e1b1310b664053f8a77145c6bdc636b27018f4adc4f7045' // 1401 3.4.1 for Windows (GitHub's digest)
const zip = process.argv[2]
if (!zip) { console.error('usage: node scripts/vendor-1401.mjs <1401-Windows-3.4.1.zip>'); process.exit(2) }
const hash = await new Promise((ok, bad) => {
  const h = createHash('sha256'); createReadStream(zip).on('data', (d) => h.update(d)).on('end', () => ok(h.digest('hex'))).on('error', bad)
})
if (hash !== ZIP_SHA256) { console.error(`wrong zip: sha256 ${hash}, expected ${ZIP_SHA256}`); process.exit(1) }
const tmp = mkdtempSync(join(tmpdir(), 'ocm-1401-'))
execFileSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', zip, '-C', tmp], { stdio: 'inherit' })
const src = join(tmp, '1401'), out = join('resources', 'vendor', '1401')
rmSync(out, { recursive: true, force: true })
cpSync(src, out, { recursive: true })
cpSync(join(src, 'engine', 'app', 'NOTICE.md'), join(out, 'NOTICE.md'))
rmSync(tmp, { recursive: true, force: true })
console.log(`vendored 1401 3.4.1 into ${out}`)
