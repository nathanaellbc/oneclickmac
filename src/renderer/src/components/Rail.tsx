import { useRef } from 'react'
import { Icon } from './Icon'
import { ORDER, type ScreenId } from './context'
import { useSlider } from './motion'

export interface RailStep { id: ScreenId; label: string; icon: string; sub?: string }

export function Rail(props: {
  steps: RailStep[]
  extra: RailStep[]
  current: ScreenId
  go(id: ScreenId): void
  theme: 'light' | 'dark'
  themeReady: boolean
  setTheme(t: 'light' | 'dark', e: React.MouseEvent): void
}): React.JSX.Element {
  const nav = useRef<HTMLElement>(null)
  const ind = useRef<HTMLSpanElement>(null)
  useSlider(nav, ind, '.step.now', 'y', [props.current])
  const idx = ORDER.indexOf(props.current)
  const step = (s: RailStep): React.JSX.Element => {
    const i = ORDER.indexOf(s.id)
    const now = s.id === props.current
    const done = i > -1 && idx > -1 && i < idx
    return (
      <button key={s.id} className={`step sq${now ? ' now' : ''}${done ? ' done' : ''}`} aria-current={now ? 'step' : undefined} onClick={() => props.go(s.id)}>
        <span className="dot sq"><Icon name={s.icon} /></span>
        <span>{s.label}{s.sub ? <small>{s.sub}</small> : null}</span>
      </button>
    )
  }
  return (
    <nav className="rail drag" aria-label="Install steps" ref={nav}>
      <span className="rail-ind sq" ref={ind} aria-hidden="true" />
      <div className="mark">
        <svg viewBox="0 0 40 40" aria-hidden="true"><rect x="1" y="1" width="38" height="38" rx="13" fill="#1660ff" className="sq" /><circle cx="20" cy="20" r="9.5" fill="none" stroke="#fff" strokeWidth="3.2" /><circle cx="20" cy="20" r="3.4" fill="#c6f432" /></svg>
        <b>oneclickmac</b>
      </div>
      {props.steps.map(step)}
      <hr />
      {props.extra.map(step)}
      <div className="theme sq" role="group" aria-label="Theme">
        <span className="knob sq" aria-hidden="true" />
        {(['dark', 'light'] as const).map((t) => (
          <button key={t} className="sq" aria-pressed={props.theme === t} disabled={!props.themeReady} onClick={(e) => props.setTheme(t, e)}>
            <Icon name={t === 'dark' ? 'moon' : 'sun'} />{t === 'dark' ? 'Dark' : 'Light'}
          </button>
        ))}
      </div>
    </nav>
  )
}
