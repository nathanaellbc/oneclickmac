import './styles/app.css'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { flushSync } from 'react-dom'
import type { OcmApi } from '../../shared/types'
import { gb } from '../../shared/format'
import { AppCtx, type Ctx, type ScreenId, type Shared } from './components/context'
import { Sprite, Icon } from './components/Icon'
import { Rail, type RailStep } from './components/Rail'
import { TopBar } from './components/TopBar'
import { Stage } from './components/Stage'
import { useToastState } from './components/Toast'
import { reduceMotion } from './components/motion'
import { SCREENS } from './screens/registry'
import { Store, useStoreRes } from './components/store'
import { loadScan, versionsKey } from './components/data'

type Theme = 'light' | 'dark'
interface LogLine { at: string; text: string }

export default function App({ api }: { api: OcmApi }): React.JSX.Element {
  const [current, setCurrent] = useState<ScreenId>('check')
  const [logOpen, setLogOpen] = useState(false)
  const [theme, setThemeState] = useState<Theme>('light')
  const [log, setLog] = useState<LogLine[]>([])
  const [toastEl, toastRaw] = useToastState()
  const [sharedState, setSharedState] = useState<Omit<Shared, 'scan'>>({ version: null, macGB: 120, candidateId: null, settings: null })
  const [store] = useState(() => new Store())
  const [scanRes] = useStoreRes(store, 'scan', loadScan(api))
  const [versionsRes] = useStoreRes(store, versionsKey(scanRes), () => api.versions())
  const shared: Shared = useMemo(() => ({ ...sharedState, scan: scanRes.value ?? null }), [sharedState, scanRes.value])

  const note = useCallback((text: string) => setLog((l) => [...l.slice(-199), { at: new Date().toLocaleTimeString([], { hour12: false }), text }]), [])
  const toast = useCallback((m: string) => { toastRaw(m); note(m) }, [toastRaw, note])
  const setShared = useCallback((patch: Partial<Shared>) => setSharedState((s) => ({ ...s, ...patch })), [])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- writes the activity log, an outside record, once per failed scan
    if (scanRes.status === 'error') note(`scan: ${scanRes.error.reason}`)
  }, [scanRes, note])
  useEffect(() => {
    const list = versionsRes.value?.versions
    if (!list) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- picks the recommended macOS once the list arrives; the user can change it after
    setSharedState((s) => (s.version && list.some((x) => x.allowed && x.productId === s.version!.productId) ? s : { ...s, version: list.find((x) => x.recommended) ?? null }))
  }, [versionsRes.value])
  const go = useCallback((id: ScreenId) => { setCurrent(id); setLogOpen(false) }, [])

  useEffect(() => {
    let live = true
    api.settings().then((s) => { if (!live) return; setShared({ settings: s }); setThemeState(s.theme); document.documentElement.dataset.theme = s.theme }).catch((e) => note(`settings: ${e?.reason ?? e}`))
    return () => { live = false }
  }, [api, setShared, note])

  const setTheme = (t: Theme, e: React.MouseEvent): void => {
    if (t === theme) return
    const apply = (): void => { document.documentElement.dataset.theme = t; setThemeState(t) }
    const doc = document as Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void> } }
    if (!doc.startViewTransition || reduceMotion()) apply()
    else {
      const x = e.clientX, y = e.clientY, r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))
      doc.startViewTransition(() => flushSync(apply)).ready.then(() =>
        document.documentElement.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] }, { duration: 700, easing: 'cubic-bezier(.16,1,.3,1)', pseudoElement: '::view-transition-new(root)' }))
    }
    if (shared.settings) {
      const s = { ...shared.settings, theme: t }
      setShared({ settings: s })
      void api.saveSettings(s)
    }
  }

  const v = shared.version
  const steps: RailStep[] = [
    { id: 'check', label: 'Check this PC', icon: 'scan', sub: scanRes.status === 'loading' ? 'Scanning…' : shared.scan ? 'Done' : scanRes.status === 'error' && scanRes.error.kind === 'setup' ? 'Add 1401 first' : 'Not scanned yet' },
    { id: 'macos', label: 'Pick macOS', icon: 'screen', sub: v ? `${v.name.replace(/^macOS /, '')} ${v.version}` : undefined },
    { id: 'room', label: 'Make room', icon: 'disk', sub: `${shared.macGB} GB for macOS` },
    { id: 'usb', label: 'USB stick', icon: 'usb' },
    { id: 'download', label: 'Download macOS', icon: 'down', sub: v ? `${gb(v.sizeBytes)} from Apple` : undefined },
    { id: 'restart', label: 'Restart and install', icon: 'restart', sub: 'One command in Recovery' }
  ]
  const extra: RailStep[] = [
    { id: 'efi', label: 'EFI backups', icon: 'backup' },
    { id: 'settings', label: 'Settings', icon: 'gear' }
  ]
  const needsDriver = shared.scan?.cards.some((c) => c.status === 'extra')
  const verdict = scanRes.status === 'error' && !shared.scan ? (scanRes.error.kind === 'setup' ? <>Add 1401 to check this PC.</> : <>The scan stopped. See Check this PC.</>) : !shared.scan ? <>Checking this PC…</> : v
    ? <>This PC can run <b>{v.name} {v.version}</b>.{needsDriver ? ' One part needs an extra driver after setup.' : ''}</>
    : <>Scan done. Pick a macOS version next.</>

  const ctx: Ctx = useMemo(() => ({ api, go, toast, shared, setShared, store }), [api, go, toast, shared, setShared, store])

  return (
    <AppCtx.Provider value={ctx}>
      <Sprite />
      <div className="app sq">
        <Rail steps={steps} extra={extra} current={current} go={go} theme={theme} themeReady={!!shared.settings} setTheme={setTheme} />
        <main className="main">
          <TopBar verdict={verdict} ok={!!shared.scan} logOpen={logOpen} toggleLog={() => setLogOpen((o) => !o)} minimize={() => api.minimize()} close={() => api.close()} />
          <div className="stage">
            <Stage current={current} className="screen" dataAttr="screen" render={(id) => SCREENS[id].main()} />
          </div>
        </main>
        <aside className="side">
          <Stage current={logOpen ? 'log' : current} className="sp" dataAttr="side" render={(id) => (id === 'log' ? <LogPanel log={log} open={() => api.openPath('%LOCALAPPDATA%\\oneclickmac\\logs')} /> : SCREENS[id as ScreenId].side())} />
        </aside>
      </div>
      {toastEl}
    </AppCtx.Provider>
  )
}

function LogPanel({ log, open }: { log: LogLine[]; open(): void }): React.JSX.Element {
  return (
    <>
      <div className="side-h"><h2>Log</h2><span>this session</span></div>
      <pre className="log">{log.length ? log.map((l, i) => <span key={i}><span className="d">{l.at}</span> {l.text}{'\n'}</span>) : <span className="d">Nothing yet.</span>}</pre>
      <div style={{ padding: '0 14px 16px' }}><button className="btn sq" onClick={open}><Icon name="folder" />Open the logs folder</button></div>
    </>
  )
}
