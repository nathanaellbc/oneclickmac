import type { JobEvent, JobKind } from '../shared/types'
import { appError } from '../shared/envelope'
import { appendLog } from './log'

export type Say = (type: 'step' | 'ok' | 'progress' | 'text', text: string, pct?: number) => void
const NAMES: Record<JobKind, string> = {
  disk: 'making room on the disk', stick: 'writing the USB stick', download: 'downloading macOS',
  backup: 'backing up the stick', restart: 'restarting', cleanup: 'removing the INSTALL partition', setup: 'adding 1401'
}
const reasonOf = (e: unknown): string => {
  const o = e as { reason?: unknown; message?: unknown }
  return typeof o?.reason === 'string' ? o.reason : typeof o?.message === 'string' ? o.message : String(e)
}

/** What to say when the window is closed during a job, or null when closing is safe. */
export function closeWarning(kind: JobKind | null): string | null {
  if (kind === 'disk' || kind === 'stick' || kind === 'cleanup') return `Don’t close oneclickmac now: ${NAMES[kind]} is still running, and stopping it halfway could leave the ${kind === 'stick' ? 'USB stick' : 'disk'} half-changed. Wait for it to finish.`
  return null
}

/** Every change runs through here: one at a time, every line to the window and to the log. */
export class Jobs {
  private cur: { id: string; kind: JobKind; ctl: AbortController } | null = null
  private n = 0
  constructor(private emit: (e: JobEvent) => void) {}

  busy(): JobKind | null { return this.cur?.kind ?? null }

  async run<T>(kind: JobKind, fn: (say: Say, signal: AbortSignal) => Promise<T>): Promise<T> {
    if (this.cur) throw appError(`Another step is still running: ${NAMES[this.cur.kind]}. Wait for it to finish.`)
    const id = `${kind}-${Date.now()}-${++this.n}`
    const ctl = new AbortController()
    this.cur = { id, kind, ctl }
    const send = (type: JobEvent['type'], text: string, pct?: number): void => {
      appendLog(`job:${kind}`, `${type} ${pct !== undefined ? `${pct}% ` : ''}${text}`)
      this.emit(pct === undefined ? { job: id, kind, type, text } : { job: id, kind, type, text, pct })
    }
    try {
      const r = await fn((t, text, pct) => send(t, text, pct), ctl.signal)
      send('done', '')
      return r
    } catch (e) {
      send('failed', reasonOf(e))
      throw e
    } finally {
      this.cur = null
    }
  }

  cancel(): void { this.cur?.ctl.abort() }
}
