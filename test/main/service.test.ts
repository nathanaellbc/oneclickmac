import { readdirSync } from 'fs'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import { readFileSync } from 'fs'
import { describe, expect, test } from 'vitest'
import { tarExtract } from '../../src/main/import1401'
import { makeZip } from '../fixtures/zip1401'
import { makeService, type ServiceDeps } from '../../src/main/service'
import { parseDisks } from '../../src/main/disks'
import * as plist from 'plist'
import { CATALOG_URL } from '../../src/main/catalog'
import { makeBackup } from '../../src/main/backups'
import { STOPPED } from '../../src/main/download'
import { Jobs } from '../../src/main/jobs'
import { makeChunklist } from '../../src/main/chunklist'
import { createHash } from 'crypto'

const disks = parseDisks(JSON.parse(readFileSync('test/fixtures/disks.json', 'utf8')))
function tree(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'ocm-svc-'))
  for (const [p, body] of Object.entries(files)) { mkdirSync(dirname(join(root, p)), { recursive: true }); writeFileSync(join(root, p), body) }
  return root
}
const STICK = { 'EFI/BOOT/BOOTx64.efi': 'b', 'EFI/OC/OpenCore.efi': 'o', 'EFI/OC/config.plist': 'c', 'com.apple.recovery.boot/BaseSystem.dmg': 'd' }
function setup(over: Partial<ServiceDeps> = {}) {
  const data = mkdtempSync(join(tmpdir(), 'ocm-data-'))
  const opened: string[] = []
  const deps: ServiceDeps = {
    engine: { python: 'C:\\nope\\python.exe', cwd: '.', pre: [] },
    data: (...p) => join(data, ...p),
    readDisks: async () => structuredClone(disks),
    fetch: async () => { throw new Error('offline') },
    pickFolder: async () => null,
    open: async (p) => { opened.push(p) },
    driveRoot: () => '',
    jobs: new Jobs(() => {}),
    isAdmin: async () => true,
    ps: async () => { throw new Error('no PowerShell in tests') },
    getRange: async () => { throw new Error('offline') },
    getAll: async () => { throw new Error('offline') },
    freeBytes: () => 100 * 1024 ** 3,
    resource: () => '',
    sleep: async () => {},
    pickFile: async () => null,
    usbList: async () => [],
    shutdown: async () => {},
    vendor: mkdtempSync(join(tmpdir(), 'ocm-vendor-')),
    pickZip: async () => null,
    openUrl: async (u) => { opened.push(u) },
    extract: tarExtract,
    ...over
  }
  return { svc: makeService(deps), opened, data, deps }
}

describe('opening folders from the window', () => {
  test('folders open; files and missing paths are refused', async () => {
    const dir = tree({ 'a.exe': 'x' })
    const { svc, opened } = setup()
    await svc.openPath(dir)
    expect(opened).toEqual([dir])
    await expect(svc.openPath(join(dir, 'a.exe'))).rejects.toMatchObject({ reason: expect.stringMatching(/only opens folders/) })
    await expect(svc.openPath(join(dir, 'nope'))).rejects.toMatchObject({ reason: expect.stringMatching(/only opens folders/) })
  })
  test('the app’s own logs folder opens, made if missing', async () => {
    const { svc, opened, data } = setup()
    await svc.openPath('%LOCALAPPDATA%\\oneclickmac\\logs')
    expect(opened).toEqual([join(data, 'logs')])
  })
})

describe('review fixes', () => {
  test('saving settings from a window that hasn’t seen a new backup folder keeps it', async () => {
    const dir = tree(STICK)
    const { svc } = setup({ pickFolder: async () => dir })
    await svc.addBackupSource()
    await svc.saveSettings({ verbose: true, pickerTimeout: 5, keepInstaller: true, removeInstall: true, theme: 'dark', backupSources: [] })
    expect(await svc.settings()).toMatchObject({ theme: 'dark', backupSources: [dir] })
  })
  test('network paths are never opened', async () => {
    const { svc, opened } = setup()
    await expect(svc.openPath('\\\\server\\share')).rejects.toMatchObject({ reason: expect.stringMatching(/network/) })
    await expect(svc.openPath('//server/share')).rejects.toMatchObject({ reason: expect.stringMatching(/network/) })
    expect(opened).toEqual([])
  })
})

