import { createHash } from 'crypto'
import { createServer, type Server } from 'http'
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { parseChunklist, makeChunklist } from '../../src/main/chunklist'
import { download, httpRange, httpAll, idleGuard, isNetworkTrouble, writeJsonAtomic } from '../../src/main/download'
import { appError } from '../../src/shared/envelope'

const CHUNK = 64 * 1024
const file = Buffer.concat([Buffer.alloc(CHUNK, 1), Buffer.alloc(CHUNK, 2), Buffer.alloc(CHUNK / 2, 3)]) // 3 chunks, last one short
const sizes = [CHUNK, CHUNK, CHUNK / 2]
const integrity = makeChunklist(sizes.map((s, i) => file.subarray(sizes.slice(0, i).reduce((a, b) => a + b, 0), sizes.slice(0, i).reduce((a, b) => a + b, 0) + s)))
const sha1 = createHash('sha1').update(file).digest('hex')

let server: Server, base = ''
const served: { ranges: string[]; corruptOnce: number | null; ignoreRange: boolean; dropAfter: number | null; stall?: boolean; closed?: boolean } = { ranges: [], corruptOnce: null, ignoreRange: false, dropAfter: null }
beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === '/x.pkg.integrityDataV1') { res.end(integrity); return }
    if (req.url === '/stall.pkg') { served.closed = false; req.socket.on('close', () => { served.closed = true }); res.writeHead(206, { 'content-range': 'bytes 0-9/10', 'content-length': 10 }); res.write(Buffer.alloc(1)); return }
    const m = /bytes=(\d+)-(\d+)/.exec(req.headers.range ?? '')
    if (!m || served.ignoreRange) { res.writeHead(200, { 'content-length': file.length }); res.end(file); return }
    const a = Number(m[1]), b = Number(m[2])
    served.ranges.push(`${a}-${b}`)
    const body = Buffer.from(file.subarray(a, b + 1))
    // corruptOnce / dropAfter are offsets in the whole file
    if (served.corruptOnce !== null && served.corruptOnce >= a && served.corruptOnce <= b) { body[served.corruptOnce - a] ^= 0xff; served.corruptOnce = null }
    res.writeHead(206, { 'content-range': `bytes ${a}-${b}/${file.length}`, 'content-length': body.length })
    if (served.dropAfter !== null && served.dropAfter < b + 1) { res.write(body.subarray(0, Math.max(0, served.dropAfter - a + 10))); setTimeout(() => res.destroy(), 20); return }
    res.end(body)
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
afterAll(() => server.close())

const fresh = (): string => join(mkdtempSync(join(tmpdir(), 'ocm-dl-')), 'InstallAssistant.pkg')
const opts = (dest: string, over = {}) => ({ url: `${base}/x.pkg`, integrityUrl: `${base}/x.pkg.integrityDataV1`, sizeBytes: file.length, sha1, dest, getRange: httpRange, getAll: httpAll, ...over })
const reset = (): void => { served.ranges = []; served.corruptOnce = null; served.ignoreRange = false; served.dropAfter = null }

describe('Apple’s integrity data', () => {
  test('reads chunk sizes and SHA-256s', () => {
    const c = parseChunklist(integrity)
    expect(c.map((x) => x.size)).toEqual(sizes)
    expect(c[1].offset).toBe(CHUNK)
    expect(c[0].sha256).toBe(createHash('sha256').update(file.subarray(0, CHUNK)).digest('hex'))
  })
  test('refuses a file whose own checksum is wrong', () => {
    const bad = Buffer.from(integrity); bad[40] ^= 1
    expect(() => parseChunklist(bad)).toThrow(/integrity data is damaged/)
  })
  test('refuses something that is not a chunklist', () => {
    expect(() => parseChunklist(Buffer.from('<html>blocked</html>'))).toThrow(/not Apple’s integrity data/)
  })
})

