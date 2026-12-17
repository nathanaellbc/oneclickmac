import type { BiosGuide, MacVersion, ScanResult, StickStatus } from '../../../shared/types'
import { useEffect } from 'react'
import { useApp } from './context'
import { useStoreRes, type Res } from './store'

export function useRes<T>(key: string | null, fn: () => Promise<T>): [Res<T>, () => void] {
  const { store } = useApp()
  return useStoreRes(store, key, fn)
}
/** The saved scan if there is one, else a fresh one. "Scan again" forces a fresh one. */
export const loadScan = (api: { lastScan(): Promise<ScanResult | null>; scan(): Promise<ScanResult> }) => async (): Promise<ScanResult> => (await api.lastScan()) ?? api.scan()
export function useScan(): [Res<ScanResult>, () => void] {
  const { api, store } = useApp()
  const [r] = useRes('scan', loadScan(api))
  return [r, () => store.load('scan', () => api.scan(), true)]
}
/** Which versions 1401 allows depends on the scan, so a new scan means a new list. */
export function versionsKey(scan: Res<ScanResult>): string | null {
  return scan.status === 'loading' && !scan.value ? null : `versions:${scan.value?.at ?? 'none'}`
}
export function useVersions(): [Res<{ catalog: import('../../../shared/types').Catalog; versions: MacVersion[] }>, () => void] {
  const { api } = useApp()
  const [scan] = useScan()
  return useRes(versionsKey(scan), () => api.versions())
}
/** The version the user picked, else 1401's recommendation. */
export function useChosen(): MacVersion | null {
  const { shared } = useApp()
  const [v] = useVersions()
  return shared.version ?? v.value?.versions.find((x) => x.recommended) ?? null
}
/** Is 1401 added, and which version. */
export function use1401(): [Res<import('../../../shared/types').Engine1401>, () => void] { const { api } = useApp(); return useRes('engine1401', () => api.engine1401()) }
export function useStick(): [Res<StickStatus>, () => void] { const { api } = useApp(); return useRes('stick', () => api.stick()) }
/** Sticks get unplugged and disks change: a screen that shows them reads them again each time it opens. */
export function useReadAgainOnOpen(res: Res<unknown>, reload: () => void): void {
  useEffect(() => { if (res.status !== 'loading') reload() }, []) // eslint-disable-line react-hooks/exhaustive-deps
}
const NO_SCAN: Res<BiosGuide> = { status: 'error', error: { kind: 'app', reason: 'Scan this PC first. The BIOS list comes from the scan.' } }
export function useBios(): [Res<BiosGuide>, () => void] {
  const { api } = useApp()
  const [scan, rescan] = useScan()
  const r = useRes(scan.value ? `bios:${scan.value.at}` : null, () => api.bios())
  return scan.status === 'error' && !scan.value ? [NO_SCAN, rescan] : r
}
/** The GPU that needs the extra driver, if any. */
export function useExtraGpu(): string | null {
  const [scan] = useScan()
  return scan.value?.cards.find((c) => c.part === 'Graphics' && c.status === 'extra')?.name ?? null
}
