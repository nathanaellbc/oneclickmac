/** IPC results travel as an envelope so an EngineError keeps its shape across the bridge. */
/** `setup`: 1401 hasn't been added yet (the Check screen offers to add it). */
export type AppError = { kind: 'engine' | 'app' | 'offline' | 'setup'; reason: string; where?: string }
export type Envelope<T> = { ok: true; value: T } | { ok: false; error: AppError }

function toAppError(e: unknown): AppError {
  if (e && typeof e === 'object' && 'kind' in e && 'reason' in e) {
    const a = e as AppError
    return a.where === undefined ? { kind: a.kind, reason: a.reason } : { kind: a.kind, reason: a.reason, where: a.where }
  }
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

/** A real Error (stack, message) that also carries the fields the window shows. */
export function appError(reason: string, kind: AppError['kind'] = 'app', where?: string): Error & AppError {
  return Object.assign(new Error(reason), { kind, reason, where })
}
