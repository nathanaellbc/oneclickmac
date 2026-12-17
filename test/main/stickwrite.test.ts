import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'fs'
import { tmpdir } from 'os'
import { createHash } from 'crypto'
import { join } from 'path'
import { describe, expect, test } from 'vitest'
import * as plist from 'plist'
import { formatStickScript, usbWriteArgs, refind, stickPartBytes, type UsbDisk } from '../../src/main/stickwrite'
import { applyEfiSettings } from '../../src/main/efisettings'
import { makeBackup } from '../../src/main/backups'

const G = 1024 ** 3, M = 1024 ** 2
const stick: UsbDisk = { Number: 2, FriendlyName: 'USB SanDisk 3.2Gen1', SerialNumber: '4C530001', UniqueId: 'USBSTOR\\DISK&VEN_SANDISK', BusType: 'USB', Size: 15401484288, IsBoot: false, IsSystem: false, IsOffline: false, IsReadOnly: false }

describe('erasing a stick for a restored backup', () => {
  const s = formatStickScript(stick)
  test('checks it is still the same stick, in the same run, before Clear-Disk', () => {
    const clear = s.indexOf('Clear-Disk -Number 2')
    expect(clear).toBeGreaterThan(0)
    for (const needle of ["$sn = '4C530001'", `$d.Size -ne ${stick.Size}`, "$d.FriendlyName -ne 'USB SanDisk 3.2Gen1'", "$d.BusType -ne 'USB'", '$d.IsBoot', '$d.IsSystem']) {
      expect(s.indexOf(needle), needle).toBeGreaterThanOrEqual(0)
      expect(s.indexOf(needle), needle).toBeLessThan(clear)
    }
  })
  test('GPT, one FAT32 partition named 1401 of at most 16 GB, and its letter', () => {
    expect(s).toContain('Initialize-Disk -Number 2 -PartitionStyle GPT')
    expect(s).toContain(`New-Partition -DiskNumber 2 -Size ${Math.min(stick.Size - 64 * M, 16 * G)} -AssignDriveLetter`)
    expect(s).toContain("-FileSystem FAT32 -NewFileSystemLabel '1401'")
    expect(s).toMatch(/Write-Output \('LETTER=' \+/)
  })
  test('refuses anything that is not a USB stick', () => {
    expect(() => formatStickScript({ ...stick, BusType: 'NVMe' })).toThrow(/not a USB disk/)
    expect(() => formatStickScript({ ...stick, IsBoot: true })).toThrow(/started from/)
    expect(() => formatStickScript({ ...stick, IsSystem: true })).toThrow(/system partition/)
    expect(() => formatStickScript({ ...stick, Size: 1 * G })).toThrow(/too small/)
    expect(() => formatStickScript({ ...stick, Size: 900 * G })).toThrow(/larger than any USB stick/)
  })
})

describe('finding the stick again', () => {
  test('by its id, else by size and model when that names exactly one', () => {
    expect(refind([stick], { uid: stick.UniqueId, size: stick.Size, model: stick.FriendlyName })?.Number).toBe(2)
    const moved = { ...stick, Number: 3, UniqueId: 'other' }
    expect(refind([moved], { uid: 'gone', size: stick.Size, model: stick.FriendlyName })).toBeNull()
    expect(refind([moved], { uid: '', size: stick.Size, model: stick.FriendlyName })?.Number).toBe(3)
    expect(refind([moved, { ...moved, Number: 4 }], { uid: '', size: stick.Size, model: stick.FriendlyName })).toBeNull()
  })
})

describe('1401’s writer, called the way its window calls it', () => {
  test('exact arguments', () => {
    expect(usbWriteArgs({ disk: stick, buildDir: 'B', darwin: 24, driver: 'D.tar.gz', extra: 'M.zip', report: 'R.json' })).toEqual([
      '-m', 'p1401.usbwriter', 'write', '2', 'B', '24', '--driver', 'D.tar.gz', '--extra', 'M.zip', '--profile', 'R.json',
      '--stick-id', stick.UniqueId, '--stick-size', String(stick.Size), '--stick-name', stick.FriendlyName
    ])
  })
})

describe('settings that live in config.plist', () => {
  const NV = '7C436110-AB2A-4BBB-A880-FE41995C9F82'
  const copy = (): string => {
    const dir = mkdtempSync(join(tmpdir(), 'ocm-cfg-'))
    const p = join(dir, 'config.plist')
    writeFileSync(p, readFileSync('test/fixtures/config.plist'))
    return p
  }
  const read = (p: string) => plist.parse(readFileSync(p, 'utf8')) as any // eslint-disable-line @typescript-eslint/no-explicit-any
  test('verbose on adds -v and keeps every other boot argument; off takes only -v away', () => {
    const p = copy()
    const before = String(read(p).NVRAM.Add[NV]['boot-args'])
    expect(applyEfiSettings(p, { verbose: true, pickerTimeout: read(p).Misc.Boot.Timeout })).toBe(true)
    const on = String(read(p).NVRAM.Add[NV]['boot-args'])
    expect(on.split(' ')).toContain('-v')
    expect(on.split(' ').filter((x) => x !== '-v').join(' ')).toBe(before.split(' ').filter((x) => x !== '-v').join(' '))
    applyEfiSettings(p, { verbose: false, pickerTimeout: read(p).Misc.Boot.Timeout })
    expect(String(read(p).NVRAM.Add[NV]['boot-args']).split(' ')).not.toContain('-v')
  })
  test('everything else in the file survives unchanged', () => {
    const p = copy()
    const before = read(p)
    applyEfiSettings(p, { verbose: true, pickerTimeout: 9 })
    const after = read(p)
    after.NVRAM.Add[NV]['boot-args'] = before.NVRAM.Add[NV]['boot-args']
    after.Misc.Boot.Timeout = before.Misc.Boot.Timeout
    expect(after).toEqual(before)
  })
  test('the menu wait goes into Misc.Boot.Timeout', () => {
    const p = copy()
    applyEfiSettings(p, { verbose: false, pickerTimeout: 7 })
    expect(read(p).Misc.Boot.Timeout).toBe(7)
  })
  test('nothing to change: the file is not touched', () => {
    const p = copy()
    const c = read(p)
    const verbose = String(c.NVRAM.Add[NV]['boot-args']).split(' ').includes('-v')
    const raw = readFileSync(p)
    expect(applyEfiSettings(p, { verbose, pickerTimeout: c.Misc.Boot.Timeout })).toBe(false)
    expect(readFileSync(p).equals(raw)).toBe(true)
  })
})

describe('backing up a stick', () => {
  test('copies every file and writes a SHA-256 list beside them', async () => {
    const src = mkdtempSync(join(tmpdir(), 'ocm-src-'))
    mkdirSync(join(src, 'EFI', 'OC'), { recursive: true })
    writeFileSync(join(src, 'EFI', 'OC', 'config.plist'), 'cfg')
    writeFileSync(join(src, 'mac-install.sh'), 'sh')
    const dest = join(mkdtempSync(join(tmpdir(), 'ocm-bk-')), '2026-12-17-stick')
    await makeBackup(src, dest)
    expect(readFileSync(join(dest, 'EFI', 'OC', 'config.plist'), 'utf8')).toBe('cfg')
    const sha = (t: string): string => createHash('sha256').update(t).digest('hex')
    expect(readFileSync(join(dest, 'manifest.sha256'), 'utf8').trim().split(/\r?\n/)).toEqual([`${sha('cfg')}  EFI/OC/config.plist`, `${sha('sh')}  mac-install.sh`])
  })
})

describe('the Recovery script', () => {
  const sh = readFileSync('resources/scripts/mac-install.sh', 'utf8')
  test('has Unix line ends (a CR breaks sh in Recovery) and asks before erasing', () => {
    expect(sh).not.toContain('\r')
    expect(sh.startsWith('#!/bin/sh\n')).toBe(true)
    expect(sh.indexOf('[ "$ans" = "YES" ]')).toBeLessThan(sh.indexOf('diskutil eraseVolume'))
    expect(sh.indexOf('pkgutil --check-signature')).toBeLessThan(sh.indexOf('installer -pkg'))
  })
  test('only ever erases the partition named MACOS', () => {
    expect(sh.match(/diskutil erase\w*/g)).toEqual(['diskutil eraseVolume'])
    expect(sh).toContain('MAC=$(part_id MACOS)')
  })
})

describe('review fixes: the right stick, and room on it', () => {
  test('a known id must match exactly, in refind and in the erase script', () => {
    const other = { ...stick, Number: 3, UniqueId: 'USBSTOR\\OTHER', SerialNumber: '' }
    expect(refind([other], { uid: stick.UniqueId, size: stick.Size, model: stick.FriendlyName })).toBeNull()
    expect(refind([other], { uid: '', size: stick.Size, model: stick.FriendlyName })?.Number).toBe(3)
    const s = formatStickScript(stick)
    expect(s.indexOf('"$($d.UniqueId)".Trim() -ne \'USBSTOR\\DISK&VEN_SANDISK\'')).toBeGreaterThan(0)
    expect(s.indexOf('.Trim() -ne')).toBeLessThan(s.indexOf('Clear-Disk'))
  })
  test('the partition size a backup must fit in', () => {
    expect(stickPartBytes(stick.Size)).toBe(stick.Size - 64 * M)
    expect(stickPartBytes(64 * G)).toBe(16 * G)
  })
})

describe('the Recovery script picks partitions by exact name, on the INSTALL disk', () => {
  const sh = readFileSync('resources/scripts/mac-install.sh', 'utf8')
  test('names come from diskutil info, not a grep of diskutil list', () => {
    expect(sh).not.toMatch(/diskutil list \| grep/)
    expect(sh).toContain('Volume Name')
  })
  test('MACOS must be exactly one exFAT volume on INSTALL’s disk; Macintosh HD must sit there too', () => {
    expect(sh).toContain('File System Personality')
    expect(sh).toContain('Part of Whole')
    expect(sh).toContain('APFS Physical Store')
    expect(sh).toMatch(/more than one/)
  })
})
