import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { JobEvent } from '../../../shared/types'
import { useApp } from './context'
import { toError } from './store'
import { Icon } from './Icon'

export interface Check { id: string; label: React.ReactNode }
interface Props {
  title: string
  lede: React.ReactNode
  /** What will happen, in order, in words. */
  steps?: React.ReactNode
  /** The exact commands (dry run), behind "Show the commands". */
  script?: string
  /** The word to type; none for steps that change nothing on a disk. */
  word?: string
  /** Boxes that must be ticked first (a BitLocker key, unplugging other sticks). */
  checks?: Check[]
  runLabel: string
  /** Why Run can't be pressed yet (nothing picked). */
  blocked?: string
  /** A step that can stop safely part-way (a download) shows Stop while it runs. */
  stoppable?: boolean
  run(word: string, checked: Record<string, boolean>): Promise<unknown>
  onDone(result: unknown): void
  onClose(): void
}

/** The last lines and progress of the running change. */
export function useJobFeed(): { lines: JobEvent[]; pct: number | null; reset(): void } {
  const { api } = useApp()
  const [lines, setLines] = useState<JobEvent[]>([])
  const [pct, setPct] = useState<number | null>(null)
  useEffect(() => api.onJob((e) => {
    if (e.type === 'progress') setPct(e.pct ?? null)
    if (e.type === 'step' || e.type === 'ok' || e.type === 'text' || (e.type === 'progress' && e.text)) setLines((l) => {
      // progress lines replace each other; steps stack
      const keep = e.type === 'progress' && l.at(-1)?.type === 'progress' ? l.slice(0, -1) : l
      return [...keep.slice(-7), e]
    })
  }), [api])
  return { lines, pct, reset: () => { setLines([]); setPct(null) } }
}

export function Confirm(p: Props): React.JSX.Element | null {
  const { api } = useApp()
  const [typed, setTyped] = useState('')
  const [checked, setChecked] = useState<Record<string, boolean>>({})
  const [state, setState] = useState<'ask' | 'running' | 'done' | 'failed'>('ask')
  const [error, setError] = useState('')
  const [showScript, setShowScript] = useState(false)
  const feed = useJobFeed()
  const input = useRef<HTMLInputElement>(null)
  const result = useRef<unknown>(null)
  const host = document.querySelector('.app')
  const ready = !p.blocked && (!p.word || typed.trim() === p.word) && (p.checks ?? []).every((c) => checked[c.id])
  useEffect(() => { input.current?.focus() }, [])
  useEffect(() => {
    const k = (e: KeyboardEvent): void => { if (e.key === 'Escape' && state !== 'running') p.onClose() }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  }, [state, p])

  const go = (): void => {
    if (!ready || state === 'running') return
    feed.reset(); setState('running'); setError('')
    p.run(typed.trim(), checked).then(
      (r) => { result.current = r; setState('done') },
      (e) => { setError(toError(e).reason); setState('failed') }
    )
  }
  const body = (
    <div className="sheet-wrap" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && state !== 'running') p.onClose() }}>
      <div className="sheet sq" role="dialog" aria-modal="true" aria-label={p.title}>
        <div className="sheet-h"><h2 className="h2">{state === 'done' ? 'Done' : p.title}</h2>
          {state !== 'running' ? <button className="icon-btn sq" aria-label="Close" onClick={p.onClose}><Icon name="x" /></button> : null}</div>
        {state === 'ask' ? (
          <>
            <p className="lede" style={{ margin: 0 }}>{p.lede}</p>
            {p.steps}
            {p.script ? (
              <div>
                <button className="link" aria-expanded={showScript} onClick={() => setShowScript((s) => !s)}>{showScript ? 'Hide the commands' : 'Show the commands'}</button>
                {showScript ? <pre className="script sq" tabIndex={0}>{p.script}</pre> : null}
              </div>
            ) : null}
            {(p.checks ?? []).map((c) => (
              <label key={c.id} className="tick"><input type="checkbox" checked={!!checked[c.id]} onChange={(e) => setChecked((x) => ({ ...x, [c.id]: e.target.checked }))} /><span>{c.label}</span></label>
            ))}
            {p.word ? (
              <label className="word"><span>Type <b>{p.word}</b> to go ahead</span>
                <input ref={input} className="sq" value={typed} spellCheck={false} autoComplete="off" aria-label={`Type ${p.word} to go ahead`} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') go() }} />
              </label>
            ) : null}
            {p.blocked ? <p className="small" style={{ margin: 0 }}>{p.blocked}</p> : null}
            <div className="actions"><button className="btn sq" onClick={p.onClose}>Cancel</button><button className="go sq" disabled={!ready} onClick={go}>{p.runLabel}<Icon name="arrow" /></button></div>
          </>
        ) : (
          <>
            {feed.pct !== null && state === 'running' ? <div className="prog" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={feed.pct}><i style={{ width: `${feed.pct}%` }} /></div> : null}
            <ol className="feed" aria-live="polite">
              {feed.lines.map((l, i) => <li key={i} className={l.type}>{l.type === 'ok' ? <Icon name="check" /> : l.type === 'step' ? <span className="dot" /> : null}<span>{l.text}</span></li>)}
              {state === 'running' && !feed.lines.length ? <li className="step"><span className="dot" /><span>Starting…</span></li> : null}
            </ol>
            {state === 'failed' ? <div className="err" role="alert"><Icon name="alert" /><div><b>Stopped</b><p>{error}</p></div></div> : null}
            <div className="actions">
              {state === 'running' ? (p.stoppable ? <button className="btn sq" onClick={() => void api.cancelJob()}><Icon name="pause" />Stop</button> : <span className="small">Don’t close oneclickmac or turn the PC off.</span>) : <span />}
              {state === 'done' ? <button className="go sq" onClick={() => p.onDone(result.current)}>Continue<Icon name="arrow" /></button> : null}
              {state === 'failed' ? <button className="btn sq" onClick={p.onClose}>Close</button> : null}
            </div>
          </>
        )}
      </div>
    </div>
  )
  return host ? createPortal(body, host) : body
}
