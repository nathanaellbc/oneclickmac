import { useCallback, useRef, useState } from 'react'

export function useToastState(): [React.JSX.Element, (msg: string) => void] {
  const [msg, setMsg] = useState('')
  const [show, setShow] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const toast = useCallback((m: string) => {
    setMsg(m)
    setShow(true)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setShow(false), 2400)
  }, [])
  return [<div key="toast" className={`toast${show ? ' show' : ''}`} role="status">{msg}</div>, toast]
}
