import { useApp } from '../components/context'
import { useChosen, useExtraGpu, useVersions } from '../components/data'
import { ErrorCard, Skel, dateText, shortGpu } from '../components/bits'
import { Icon } from '../components/Icon'
import { gb, macosOf } from '../../../shared/format'
import type { MacVersion } from '../../../shared/types'

const NOT_ASKED = /^1401 was not asked about/
const short = (v: MacVersion): string => `${v.name.replace(/^macOS\s+(\d+\s+)?/, '')} ${v.version}`

export function PickMain(): React.JSX.Element {
  const { go, toast, setShared } = useApp()
  const [res, reload] = useVersions()
  const chosen = useChosen()
  const gpu = useExtraGpu()
  const list = res.value?.versions ?? []
  const catalog = res.value?.catalog
  // Only versions older than macOS 15 (which 1401 never plans) fold into one card; a newer unasked one stays on its own.
  const isOlder = (v: MacVersion): boolean => !v.allowed && !!v.reason && NOT_ASKED.test(v.reason) && v.darwin < 24
  const shown = list.filter((v) => !isOlder(v))
  const older = list.filter(isOlder)
  const blockedToast = (v: { reason?: string }): void => toast(gpu ? `Not available with the ${shortGpu(gpu)}` : v.reason ?? 'Not available on this PC')
  const why = (v: MacVersion): React.ReactNode => {
    if (!v.allowed) return v.reason
    if (v.recommended) return <><span className="pill-tag t-ok" style={{ marginBottom: 6 }}><Icon name="check" />Recommended</span><br />{gpu && v.darwin === 24 ? 'The NVIDIA driver has had its longest testing here.' : '1401’s pick for this PC.'}</>
    return gpu ? 'Works with the NullMoth driver. Newer and less tested on NVIDIA cards.' : 'Allowed by 1401 for this PC.'
  }
  const fresh = catalog && new Date(catalog.fetchedAt).toDateString() === new Date().toDateString()
  return (
    <>
      <div className="head"><div><h1 className="h1">Which macOS?</h1>
        <p className="lede">The list comes from Apple’s software catalog, read {catalog && !fresh ? dateText(catalog.fetchedAt) : 'today'}.{gpu ? ` Your ${shortGpu(gpu)} decides what’s possible: the NullMoth driver exists for macOS 15 and 26 only.` : ''}</p></div></div>
      {res.status === 'error' ? <ErrorCard title="No macOS list" error={res.error} retry={reload} /> : null}
      {catalog?.fromCache ? <div className="note warn sq"><Icon name="alert" /><span>Apple’s catalog couldn’t be reached, so this is the list saved on {dateText(catalog.fetchedAt)}. <button className="btn sq" onClick={reload}>Try again</button></span></div> : null}
      <div className="versions" role="radiogroup" aria-label="macOS version">
        {res.status === 'loading' && !list.length ? [0, 1, 2, 3].map((i) => <div key={i} className="ver sq" aria-hidden="true"><Skel h={16} w="50%" /><Skel h={30} w="60%" /><Skel h={40} /></div>) : null}
        {shown.map((v) => {
          const on = !!chosen && v.productId === chosen.productId
          return (
            <button key={v.productId} className="ver sq" role="radio" aria-checked={on} aria-disabled={!v.allowed || undefined} tabIndex={v.allowed ? 0 : -1}
              onClick={() => (v.allowed ? setShared({ version: v }) : blockedToast(v))}>
              <span className="top"><span className="vnum">macOS {v.version}</span>{v.allowed ? <span className="radio" /> : <span className="pill-tag t-no"><Icon name="x" />Not for this PC</span>}</span>
              <span className="vname">{v.name.replace(/^macOS\s+(\d+\s+)?/, '')}</span>
              <span className="vmeta"><span>Build {v.build}</span><span className="num">{gb(v.sizeBytes)}</span></span>
              <span className="vwhy">{why(v)}</span>
            </button>
          )
        })}
        {older.length ? (
          <button className="ver sq" role="radio" aria-checked={false} aria-disabled tabIndex={-1} onClick={() => blockedToast(older[0])}>
            <span className="top"><span className="vnum">{macosOf(older[0].darwin)} and older</span><span className="pill-tag t-no"><Icon name="x" />Not for this PC</span></span>
            <span className="vname">{older[0].name.replace(/^macOS\s+/, '')}…</span>
            <span className="vmeta"><span>{older.slice(1).map((v) => v.name.replace(/^macOS\s+/, '')).join(', ')}</span></span>
            <span className="vwhy">{gpu ? 'The NVIDIA driver doesn’t load on these, and macOS has no other driver for this card.' : older[0].reason}</span>
          </button>
        ) : null}
      </div>
      <div className="actions"><button className="btn sq" onClick={() => go('check')}>Back</button>
        <button className="go sq" disabled={!chosen} onClick={() => { if (chosen) setShared({ version: chosen }); go('room') }}>Use {chosen ? short(chosen) : 'this version'}<Icon name="arrow" /></button></div>
    </>
  )
}

export function PickSide(): React.JSX.Element {
  const v = useChosen()
  return (
    <>
      <div className="side-h"><h2>Your pick sets</h2></div>
      <ul className="list">
        <li className="card sq"><span className="ix sq">1</span><span className="t"><b>The EFI</b><span>Built for {v ? `Darwin ${v.darwin} (${macosOf(v.darwin)})` : 'the version you pick'}</span></span></li>
        <li className="card sq"><span className="ix sq">2</span><span className="t"><b>The NVIDIA driver package</b><span>NullMoth 2.6.3 for {v ? macosOf(v.darwin) : 'that version'}</span></span></li>
        <li className="card sq"><span className="ix sq">3</span><span className="t"><b>The installer download</b><span>{v ? `${gb(v.sizeBytes)} from Apple` : 'From Apple'}</span></span></li>
        <li className="card sq"><span className="ix sq">4</span><span className="t"><b>The recovery image on the stick</b><span>Rewritten if it doesn’t match</span></span></li>
      </ul>
      <p className="small">Changing your mind later means a new EFI and a new download, so pick the one you’ll keep.</p>
    </>
  )
}
