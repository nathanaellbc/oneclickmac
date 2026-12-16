import { mkdirSync, mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { describe, expect, test, vi } from 'vitest'

const reads = vi.hoisted(() => ({ n: 0 }))
vi.mock('fs', async (orig) => {
  const fs = await orig<typeof import('fs')>()
  return { ...fs, default: fs, createReadStream: ((...a: Parameters<typeof fs.createReadStream>) => { reads.n++; return fs.createReadStream(...a) }) as typeof fs.createReadStream }
})
const { listBackups } = await import('../../src/main/backups')

describe('listing backups is cheap', () => {
  test('counts files and bytes without reading any file', async () => {
    const root = mkdtempSync(join(tmpdir(), 'ocm-bk-'))
    mkdirSync(join(root, 'EFI', 'OC'), { recursive: true })
    writeFileSync(join(root, 'EFI', 'OC', 'config.plist'), '12345')
    writeFileSync(join(root, 'big.dmg'), 'x'.repeat(1000))
    reads.n = 0
    const [b] = await listBackups([root])
    expect(b).toMatchObject({ files: 2, bytes: 1005 })
    expect(reads.n).toBe(0)
  })
})
