import { useApp } from '../components/context'
import { useScan } from '../components/data'
import { ErrorCard, Skel, StatusPill, partName, timeText } from '../components/bits'
import { Icon } from '../components/Icon'

const CARD_CLASS: Record<string, [string, string]> = {
  Processor: ['p-cpu', 'chip'], Graphics: ['p-gpu', 'gpu'], 'Wi-Fi & Bluetooth': ['p-wifi', 'wifi'], Audio: ['p-audio', 'sound']
}

export function CheckMain(): React.JSX.Element {
  const { go } = useApp()
  const [res, rescan] = useScan()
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
