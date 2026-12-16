/** IPC results travel as an envelope so an EngineError keeps its shape across the bridge. */
export type AppError = { kind: 'engine' | 'app' | 'offline'; reason: string; where?: string }
export type Envelope<T> = { ok: true; value: T } | { ok: false; error: AppError }

function toAppError(e: unknown): AppError {
  if (e && typeof e === 'object' && 'kind' in e && 'reason' in e) return e as AppError
  return { kind: 'app', reason: e instanceof Error ? e.message : String(e) }
}

export async function wrap<T>(fn: () => Promise<T>): Promise<Envelope<T>> {
  try {
    return { ok: true, value: await fn() }
  } catch (e) {
    return { ok: false, error: toAppError(e) }
  }
}

export async function unwrap<T>(p: Promise<Envelope<T>>): Promise<T> {
  const r = await p
  if (r.ok) return r.value
  throw r.error
}
