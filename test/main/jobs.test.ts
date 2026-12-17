import { describe, expect, test } from 'vitest'
import { Jobs, closeWarning } from '../../src/main/jobs'
import { elevatedFromGroups } from '../../src/main/admin'
import { encodeCommand, runPowerShellScript, wrapScript } from '../../src/main/pswrite'
import type { JobEvent } from '../../src/shared/types'

const later = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

describe('one change at a time', () => {
  test('a second job is refused while one runs, and named', async () => {
    const jobs = new Jobs(() => {})
    const first = jobs.run('disk', async () => { await later(30); return 1 })
    await expect(jobs.run('stick', async () => 2)).rejects.toMatchObject({ reason: expect.stringMatching(/still running: making room on the disk/) })
    expect(jobs.busy()).toBe('disk')
    await expect(first).resolves.toBe(1)
    expect(jobs.busy()).toBeNull()
    await expect(jobs.run('stick', async () => 2)).resolves.toBe(2)
  })

  test('events carry the job id and kind, and end with done', async () => {
    const ev: JobEvent[] = []
    const jobs = new Jobs((e) => ev.push(e))
    await jobs.run('download', async (say) => { say('step', 'fetching'); say('progress', 'chunk 1', 50) })
    expect(ev.map((e) => e.type)).toEqual(['step', 'progress', 'done'])
    expect(new Set(ev.map((e) => e.job)).size).toBe(1)
    expect(ev[1]).toMatchObject({ kind: 'download', pct: 50, text: 'chunk 1' })
  })

  test('a failure is sent as failed with its reason, and the runner is free again', async () => {
    const ev: JobEvent[] = []
    const jobs = new Jobs((e) => ev.push(e))
    await expect(jobs.run('disk', async () => { throw Object.assign(new Error('x'), { kind: 'app', reason: 'Disk 0 changed.' }) })).rejects.toMatchObject({ reason: 'Disk 0 changed.' })
    expect(ev.at(-1)).toMatchObject({ type: 'failed', text: 'Disk 0 changed.' })
    expect(jobs.busy()).toBeNull()
  })

  test('cancel aborts the running job’s signal', async () => {
    const jobs = new Jobs(() => {})
    let aborted = false
    const p = jobs.run('download', async (_say, signal) => { await later(20); aborted = signal.aborted; return 0 })
    jobs.cancel()
    await p
    expect(aborted).toBe(true)
  })
})

describe('PowerShell for changes', () => {
  test('commands travel as UTF-16LE base64', () => {
    expect(encodeCommand('x')).toBe(Buffer.from('x', 'utf16le').toString('base64'))
  })

  test('the script’s own error message comes back, not PowerShell’s noise', () => {
    const w = wrapScript("throw 'nope'")
    expect(w).toMatch(/^\$ErrorActionPreference = 'Stop'/)
    expect(w).toMatch(/OCMERROR/)
  })

  test.runIf(process.platform === 'win32')('runs, streams lines, and rejects with the thrown text', async () => {
    const lines: string[] = []
    await expect(runPowerShellScript("Write-Output 'one'; Write-Output 'two'", (l) => lines.push(l))).resolves.toMatch(/one\r?\ntwo/)
    expect(lines).toEqual(['one', 'two'])
    await expect(runPowerShellScript("Write-Output 'a'; throw 'Disk 3 changed. Nothing was changed.'")).rejects.toMatchObject({ reason: 'Disk 3 changed. Nothing was changed.' })
  }, 20_000)
})

describe('closing the window during a job', () => {
  test('refused while a disk, stick or clean-up job runs; allowed otherwise', () => {
    for (const k of ['disk', 'stick', 'cleanup'] as const) expect(closeWarning(k)).toMatch(/Don’t close oneclickmac/)
    for (const k of [null, 'download', 'backup', 'restart'] as const) expect(closeWarning(k)).toBeNull()
  })
})

describe('phase 3 fixes: who is an administrator', () => {
  test('elevated means the high mandatory level is in the token, whatever services run', () => {
    expect(elevatedFromGroups('Mandatory Label\\High Mandatory Level   Label   S-1-16-12288')).toBe(true)
    expect(elevatedFromGroups('Mandatory Label\\Medium Mandatory Level Label   S-1-16-8192')).toBe(false)
    expect(elevatedFromGroups('Mandatory Label\\System Mandatory Level Label   S-1-16-16384')).toBe(true)
    expect(elevatedFromGroups('')).toBe(false)
  })
})