describe('backup folders', () => {
  test('cancel changes nothing', async () => {
    const { svc } = setup()
    expect(await svc.addBackupSource()).toEqual([])
  })
  test('a folder without EFI is refused with a reason', async () => {
    const dir = tree({ 'readme.txt': 'x' })
    const { svc } = setup({ pickFolder: async () => dir })
    await expect(svc.addBackupSource()).rejects.toMatchObject({ reason: expect.stringMatching(/no EFI folder/) })
    expect((await svc.settings()).backupSources).toEqual([])
  })
  test('a folder with EFI is remembered once and listed', async () => {
    const dir = tree(STICK)
    const { svc } = setup({ pickFolder: async () => dir })
    await svc.addBackupSource()
    const list = await svc.addBackupSource()
    expect((await svc.settings()).backupSources).toEqual([dir])
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ path: dir, files: 4 })
  })
})

describe('settings from the window are cleaned', () => {
  test('odd values fall back', async () => {
    const { svc } = setup()
    await svc.saveSettings({ verbose: true, pickerTimeout: 9999, keepInstaller: false, removeInstall: true, theme: 'neon', backupSources: ['F:\\b', 3] } as never)
    expect(await svc.settings()).toEqual({ verbose: true, pickerTimeout: 20, keepInstaller: false, removeInstall: true, theme: 'light', backupSources: [] })
  })
})

describe('disk plans', () => {
  test('a plan for this PC’s old macOS space', async () => {
    const { svc } = setup()
    const space = await svc.space()
    const reuse = space.find((c) => c.kind === 'reuse-apfs')!
    const p = await svc.plan(reuse.id, 120)
    expect(p).toMatchObject({ confirmWord: 'ERASE', macGB: 120 })
  })
  test('an unknown place is refused', async () => {
    const { svc } = setup()
    await expect(svc.plan('9-gap-0', 120)).rejects.toMatchObject({ reason: expect.stringMatching(/isn’t available any more/) })
  })
})

describe('the stick against the newest backup', () => {
  test('D: is compared with the backup folder', async () => {
    const stick = tree(STICK), backup = tree(STICK)
    const { svc } = setup({ driveRoot: () => stick, pickFolder: async () => backup })
    await svc.addBackupSource()
    const s = await svc.stick()
    expect(s).toMatchObject({ state: 'ready', letter: 'D', match: { files: 4, mismatched: [] } })
    const backups = await svc.backups()
    expect(await svc.compareBackup(backups[0].id)).toEqual({ files: 4, mismatched: [] })
  })
})

describe('scanning (with a stand-in engine that behaves like 1401)', () => {
  const engine = { python: process.execPath, cwd: process.cwd(), pre: [join('test', 'fixtures', 'fake-engine.mjs')] }
  test('two scans in a row both work, and the plans decide the version', async () => {
    const { svc } = setup({ engine })
    await svc.scan()
    const s = await svc.scan()
    expect(s.darwinChosen).toBe(24)
    expect(s.cards.find((c) => c.part === 'Graphics')).toMatchObject({ name: 'NVIDIA GeForce RTX 3060 Ti', status: 'extra' })
    expect(await svc.lastScan()).toEqual(s)
  }, 30000)
  test('with a working EFI, the cards follow it and 1401’s fresh-build Wi-Fi note is left out', async () => {
    const backup = tree({ 'EFI/OC/config.plist': readFileSync('test/fixtures/config.plist', 'utf8') })
    const { svc } = setup({ engine, pickFolder: async () => backup })
    await svc.addBackupSource()
    const s = await svc.scan()
    expect(s.cards.find((c) => c.part === 'Wi-Fi & Bluetooth')!.detail).toMatch(/ForbiddenItlwm/)
    expect(s.notices.some((n) => /HeliPort/.test(n))).toBe(false)
    expect(s.notices.some((n) => /^NullMoth driver:/.test(n))).toBe(true)
  }, 30000)
})

