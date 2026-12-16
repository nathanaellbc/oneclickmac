import { readFileSync } from 'fs'
import { describe, expect, test } from 'vitest'
import { parseDisks } from '../../src/main/disks'
import { findSpace, makePlan } from '../../src/main/plan'
import type { Disk } from '../../src/shared/types'

const raw = JSON.parse(readFileSync('test/fixtures/disks.json', 'utf8').replace(/^﻿/, ''))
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
      { op: 'create', disk: 0, label: 'MACOS', sizeGB: 120, fs: 'exFAT' },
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
      { op: 'create', disk: 0, label: 'MACOS', sizeGB: 120, fs: 'exFAT' },
      { op: 'create', disk: 0, label: 'INSTALL', sizeGB: 20, fs: 'exFAT' }
    ])
  })
  test('no space anywhere: every candidate is blocked', () => {
    const tight: Disk = { ...bigC, partitions: [bigC.partitions[0], { ...bigC.partitions[1], free: 50 * G, bitlocker: false }] }
    const c = findSpace([tight])
    expect(c.length).toBeGreaterThan(0)
    expect(c.every((x) => x.blockedReason)).toBe(true)
  })
  test('an MBR internal disk is never offered', () => {
    expect(findSpace([{ ...bigC, style: 'MBR' }])).toEqual([])
  })
  test('a large unallocated gap is offered without deleting anything', () => {
    const gap: Disk = { ...bigC, partitions: [bigC.partitions[0], { ...bigC.partitions[1], size: 700 * G, bitlocker: false }] }
    const g = findSpace([gap]).find((x) => x.kind === 'gap')!
    expect(g.availableGB).toBeGreaterThanOrEqual(299)
    const p = makePlan(g, [gap], 120)
    expect(p.confirmWord).toBe('SHRINK')
    expect(p.ops.map((o) => o.op)).toEqual(['create', 'create'])
  })
})
