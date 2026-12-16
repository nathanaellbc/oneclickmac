import { mkdirSync, readFileSync, writeFileSync } from 'fs'
import { dirname } from 'path'
import { gunzipSync } from 'zlib'
import * as plist from 'plist'
import type { Catalog, CatalogEntry } from '../shared/types'
import { darwinOf } from '../shared/format'
import { appError } from '../shared/envelope'
import { appendLog } from './log'

export const CATALOG_URL =
  'https://swscan.apple.com/content/catalogs/others/index-26-15-14-13-12-10.16-10.15-10.14-10.13-10.12-10.11-10.10-10.9-mountainlion-lion-snowleopard-leopard.merged-1.sucatalog.gz'
export const OFFLINE = "Can't reach Apple's software catalog. Check the internet connection and try again."

interface Pkg { URL: string; Size: number; Digest?: string; IntegrityDataURL?: string }
interface Product { PostDate?: string | Date; Packages?: Pkg[]; Distributions?: Record<string, string> }
export interface RawEntry { productId: string; url: string; sizeBytes: number; sha1: string; integrityUrl: string; distUrl: string; postDate: string }

/** Products that carry a full InstallAssistant.pkg. */
export function parseCatalog(products: Record<string, Product>): RawEntry[] {
  const out: RawEntry[] = []
  for (const [productId, p] of Object.entries(products)) {
    const pkg = p.Packages?.find((x) => x.URL?.endsWith('/InstallAssistant.pkg'))
    const distUrl = p.Distributions?.English ?? p.Distributions?.en
    if (!pkg || !distUrl) continue
    out.push({
      productId, url: pkg.URL, sizeBytes: Number(pkg.Size), sha1: pkg.Digest ?? '',
      integrityUrl: pkg.IntegrityDataURL ?? `${pkg.URL}.integrityDataV1`, distUrl,
      postDate: p.PostDate instanceof Date ? p.PostDate.toISOString() : String(p.PostDate ?? '')
    })
  }
  return out
}

export function parseDist(xml: string): { name: string; version: string; build: string } {
  const pick = (key: string): string => new RegExp(`<key>${key}</key>\\s*<string>([^<]+)</string>`).exec(xml)?.[1]?.trim() ?? ''
  const name = /<title>([^<]+)<\/title>/.exec(xml)?.[1]?.trim() ?? ''
  return { name, version: pick('VERSION'), build: pick('BUILD') }
}

const cmpVersion = (a: string, b: string): number => {
  const x = a.split('.').map(Number), y = b.split('.').map(Number)
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0)
  return 0
}

/** Newest version per macOS major. Same version twice (a hardware-specific build like 26B8132): the general, shorter build wins. */
export function newestPerMajor(entries: (CatalogEntry & { postDate: string })[]): CatalogEntry[] {
  const best = new Map<number, CatalogEntry & { postDate: string }>()
  for (const e of entries) {
    if (!e.version) continue
    const cur = best.get(e.darwin)
    const better = !cur || cmpVersion(e.version, cur.version) > 0 ||
      (cmpVersion(e.version, cur.version) === 0 && (e.build.length < cur.build.length || (e.build.length === cur.build.length && e.postDate > cur.postDate)))
    if (better) best.set(e.darwin, e)
  }
  return [...best.values()].sort((a, b) => cmpVersion(b.version, a.version)).map(({ postDate: _drop, ...rest }) => rest)
}

export interface CatalogDeps { fetch(url: string): Promise<Buffer>; cacheFile: string; now?: () => Date }

export async function httpGet(url: string): Promise<Buffer> {
  const r = await fetch(url, { signal: AbortSignal.timeout(30_000) })
  if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`)
  return Buffer.from(await r.arrayBuffer())
}

function readCache(file: string): Catalog | null {
  try {
    const c = JSON.parse(readFileSync(file, 'utf8')) as Catalog
    return Array.isArray(c.versions) && c.fetchedAt ? c : null
  } catch {
    return null
  }
}

export async function loadCatalog(deps: CatalogDeps): Promise<Catalog> {
  try {
    const body = await deps.fetch(CATALOG_URL)
    // Apple sends the .gz with Content-Encoding: gzip, so fetch() usually hands it over already unzipped.
    const xml = (body[0] === 0x1f && body[1] === 0x8b ? gunzipSync(body) : body).toString('utf8')
    const products = (plist.parse(xml) as unknown as { Products: Record<string, Product> }).Products
    const raw = parseCatalog(products)
    const withDist = await Promise.all(
      raw.map(async (r) => {
        const d = parseDist((await deps.fetch(r.distUrl)).toString('utf8'))
        return { name: d.name, version: d.version, build: d.build, darwin: darwinOf(d.version || '0'), productId: r.productId, sizeBytes: r.sizeBytes, url: r.url, sha1: r.sha1, integrityUrl: r.integrityUrl, postDate: r.postDate }
      })
    )
    const catalog: Catalog = { fetchedAt: (deps.now?.() ?? new Date()).toISOString(), fromCache: false, versions: newestPerMajor(withDist) }
    try {
      mkdirSync(dirname(deps.cacheFile), { recursive: true })
      writeFileSync(deps.cacheFile, JSON.stringify(catalog))
    } catch (e) {
      appendLog('catalog', `cache not written: ${String(e)}`)
    }
    appendLog('catalog', catalog.versions.map((v) => `${v.version} ${v.build}`).join(', '))
    return catalog
  } catch (e) {
    appendLog('catalog', `fetch failed: ${e instanceof Error ? e.message : String(e)}`)
    const cached = readCache(deps.cacheFile)
    if (cached) return { ...cached, fromCache: true }
    throw appError(OFFLINE, 'offline')
  }
}