describe('a newer macOS in Apple’s catalog', () => {
  const engine = { python: process.execPath, cwd: process.cwd(), pre: [join('test', 'fixtures', 'fake-engine.mjs')] }
  test('1401 is asked about every catalog version from macOS 15 up, so macOS 28 gets 1401’s own answer', async () => {
    const sub = JSON.parse(readFileSync('test/fixtures/catalog-subset.json', 'utf8'))
    const seq = sub['142-73801']
    const products = { '142-73801': seq, '999-99999': { ...seq, Distributions: { English: 'https://x/999-99999.English.dist' } } }
    const cat = Buffer.from(plist.build({ Products: Object.fromEntries(Object.entries(products).map(([k, v]: [string, any]) => [k, { ...v, PostDate: new Date(v.PostDate) }])) } as any))
    const seqDist = readFileSync('test/fixtures/dist/142-73801.English.dist', 'utf8')
    const fetch = async (url: string): Promise<Buffer> => url === CATALOG_URL ? cat
      : Buffer.from(url.includes('999-99999') ? seqDist.replaceAll('15.8.4', '28.0').replaceAll('24H326', '27A100').replaceAll('Sequoia', '28') : seqDist)
    const { svc } = setup({ engine, fetch })
    await svc.scan()
    const v = (await svc.versions()).versions.find((x) => x.darwin === 27)!
    expect(v.reason).not.toMatch(/not asked/)
    expect(v.allowed).toBe(false)
  }, 30000)
})

describe('before any scan', () => {
  test('no saved scan, and the BIOS guide asks for one', async () => {
    const { svc } = setup()
    expect(await svc.lastScan()).toBeNull()
    await expect(svc.bios()).rejects.toMatchObject({ reason: expect.stringMatching(/Scan this PC first/) })
  })
  test('a missing engine stops the scan with a readable reason', async () => {
    const { svc } = setup()
    await expect(svc.scan()).rejects.toMatchObject({ kind: 'setup', reason: expect.stringMatching(/1401 isn’t added yet/) })
  })
})

describe('making room for real', () => {
  const G = 1024 ** 3
  function room(over: Partial<ServiceDeps> = {}) {
    const current = structuredClone(disks)
    const scripts: string[] = []
    const s = setup({
      readDisks: async () => structuredClone(current),
      ps: async (script, onLine) => { scripts.push(script); onLine?.('STEP Deleting partition 4 (APFS, 100 GB)'); return 'STEP x\nINSTALL=G' },
      ...over
    })
    return { ...s, scripts, change: (f: (d: typeof current) => void) => f(current) }
  }

  test('the dry run returns the plan and the exact script, and changes nothing', async () => {
    const { svc, scripts } = room()
    const r = await svc.dryRunPlan('0-reuse', 120)
    expect(r.plan.confirmWord).toBe('ERASE')
    expect(r.script).toContain('Remove-Partition -DiskNumber 0 -PartitionNumber 4')
    expect(scripts).toEqual([])
  })

  test('runs the same script after the typed word and returns the INSTALL letter', async () => {
    const { svc, scripts } = room()
    const { script } = await svc.dryRunPlan('0-reuse', 120)
    await expect(svc.applyPlan('0-reuse', 120, 'ERASE', false)).resolves.toEqual({ installLetter: 'G' })
    expect(scripts).toEqual([script])
  })

  test('a wrong word runs nothing', async () => {
    const { svc, scripts } = room()
    await svc.dryRunPlan('0-reuse', 120)
    await expect(svc.applyPlan('0-reuse', 120, 'erase it', false)).rejects.toMatchObject({ reason: expect.stringMatching(/Type ERASE/) })
    expect(scripts).toEqual([])
  })

  test('without a dry run first, nothing runs', async () => {
    const { svc, scripts } = room()
    await expect(svc.applyPlan('0-reuse', 120, 'ERASE', false)).rejects.toMatchObject({ reason: expect.stringMatching(/Look at the plan first/) })
    expect(scripts).toEqual([])
  })

  test('disks that changed after the plan was shown stop the run before anything changes', async () => {
    const { svc, scripts, change } = room()
    await svc.dryRunPlan('0-reuse', 120)
    change((ds) => { ds[0].partitions[4].size -= 5 * G })
    await expect(svc.applyPlan('0-reuse', 120, 'ERASE', false)).rejects.toMatchObject({ reason: expect.stringMatching(/disks changed since you saw the plan/) })
    expect(scripts).toEqual([])
  })

  test('not an administrator: refused before anything runs', async () => {
    const { svc, scripts } = room({ isAdmin: async () => false })
    await svc.dryRunPlan('0-reuse', 120)
    await expect(svc.applyPlan('0-reuse', 120, 'ERASE', false)).rejects.toMatchObject({ reason: expect.stringMatching(/run as administrator/) })
    expect(scripts).toEqual([])
  })

  test('BitLocker that is on or unknown needs the recovery-key confirmation', async () => {
    const { svc, scripts, change } = room()
    change((ds) => { ds[0].partitions[2].bitlocker = undefined })
    const { plan } = await svc.dryRunPlan('0-reuse', 120)
    expect(plan.bitlockerUnknown).toBe(true)
    await expect(svc.applyPlan('0-reuse', 120, 'ERASE', false)).rejects.toMatchObject({ reason: expect.stringMatching(/recovery key/) })
    expect(scripts).toEqual([])
    await expect(svc.applyPlan('0-reuse', 120, 'ERASE', true)).resolves.toEqual({ installLetter: 'G' })
  })
})

