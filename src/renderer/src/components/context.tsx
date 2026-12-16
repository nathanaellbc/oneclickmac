import { createContext, useContext } from 'react'
import type { MacVersion, OcmApi, ScanResult, Settings } from '../../../shared/types'
import type { Store } from './store'

export type ScreenId = 'check' | 'macos' | 'room' | 'usb' | 'download' | 'restart' | 'efi' | 'settings'
export const ORDER: ScreenId[] = ['check', 'macos', 'room', 'usb', 'download', 'restart']

/** Choices that more than one screen shows: the rail subtitles, the verdict, the plan panel. */
export interface Shared {
  scan: ScanResult | null
  version: MacVersion | null
  macGB: number
  candidateId: string | null
  settings: Settings | null
}
export interface Ctx {
  api: OcmApi
  go(id: ScreenId): void
  toast(msg: string): void
  shared: Shared
  setShared(patch: Partial<Shared>): void
  store: Store
}
export const AppCtx = createContext<Ctx | null>(null)
export function useApp(): Ctx {
  const c = useContext(AppCtx)
  if (!c) throw new Error('useApp outside <App>')
  return c
}
export const PHASE1 = 'Coming in the next version. Nothing was changed.'
