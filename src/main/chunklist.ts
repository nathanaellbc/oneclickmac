import { createHash } from 'crypto'
import { appError } from '../shared/envelope'

/**
 * Apple's chunklist ("CNKL"), the format of InstallAssistant.pkg.integrityDataV1: a 36-byte header, then per chunk a
 * 4-byte size and a 32-byte SHA-256, then the trailer. Checked on 2026-12-17 against Sequoia 15.8.4's file: version 1,
 * chunk method 1, signature method 2 (the trailer is the SHA-256 of everything before it), 1493 chunks of 10 MiB.
 */
const HEADER = 36, ENTRY = 36
export interface Chunk { size: number; sha256: string; offset: number }

export function parseChunklist(b: Buffer): Chunk[] {
  if (b.length < HEADER || b.toString('latin1', 0, 4) !== 'CNKL') throw appError('That is not Apple’s integrity data (a network filter may have answered instead of Apple).')
  const hsize = b.readUInt32LE(4), ver = b[8], cmethod = b[9], smethod = b[10]
  const count = Number(b.readBigUInt64LE(12)), coff = Number(b.readBigUInt64LE(20)), soff = Number(b.readBigUInt64LE(28))
  if (hsize !== HEADER || ver !== 1 || cmethod !== 1 || coff !== HEADER || count <= 0 || soff !== coff + ENTRY * count) throw appError(`That is not Apple’s integrity data in a form oneclickmac knows (version ${ver}, ${count} chunks).`)
  if (smethod !== 2 || b.length !== soff + 32) throw appError(`Apple’s integrity data uses check method ${smethod}, which oneclickmac doesn’t know.`)
  if (!createHash('sha256').update(b.subarray(0, soff)).digest().equals(b.subarray(soff))) throw appError('Apple’s integrity data is damaged (its own checksum doesn’t match). Try again.')
  const out: Chunk[] = []
  let offset = 0
  for (let i = 0; i < count; i++) {
    const size = b.readUInt32LE(coff + i * ENTRY)
    out.push({ size, sha256: b.subarray(coff + i * ENTRY + 4, coff + (i + 1) * ENTRY).toString('hex'), offset })
    offset += size
  }
  return out
}

/** The same format, built from data: for tests and fixtures only. */
export function makeChunklist(chunks: Buffer[]): Buffer {
  const head = Buffer.alloc(HEADER)
  head.write('CNKL', 0, 'latin1'); head.writeUInt32LE(HEADER, 4); head[8] = 1; head[9] = 1; head[10] = 2
  head.writeBigUInt64LE(BigInt(chunks.length), 12); head.writeBigUInt64LE(BigInt(HEADER), 20); head.writeBigUInt64LE(BigInt(HEADER + ENTRY * chunks.length), 28)
  const body = Buffer.concat([head, ...chunks.map((c) => { const e = Buffer.alloc(ENTRY); e.writeUInt32LE(c.length, 0); createHash('sha256').update(c).digest().copy(e, 4); return e })])
  return Buffer.concat([body, createHash('sha256').update(body).digest()])
}
