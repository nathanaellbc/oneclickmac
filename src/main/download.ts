import { createHash } from 'crypto'
import { closeSync, createReadStream, existsSync, fstatSync, fsyncSync, ftruncateSync, openSync, readFileSync, renameSync, rmSync, writeSync } from 'fs'
import { appError } from '../shared/envelope'
import { parseChunklist } from './chunklist'

export type RangeGet = (url: string, start: number, end: number, signal?: AbortSignal, stallMs?: number) => Promise<AsyncIterable<Uint8Array>>
export type AllGet = (url: string, signal?: AbortSignal) => Promise<Buffer>
export interface DownloadOpts {
  url: string; integrityUrl: string; sizeBytes: number; sha1: string
  /** The finished file; `.part` and `.ocm-state.json` live beside it until it is done. */
  dest: string
  getRange: RangeGet; getAll: AllGet
  onProgress?(done: number, total: number): void
  onStep?(text: string): void
  signal?: AbortSignal
}

export const STOPPED = 'Stopped. The download picks up from here next time.'
const STALL_MS = 60_000
/** Problems on this PC (a full or locked disk), never worth retrying as a dropped connection. */
const LOCAL = new Set(['ENOSPC', 'EPERM', 'EACCES', 'EROFS', 'EIO', 'EBUSY', 'EMFILE', 'ENFILE', 'EISDIR', 'ENOTDIR'])

/** Whether an error is network trouble that may go away by trying again. */
export function isNetworkTrouble(e: unknown): boolean {
  const r = (e as { reason?: unknown })?.reason
  if (typeof r === 'string') return /closed early|stalled|HTTP 5\d\d/.test(r)
  if ((e as { name?: string })?.name === 'AbortError') return false
  const code = (e as { code?: unknown })?.code
  return !(typeof code === 'string' && LOCAL.has(code))
}

/** Passes the body through, but gives up when nothing arrives for `ms` (a connection that stays open and sends nothing). */
export async function* idleGuard(body: AsyncIterable<Uint8Array>, ms = STALL_MS, onStall?: () => void): AsyncGenerator<Uint8Array> {
  const it = body[Symbol.asyncIterator]()
  try {
    for (;;) {
      let timer: ReturnType<typeof setTimeout> | undefined
      const stall = new Promise<never>((_, no) => { timer = setTimeout(() => { no(appError(`The connection to Apple stalled: nothing arrived for ${Math.round(ms / 1000)} seconds.`)); onStall?.() }, ms) })
      try {
        const r = await Promise.race([it.next(), stall])
        if (r.done) return
        yield r.value
      } finally { clearTimeout(timer) }
    }
  } finally { void it.return?.() }
}

/** Writes JSON to a temp file and renames it over the old one, so a crash never leaves half a file. */
export function writeJsonAtomic(file: string, value: unknown): void {
  const fd = openSync(`${file}.tmp`, 'w')
  try { writeSync(fd, JSON.stringify(value)); fsyncSync(fd) } finally { closeSync(fd) }
  // Antivirus or the indexer can hold the old file for a moment: try the rename a few times before giving up.
  for (let i = 0; ; i++) {
    try { renameSync(`${file}.tmp`, file); return } catch (e) {
      if (i >= 4 || !['EPERM', 'EBUSY', 'EACCES'].includes((e as { code?: string }).code ?? '')) throw e
      const until = Date.now() + 100; while (Date.now() < until) { /* short wait; this runs once per 10 MB piece */ }
    }
  }
}

/** One request from `start` to the end; Apple's CDN must answer with exactly that part (206), or nothing is kept. */
export const httpRange: RangeGet = async (url, start, end, signal, stallMs = STALL_MS) => {
  // Its own controller, so a stall closes this connection without stopping the whole job.
  const own = new AbortController()
  const r = await fetch(url, { headers: { Range: `bytes=${start}-${end}` }, signal: signal ? AbortSignal.any([signal, own.signal]) : own.signal })
  if (r.status !== 206 || !(r.headers.get('content-range') ?? '').startsWith(`bytes ${start}-`)) {
    await r.body?.cancel().catch(() => {})
    throw appError(`Apple’s server didn’t send the part asked for (HTTP ${r.status}, it ignored the byte range). Nothing bad was kept; try again later.`)
  }
  if (!r.body) throw appError('Apple’s server sent an empty answer.')
  return idleGuard(r.body as unknown as AsyncIterable<Uint8Array>, stallMs, () => own.abort())
}
export const httpAll: AllGet = async (url, signal) => {
  const r = await fetch(url, { signal: signal ?? AbortSignal.timeout(60_000) })
  if (!r.ok) throw appError(`Apple’s server answered HTTP ${r.status} for ${url.split('/').pop()}.`)
  return Buffer.from(await r.arrayBuffer())
}

