// Stands in for python.exe in tests: prints what argv[2] asks for, or acts like 1401's scan and plan.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
const a = process.argv.slice(2)
if (a[0] === '-m' && a[1] === 'p1401.scan') {
  // Like 1401: a folder that already holds a scan is refused, so old hardware is never reused.
  if (existsSync(join(a[2], 'Report.json'))) { console.log('STOP ValueError: scan output already contains evidence; use a fresh directory so prior hardware cannot be reused'); process.exit(1) }
  mkdirSync(join(a[2], 'ACPI'), { recursive: true })
  writeFileSync(join(a[2], 'Report.json'), '{}')
  console.log('Report saved')
  process.exit(0)
}
if (a[0] === '-m' && a[1] === 'p1401' && a[2] === 'plan') {
  // Like 1401: plan takes report, acpi, --macos N, --json and nothing else.
  if (a.length !== 8) { console.error('1401: error: unrecognized arguments'); process.exit(2) }
  const d = a[a.indexOf('--macos') + 1]
  if (!existsSync(join('test', 'fixtures', `plan-${d}.json`))) { console.log(JSON.stringify({ ok: false, error: `MacosNotOffered: This PC is capped at macOS Tahoe 26 (Darwin ${d} asked).` })); process.exit(1) }
  console.log(readFileSync(join('test', 'fixtures', `plan-${d}.json`), 'utf8'))
  process.exit(d === '26' ? 1 : 0)
}
const mode = process.argv[2]
if (mode === 'stop') {
  console.log('STEP erasing and writing disk 2 (USB SanDisk 3.2Gen1)')
  console.log('PROGRESS 42 downloading macOS recovery from Apple')
  console.log('STOP UsbError: disk 2 is not the USB stick you picked any more. Nothing was erased.')
  console.log('WHERE usbwriter.py:900 cli_write')
  process.exit(1)
}
if (mode === 'json') { console.log(JSON.stringify({ ok: true, smbios: 'MacPro7,1' })); process.exit(0) }
if (mode === 'crash') { console.error('Traceback (most recent call last):\nModuleNotFoundError: No module named p1401'); process.exit(1) }
console.log('hello')
