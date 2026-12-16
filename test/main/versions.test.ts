import { readFileSync } from 'fs'
import { describe, expect, test } from 'vitest'
import { listVersions } from '../../src/main/versions'
import { describeEfi, hardwareRows } from '../../src/main/efiinfo'
import { planResult, type PlanResult } from '../../src/main/engine'
import type { Catalog, CatalogEntry } from '../../src/shared/types'

const plan = (d: number) => planResult(JSON.parse(readFileSync(`test/fixtures/plan-${d}.json`, 'utf8')), 0, '')
const e = (name: string, version: string, build: string, darwin: number): CatalogEntry => ({ name, version, build, darwin, productId: build, sizeBytes: 1, url: 'u', sha1: 's', integrityUrl: 'i' })
const catalog: Catalog = { fetchedAt: '2026-12-16T20:00:00Z', fromCache: false, versions: [
  e('macOS 27 Golden Gate', '27.3', '26C62', 26), e('macOS Tahoe', '26.7.4', '25G429', 25), e('macOS Sequoia', '15.8.4', '24H326', 24), e('macOS Sonoma', '14.8.9', '23J631', 23)
] }

describe('versions', () => {
  const vs = listVersions(catalog, { 24: plan(24), 25: plan(25), 26: plan(26) })
  test('allowed ones first, oldest first; then blocked ones, newest first', () => {
    expect(vs.map((v) => [v.version, v.allowed, v.recommended])).toEqual([
      ['15.8.4', true, true], ['26.7.4', true, false], ['27.3', false, false], ['14.8.9', false, false]
    ])
  })
  test('a blocked version carries the engine’s own reason', () => {
    expect(vs[2].reason).toMatch(/^This PC is capped at macOS Tahoe 26/)
  })
  test('a version 1401 was not asked about says so', () => {
    expect(vs[3].reason).toBe('1401 was not asked about macOS 14 on this PC.')
  })
  test('without macOS 15, the newest allowed is recommended', () => {
    const only25 = listVersions(catalog, { 25: plan(25), 26: plan(26) })
    expect(only25.find((v) => v.recommended)?.version).toBe('26.7.4')
  })
})

describe('the working EFI', () => {
  const efi = describeEfi('test/fixtures/config.plist')
  test('identity, kexts and devices', () => {
    expect(efi.smbios).toBe('MacPro7,1')
    expect(efi.kexts.filter((k) => !k.enabled).map((k) => k.name)).toEqual(['IntelBTPatcher.kext', 'AirportItlwm.kext'])
    expect(efi.layoutId).toBe(12)
    expect(efi.disabledDevices).toEqual(['PciRoot(0x0)/Pci(0x2,0x0)'])
    expect(efi.cpuSpoof).toBe('Comet Lake')
    expect(efi.bootArgs).toMatch(/nvfb=1/)
  })
})

describe('hardware cards', () => {
  const p = plan(24) as PlanResult
  test('with the working EFI', () => {
    const { cards, rows } = hardwareRows(p, describeEfi('test/fixtures/config.plist'))
    expect(cards.map((c) => c.part)).toEqual(['Processor', 'Graphics', 'Wi-Fi & Bluetooth', 'Audio'])
    expect(cards[0]).toMatchObject({ name: 'Intel Core i5-13600K', status: 'works' })
    expect(cards[1]).toMatchObject({ name: 'NVIDIA GeForce RTX 3060 Ti', status: 'extra' })
    expect(cards[2]).toMatchObject({ name: 'Intel Wi-Fi 6E AX211' })
    expect(cards[2].detail).toMatch(/ForbiddenItlwm/)
    expect(cards[3]).toMatchObject({ name: 'Realtek ALC897' })
    expect(cards[3].detail).toMatch(/AppleALC, layout 12, with SimpleHDA/)
    expect(rows.map((r) => r.part)).toEqual(['Board', 'Processor ID', 'Built-in graphics', 'HDMI audio', 'Ethernet', 'USB', 'Storage'])
    expect(rows[0]).toMatchObject({ name: 'ASROCK B760M-ITX/D4 WIFI' })
    expect(rows[0].detail).toMatch(/MacPro7,1/)
    expect(rows[3]).toMatchObject({ status: 'off' })
    expect(rows[5].detail).toMatch(/UTBMap/)
    expect(rows[6].name).toBe('ADATA SX6000PNP, 477 GB NVMe')
  })
  test('without a backup, a fresh build says what 1401 would use', () => {
    const { cards, rows } = hardwareRows(p)
    expect(cards[2].detail).toMatch(/itlwm/)
    expect(cards[2].detail).toMatch(/HeliPort/)
    expect(cards[3].detail).not.toMatch(/SimpleHDA/)
    expect(rows.find((r) => r.part === 'USB')!.detail).toMatch(/UTBDefault/)
  })
})
