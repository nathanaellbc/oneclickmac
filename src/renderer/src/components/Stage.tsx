import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { reduceMotion, stagger } from './motion'

/** One screen at a time: the old one blurs out while the new one rises in, as in the mockup. */
export function Stage<K extends string>(props: { current: K; render(id: K): React.ReactNode; className: string; dataAttr: string }): React.JSX.Element {
  const [leaving, setLeaving] = useState<K | null>(null)
  const prev = useRef(props.current)
  useEffect(() => {
    if (prev.current === props.current) return
    const old = prev.current
    prev.current = props.current
    if (reduceMotion()) return
    setLeaving(old)
    const t = setTimeout(() => setLeaving(null), 260)
    return () => clearTimeout(t)
  }, [props.current])
  return (
    <>
      {leaving && leaving !== props.current ? <Pane key={`out-${leaving}`} cls={`${props.className} out`} attr={props.dataAttr} id={leaving} leaving>{props.render(leaving)}</Pane> : null}
      <Pane key={props.current} cls={`${props.className} in`} attr={props.dataAttr} id={props.current}>{props.render(props.current)}</Pane>
    </>
  )
}

function Pane(p: { cls: string; attr: string; id: string; leaving?: boolean; children: React.ReactNode }): React.JSX.Element {
  const ref = useRef<HTMLElement>(null)
  useLayoutEffect(() => { stagger(ref.current); if (ref.current) ref.current.scrollTop = 0 })
  return <section ref={ref} className={p.cls} aria-hidden={p.leaving || undefined} inert={p.leaving || undefined} {...{ [`data-${p.attr}`]: p.id }}>{p.children}</section>
}