class BadChunk extends Error { constructor(public i: number) { super(`chunk ${i}`) } }
const sha256 = (b: Buffer): string => createHash('sha256').update(b).digest('hex')

export function sha1File(path: string, onBytes?: (n: number) => void, signal?: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = createHash('sha1')
    let n = 0
    const s = createReadStream(path, { highWaterMark: 4 * 1024 * 1024 })
    signal?.addEventListener('abort', () => s.destroy(new Error('aborted')))
    s.on('data', (c) => { h.update(c); n += c.length; onBytes?.(n) }).on('error', reject).on('end', () => resolve(h.digest('hex')))
  })
}

function readState(file: string, url: string): number {
  try {
    const j = JSON.parse(readFileSync(file, 'utf8')) as { url?: string; verified?: number }
    return j.url === url && Number.isInteger(j.verified) && j.verified! >= 0 ? j.verified! : 0
  } catch { return 0 }
}

/**
 * Resumable download where nothing unchecked is ever kept: each chunk is held in memory until its SHA-256 matches
 * Apple's integrity data, then written and flushed, then counted in the state file. A restart truncates the file to
 * the last counted chunk and asks for the rest. A chunk that fails its check is asked for once more, then the download
 * stops. When every chunk is in, the whole file must match the catalog's size and SHA-1, or it is deleted.
 */
export async function download(o: DownloadOpts): Promise<void> {
  const chunks = parseChunklist(await o.getAll(o.integrityUrl, o.signal))
  const total = chunks.reduce((n, c) => n + c.size, 0)
  if (total !== o.sizeBytes) throw appError(`Apple’s integrity data is for a different file (${total} bytes, the catalog says ${o.sizeBytes}). Nothing was downloaded.`)
  const part = `${o.dest}.part`, stateFile = `${o.dest}.ocm-state.json`
  let verified = existsSync(part) ? readState(stateFile, o.url) : 0
  const fd = openSync(part, existsSync(part) ? 'r+' : 'w+')
  try {
    if (fstatSync(fd).size < (chunks[verified]?.offset ?? total)) verified = 0
    ftruncateSync(fd, chunks[verified]?.offset ?? total)
    const save = (): void => { fsyncSync(fd); writeJsonAtomic(stateFile, { url: o.url, verified }) }
    save()
    o.onProgress?.(chunks[verified]?.offset ?? total, total)
    const failed = new Map<number, number>()
    while (verified < chunks.length) {
      try {
        const body = await o.getRange(o.url, chunks[verified].offset, total - 1, o.signal)
        let held: Buffer[] = [], have = 0
        outer: for await (const piece of body) {
          let p = Buffer.from(piece)
          while (p.length) {
            const c = chunks[verified]
            const take = p.subarray(0, c.size - have)
            held.push(take); have += take.length; p = p.subarray(take.length)
            if (have < c.size) continue
            const data = Buffer.concat(held); held = []; have = 0
            if (sha256(data) !== c.sha256) throw new BadChunk(verified)
            writeSync(fd, data, 0, data.length, c.offset)
            verified++
            save()
            o.onProgress?.(c.offset + c.size, total)
            if (verified === chunks.length) break outer
          }
        }
        if (verified < chunks.length) throw appError('The connection to Apple closed early. Press Start again: the download picks up where it stopped.')
      } catch (e) {
        if (o.signal?.aborted) throw appError(STOPPED)
        if (!(e instanceof BadChunk)) throw e
        const n = (failed.get(e.i) ?? 0) + 1
        failed.set(e.i, n)
        if (n >= 2) throw appError(`Piece ${e.i + 1} of ${chunks.length} failed Apple’s check twice. Something between this PC and Apple changes the data. The pieces before it are kept; try again later or on another network.`)
      }
    }
  } finally {
    closeSync(fd)
  }
  o.onStep?.('Checking the whole file against Apple’s catalog (SHA-1)')
  const sha = await sha1File(part, (n) => o.onProgress?.(n, total), o.signal).catch((e) => { if (o.signal?.aborted) throw appError(STOPPED); throw e })
  if (o.sha1 && sha !== o.sha1.toLowerCase()) {
    rmSync(part, { force: true }); rmSync(stateFile, { force: true })
    throw appError('The finished file doesn’t match Apple’s catalog (SHA-1). It was deleted; download it again.')
  }
  renameSync(part, o.dest)
  rmSync(stateFile, { force: true })
}
