import { mkdirSync, mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import { readFileSync } from 'fs'
import { describe, expect, test } from 'vitest'
import { makeService, type ServiceDeps } from '../../src/main/service'
import { parseDisks } from '../../src/main/disks'
import * as plist from 'plist'
import { CATALOG_URL } from '../../src/main/catalog'
import { Jobs } from '../../src/main/jobs'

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
    ...over
  }
  return { svc: makeService(deps), opened, data }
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
    await expect(svc.scan()).rejects.toMatchObject({ kind: 'engine', reason: expect.stringMatching(/1401 engine is missing/) })
  })
})

describe('making room for real', () => {
  const G = 1024 ** 3
  function room(over: Partial<ServiceDeps> = {}) {
    let current = structuredClone(disks)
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
