import { mkdtempSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { gzipSync } from 'zlib'
import * as plist from 'plist'
import { describe, expect, test } from 'vitest'
import { loadCatalog, parseCatalog, parseDist, CATALOG_URL } from '../../src/main/catalog'

const subset = JSON.parse(readFileSync('test/fixtures/catalog-subset.json', 'utf8'))
const dist = (id: string): string => readFileSync(`test/fixtures/dist/${id}.English.dist`, 'utf8')
const gz = gzipSync(plist.build({ Products: Object.fromEntries(Object.entries(subset).map(([k, v]: [string, any]) => [k, { ...v, PostDate: new Date(v.PostDate) }])) } as any))
const okFetch = async (url: string): Promise<Buffer> => {
  if (url === CATALOG_URL) return gz
  const id = /\/(\d{3}-\d{5})\.English\.dist$/.exec(url)?.[1]
  if (id) return Buffer.from(dist(id))
  throw new Error(`unexpected ${url}`)
}
const offline = async (): Promise<Buffer> => { throw new Error('getaddrinfo ENOTFOUND swscan.apple.com') }
const tmp = () => join(mkdtempSync(join(tmpdir(), 'ocm-cat-')), 'catalog.json')

describe('parsing', () => {
  test('reads the InstallAssistant package of a product', () => {
    const v = parseCatalog(subset).find((x) => x.productId === '142-54123')!
    expect(v).toMatchObject({ sizeBytes: 15667278673, sha1: '7d502ecd6d44cc6434f6d47ff235070554c1c612' })
    expect(v.url).toMatch(/InstallAssistant\.pkg$/)
    expect(v.integrityUrl).toMatch(/InstallAssistant\.pkg\.integrityDataV1$/)
    expect(parseCatalog(subset)).toHaveLength(26)
  })
  test('reads name, version and build from the English .dist (CRLF-safe)', () => {
    expect(parseDist(dist('142-54123'))).toEqual({ name: 'macOS Sequoia', version: '15.8.3', build: '24H241' })
    expect(parseDist(dist('142-52990').replace(/\n/g, '\r\n'))).toEqual({ name: 'macOS 27 Golden Gate', version: '27.2.1', build: '26B131' })
  })
})

describe('loading', () => {
  test('a catalog the HTTP layer already unzipped (Content-Encoding: gzip) still reads', async () => {
    const { gunzipSync } = await import('zlib')
    const plain = async (url: string): Promise<Buffer> => (url === CATALOG_URL ? gunzipSync(gz) : okFetch(url))
    const c = await loadCatalog({ fetch: plain, cacheFile: tmp() })
    expect(c.versions[0].version).toBe('27.3')
  })
  test('keeps the newest installer of each macOS, newest first', async () => {
    const c = await loadCatalog({ fetch: okFetch, cacheFile: tmp(), now: () => new Date('2026-12-16T20:00:00Z') })
    expect(c.fromCache).toBe(false)
    expect(c.versions.map((v) => `${v.version} ${v.build}`)).toEqual([
      '27.3 26C62', '26.7.4 25G429', '15.8.4 24H326', '14.8.9 23J631', '13.7.8 22H730', '12.7.6 21H1320', '11.7.11 20G1443'
    ])
    expect(c.versions[2]).toMatchObject({ name: 'macOS Sequoia', darwin: 24, productId: '142-73801', sizeBytes: 15654809255, sha1: 'd02ea4817e8485199d8902c85a416ef50847cdcc' })
  })
  test('offline falls back to the cache, marked with its date', async () => {
    const f = tmp()
    await loadCatalog({ fetch: okFetch, cacheFile: f, now: () => new Date('2026-12-16T20:00:00Z') })
    const c = await loadCatalog({ fetch: offline, cacheFile: f })
    expect(c.fromCache).toBe(true)
    expect(c.fetchedAt).toBe('2026-12-16T20:00:00.000Z')
    expect(c.versions).toHaveLength(7)
  })
  test('offline with no cache gives a readable error', async () => {
    await expect(loadCatalog({ fetch: offline, cacheFile: tmp() })).rejects.toMatchObject({
      kind: 'offline', reason: "Can't reach Apple's software catalog. Check the internet connection and try again."
    })
  })
  test('a broken cache file is treated as no cache', async () => {
    const f = tmp(); writeFileSync(f, '{not json')
    await expect(loadCatalog({ fetch: offline, cacheFile: f })).rejects.toMatchObject({ kind: 'offline' })
  })
})
