import type { Catalog, MacVersion } from '../shared/types'
import { macosOf } from '../shared/format'
import type { AppError } from '../shared/envelope'
import type { PlanResult } from './engine'

export const DEFAULT_DARWIN = 24 // 1401's own default: macOS 15, where the NullMoth driver has had the most testing

/** Allowed/blocked comes only from 1401's plan for that Darwin version, never from a table of ours. */
export function listVersions(catalog: Catalog, plans: Record<number, PlanResult | AppError | undefined>): MacVersion[] {
  const vs: MacVersion[] = catalog.versions.map((v) => {
    const p = plans[v.darwin]
    if (p && 'ok' in p && p.ok) return { ...v, allowed: true, recommended: false }
    return { ...v, allowed: false, recommended: false, reason: p ? (p as AppError).reason : `1401 was not asked about ${macosOf(v.darwin)} on this PC.` }
  })
  const allowed = vs.filter((v) => v.allowed)
  const rec = allowed.find((v) => v.darwin === DEFAULT_DARWIN) ?? [...allowed].sort((a, b) => b.darwin - a.darwin)[0]
  if (rec) rec.recommended = true
  return [...allowed.sort((a, b) => a.darwin - b.darwin), ...vs.filter((v) => !v.allowed).sort((a, b) => b.darwin - a.darwin)]
}
