import { useApp, PHASE1 } from '../components/context'
import { useChosen, useVersions } from '../components/data'
import { ErrorCard, Skel } from '../components/bits'
import { Icon } from '../components/Icon'
import { gb } from '../../../shared/format'

const CHUNKS = 192

export function DownloadMain(): React.JSX.Element {
  const { go, toast } = useApp()
  const [res, reload] = useVersions()
  const v = useChosen()
  const from = v ? v.url.replace(/^https?:\/\//, '').replace(/[^/]+\/InstallAssistant\.pkg$/, '…') : ''
  return (
    <>
      <div className="head"><div><h1 className="h1">Download macOS from Apple.</h1>
        <p className="lede">The full installer goes onto the INSTALL partition, so macOS Recovery never needs the internet. It resumes if the connection drops or the PC restarts.</p></div></div>
      {res.status === 'error' && !v ? <ErrorCard title="No macOS picked yet" error={res.error} retry={reload} /> : null}
      <div className="panel sq">
        <div className="dl-top">
          <div className="pct num"><span>0</span><small>%</small></div>
          <div className="dl-facts num"><span><b>0 GB</b>of {v ? gb(v.sizeBytes) : '…'}</span><span><b>—</b>speed</span><span><b>Not started</b>status</span></div>
          <button className="btn sq" disabled={!v} onClick={() => toast(PHASE1)}><Icon name="down" /><span>Start download</span></button>
        </div>
        <div className="chunks" aria-label="Download pieces">{Array.from({ length: CHUNKS }, (_, i) => <i key={i} />)}</div>
        <span className="lede" style={{ margin: 0 }}>Each piece is checked against Apple’s integrity data as it lands. Dark blue = checked.</span>
      </div>
      <div className="panel sq">
        {v ? (
          <dl className="src">
            <dt>File</dt><dd><b>InstallAssistant.pkg</b>, {v.name} {v.version} ({v.build})</dd>
            <dt>Size</dt><dd className="num">{v.sizeBytes.toLocaleString('en-US')} bytes</dd>
            <dt>From</dt><dd><code>{from}</code></dd>
            <dt>Apple’s digest</dt><dd><code>{v.sha1 ? `SHA-1 ${v.sha1}` : 'Apple lists no SHA-1 for this file. Its integrity data still checks every piece.'}</code></dd>
            <dt>Saving to</dt><dd>INSTALL partition (exFAT, 20 GB)</dd>
          </dl>
        ) : <Skel h={130} />}
      </div>
      <div className="actions"><button className="btn sq" onClick={() => toast(PHASE1)}><Icon name="folder" />I already have it</button><button className="go sq" onClick={() => go('restart')}>Continue<Icon name="arrow" /></button></div>
    </>
  )
}

export function DownloadSide(): React.JSX.Element {
  return (
    <>
      <div className="side-h"><h2>Checks</h2><span>0 of 3</span></div>
      <ul className="list">
        <li className="card sq"><span className="ix skip sq">1</span><span className="t"><b>Each piece, while downloading</b><span>Against Apple’s integrity data for this file</span></span></li>
        <li className="card sq"><span className="ix skip sq">2</span><span className="t"><b>Whole file, when it’s done</b><span>Size and SHA-1 against Apple’s catalog</span></span></li>
        <li className="card sq"><span className="ix skip sq">3</span><span className="t"><b>Apple’s signature, in Recovery</b><span><code>pkgutil --check-signature</code> must show Apple Root CA</span></span></li>
      </ul>
      <p className="small">Why offline: macOS Recovery can’t reach the internet on this PC without a cable, so it gets the full installer from disk instead.</p>
    </>
  )
}
