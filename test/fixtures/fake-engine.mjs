// Stands in for python.exe in tests: prints what argv[2] asks for.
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
