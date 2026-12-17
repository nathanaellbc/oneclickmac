import { useApp } from '../components/context'
import { useState } from 'react'
import { use1401, useScan } from '../components/data'
import { useJobFeed } from '../components/Confirm'
import type { AppError } from '../../../shared/envelope'
import { ErrorCard, Skel, StatusPill, partName, timeText } from '../components/bits'
import { Icon } from '../components/Icon'

const CARD_CLASS: Record<string, [string, string]> = {
  Processor: ['p-cpu', 'chip'], Graphics: ['p-gpu', 'gpu'], 'Wi-Fi & Bluetooth': ['p-wifi', 'wifi'], Audio: ['p-audio', 'sound']
}

/** First run: 1401 isn't inside oneclickmac's installer, so the user gets it from NullMoth and picks the zip here. */
function Add1401(p: { added(): void }): React.JSX.Element {
  const { api, store, toast } = useApp()
  const [e] = use1401()
  const want = e.value?.supported ?? '3.4.1'
  const [state, setState] = useState<'idle' | 'running' | 'failed'>('idle')
  const [error, setError] = useState('')
  const feed = useJobFeed()
  const choose = async (): Promise<void> => {
    feed.reset(); setState('running'); setError('')
    try {
      const r = await api.import1401()
      if (!r) { setState('idle'); return }
      store.load('engine1401', () => api.engine1401(), true)
      toast(`1401 ${r.version ?? ''} added`.replace('  ', ' '))
      p.added()
    } catch (err) {
      setError((err as AppError)?.reason ?? String(err)); setState('failed')
    }
  }
  return (
    <>
      <div className="head">
        <div>
          <h1 className="h1">First, add 1401.</h1>
          <p className="lede">oneclickmac uses 1401 by NullMoth to read this PC and build its EFI. 1401 and its NVIDIA driver come from NullMoth, so you download them from 1401’s own page. Nothing on the PC is changed.</p>
        </div>
      </div>
      <div className="panel sq">
        <ol className="route">
          <li>
            <span className="n sq">1</span>
            <div>
              <h2>Download 1401 for Windows</h2>
              <p>On 1401’s releases page, download <code>1401-Windows-{want}.zip</code>. Leave it zipped.</p>
              <button className="btn sq" style={{ marginTop: 10 }} onClick={() => void api.open1401Releases()}><Icon name="arrow" />Open 1401’s releases</button>
            </div>
          </li>
          <li>
            <span className="n sq">2</span>
            <div>
              <h2>Choose the zip</h2>
              <p>oneclickmac checks it against 1401 {want}’s SHA-256 and every file against 1401’s own list, then keeps it next to oneclickmac.</p>
              <button className="btn sq" style={{ marginTop: 10 }} disabled={state === 'running'} onClick={() => void choose()}><Icon name="plus" />{state === 'running' ? 'Adding 1401…' : 'Choose the zip…'}</button>
            </div>
          </li>
        </ol>
        {state === 'running' ? (
          <>
            {feed.pct !== null ? <div className="prog" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={feed.pct}><i style={{ width: `${feed.pct}%` }} /></div> : null}
            <ol className="feed" aria-live="polite">
              {feed.lines.map((l, i) => <li key={i} className={l.type}>{l.type === 'ok' ? <Icon name="check" /> : l.type === 'step' ? <span className="dot" /> : null}<span>{l.text}</span></li>)}
            </ol>
          </>
        ) : null}
      </div>
      {state === 'failed' ? <ErrorCard title="1401 wasn’t added" error={{ kind: 'app', reason: error }} retry={() => void choose()} retryLabel="Try again" /> : null}
    </>
  )
}

export function CheckMain(): React.JSX.Element {
  const { go } = useApp()
  const [res, rescan] = useScan()
  if (res.status === 'error' && res.error.kind === 'setup') return <Add1401 added={rescan} />
  return <CheckScan res={res} rescan={rescan} go={go} />
}

