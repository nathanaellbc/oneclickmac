import { useState } from 'react'
import { useApp } from '../components/context'
import { WriteStickSheet } from '../components/WriteStick'
import { useReadAgainOnOpen, useStick } from '../components/data'
import { ErrorCard, Skel } from '../components/bits'
import { Icon } from '../components/Icon'
import { gb, sizeText } from '../../../shared/format'
import type { StickStatus } from '../../../shared/types'

const REQUIRED = ['EFI/BOOT/BOOTx64.efi', 'EFI/OC/OpenCore.efi', 'EFI/OC/config.plist', 'com.apple.recovery.boot/BaseSystem.dmg']

function Others({ s }: { s: StickStatus }): React.JSX.Element | null {
  if (!s.others.length) return null
  return <>{s.others.map((o) => <div key={o.model} className="other sq"><Icon name="usb" /><span><b style={{ color: 'var(--ink-2)' }}>{o.model}, {gb(o.sizeBytes)}</b> isn’t offered. {o.why}</span></div>)}</>
}

export function UsbMain(): React.JSX.Element {
  const { go } = useApp()
  const [res, reload] = useStick()
  const [writing, setWriting] = useState(false)
  const sheet = writing ? <WriteStickSheet onClose={() => { setWriting(false); reload() }} /> : null
  useReadAgainOnOpen(res, reload)
  const s = res.value
  const head = (h: string, lede: string): React.JSX.Element => <div className="head"><div><h1 className="h1">{h}</h1><p className="lede">{lede}</p></div>{s ? <button className="btn sq" onClick={reload} disabled={res.status === 'loading'}><Icon name="scan" />Check again</button> : null}</div>
  if (!s) {
    return (
      <>
        {head(res.status === 'error' ? 'Couldn’t read the USB drives.' : 'Looking for your 1401 stick…', 'Reading the USB drives. Nothing is written.')}
        {res.status === 'error' ? <ErrorCard title="USB check stopped" error={res.error} retry={reload} /> : <div className="panel sq" aria-hidden="true"><Skel h={120} /></div>}
      </>
    )
  }
  if (s.state === 'none' || s.state === 'other') {
    return (
      <>
        {head(s.state === 'none' ? 'Plug in a USB stick' : 'That stick isn’t a 1401 stick yet.', s.state === 'none' ? '4 GB or larger. Everything on it is erased when oneclickmac writes the boot files.' : 'oneclickmac can erase it and write this PC’s boot files. Everything on it is erased.')}
        <Others s={s} />
        <div className="actions"><span /><button className="go sq" onClick={() => setWriting(true)}>Write the 1401 stick…<Icon name="arrow" /></button></div>
        {sheet}
      </>
    )
  }
  const size = s.sizeBytes ?? 1
  const parts = s.parts ?? { efi: 0, recovery: 0, nullmoth: 0 }
  const m = s.match
  return (
    <>
      {head(s.state === 'ready' ? 'Your 1401 stick is ready.' : 'Your 1401 stick is missing files.', s.state === 'ready' ? 'It starts macOS on this PC. OpenCore lives on it, so keep it plugged in every time you boot macOS.' : `${s.letter}: is a 1401 stick, but it can’t start the installer without these files. Erase and rewrite it to fix it.`)}
      <div className="panel sq">
        <div className="stick">
          <div className="stick-art sq"><span className="cap" /><span className="lbl">1401<small>{s.model?.replace(/^USB\s+/, '')} · {s.letter}:</small></span><span className="led" /></div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
              <h2 className="h2">{s.model}, {gb(size)}</h2>
              {m ? (m.mismatched.length ? <span className="pill-tag t-no"><Icon name="x" />{m.mismatched.length} files differ from your EFI backup</span> : <span className="pill-tag t-ok"><Icon name="check" />{m.files} files match your EFI backup</span>) : null}
            </div>
            <div className="fill sq">
              <div style={{ background: 'var(--blue)', width: `${(parts.efi / size) * 100}%` }} />
              <div style={{ background: 'var(--violet)', width: `${(parts.recovery / size) * 100}%` }} />
              <div style={{ background: '#111216', width: `${(parts.nullmoth / size) * 100}%` }} />
            </div>
            <ul className="files">
              <li><b><i style={{ background: 'var(--blue)' }} />EFI</b><span>OpenCore, kexts and SSDTs · {sizeText(parts.efi)}</span></li>
              <li><b><i style={{ background: 'var(--violet)' }} />Recovery</b><span>{parts.recovery ? `BaseSystem.dmg · ${sizeText(parts.recovery)}` : 'Missing'}</span></li>
              <li><b><i style={{ background: '#111216' }} />NullMoth</b><span>{parts.nullmoth ? `NVIDIA driver and 1401.app · ${sizeText(parts.nullmoth)}` : 'Not on this stick'}</span></li>
            </ul>
            {s.missing?.length ? <ul className="files">{s.missing.map((p) => <li key={p}><b><Icon name="x" style={{ width: 14, color: 'var(--red)' }} /><code>{p}</code></b><span>missing</span></li>)}</ul> : null}
            {m?.mismatched.length ? <ul className="files">{m.mismatched.slice(0, 8).map((p) => <li key={p}><b><code>{p}</code></b><span>differs</span></li>)}</ul> : null}
            <span className="lede" style={{ margin: 0 }}>FAT32, labelled 1401.{s.freeBytes !== undefined ? ` ${gb(s.freeBytes)} free.` : ''}</span>
          </div>
        </div>
      </div>
      <Others s={s} />
      <div className="actions"><button className="btn sq" onClick={() => setWriting(true)}>Erase and rewrite…</button><button className="go sq" disabled={s.state !== 'ready'} onClick={() => go('download')}>Use this stick<Icon name="arrow" /></button></div>
      {sheet}
    </>
  )
}

export function UsbSide(): React.JSX.Element {
  const [res] = useStick()
  const s = res.value
  const missing = new Set(s?.missing ?? [])
  return (
    <>
      <div className="side-h"><h2>On the stick</h2><span>{s?.letter ? `${s.letter}:\\` : ''}</span></div>
      {s?.letter ? (
        <pre className="log">{REQUIRED.map((p) => <span key={p}>{missing.has(p) ? <span className="y">✗</span> : <span className="g">✓</span>} {p.replace(/\//g, '\\')}{'\n'}</span>)}
          <span className="d">NullMoth\  {s.parts?.nullmoth ? 'driver package and 1401.app' : 'not on this stick'}</span></pre>
      ) : <p className="small">No 1401 stick plugged in. A stick is found by its FAT32 volume named 1401.</p>}
      <p className="small">Checked file by file with SHA-256 against your newest EFI backup. Files macOS and OpenCore add by themselves, like boot logs, are left out.</p>
    </>
  )
}
