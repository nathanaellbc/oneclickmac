import { readFileSync } from 'fs'
import { describe, expect, test } from 'vitest'
import { parseDisks } from '../../src/main/disks'
import { findSpace, makePlan } from '../../src/main/plan'
import type { Disk } from '../../src/shared/types'

const raw = JSON.parse(readFileSync('test/fixtures/disks.json', 'utf8').replace(/^\uFEFF/, ''))
const disks = parseDisks(raw)
const G = 1024 ** 3
const reuse = () => findSpace(disks).find((x) => x.kind === 'reuse-apfs')!

describe('reading this PC (recorded 2026-12-16)', () => {
  test('system disk, its partitions and kinds', () => {
    const d0 = disks.find((d) => d.number === 0)!
    expect(d0).toMatchObject({ model: 'ADATA SX6000PNP', bus: 'NVMe', style: 'GPT', isSystem: true })
    expect(d0.partitions.map((p) => p.kind)).toEqual(['efi', 'msr', 'ntfs', 'apfs', 'apfs'])
    expect(d0.partitions[2]).toMatchObject({ letter: 'C', number: 3 })
    expect(d0.partitions[2].free).toBe(9936429056)
  })
  test('the stick and the USB drive', () => {
    expect(disks.find((d) => d.number === 2)!.partitions[0]).toMatchObject({ letter: 'D', kind: 'fat32', label: '1401' })
    expect(disks.find((d) => d.number === 1)).toMatchObject({ bus: 'USB', style: 'MBR' })
  })
})

describe('finding space', () => {
  test('offers the old macOS space next to C:', () => {
    expect(reuse()).toMatchObject({ disk: 0, availableGB: 218, partitions: [4, 5], growsPartition: 3 })
    expect(reuse().blockedReason).toBeUndefined()
  })
  test('shrinking C: is blocked with its free space in the reason', () => {
    const s = findSpace(disks).find((x) => x.kind === 'shrink' && x.disk === 0)!
    expect(s.blockedReason).toMatch(/9\.3 GB free/)
  })
  test('the USB drive and the stick never appear', () => {
    expect(findSpace(disks).some((x) => x.disk === 1 || x.disk === 2)).toBe(false)
  })
  test('a small gap is not offered', () => {
    expect(findSpace(disks).some((x) => x.kind === 'gap')).toBe(false)
  })
})

describe('the plan', () => {
  test('120 GB gives 78 GB back to C:', () => {
    const p = makePlan(reuse(), disks, 120)
    expect(p.ops.map((o) => o.op)).toEqual(['delete', 'delete', 'extend', 'create', 'create'])
    expect(p).toMatchObject({ confirmWord: 'ERASE', macGB: 120, installGB: 20, backToWindowsGB: 78, cAfterGB: 335.1, cFreeAfterGB: 87.3, bitlockerWarning: false })
    expect(p.ops[2]).toMatchObject({ op: 'extend', partition: 3, letter: 'C', byGB: 78, toGB: 335.1 })
    expect(p.ops.slice(3)).toEqual([
      { op: 'create', disk: 0, label: 'MACOS', sizeGB: 120, fs: 'exFAT', at: { after: 3 } },
      { op: 'create', disk: 0, label: 'INSTALL', sizeGB: 20, fs: 'exFAT' }
    ])
  })
  test('at the maximum there is nothing to give back', () => {
    const p = makePlan(reuse(), disks, 198)
    expect(p.ops.some((o) => o.op === 'extend')).toBe(false)
    expect(p.backToWindowsGB).toBe(0)
  })
  test('macOS size is clamped to 60..available-20', () => {
    expect(makePlan(reuse(), disks, 10).macGB).toBe(60)
    expect(makePlan(reuse(), disks, 500).macGB).toBe(198)
  })
  test('a blocked candidate refuses to plan', () => {
    const s = findSpace(disks).find((x) => x.kind === 'shrink')!
    expect(() => makePlan(s, disks, 120)).toThrow(/9\.3 GB free/)
  })
})

