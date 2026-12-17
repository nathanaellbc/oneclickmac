import { useEffect, useLayoutEffect, useRef } from 'react'

export const reduceMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
export const easeOut = (t: number): number => (t === 1 ? 1 : 1 - Math.pow(2, -10 * t))

/** Number your children for the staggered `rise` entrance (--i), as the mockup does. */
export function stagger(root: HTMLElement | null): void {
  if (!root) return
  Array.from(root.children).forEach((el, i) => (el as HTMLElement).style.setProperty('--i', String(i)))
}

/** Tween a number with the exponential ease-out; returns a cancel function. */
export function tween(from: number, to: number, ms: number, paint: (v: number) => void): () => void {
  if (reduceMotion() || typeof requestAnimationFrame !== 'function') { paint(to); return () => {} }
  const t0 = performance.now()
  let raf = 0
  const tick = (n: number): void => {
    const t = Math.min(1, (n - t0) / ms)
    paint(from + (to - from) * easeOut(t))
    if (t < 1) raf = requestAnimationFrame(tick)
  }
  raf = requestAnimationFrame(tick)
  return () => cancelAnimationFrame(raf)
}

/** Slide an absolutely-positioned indicator to the selected element of a group. */
export function useSlider(
  group: React.RefObject<HTMLElement | null>,
  ind: React.RefObject<HTMLElement | null>,
  selector: string,
  axis: 'x' | 'y',
  deps: unknown[]
): void {
  const move = useRef<() => void>(() => {})
  // The latest measuring function, set before the effects below run (layout effects run first).
  useLayoutEffect(() => { move.current = () => {
    const g = group.current, i = ind.current
    if (!g || !i) return
    const b = g.querySelector<HTMLElement>(selector)
    if (!b || !b.offsetWidth) { i.style.opacity = '0'; return }
    i.style.opacity = '1'
    if (axis === 'y') { i.style.height = `${b.offsetHeight}px`; i.style.transform = `translateY(${b.offsetTop}px)` }
    else { i.style.width = `${b.offsetWidth}px`; i.style.transform = `translateX(${b.offsetLeft}px)` }
  } })
  useEffect(() => { move.current() }, deps) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const g = group.current
    if (!g || typeof ResizeObserver !== 'function') return
    const ro = new ResizeObserver(() => move.current())
    ro.observe(g)
    void document.fonts?.ready.then(() => move.current())
    return () => ro.disconnect()
  }, [group])
}
