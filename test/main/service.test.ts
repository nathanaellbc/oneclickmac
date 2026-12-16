import { mkdirSync, mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import { readFileSync } from 'fs'
import { describe, expect, test } from 'vitest'
import { makeService, type ServiceDeps } from '../../src/main/service'
import { parseDisks } from '../../src/main/disks'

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
    expect(await svc.settings()).toEqual({ verbose: true, pickerTimeout: 20, keepInstaller: false, removeInstall: true, theme: 'light', backupSources: ['F:\\b'] })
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
    const { svc } = setup({ driveRoot: () => stick })
    await svc.saveSettings({ verbose: false, pickerTimeout: 20, keepInstaller: true, removeInstall: true, theme: 'light', backupSources: [backup] })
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
    const { svc } = setup({ engine })
    await svc.saveSettings({ verbose: false, pickerTimeout: 20, keepInstaller: true, removeInstall: true, theme: 'light', backupSources: [backup] })
    const s = await svc.scan()
    expect(s.cards.find((c) => c.part === 'Wi-Fi & Bluetooth')!.detail).toMatch(/ForbiddenItlwm/)
    expect(s.notices.some((n) => /HeliPort/.test(n))).toBe(false)
    expect(s.notices.some((n) => /^NullMoth driver:/.test(n))).toBe(true)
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