describe('other PCs', () => {
  const bigC: Disk = { number: 0, model: 'Samsung 990', bus: 'NVMe', style: 'GPT', size: 1000 * G, isSystem: true, isBoot: true, partitions: [
    { disk: 0, number: 1, kind: 'efi', offset: 1 * 1024 ** 2, size: 0.1 * G },
    { disk: 0, number: 2, kind: 'ntfs', letter: 'C', offset: 0.2 * G, size: 999 * G, free: 400 * G, bitlocker: true }
  ] }
  test('shrink-only uses SHRINK and flags BitLocker', () => {
    const s = findSpace([bigC]).find((x) => x.kind === 'shrink')!
    expect(s.blockedReason).toBeUndefined()
    expect(s.availableGB).toBe(375)
    const p = makePlan(s, [bigC], 120)
    expect(p.confirmWord).toBe('SHRINK')
    expect(p.bitlockerWarning).toBe(true)
    expect(p.ops).toEqual([
      { op: 'shrink', disk: 0, partition: 2, letter: 'C', byGB: 140, toGB: 859 },
      { op: 'create', disk: 0, label: 'MACOS', sizeGB: 120, fs: 'exFAT', at: { after: 2 } },
      { op: 'create', disk: 0, label: 'INSTALL', sizeGB: 20, fs: 'exFAT' }
    ])
  })
  test('no space anywhere: every candidate is blocked', () => {
    const tight: Disk = { ...bigC, partitions: [bigC.partitions[0], { ...bigC.partitions[1], free: 50 * G, bitlocker: false }] }
    const c = findSpace([tight])
    expect(c.length).toBeGreaterThan(0)
    expect(c.every((x) => x.blockedReason)).toBe(true)
  })
  test('an MBR internal disk is never offered as usable', () => {
    expect(findSpace([{ ...bigC, style: 'MBR' }]).every((c) => c.blockedReason)).toBe(true)
  })
  test('a large unallocated gap is offered without deleting anything', () => {
    const gap: Disk = { ...bigC, partitions: [bigC.partitions[0], { ...bigC.partitions[1], size: 700 * G, bitlocker: false }] }
    const g = findSpace([gap]).find((x) => x.kind === 'gap')!
    expect(g.availableGB).toBeGreaterThanOrEqual(299)
    const p = makePlan(g, [gap], 120)
    expect(p.confirmWord).toBe('SHRINK')
    expect(p.ops.map((o) => o.op)).toEqual(['create', 'create'])
    // MACOS starts where the gap starts, on a 1 MiB boundary
    expect(p.ops[0]).toMatchObject({ at: { offset: Math.ceil((0.2 * G + 700 * G) / 1024 ** 2) * 1024 ** 2 } })
  })
})

describe('review fixes: every internal disk shows up, and plans fit', () => {
  const G2 = 1024 ** 3
  const base: Disk = { number: 0, model: 'Samsung 990', bus: 'NVMe', style: 'GPT', size: 1000 * G2, isSystem: true, isBoot: true, partitions: [] }
  test('an MBR internal disk is listed with why it can’t be used', () => {
    const c = findSpace([{ ...base, style: 'MBR' }])
    expect(c).toHaveLength(1)
    expect(c[0]).toMatchObject({ kind: 'none', disk: 0 })
    expect(c[0].blockedReason).toMatch(/MBR/)
  })
  test('a USB disk still never appears', () => {
    expect(findSpace([{ ...base, bus: 'USB', style: 'MBR' }])).toEqual([])
  })
  test('a gap of 10..79 GB is listed as blocked with its size', () => {
    const d: Disk = { ...base, size: 300 * G2, partitions: [
      { disk: 0, number: 1, kind: 'efi', offset: 1024 ** 2, size: 0.1 * G2 },
      { disk: 0, number: 2, kind: 'ntfs', letter: 'C', offset: 0.2 * G2, size: 250 * G2, free: 30 * G2 }
    ] }
    const g = findSpace([d]).find((x) => x.kind === 'gap')!
    expect(g.blockedReason).toMatch(/Only 49 GB/)
  })
  test('an internal disk with nothing usable gets one blocked entry', () => {
    const d: Disk = { ...base, number: 1, isSystem: false, partitions: [{ disk: 1, number: 1, kind: 'other', offset: 1024 ** 2, size: 999 * G2 }] }
    const c = findSpace([d])
    expect(c).toHaveLength(1)
    expect(c[0]).toMatchObject({ kind: 'none', disk: 1 })
    expect(c[0].blockedReason).toBeTruthy()
  })
  test('APFS split by an NTFS partition: each block on its own, sized to what really fits', () => {
    const d: Disk = { ...base, size: 400 * G2, partitions: [
      { disk: 0, number: 1, kind: 'apfs', offset: 1024 ** 2, size: 100 * G2 },
      { disk: 0, number: 2, kind: 'ntfs', letter: 'C', offset: 100 * G2 + 1024 ** 2, size: 200 * G2, free: 10 * G2 },
      { disk: 0, number: 3, kind: 'apfs', offset: 300 * G2 + 1024 ** 2, size: 99 * G2 - 2 * 1024 ** 2 }
    ] }
    const r = findSpace([d]).filter((x) => x.kind === 'reuse-apfs')
    expect(r.map((x) => x.partitions)).toEqual([[1], [3]])
    expect(r.every((x) => x.availableGB < 101)).toBe(true)
    expect(r[1].growsPartition).toBe(2)
    expect(r[0].growsPartition).toBeUndefined()
  })
  test('BitLocker that couldn’t be read is flagged as unknown in the plan', () => {
    const d: Disk = { ...base, partitions: [
      { disk: 0, number: 1, kind: 'efi', offset: 1024 ** 2, size: 0.1 * G2 },
      { disk: 0, number: 2, kind: 'ntfs', letter: 'C', offset: 0.2 * G2, size: 999 * G2, free: 400 * G2, bitlocker: undefined }
    ] }
    const p = makePlan(findSpace([d]).find((x) => x.kind === 'shrink')!, [d], 120)
    expect(p.bitlockerUnknown).toBe(true)
  })
})