describe('downloading macOS onto INSTALL', () => {
  const pkg = Buffer.concat([Buffer.alloc(1000, 7), Buffer.alloc(500, 8)])
  const integ = makeChunklist([pkg.subarray(0, 1000), pkg.subarray(1000)])
  const sha1 = createHash('sha1').update(pkg).digest('hex')
  const catalog = { fetchedAt: '2026-12-17T00:00:00Z', fromCache: false, versions: [{ name: 'macOS Sequoia', version: '15.8.4', build: '24H326', darwin: 24, productId: '142-73801', sizeBytes: pkg.length, url: 'https://x/InstallAssistant.pkg', sha1, integrityUrl: 'https://x/InstallAssistant.pkg.integrityDataV1' }] }
  function dl(over: Partial<ServiceDeps> = {}, withInstall = true) {
    const install = tree({})
    const cache = tree({})
    const ds = structuredClone(disks)
    if (withInstall) ds[0].partitions.push({ disk: 0, number: 6, kind: 'exfat', label: 'INSTALL', letter: 'G', offset: 500 * 1024 ** 3, size: 20 * 1024 ** 3, free: 20 * 1024 ** 3 })
    const s = setup({
      readDisks: async () => structuredClone(ds),
      driveRoot: (l) => (l === 'G' ? install : ''),
      getAll: async (u) => (u.endsWith('integrityDataV1') ? integ : Buffer.from('')),
      getRange: async (_u, a, b) => [pkg.subarray(a, b + 1)],
      freeBytes: () => 100 * 1024 ** 3,
      resource: (n) => (n === 'mac-install.sh' ? join(tree({ 'mac-install.sh': '#!/bin/sh' }), 'mac-install.sh') : ''),
      ...over
    })
    writeFileSync(s.data && join(s.data, 'catalog.json'), JSON.stringify(catalog))
    return { ...s, install, cache }
  }

  test('without an INSTALL partition it says to make room first', async () => {
    const { svc } = dl({}, false)
    await expect(svc.download('142-73801')).rejects.toMatchObject({ reason: expect.stringMatching(/Make room first/) })
  })

  test('downloads onto INSTALL, checks it, notes which macOS it is, and adds the Recovery script', async () => {
    const { svc, install } = dl()
    await svc.download('142-73801')
    expect(readFileSync(join(install, 'InstallAssistant.pkg')).equals(pkg)).toBe(true)
    expect(readFileSync(join(install, 'mac-install.sh'), 'utf8')).toBe('#!/bin/sh')
    await expect(svc.installerState()).resolves.toMatchObject({ letter: 'G', ready: { productId: '142-73801', version: '15.8.4' } })
  })

  test('not enough room on INSTALL: refused before anything downloads', async () => {
    let asked = 0
    const { svc } = dl({ freeBytes: () => 100, getRange: async () => { asked++; return [] } })
    await expect(svc.download('142-73801')).rejects.toMatchObject({ reason: expect.stringMatching(/has only/) })
    expect(asked).toBe(0)
  })

  test('a copy is kept only when its drive has room for it plus 5 GB', async () => {
    const { svc, data } = dl({ freeBytes: (p) => (p.startsWith(join(data0(), '')) ? 1024 : 100 * 1024 ** 3) })
    function data0(): string { return data }
    await svc.download('142-73801')
    expect(existsSync(join(data, 'cache', 'InstallAssistant-15.8.4-24H326.pkg'))).toBe(false)
  })

  test('Stop while waiting to retry says Stopped, not a raw error', async () => {
    let svcRef: { cancelJob(): Promise<void> } | null = null
    const { svc } = dl({ getRange: async () => { throw Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }) }, sleep: async () => { await svcRef!.cancelJob() } })
    svcRef = svc
    await expect(svc.download('142-73801')).rejects.toMatchObject({ reason: STOPPED })
  })
  test('a full disk is not retried as a dropped connection', async () => {
    let waits = 0
    const { svc } = dl({ getRange: async () => { throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' }) }, sleep: async () => { waits++ } })
    await expect(svc.download('142-73801')).rejects.toMatchObject({ message: expect.stringMatching(/ENOSPC/) })
    expect(waits).toBe(0)
  })
  test('I already have it, stopped during the copy: says Stopped and leaves no half copy', async () => {
    const file = join(tree({ 'InstallAssistant.pkg': '' }), 'InstallAssistant.pkg')
    writeFileSync(file, pkg)
    let svcRef: { cancelJob(): Promise<void> } | null = null
    const { svc, install } = dl({ pickFile: async () => file, freeBytes: () => { void svcRef?.cancelJob(); return 100 * 1024 ** 3 } })
    svcRef = svc
    await expect(svc.useLocalInstaller()).rejects.toMatchObject({ reason: expect.stringMatching(/^Stopped\. Nothing was kept/) })
    expect(readdirSync(install).filter((f) => f.includes('.copy'))).toEqual([])
  })
  test('I already have it: old installer, unfinished download and a stale copy are cleared first', async () => {
    const file = join(tree({ 'InstallAssistant.pkg': '' }), 'InstallAssistant.pkg')
    writeFileSync(file, pkg)
    const { svc, install } = dl({ pickFile: async () => file })
    for (const f of ['InstallAssistant.pkg', 'InstallAssistant.pkg.part', 'InstallAssistant.pkg.copy']) writeFileSync(join(install, f), 'old')
    await svc.useLocalInstaller()
    expect(readdirSync(install).filter((f) => /\.(part|copy)$/.test(f))).toEqual([])
  })
  test('I already have it: the space the old installer frees counts, and the copy is checked again', async () => {
    const file = join(tree({ 'InstallAssistant.pkg': '' }), 'InstallAssistant.pkg')
    writeFileSync(file, pkg)
    const { svc, install } = dl({ pickFile: async () => file, freeBytes: (p) => (p.startsWith(install) ? 100 : 100 * 1024 ** 3) })
    writeFileSync(join(install, 'InstallAssistant.pkg'), Buffer.alloc(pkg.length))
    const st = await svc.useLocalInstaller()
    expect(st?.ready?.productId).toBe('142-73801')
    expect(readFileSync(join(install, 'InstallAssistant.pkg')).equals(pkg)).toBe(true)
  })
  test('a dropped connection is picked up again automatically', async () => {
    let calls = 0
    const { svc, install } = dl({ getRange: async (_u, a, b) => { calls++; if (calls === 1) return (async function* () { yield pkg.subarray(a, a + 1000); throw new Error('socket hang up') })(); return [pkg.subarray(a, b + 1)] }, sleep: async () => {} })
    await svc.download('142-73801')
    expect(calls).toBe(2)
    expect(readFileSync(join(install, 'InstallAssistant.pkg')).equals(pkg)).toBe(true)
  })
})

describe('writing the stick', () => {
  const engine = { python: process.execPath, cwd: process.cwd(), pre: [join('test', 'fixtures', 'fake-engine.mjs')] }
  const usb = { Number: 2, FriendlyName: 'USB SanDisk 3.2Gen1', SerialNumber: 'S1', UniqueId: 'U1', BusType: 'USB', Size: 15401484288, IsBoot: false, IsSystem: false, IsOffline: false, IsReadOnly: false }
  const pick = { number: 2, uid: 'U1', sizeBytes: usb.Size, model: usb.FriendlyName, darwin: 24, word: 'ERASE' }
  function sw(over: Partial<ServiceDeps> = {}) {
    const stickRoot = tree({ 'old.txt': 'old' })
    const backup = tree({ ...STICK, 'EFI/OC/Kexts/Lilu.kext/Info.plist': 'lilu' })
    const scripts: string[] = []
    const s = setup({
      engine, readDisks: async () => structuredClone(disks), driveRoot: (l) => (l === 'D' ? stickRoot : ''),
      usbList: async () => [structuredClone(usb)],
      ps: async (script) => { scripts.push(script); return 'OK Erased\nLETTER=D' },
      resource: (n) => (n === 'mac-install.sh' ? join(tree({ 'mac-install.sh': '#!/bin/sh' }), 'mac-install.sh') : ''),
      ...over
    })
    writeFileSync(join(s.data, 'settings.json'), JSON.stringify({ backupSources: [backup] }))
    return { ...s, stickRoot, backup, scripts }
  }
  const backupId = async (svc: ReturnType<typeof setup>['svc']) => (await svc.backups())[0].id

  test('the word must be ERASE, and nothing is erased otherwise', async () => {
    const { svc, scripts } = sw()
    await expect(svc.writeStick({ ...pick, source: 'backup', backupId: await backupId(svc), word: 'yes' })).rejects.toMatchObject({ reason: expect.stringMatching(/Type ERASE/) })
    expect(scripts).toEqual([])
  })

  test('a stick that is gone or was swapped is not erased', async () => {
    const { svc, scripts } = sw({ usbList: async () => [{ ...usb, UniqueId: 'U2', Size: usb.Size + 1 }] })
    await expect(svc.writeStick({ ...pick, source: 'backup', backupId: await backupId(svc) })).rejects.toMatchObject({ reason: expect.stringMatching(/isn’t plugged in any more/) })
    expect(scripts).toEqual([])
  })

  test('not an administrator: refused before anything runs', async () => {
    const { svc, scripts } = sw({ isAdmin: async () => false })
    await expect(svc.writeStick({ ...pick, source: 'backup', backupId: await backupId(svc) })).rejects.toMatchObject({ reason: expect.stringMatching(/administrator/) })
    expect(scripts).toEqual([])
  })

  test('restoring a backup: erase with the same-stick check, copy exactly, verify, add the Recovery script', async () => {
    const { svc, scripts, stickRoot } = sw()
    const st = await svc.writeStick({ ...pick, source: 'backup', backupId: await backupId(svc) })
    expect(scripts[0]).toContain('Clear-Disk -Number 2')
    expect(readFileSync(join(stickRoot, 'EFI', 'OC', 'Kexts', 'Lilu.kext', 'Info.plist'), 'utf8')).toBe('lilu')
    expect(readFileSync(join(stickRoot, 'mac-install.sh'), 'utf8')).toBe('#!/bin/sh')
    expect(st.state).toBe('ready')
    expect(st.match?.mismatched).toEqual([])
  })

  test('a backup that can’t start the installer is refused before erasing', async () => {
    const { svc, scripts, backup } = sw()
    const { rmSync } = await import('fs')
    rmSync(join(backup, 'com.apple.recovery.boot'), { recursive: true })
    await expect(svc.writeStick({ ...pick, source: 'backup', backupId: await backupId(svc) })).rejects.toMatchObject({ reason: expect.stringMatching(/BaseSystem\.dmg/) })
    expect(scripts).toEqual([])
  })

  test('a backup that lives on the stick being erased is refused before erasing', async () => {
    const probe = sw()
    const L = probe.backup[0].toUpperCase()
    const ds = structuredClone(disks)
    ds.find((d) => d.number === 2)!.partitions[0].letter = L
    const { svc, scripts, backup } = sw({ readDisks: async () => structuredClone(ds) })
    expect(backup[0].toUpperCase()).toBe(L)
    await expect(svc.writeStick({ ...pick, source: 'backup', backupId: await backupId(svc) })).rejects.toMatchObject({ reason: expect.stringMatching(/on the stick you’re about to erase/) })
    expect(scripts).toEqual([])
  })

  test('restoring a backup oneclickmac made itself (with manifest.sha256) verifies clean', async () => {
    const { svc, stickRoot, backup, data } = sw()
    const own = join(data, 'backups', '2026-12-17-stick')
    await makeBackup(backup, own)
    writeFileSync(join(data, 'settings.json'), JSON.stringify({ backupSources: [] }))
    const list = await svc.backups()
    const b = list.find((x) => x.path === own)!
    const st = await svc.writeStick({ ...pick, source: 'backup', backupId: b.id })
    expect(st.match?.mismatched).toEqual([])
    expect(existsSync(join(stickRoot, 'manifest.sha256'))).toBe(false)
  })

  test('a fresh build goes to the picked stick even when another 1401 stick is plugged in first', async () => {
    const ds = structuredClone(disks)
    const other = ds.find((d) => d.number === 1)!
    Object.assign(other.partitions[0], { kind: 'fat32', label: '1401', letter: 'E' })
    const otherRoot = tree({ 'keep.txt': 'mine' })
    const base = sw()
    const { svc, stickRoot, data } = sw({ readDisks: async () => structuredClone(ds), driveRoot: (l) => (l === 'D' ? base.stickRoot : l === 'E' ? otherRoot : '') })
    void stickRoot
    writeFileSync(join(data, 'settings.json'), JSON.stringify({ verbose: true, pickerTimeout: 5, backupSources: [] }))
    const scan = tree({ 'Report.json': '{}', 'ACPI/x': '' })
    mkdirSync(join(data, 'scan'), { recursive: true })
    writeFileSync(join(data, 'scan', 'last.json'), JSON.stringify({ scan: { at: 'x', reportPath: join(scan, 'Report.json'), acpiDir: join(scan, 'ACPI'), cards: [], rows: [], notices: [], smbios: '', darwinChosen: 24 }, plans: {} }))
    process.env.FAKE_STICK_ROOT = base.stickRoot
    try { await svc.writeStick({ ...pick, source: 'fresh' }) } finally { delete process.env.FAKE_STICK_ROOT }
    expect(readdirSync(otherRoot)).toEqual(['keep.txt'])
    expect(existsSync(join(base.stickRoot, 'mac-install.sh'))).toBe(true)
  }, 20_000)

  test('a fresh build: 1401 builds and writes, then the settings go into the stick’s config.plist and it is backed up', async () => {
    const { svc, stickRoot, data } = sw()
    writeFileSync(join(data, 'settings.json'), JSON.stringify({ verbose: true, pickerTimeout: 5, backupSources: [] }))
    const scan = tree({ 'Report.json': '{}', 'ACPI/x': '' })
    mkdirSync(join(data, 'scan'), { recursive: true })
    writeFileSync(join(data, 'scan', 'last.json'), JSON.stringify({ scan: { at: 'x', reportPath: join(scan, 'Report.json'), acpiDir: join(scan, 'ACPI'), cards: [], rows: [], notices: [], smbios: '', darwinChosen: 24 }, plans: {} }))
    process.env.FAKE_STICK_ROOT = stickRoot
    try {
      const st = await svc.writeStick({ ...pick, source: 'fresh' })
      expect(st.state).toBe('ready')
    } finally { delete process.env.FAKE_STICK_ROOT }
    const cfg = plist.parse(readFileSync(join(stickRoot, 'EFI', 'OC', 'config.plist'), 'utf8')) as any // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(String(cfg.NVRAM.Add['7C436110-AB2A-4BBB-A880-FE41995C9F82']['boot-args']).split(' ')).toContain('-v')
    expect(cfg.Misc.Boot.Timeout).toBe(5)
    const list = await svc.backups()
    expect(list.some((b) => b.path.startsWith(join(data, 'backups')))).toBe(true)
  }, 20_000)
})

describe('restart and clean-up', () => {
  test('restart: exact shutdown arguments, firmware or normal', async () => {
    const calls: string[][] = []
    const { svc } = setup({ shutdown: async (a) => { calls.push(a) } })
    await svc.restart(true)
    await svc.restart(false)
    expect(calls).toEqual([['/r', '/fw', '/t', '5'], ['/r', '/t', '5']])
  })
  const withParts = (macKind: 'exfat' | 'apfs') => {
    const ds = structuredClone(disks)
    ds[0].partitions.push({ disk: 0, number: 5, kind: macKind, label: macKind === 'exfat' ? 'MACOS' : undefined, offset: 380 * 1024 ** 3, size: 120 * 1024 ** 3 })
    ds[0].partitions.push({ disk: 0, number: 6, kind: 'exfat', label: 'INSTALL', letter: 'G', offset: 500 * 1024 ** 3, size: 20 * 1024 ** 3 })
    return ds
  }
  test('removeInstall refuses while MACOS is still exFAT (macOS not installed yet)', async () => {
    const scripts: string[] = []
    const { svc } = setup({ readDisks: async () => withParts('exfat'), ps: async (s) => { scripts.push(s); return '' } })
    await expect(svc.removeInstall('REMOVE')).rejects.toMatchObject({ reason: expect.stringMatching(/macOS isn’t installed yet/) })
    expect(scripts).toEqual([])
  })
  test('removeInstall needs the word, then deletes only that partition after checking it again', async () => {
    const scripts: string[] = []
    const { svc } = setup({ readDisks: async () => withParts('apfs'), ps: async (s) => { scripts.push(s); return 'OK INSTALL removed' } })
    await expect(svc.removeInstall('yes')).rejects.toMatchObject({ reason: expect.stringMatching(/Type REMOVE/) })
    expect(scripts).toEqual([])
    await svc.removeInstall('REMOVE')
    const s = scripts[0]
    expect(s).toContain('Remove-Partition -DiskNumber 0 -PartitionNumber 6 -Confirm:$false')
    for (const n of [`-ne ${20 * 1024 ** 3}`, "FileSystemLabel -ne 'INSTALL'", "FileSystem -ne 'exFAT'", "FileSystemLabel -eq 'MACOS'"]) expect(s.indexOf(n), n).toBeGreaterThanOrEqual(0)
    expect(s.indexOf("FileSystemLabel -eq 'MACOS'")).toBeLessThan(s.indexOf('Remove-Partition'))
  })
})

describe('adding 1401', () => {
  test('before it is added, the window is told so', async () => {
    const { svc } = setup()
    expect(await svc.engine1401()).toEqual({ installed: false, version: null, supported: '3.4.1' })
  })
  test('cancelling the file picker changes nothing', async () => {
    const { svc, deps } = setup()
    expect(await svc.import1401()).toBeNull()
    expect(readdirSync(deps.vendor)).toEqual([])
  })
  test('the picked zip is checked and added as one job', async () => {
    const z = makeZip()
    const events: string[] = []
    const { svc } = setup({ pickZip: async () => z.zip, known1401: [z.known], jobs: new Jobs((e) => events.push(`${e.kind}:${e.type}`)) })
    expect(await svc.import1401()).toEqual({ installed: true, version: '3.4.1', supported: '3.4.1' })
    expect(events.at(-1)).toBe('setup:done')
    expect(await svc.engine1401()).toMatchObject({ installed: true })
  })
  test('the releases page is 1401’s own, never one from the window', async () => {
    const { svc, opened } = setup()
    await svc.open1401Releases()
    expect(opened).toEqual(['https://github.com/nullmoth/1401/releases'])
  })
})
