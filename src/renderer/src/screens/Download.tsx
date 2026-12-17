import { useState } from 'react'
import { useApp } from '../components/context'
import { useChosen, useReadAgainOnOpen, useRes, useVersions } from '../components/data'
import { ErrorCard, Skel } from '../components/bits'
import { Icon } from '../components/Icon'
import { useJobFeed } from '../components/Confirm'
import { toError, type Res } from '../components/store'
import { gb } from '../../../shared/format'
import type { InstallerState } from '../../../shared/types'

const CHUNKS = 192

export function useInstaller(): [Res<InstallerState>, () => void] {
  const { api } = useApp()
  return useRes('installer', () => api.installerState())
}

export function DownloadMain(): React.JSX.Element {
  const { api, go, store, toast } = useApp()
  const [res, reload] = useVersions()
  const [inst, reloadInst] = useInstaller()
  useReadAgainOnOpen(inst, reloadInst)
  const v = useChosen()
  const feed = useJobFeed()
  const [running, setRunning] = useState(false)
  const [failed, setFailed] = useState('')
  const s = inst.value
  const ready = !!(s?.ready && v && s.ready.productId === v.productId)
  const other = s?.ready && v && s.ready.productId !== v.productId ? s.ready : null
  const pct = ready ? 100 : running && feed.pct !== null ? feed.pct : s?.partialBytes && v ? Math.floor((s.partialBytes / v.sizeBytes) * 100) : 0
  const latest = [...feed.lines].reverse().find((l) => l.type === 'progress')?.text ?? ''
  const [doneText, speed] = latest.split(' · ')
  const from = v ? v.url.replace(/^https?:\/\//, '').replace(/[^/]+\/InstallAssistant\.pkg$/, '…') : ''
  const status = ready ? 'Checked' : running ? (feed.lines.at(-1)?.text.startsWith('Checking the whole') ? 'Checking' : 'Downloading') : failed ? 'Stopped' : s?.partialBytes ? 'Paused' : 'Not started'

  const run = (p: Promise<unknown>): void => {
    setRunning(true); setFailed(''); feed.reset()
    p.then((r) => { if (r) store.put('installer', r) }, (e) => { const why = toError(e).reason; setFailed(why); toast(why) }).finally(() => { setRunning(false); reloadInst() })
  }
  const start = (): void => { if (v && !running) run(api.download(v.productId)) }
  const local = (): void => { if (!running) run(api.useLocalInstaller()) }
  const got = Math.round((pct / 100) * CHUNKS)

  return (
    <>
      <div className="head"><div><h1 className="h1">Download macOS from Apple.</h1>
        <p className="lede">The full installer goes onto the INSTALL partition, so macOS Recovery never needs the internet. It resumes if the connection drops or the PC restarts.</p></div></div>
      {res.status === 'error' && !v ? <ErrorCard title="No macOS picked yet" error={res.error} retry={reload} /> : null}
      {s && !s.letter ? <div className="note warn sq"><Icon name="alert" /><span>There’s no INSTALL partition yet. <button className="link" onClick={() => go('room')}>Make room first</button>: the installer is saved there.</span></div> : null}
      {other ? <div className="note sq"><Icon name="alert" /><span>INSTALL holds {other.name} {other.version}. Downloading {v?.name} {v?.version} replaces it.</span></div> : null}
      <div className="panel sq">
        <div className="dl-top">
          <div className="pct num"><span>{pct}</span><small>%</small></div>
          <div className="dl-facts num">
            <span><b>{ready && v ? gb(v.sizeBytes) : doneText ? doneText.replace(/ of .*/, '') : s?.partialBytes ? gb(s.partialBytes) : '0.0 GB'}</b>of {v ? gb(v.sizeBytes) : '…'}</span>
            <span><b>{running && speed ? speed : '—'}</b>speed</span>
            <span><b>{status}</b>status</span>
          </div>
          {running
            ? <button className="btn sq" onClick={() => void api.cancelJob()}><Icon name="pause" /><span>Stop</span></button>
            : <button className="btn sq" disabled={!v || !s?.letter || ready} onClick={start}><Icon name={s?.partialBytes ? 'play' : 'down'} /><span>{ready ? 'Downloaded' : s?.partialBytes ? 'Resume download' : 'Start download'}</span></button>}
        </div>
        <div className="chunks" aria-label={`Download pieces, ${pct}% checked`}>{Array.from({ length: CHUNKS }, (_, i) => <i key={i} className={i < got ? 'ok' : undefined} />)}</div>
        <span className="lede" style={{ margin: 0 }}>Each piece is checked against Apple’s integrity data as it lands. Dark blue = checked.</span>
        {failed && !running ? <div className="err" role="alert"><Icon name="alert" /><div><b>Stopped</b><p>{failed}</p></div></div> : null}
      </div>
      <div className="panel sq">
        {v ? (
          <dl className="src">
            <dt>File</dt><dd><b>InstallAssistant.pkg</b>, {v.name} {v.version} ({v.build})</dd>
            <dt>Size</dt><dd className="num">{v.sizeBytes.toLocaleString('en-US')} bytes</dd>
            <dt>From</dt><dd><code>{from}</code></dd>
            <dt>Apple’s digest</dt><dd><code>{v.sha1 ? `SHA-1 ${v.sha1}` : 'Apple lists no SHA-1 for this file. Its integrity data still checks every piece.'}</code></dd>
            <dt>Saving to</dt><dd>{s?.letter ? <>INSTALL partition, <b>{s.letter}:</b>{s.freeBytes !== undefined ? `, ${gb(s.freeBytes)} free` : ''}</> : 'INSTALL partition (exFAT, 20 GB), once room is made'}</dd>
          </dl>
        ) : <Skel h={130} />}
      </div>
      <div className="actions"><button className="btn sq" disabled={running || !s?.letter} onClick={local}><Icon name="folder" />I already have it</button><button className="go sq" disabled={running} onClick={() => go('restart')}>Continue<Icon name="arrow" /></button></div>
    </>
  )
}

export function DownloadSide(): React.JSX.Element {
  const [inst] = useInstaller()
  const v = useChosen()
  const ready = !!(inst.value?.ready && v && inst.value.ready.productId === v.productId)
  const row = (n: number, done: boolean, title: string, sub: React.ReactNode): React.JSX.Element => (
    <li className="card sq"><span className={`ix ${done ? 'grow' : 'skip'} sq`}>{done ? <Icon name="check" style={{ width: 14 }} /> : n}</span><span className="t"><b>{title}</b><span>{sub}</span></span></li>
  )
  return (
    <>
      <div className="side-h"><h2>Checks</h2><span>{ready ? 2 : 0} of 3</span></div>
      <ul className="list">
        {row(1, ready, 'Each piece, while downloading', 'Against Apple’s integrity data for this file')}
        {row(2, ready, 'Whole file, when it’s done', 'Size and SHA-1 against Apple’s catalog')}
        {row(3, false, 'Apple’s signature, in Recovery', <><code>pkgutil --check-signature</code> must show Apple Root CA</>)}
      </ul>
      <p className="small">Why offline: macOS Recovery can’t reach the internet on this PC without a cable, so it gets the full installer from disk instead.</p>
    </>
  )
}
