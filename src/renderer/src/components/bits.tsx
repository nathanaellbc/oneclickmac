import type { AppError } from '../../../shared/envelope'
import type { HardwareRow } from '../../../shared/types'
import { Icon } from './Icon'

export function ErrorCard(p: { title: string; error: AppError; retry(): void; retryLabel?: string }): React.JSX.Element {
  return (
    <div className="err" role="alert">
      <Icon name="alert" />
      <div>
        <b>{p.title}</b>
        <p>{p.error.reason}{p.error.where ? <><br /><code>{p.error.where}</code></> : null}</p>
        <button className="btn sq" onClick={p.retry}>{p.retryLabel ?? 'Try again'}</button>
      </div>
    </div>
  )
}

export const Skel = (p: { h: number; w?: string | number; r?: number }): React.JSX.Element => <span className="skeleton" aria-hidden="true" style={{ display: 'block', height: p.h, width: p.w ?? '100%', borderRadius: p.r }} />

const PILL: Record<HardwareRow['status'], [string, string, string]> = {
  works: ['t-ok', 'check', 'Works'], off: ['t-off', 'minus', 'Turned off'], no: ['t-no', 'x', 'Not supported'], extra: ['', 'plus', 'Extra driver']
}
export const StatusPill = ({ s }: { s: HardwareRow['status'] }): React.JSX.Element => {
  const [cls, icon, text] = PILL[s]
  return <span className={`pill-tag ${cls}`}><Icon name={icon} />{text}</span>
}

/** "NVIDIA GeForce RTX 3060 Ti" → "RTX 3060 Ti": the name people say out loud. */
export const shortGpu = (name: string): string => name.replace(/^(NVIDIA\s+)?(GeForce\s+)?|^AMD\s+(Radeon\s+)?/i, '').trim() || name

/** Break a part name before its model, as the mockup does ("Intel Core / i5-13600K"). */
export function partName(name: string): React.ReactNode {
  const t = name.split(' ')
  const i = t.findIndex((w, k) => k >= 2 && (/\d/.test(w) || /^[A-Z]{2,}$/.test(w)))
  return i > 0 ? <>{t.slice(0, i).join(' ')}{' '}<br />{t.slice(i).join(' ')}</> : name
}

export const dateText = (iso: string): string => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
export const timeText = (iso: string): string => {
  const d = new Date(iso)
  return `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}, ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
}
