import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { describe, expect, test } from 'vitest'
import { import1401, status1401, tarExtract, type Known1401 } from '../../src/main/import1401'
import { makeZip } from '../fixtures/zip1401'

const vendorDir = (): string => mkdtempSync(join(tmpdir(), 'ocm-vendor-'))
const run = (zip: string, vendor: string, known: Known1401[], over: Partial<Parameters<typeof import1401>[0]> = {}) =>
  import1401({ zip, vendor, known, extract: tarExtract, freeBytes: () => 100 * 1024 ** 3, say: () => {}, signal: new AbortController().signal, ...over })
const leftovers = (vendor: string): string[] => readdirSync(vendor).filter((f) => f !== '1401')

describe('adding 1401 from its zip', () => {
  test('a known zip becomes vendor/1401, checked file by file, with nothing left over', async () => {
    const { zip, known } = makeZip(), vendor = vendorDir()
    const r = await run(zip, vendor, [known])
    expect(r).toEqual({ installed: true, version: '3.4.1', supported: '3.4.1' })
    expect(readFileSync(join(vendor, '1401', 'engine', 'python', 'python.exe'), 'utf8')).toBe('MZ fake python')
    expect(existsSync(join(vendor, '1401', 'NOTICE.md'))).toBe(true)
    expect(leftovers(vendor)).toEqual([])
  })
  test('a zip oneclickmac doesn’t know is refused before anything is unpacked', async () => {
    const { zip } = makeZip(), other = makeZip({ files: { 'LICENSE.txt': 'different' } }), vendor = vendorDir()
    await expect(run(zip, vendor, [other.known])).rejects.toMatchObject({ reason: expect.stringMatching(/isn’t a 1401 for Windows zip oneclickmac knows.*1401-Windows-3\.4\.1\.zip/s) })
    expect(readdirSync(vendor)).toEqual([])
  })
  test('the same size but other bytes is refused too (the SHA-256 decides)', async () => {
    const { zip, known } = makeZip(), vendor = vendorDir()
    await expect(run(zip, vendor, [{ ...known, sha256: '0'.repeat(64) }])).rejects.toMatchObject({ reason: expect.stringMatching(/SHA-256/) })
    expect(readdirSync(vendor)).toEqual([])
  })
  test('a file that doesn’t match BUILD-MANIFEST.json stops it, and the 1401 already there stays', async () => {
    const vendor = vendorDir()
    const first = makeZip()
    await run(first.zip, vendor, [first.known])
    const bad = makeZip({ manifest: (m) => ({ ...m, 'engine/python/python.exe': '1'.repeat(64) }) })
    await expect(run(bad.zip, vendor, [bad.known])).rejects.toMatchObject({ reason: expect.stringMatching(/engine\/python\/python\.exe/) })
    expect(readFileSync(join(vendor, '1401', 'engine', 'python', 'python.exe'), 'utf8')).toBe('MZ fake python')
    expect(leftovers(vendor)).toEqual([])
  })
  test('a file the manifest doesn’t list is refused', async () => {
    const z = makeZip({ manifest: (m) => { const c = { ...m }; delete c['NullMoth/1401-Mac-3.4.1.zip']; return c } }), vendor = vendorDir()
    await expect(run(z.zip, vendor, [z.known])).rejects.toMatchObject({ reason: expect.stringMatching(/not in 1401’s BUILD-MANIFEST/) })
  })
  test('a manifest path that leaves the folder is refused', async () => {
    const z = makeZip({ manifest: (m) => ({ ...m, '../evil.txt': '2'.repeat(64) }) }), vendor = vendorDir()
    await expect(run(z.zip, vendor, [z.known])).rejects.toMatchObject({ reason: expect.stringMatching(/\.\.\/evil\.txt/) })
  })
  test('no manifest, or another version in it, is refused', async () => {
    const a = makeZip({ skipManifest: true }), b = makeZip({ version: '3.3.0' }), vendor = vendorDir()
    await expect(run(a.zip, vendor, [a.known])).rejects.toMatchObject({ reason: expect.stringMatching(/BUILD-MANIFEST\.json/) })
    await expect(run(b.zip, vendor, [b.known])).rejects.toMatchObject({ reason: expect.stringMatching(/3\.3\.0/) })
  })
  test('a new 1401 replaces the old one whole', async () => {
    const vendor = vendorDir()
    const a = makeZip({ files: { 'engine/app/old-only.py': 'x' } })
    await run(a.zip, vendor, [a.known])
    const b = makeZip()
    await run(b.zip, vendor, [b.known])
    expect(existsSync(join(vendor, '1401', 'engine', 'app', 'old-only.py'))).toBe(false)
    expect(leftovers(vendor)).toEqual([])
  })
  test('too little free space stops it first', async () => {
    const { zip, known } = makeZip(), vendor = vendorDir()
    await expect(run(zip, vendor, [known], { freeBytes: () => 10 })).rejects.toMatchObject({ reason: expect.stringMatching(/free/) })
    expect(readdirSync(vendor)).toEqual([])
  })
  test('Stop leaves nothing behind', async () => {
    const { zip, known } = makeZip(), vendor = vendorDir()
    const ctl = new AbortController(); ctl.abort()
    await expect(run(zip, vendor, [known], { signal: ctl.signal })).rejects.toMatchObject({ reason: expect.stringMatching(/^Stopped/) })
    expect(readdirSync(vendor)).toEqual([])
  })
  test('the zip is copied before it is checked, so swapping the file afterwards changes nothing', async () => {
    const { zip, known } = makeZip(), vendor = vendorDir()
    const size = statSync(zip).size
    await run(zip, vendor, [known], { extract: async (z, dest, s) => { writeFileSync(zip, Buffer.alloc(size)); await tarExtract(z, dest, s) } })
    expect(readFileSync(join(vendor, '1401', 'LICENSE.txt'), 'utf8')).toBe('PolyForm')
  })
})

describe('is 1401 there', () => {
  test('missing, then the version from its manifest', async () => {
    const vendor = vendorDir()
    expect(status1401(vendor, [{ version: '3.4.1', sha256: '', size: 0 }])).toEqual({ installed: false, version: null, supported: '3.4.1' })
    const z = makeZip()
    await run(z.zip, vendor, [z.known])
    expect(status1401(vendor, [z.known])).toEqual({ installed: true, version: '3.4.1', supported: '3.4.1' })
  })
  test('a 1401 without a manifest (an older developer copy) still counts as there', () => {
    const vendor = vendorDir()
    mkdirSync(join(vendor, '1401', 'engine', 'python'), { recursive: true }); writeFileSync(join(vendor, '1401', 'engine', 'python', 'python.exe'), '')
    expect(status1401(vendor)).toMatchObject({ installed: true, version: null })
  })
})
