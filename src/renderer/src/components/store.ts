import { useEffect, useSyncExternalStore } from 'react'
import type { AppError } from '../../../shared/envelope'

export type Res<T> = { status: 'loading'; value?: T } | { status: 'ok'; value: T } | { status: 'error'; error: AppError; value?: T }

/** Turns whatever a rejected API call carried into the app's error shape, keeping the engine's own reason. */
export function toError(e: unknown): AppError {
  const o = e as Partial<AppError> & { message?: string }
  if (o && typeof o === 'object' && typeof o.reason === 'string') return { kind: o.kind ?? 'app', reason: o.reason, ...(o.where ? { where: o.where } : {}) }
  return { kind: 'app', reason: o?.message ?? String(e) }
}

/** One load per key, shared by a screen and its side panel. `force` reloads and keeps the last value while it runs. */
export class Store {
  private m = new Map<string, Res<unknown>>()
  private tokens = new Map<string, number>()
  private subs = new Set<() => void>()
  subscribe = (f: () => void): (() => void) => { this.subs.add(f); return () => this.subs.delete(f) }
  get<T>(k: string): Res<T> | undefined { return this.m.get(k) as Res<T> | undefined }
  private set(k: string, r: Res<unknown>): void { this.m.set(k, r); this.subs.forEach((f) => f()) }
  load<T>(k: string, fn: () => Promise<T>, force = false): void {
    if (!force && this.m.has(k)) return
    const token = (this.tokens.get(k) ?? 0) + 1
    this.tokens.set(k, token)
    this.set(k, { status: 'loading', value: this.m.get(k)?.value })
    fn().then(
      (value) => { if (this.tokens.get(k) === token) this.set(k, { status: 'ok', value }) },
      (e) => { if (this.tokens.get(k) === token) this.set(k, { status: 'error', error: toError(e), value: this.m.get(k)?.value }) }
    )
  }
  put<T>(k: string, value: T): void { this.set(k, { status: 'ok', value }) }
}

export function useStoreRes<T>(store: Store, key: string | null, fn: () => Promise<T>): [Res<T>, () => void] {
  const r = useSyncExternalStore(store.subscribe, () => (key ? store.get<T>(key) : undefined))
  useEffect(() => { if (key) store.load(key, fn) }, [store, key]) // eslint-disable-line react-hooks/exhaustive-deps
  return [r ?? { status: 'loading' }, () => { if (key) store.load(key, fn, true) }]
}
