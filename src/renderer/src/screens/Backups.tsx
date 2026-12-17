import { useState } from 'react'
import { useApp } from '../components/context'
import { WriteStickSheet } from '../components/WriteStick'
import { useRes, useStick } from '../components/data'
import { ErrorCard, Skel, dateText } from '../components/bits'
import { Icon } from '../components/Icon'
import { gb } from '../../../shared/format'

export function BackupsMain(): React.JSX.Element {
  const { api, toast, store } = useApp()
  const [res, reload] = useRes('backups', () => api.backups())
  const [stick] = useStick()
  const add = (): void => {
    api.addBackupSource().then((list) => { store.put('backups', list); store.load('stick', () => api.stick(), true) }, (e) => toast(e?.reason ?? String(e)))
  }
  const list = res.value ?? []
  const [restore, setRestore] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const backUp = (): void => {
    setBusy(true)
    api.backupStick().then((l) => { store.put('backups', l); toast('Stick backed up') }, (e) => toast(e?.reason ?? String(e))).finally(() => setBusy(false))
  }
  return (
    <>
      <div className="head"><div><h1 className="h1">EFI backups</h1>
        <p className="lede">A working EFI is the part that took days to get right. Keep a copy, and a reinstall needs no troubleshooting.</p></div>
        <button className="btn sq" disabled={busy || !stick.value?.letter} onClick={backUp}><Icon name="plus" />{busy ? 'Backing up…' : 'Back up the stick now'}</button></div>
      {res.status === 'error' ? <ErrorCard title="Couldn’t read the backups" error={res.error} retry={reload} /> : null}
      <div className="backups">
        {res.status === 'loading' && !list.length ? <div className="bk sq" aria-hidden="true"><Skel h={80} /></div> : null}
        {list.map((b) => {
          const m = stick.value?.match?.backupId === b.id ? stick.value.match : undefined
          return (
            <article key={b.id} className="bk sq"><span className="ico sq"><Icon name="backup" /></span>
              <div><h2>{b.label} {m ? (m.mismatched.length ? <span className="pill-tag t-no"><Icon name="x" />Differs from the stick</span> : <span className="pill-tag t-ok"><Icon name="check" />Matches the stick</span>) : null}</h2>
                <p>Saved {dateText(b.createdAt)} · {b.files} files, {gb(b.bytes)}</p>
                <p><code>{b.path}</code></p></div>
              <div className="row"><button className="btn sq" onClick={() => void api.openPath(b.path)}><Icon name="folder" />Show</button><button className="btn sq" onClick={() => setRestore(b.id)}><Icon name="restart" />Restore to a stick</button></div>
            </article>
          )
        })}
        <article className="bk empty sq"><span className="ico sq"><Icon name="plus" /></span>
          <div><h2>{list.length ? 'Next backup' : 'No backups yet'}</h2><p>{list.length ? 'Made automatically each time oneclickmac writes or changes the stick.' : 'Have a working EFI folder already? Add it and oneclickmac reads it where it is.'}</p></div>
          <div className="row"><button className="btn sq" onClick={add}><Icon name="folder" />Add a backup folder…</button></div></article>
      </div>
      {restore ? <WriteStickSheet backupId={restore} onClose={() => { setRestore(null); store.load('stick', () => api.stick(), true) }} /> : null}
      <div className="note sq"><Icon name="shield" /><span>Backups are compared file by file with SHA-256, so “matches” means identical, not just the same size.</span></div>
    </>
  )
}

export function BackupsSide(): React.JSX.Element {
  return (
    <>
      <div className="side-h"><h2>A backup holds</h2></div>
      <ul className="list">
        <li className="card sq"><span className="ix sq">1</span><span className="t"><b>EFI folder</b><span>OpenCore, config.plist, kexts, SSDTs</span></span></li>
        <li className="card sq"><span className="ix sq">2</span><span className="t"><b>Recovery image</b><span>The macOS BaseSystem.dmg</span></span></li>
        <li className="card sq"><span className="ix sq">3</span><span className="t"><b>NullMoth folder</b><span>Driver package and the 1401 Mac app</span></span></li>
        <li className="card sq"><span className="ix sq">4</span><span className="t"><b>A SHA-256 list</b><span>Used to prove a copy is identical</span></span></li>
      </ul>
      <p className="small">A folder you add is only read. oneclickmac never writes to it, and never writes a BIOS file.</p>
    </>
  )
}
