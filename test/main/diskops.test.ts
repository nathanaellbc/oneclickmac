import { readFileSync } from 'fs'
import { describe, expect, test } from 'vitest'
import { parseDisks } from '../../src/main/disks'
import { findSpace, makePlan } from '../../src/main/plan'
import { diskScript, removeInstallScript, APFS_GUID, BASIC_GUID } from '../../src/main/diskops'
import type { Disk, DiskPlan } from '../../src/shared/types'

const disks = parseDisks(JSON.parse(readFileSync('test/fixtures/disks.json', 'utf8').replace(/^\uFEFF/, '')))
const G = 1024 ** 3, M = 1024 ** 2
const d0 = disks.find((d) => d.number === 0)!
const reusePlan = (gb = 120): DiskPlan => makePlan(findSpace(disks).find((x) => x.kind === 'reuse-apfs')!, disks, gb)
const at = (s: string, needle: string): number => { const i = s.indexOf(needle); expect(i, needle).toBeGreaterThanOrEqual(0); return i }

describe('the old macOS space on this PC, 120 GB', () => {
  const s = diskScript(reusePlan(), disks)
  const p = (n: number) => d0.partitions.find((x) => x.number === n)!

  test('the disk itself must still be the same internal GPT disk', () => {
    expect(s).toContain(`$d = Get-Disk -Number 0`)
    expect(s).toMatch(/PartitionStyle -ne 'GPT'/)
    expect(s).toContain(`$d.Size -ne ${d0.size}`)
    expect(s).toMatch(/BusType -in @\('USB'/)
  })

  test('every partition it touches is checked, by type and exact size, before anything changes', () => {
    const first = at(s, 'Remove-Partition')
    expect(at(s, `Assert-Part 4 '${APFS_GUID}' ${p(4).size}`)).toBeLessThan(first)
    expect(at(s, `Assert-Part 5 '${APFS_GUID}' ${p(5).size}`)).toBeLessThan(first)
    expect(at(s, `Assert-Part 3 '${BASIC_GUID}' ${p(3).size}`)).toBeLessThan(first)
  })

  test('deletes the two APFS partitions, then grows C: by exactly 78 GB, then creates MACOS and INSTALL after C:', () => {
    const del4 = at(s, 'Remove-Partition -DiskNumber 0 -PartitionNumber 4 -Confirm:$false')
    const del5 = at(s, 'Remove-Partition -DiskNumber 0 -PartitionNumber 5 -Confirm:$false')
    const grow = at(s, `Resize-Partition -DiskNumber 0 -PartitionNumber 3 -Size ${p(3).size + 78 * G}`)
    const mac = at(s, `-Size ${120 * G} -GptType '${BASIC_GUID}'`)
    const inst = at(s, `-Size ${20 * G - 16 * M} -GptType '${BASIC_GUID}' -AssignDriveLetter`)
    expect(del4).toBeLessThan(del5); expect(del5).toBeLessThan(grow); expect(grow).toBeLessThan(mac); expect(mac).toBeLessThan(inst)
    expect(s).toMatch(/Get-PartitionSupportedSize -DiskNumber 0 -PartitionNumber 3[\s\S]*SizeMax -lt/)
    expect(s).toMatch(/\$at = Get-Partition -DiskNumber 0 -PartitionNumber 3/)
    expect(s).toContain("-NewFileSystemLabel 'MACOS'")
    expect(s).toContain("-NewFileSystemLabel 'INSTALL'")
    expect(s).toMatch(/Write-Output \('INSTALL=' \+/)
  })

  test('MACOS gets no drive letter, so Windows leaves it alone', () => {
    const line = s.split('\n').find((l) => l.includes(`-Size ${120 * G}`))!
    expect(line).not.toContain('AssignDriveLetter')
  })

  test('each step says what it does, for the window', () => {
    expect(s).toMatch(/Write-Output 'STEP Deleting partition 4 \(APFS, [\d.]+ GB\)'/)
    expect(s).toContain("Write-Output 'STEP Growing C: by 78 GB'")
    expect(s).toContain("Write-Output 'STEP Creating MACOS (120 GB)'")
  })

  test('at the maximum C: is not resized at all', () => {
    expect(diskScript(reusePlan(198), disks)).not.toContain('Resize-Partition')
  })
})

describe('shrinking C: on a bigger PC', () => {
  const bigC: Disk = { number: 0, model: 'Samsung 990', bus: 'NVMe', style: 'GPT', size: 1000 * G, isSystem: true, isBoot: true, partitions: [
    { disk: 0, number: 1, kind: 'efi', offset: M, size: 0.1 * G },
    { disk: 0, number: 2, kind: 'ntfs', letter: 'C', offset: 0.2 * G, size: 999 * G, free: 400 * G, bitlocker: false }
  ] }
  const plan = makePlan(findSpace([bigC]).find((x) => x.kind === 'shrink')!, [bigC], 120)
  const s = diskScript(plan, [bigC])
  test('asks Windows how far C: can shrink before shrinking, and stops with a reason if not far enough', () => {
    const target = 999 * G - 140 * G
    expect(at(s, 'Get-PartitionSupportedSize -DiskNumber 0 -PartitionNumber 2')).toBeLessThan(at(s, `Resize-Partition -DiskNumber 0 -PartitionNumber 2 -Size ${target}`))
    expect(s).toMatch(/SizeMin -gt \d+\) \{ throw .*can shrink C: only to/)
    expect(s).not.toContain('Remove-Partition')
  })
})

describe('refusals, whatever the plan says', () => {
  test('never on a USB disk', () => {
    const usb = disks.find((d) => d.bus === 'USB')!
    const plan: DiskPlan = { ops: [{ op: 'create', disk: usb.number, label: 'MACOS', sizeGB: 60, fs: 'exFAT', at: { offset: M } }], confirmWord: 'SHRINK', macGB: 60, installGB: 20, backToWindowsGB: 0, bitlockerWarning: false }
    expect(() => diskScript(plan, disks)).toThrow(/can’t hold macOS/)
  })
  test('never deletes anything but APFS', () => {
    const plan: DiskPlan = { ops: [{ op: 'delete', disk: 0, partition: 3, label: 'C', sizeGB: 257 }], confirmWord: 'ERASE', macGB: 60, installGB: 20, backToWindowsGB: 0, bitlockerWarning: false }
    expect(() => diskScript(plan, disks)).toThrow(/only old macOS \(APFS\) partitions/)
  })
})

describe('phase 3 fixes: the disk is checked by its id too', () => {
  test('a known disk id must still match, in the first check before anything changes', () => {
    const raw = JSON.parse(readFileSync('test/fixtures/disks.json', 'utf8').replace(/^\uFEFF/, ''))
    raw.disks = raw.disks.map((d: { Number: number }) => ({ ...d, UniqueId: d.Number === 0 ? 'NVME-ADATA-123' : '' }))
    const ds = parseDisks(raw)
    expect(ds.find((d) => d.number === 0)!.uid).toBe('NVME-ADATA-123')
    const s = diskScript(makePlan(findSpace(ds).find((x) => x.kind === 'reuse-apfs')!, ds, 120), ds)
    expect(at(s, '"$($d.UniqueId)".Trim() -ne \'NVME-ADATA-123\'')).toBeLessThan(at(s, 'function Assert-Part'))
    expect(diskScript(reusePlan(), disks)).not.toContain('$d.UniqueId')
  })
  test('INSTALL is removed only when it is the 20 GB one (oneclickmac’s or the Hackintosh-Kit’s)', () => {
    const inst = (size: number) => ({ disk: 0, number: 6, kind: 'exfat' as const, label: 'INSTALL', offset: 0, size })
    expect(() => removeInstallScript(d0, inst(50 * G))).toThrow(/isn’t the 20 GB INSTALL/)
    expect(removeInstallScript(d0, inst(20 * G))).toContain('Remove-Partition')
    expect(removeInstallScript(d0, inst(20 * G - 16 * M))).toContain('Remove-Partition')
  })
})
