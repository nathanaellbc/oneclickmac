import { Icon } from './Icon'

export function TopBar(props: { verdict: React.ReactNode; ok: boolean; logOpen: boolean; toggleLog(): void; minimize(): void; close(): void }): React.JSX.Element {
  return (
    <div className="bar drag">
      <div className="verdict sq"><span className="ok" style={props.ok ? undefined : { background: 'var(--amber)', boxShadow: '0 0 0 5px var(--amber-soft)' }} /><span>{props.verdict}</span></div>
      <button className="icon-btn sq" aria-label="Show log" aria-pressed={props.logOpen} onClick={props.toggleLog}><Icon name="log" /></button>
      <div className="winctl">
        <button className="icon-btn sq" aria-label="Minimize" onClick={props.minimize}><Icon name="min" /></button>
        <button className="icon-btn sq close" aria-label="Close" onClick={props.close}><Icon name="x" /></button>
      </div>
    </div>
  )
}