function CheckScan({ res, rescan, go }: { res: ReturnType<typeof useScan>[0]; rescan(): void; go: ReturnType<typeof useApp>['go'] }): React.JSX.Element {
  const scan = res.value
  const busy = res.status === 'loading'
  const none = scan && scan.darwinChosen === 0
  return (
    <>
      <div className="head">
        <div>
          <h1 className="h1">{!scan ? (busy ? 'Checking this PC…' : 'The scan stopped.') : none ? 'This PC can’t run macOS yet.' : 'This PC can run macOS.'}</h1>
          <p className="lede">{busy ? 'Scanning the hardware and the firmware’s ACPI tables. About a minute. Nothing on the PC is changed.' : '1401 read the hardware and the firmware’s ACPI tables, then picked a driver for every part. Nothing on the PC was changed.'}</p>
        </div>
        {res.status === 'error' ? null : <button className="btn sq" disabled={busy} onClick={rescan}><Icon name="scan" />{busy ? 'Scanning…' : 'Scan again'}</button>}
      </div>
      {res.status === 'error' ? <ErrorCard title="1401 stopped before the scan finished" error={res.error} retry={rescan} retryLabel="Scan again" /> : null}
      {none && !busy ? <ErrorCard title="1401 didn’t offer any macOS for this PC" error={{ kind: 'engine', reason: scan.notices.join('\n') || '1401 gave no reason.' }} retry={rescan} retryLabel="Scan again" /> : null}
      <div className="parts">
        {scan
          ? scan.cards.map((c) => {
              const [cls, icon] = CARD_CLASS[c.part] ?? ['p-cpu', 'chip']
              return (
                <article key={c.part} className={`part ${cls} sq`}>
                  <span className="k"><Icon name={icon} />{c.part}</span>
                  <span className="v">{partName(c.name)}</span>
                  {c.status === 'extra' ? <span className="pill-tag"><Icon name="plus" />NullMoth driver</span> : c.status === 'no' ? <span className="pill-tag t-no"><Icon name="x" />Not supported</span> : null}
                  <span className="s">{c.detail}</span>
                </article>
              )
            })
          : res.status !== 'error' ? [0, 1, 2, 3].map((i) => <div key={i} className="part sq" aria-hidden="true"><Skel h={14} w="45%" /><Skel h={46} w="80%" /><Skel h={34} /></div>) : null}
      </div>
      {scan ? (
        <div className="panel sq">
          <h2 className="h2">Everything else</h2>
          <table className="hw">
            <thead><tr><th>Part</th><th>What macOS uses</th><th></th></tr></thead>
            <tbody>
              {scan.rows.map((r) => (
                <tr key={r.part + r.name}><td>{r.part}</td><td><b>{r.name}</b><span className="sub">{r.detail}</span></td><td><StatusPill s={r.status} /></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <div className="actions">
        <span className="lede" style={{ margin: 0 }}>{scan ? 'Report saved. Nothing was sent anywhere.' : ''}</span>
        <button className="go sq" disabled={!scan || !!none} onClick={() => go('macos')}>Pick macOS<Icon name="arrow" /></button>
      </div>
    </>
  )
}

export function CheckSide(): React.JSX.Element {
  const [res] = useScan()
  const scan = res.value
  return (
    <>
      <div className="side-h"><h2>What the scan read</h2><span>{scan ? timeText(scan.at) : res.status === 'loading' ? 'scanning…' : ''}</span></div>
      <ul className="list">
        <li className="card sq"><span className="ix sq"><Icon name="chip" style={{ width: 15 }} /></span><span className="t"><b>Hardware report</b><span>Report.json from Hardware-Sniffer</span></span></li>
        <li className="card sq"><span className="ix sq"><Icon name="bios" style={{ width: 15 }} /></span><span className="t"><b>ACPI tables</b><span>DSDT, APIC and the rest, read from the firmware</span></span></li>
        <li className="card sq"><span className="ix sq"><Icon name="lock" style={{ width: 15 }} /></span><span className="t"><b>BIOS settings</b><span>Checked again on the last step, before you restart</span></span></li>
      </ul>
      {scan?.notices.length ? (
        <>
          <div className="side-h"><h2>Notes from 1401</h2></div>
          <pre className="log">{scan.notices.map((n, i) => <span key={i}>{/^NullMoth driver:/.test(n) ? <span className="g">✓</span> : <span className="y">!</span>} {n}{'\n'}</span>)}</pre>
        </>
      ) : null}
      <p className="credit">Built on <a href="https://github.com/nullmoth/1401" target="_blank" rel="noreferrer">1401</a> by NullMoth.</p>
    </>
  )
}
