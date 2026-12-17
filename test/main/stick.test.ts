import { mkdirSync, mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import { describe, expect, test } from 'vitest'
import { findStick, stickStatus } from '../../src/main/stick'
import { compare, listBackups, manifest } from '../../src/main/backups'
import { loadSettings, saveSettings, DEFAULT_SETTINGS } from '../../src/main/settings'
import type { Disk } from '../../src/shared/types'

const G = 1024 ** 3
const FILES = { 'EFI/BOOT/BOOTx64.efi': 'boot', 'EFI/OC/OpenCore.efi': 'oc', 'EFI/OC/config.plist': 'cfg', 'com.apple.recovery.boot/BaseSystem.dmg': 'dmg', 'NullMoth/x.tar.gz': 'nm' }
function tree(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'ocm-stick-'))
  for (const [p, body] of Object.entries(files)) { mkdirSync(dirname(join(root, p)), { recursive: true }); writeFileSync(join(root, p), body) }
  return root
}
const ssd: Disk = { number: 0, model: 'ADATA SX6000PNP', bus: 'NVMe', style: 'GPT', size: 477 * G, isSystem: true, isBoot: true, partitions: [] }
const hdd: Disk = { number: 1, model: 'External USB 3.0', bus: 'USB', style: 'MBR', size: 931.5 * G, isSystem: false, isBoot: false, partitions: [{ disk: 1, number: 1, kind: 'ntfs', letter: 'F', label: 'DATA', offset: 0, size: 931.5 * G, free: 74 * G }] }
const stick = (label = '1401'): Disk => ({ number: 2, model: 'USB SanDisk 3.2Gen1', bus: 'USB', style: 'MBR', size: 14.3 * G, isSystem: false, isBoot: false, partitions: [{ disk: 2, number: 1, kind: 'fat32', letter: 'D', label, offset: 0, size: 14.3 * G, free: 13.1 * G }] })

describe('finding the stick', () => {
  test('a FAT32 "1401" volume on a USB disk', () => {
    expect(findStick([ssd, hdd, stick()])).toEqual({ letter: 'D', disk: 2 })
  })
  test('no stick', () => {
    expect(findStick([ssd, hdd])).toBeNull()
    expect(findStick([ssd, stick('KINGSTON')])).toBeNull()
  })
})

describe('stick status', () => {
  test('a complete stick that matches the backup is ready', async () => {
    const s = tree(FILES), b = tree(FILES)
    const st = await stickStatus([ssd, hdd, stick()], { id: 'b1', path: b, label: 'x', createdAt: '', files: 5, bytes: 1 }, () => s)
    expect(st).toMatchObject({ state: 'ready', letter: 'D', disk: 2, model: 'USB SanDisk 3.2Gen1', match: { backupId: 'b1', files: 5, mismatched: [] } })
    expect(st.parts).toEqual({ efi: 9, recovery: 3, nullmoth: 2 })
  })
  test('a stick missing the recovery image is incomplete', async () => {
    const { ['com.apple.recovery.boot/BaseSystem.dmg']: _, ...rest } = FILES
    const st = await stickStatus([stick()], undefined, () => tree(rest))
    expect(st.state).toBe('incomplete')
    expect(st.missing).toEqual(['com.apple.recovery.boot/BaseSystem.dmg'])
  })
  test('no stick, and the USB hard drive is listed with its reason', async () => {
    const st = await stickStatus([ssd, hdd], undefined, () => '')
    expect(st.state).toBe('none')
    expect(st.others).toEqual([{ model: 'External USB 3.0', sizeBytes: 931.5 * G, why: 'It’s larger than any USB stick and may hold your files.' }])
  })
  test('another USB stick is "other", never offered as the 1401 stick', async () => {
    const st = await stickStatus([stick('KINGSTON')], undefined, () => '')
    expect(st.state).toBe('other')
    expect(st.others[0].why).toMatch(/isn’t a 1401 stick/)
  })
})

describe('backups', () => {
  test('a changed file is reported by path', async () => {
    const a = tree(FILES), b = tree({ ...FILES, 'EFI/OC/config.plist': 'cfg2' })
    expect(compare(await manifest(a), await manifest(b))).toEqual({ files: 5, mismatched: ['EFI/OC/config.plist'] })
  })
  test('a file on only one side is a mismatch', async () => {
    const a = tree(FILES), b = tree({ ...FILES, 'mac-install.sh': 'sh' })
    expect(compare(await manifest(a), await manifest(b)).mismatched).toEqual(['mac-install.sh'])
  })
  test('what macOS and OpenCore leave on a used stick is not a mismatch; an extra file inside EFI is', async () => {
    const junk = { '._x': 'a', '.Spotlight-V100/Store-V2/a/store.db': 's', '.fseventsd/fseventsd-uuid': 'u', 'EFI/OC/Kexts/._AirportItlwm.kext': 'ad', '.DS_Store': 'd', 'opencore-2026-12-16-113117.txt': 'log', 'B760M-ITX_D4_WiFi_12.02.ROM': 'rom' }
    const backup = tree(FILES)
    expect(compare(await manifest(tree({ ...FILES, ...junk })), await manifest(backup))).toEqual({ files: 5, mismatched: [] })
    expect(compare(await manifest(tree({ ...FILES, 'EFI/OC/Kexts/Extra.kext/Info.plist': 'k' })), await manifest(backup)).mismatched).toEqual(['EFI/OC/Kexts/Extra.kext/Info.plist'])
  })
  test('Windows system folders are ignored', async () => {
    const a = tree({ ...FILES, 'System Volume Information/IndexerVolumeGuid': 'x' })
    expect([...(await manifest(a)).keys()].some((k) => k.startsWith('System Volume'))).toBe(false)
  })
  test('listing reads each source folder that exists', async () => {
    const b = tree(FILES)
    const list = await listBackups([b, 'Z:\\does-not-exist'])
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ path: b, files: 5, bytes: 14 })
  })
})

describe('settings', () => {
  test('defaults, then saved values round-trip', () => {
    const f = join(mkdtempSync(join(tmpdir(), 'ocm-set-')), 'settings.json')
    expect(loadSettings(f)).toEqual(DEFAULT_SETTINGS)
    expect(DEFAULT_SETTINGS).toEqual({ verbose: false, pickerTimeout: 20, keepInstaller: true, removeInstall: true, theme: 'light', backupSources: [] })
    saveSettings(f, { ...DEFAULT_SETTINGS, theme: 'dark', backupSources: ['F:\\b'] })
    expect(loadSettings(f)).toMatchObject({ theme: 'dark', backupSources: ['F:\\b'] })
  })
  test('a broken settings file falls back to defaults', () => {
    const f = join(mkdtempSync(join(tmpdir(), 'ocm-set-')), 'settings.json')
    writeFileSync(f, '{oops')
    expect(loadSettings(f)).toEqual(DEFAULT_SETTINGS)
  })
})

describe('phase 3 fixes: two 1401 sticks', () => {
  test('the stick just written is the one reported, when its disk is named', () => {
    const second = { ...stick(), number: 5, partitions: stick().partitions.map((p) => ({ ...p, disk: 5, letter: 'K' })) }
    expect(findStick([ssd, hdd, stick(), second])).toEqual({ letter: 'D', disk: 2 })
    expect(findStick([ssd, hdd, stick(), second], 5)).toEqual({ letter: 'K', disk: 5 })
  })
})
