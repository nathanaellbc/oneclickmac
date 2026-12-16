// Rebuilds resources/vendor/1401 from the official 1401 Windows zip.
// The folder is not in git: NullMoth's driver package is 264 MB, over GitHub's 100 MB file limit.
// Usage: node scripts/vendor-1401.mjs <path to 1401-Windows-2.6.3.zip>
import { createHash } from 'crypto'
import { createReadStream, cpSync, mkdtempSync, rmSync } from 'fs'
import { execFileSync } from 'child_process'
import { tmpdir } from 'os'
import { join } from 'path'

const ZIP_SHA256 = '12b24d2af012881730919e4bb4c97a0ff762b51a1598afe7b28958efc2fe80a1' // 1401 2.6.3 for Windows
const zip = process.argv[2]
if (!zip) { console.error('usage: node scripts/vendor-1401.mjs <1401-Windows-2.6.3.zip>'); process.exit(2) }
const hash = await new Promise((ok, bad) => {
  const h = createHash('sha256'); createReadStream(zip).on('data', (d) => h.update(d)).on('end', () => ok(h.digest('hex'))).on('error', bad)
})
if (hash !== ZIP_SHA256) { console.error(`wrong zip: sha256 ${hash}, expected ${ZIP_SHA256}`); process.exit(1) }
const tmp = mkdtempSync(join(tmpdir(), 'ocm-1401-'))
execFileSync('tar', ['-xf', zip, '-C', tmp], { stdio: 'inherit' })
const src = join(tmp, '1401'), out = join('resources', 'vendor', '1401')
rmSync(out, { recursive: true, force: true })
cpSync(join(src, 'engine'), join(out, 'engine'), { recursive: true })
cpSync(join(src, 'NullMoth'), join(out, 'NullMoth'), { recursive: true })
cpSync(join(src, 'LICENSE.txt'), join(out, 'LICENSE.txt'))
cpSync(join(src, 'engine', 'app', 'NOTICE.md'), join(out, 'NOTICE.md'))
rmSync(tmp, { recursive: true, force: true })
console.log(`vendored 1401 2.6.3 into ${out}`)