describe('downloading', () => {
  test('a clean run checks every chunk and keeps only the finished file', async () => {
    reset()
    const dest = fresh()
    const seen: number[] = []
    await download({ ...opts(dest), onProgress: (done) => seen.push(done) })
    expect(readFileSync(dest).equals(file)).toBe(true)
    expect(existsSync(`${dest}.part`)).toBe(false)
    expect(existsSync(`${dest}.ocm-state.json`)).toBe(false)
    expect(seen.at(-1)).toBe(file.length)
  })

  test('resumes after a break at the first chunk that was not checked, without fetching the others again', async () => {
    reset()
    const dest = fresh()
    served.dropAfter = CHUNK * 2
    await expect(download(opts(dest))).rejects.toThrow()
    expect(statSync(`${dest}.part`).size).toBeGreaterThanOrEqual(CHUNK * 2)
    reset()
    await download(opts(dest))
    expect(served.ranges).toEqual([`${CHUNK * 2}-${file.length - 1}`])
    expect(readFileSync(dest).equals(file)).toBe(true)
  })

  test('a chunk that fails its check is fetched once more', async () => {
    reset()
    const dest = fresh()
    served.corruptOnce = CHUNK + 5
    await download(opts(dest))
    expect(served.ranges).toEqual([`0-${file.length - 1}`, `${CHUNK}-${file.length - 1}`])
    expect(readFileSync(dest).equals(file)).toBe(true)
  })

  test('a whole-file digest that does not match keeps nothing', async () => {
    reset()
    const dest = fresh()
    await expect(download(opts(dest, { sha1: '0'.repeat(40) }))).rejects.toThrow(/doesn’t match Apple’s catalog/)
    expect(existsSync(dest)).toBe(false)
    expect(existsSync(`${dest}.part`)).toBe(false)
  })

  test('a server that ignores Range is refused', async () => {
    reset()
    served.ignoreRange = true
    await expect(download(opts(fresh()))).rejects.toThrow(/didn’t send the part asked for/)
  })

  test('integrity data for a different size is refused before anything downloads', async () => {
    reset()
    await expect(download(opts(fresh(), { sizeBytes: file.length + 1 }))).rejects.toThrow(/integrity data is for a different file/)
    expect(served.ranges).toEqual([])
  })

  test('a stopped download says so and resumes later', async () => {
    reset()
    const dest = fresh()
    const ctl = new AbortController()
    await expect(download({ ...opts(dest), signal: ctl.signal, onProgress: (d) => { if (d >= CHUNK) ctl.abort() } })).rejects.toMatchObject({ reason: expect.stringMatching(/Stopped/) })
    reset()
    await download(opts(dest))
    expect(served.ranges[0]).toBe(`${CHUNK}-${file.length - 1}`)
  })

  test('state from another URL is not trusted', async () => {
    reset()
    const dest = fresh()
    writeFileSync(`${dest}.part`, Buffer.alloc(CHUNK, 9))
    writeFileSync(`${dest}.ocm-state.json`, JSON.stringify({ url: 'https://elsewhere/x.pkg', verified: 1 }))
    await download(opts(dest))
    expect(served.ranges[0]).toBe(`0-${file.length - 1}`)
    expect(readFileSync(dest).equals(file)).toBe(true)
  })
})

describe('phase 3 fixes: what counts as network trouble, and a stalled connection', () => {
  test('network trouble is retried; a full disk, a failed check or a stop is not', () => {
    expect(isNetworkTrouble(appError('The connection to Apple closed early. Press Start again.'))).toBe(true)
    expect(isNetworkTrouble(appError('The connection to Apple stalled: nothing arrived for 60 seconds.'))).toBe(true)
    expect(isNetworkTrouble(appError('Apple’s server answered HTTP 503 for x.'))).toBe(true)
    expect(isNetworkTrouble(new TypeError('fetch failed'))).toBe(true)
    expect(isNetworkTrouble(Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }))).toBe(true)
    expect(isNetworkTrouble(Object.assign(new Error('no space'), { code: 'ENOSPC' }))).toBe(false)
    expect(isNetworkTrouble(Object.assign(new Error('denied'), { code: 'EPERM' }))).toBe(false)
    expect(isNetworkTrouble(appError('Piece 3 of 9 failed Apple’s check twice.'))).toBe(false)
    expect(isNetworkTrouble(new DOMException('aborted', 'AbortError'))).toBe(false)
  })
  test('a body that sends nothing for the idle time stops with a stalled error', async () => {
    async function* stuck(): AsyncGenerator<Uint8Array> { yield new Uint8Array([1]); await new Promise(() => {}) }
    const got: number[] = []
    const t = Date.now()
    await expect((async () => { for await (const c of idleGuard(stuck(), 150)) got.push(c.length) })()).rejects.toMatchObject({ reason: expect.stringMatching(/stalled/) })
    expect(got).toEqual([1])
    expect(Date.now() - t).toBeLessThan(2000)
  })
  test('the state file is replaced whole, never left half-written', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ocm-st-'))
    writeJsonAtomic(join(dir, 's.json'), { url: 'u', verified: 3 })
    expect(JSON.parse(readFileSync(join(dir, 's.json'), 'utf8'))).toEqual({ url: 'u', verified: 3 })
    expect(existsSync(join(dir, 's.json.tmp'))).toBe(false)
  })
})

describe('phase 3 review: a stalled connection is closed', () => {
  test('httpRange gives up after the idle time and closes the socket', async () => {
    const body = await httpRange(`${base}/stall.pkg`, 0, 9, undefined, 150)
    await expect((async () => { for await (const c of body) void c })()).rejects.toMatchObject({ reason: expect.stringMatching(/stalled/) })
    for (let i = 0; i < 50 && !served.closed; i++) await new Promise((r) => setTimeout(r, 20))
    expect(served.closed).toBe(true)
  })
})
