import { useEffect, useState } from 'react'
import type { Backup, StickStatus, UsbChoice } from '../../../shared/types'
import { gb } from '../../../shared/format'
import { useApp } from './context'
import { useChosen, useRes } from './data'
import { Confirm } from './Confirm'
import { Icon } from './Icon'

/** Pick the stick and where its files come from, then the usual sheet: typed ERASE, live steps. */
export function WriteStickSheet(p: { backupId?: string; onClose(): void }): React.JSX.Element {
  const { api, store, toast, shared } = useApp()
  const [disks, setDisks] = useState<UsbChoice[] | null>(null)
  const [backupsRes] = useRes('backups', () => api.backups())
  const backups: Backup[] = backupsRes.value ?? []
  const v = useChosen()
  const darwin = v?.darwin ?? shared.scan?.darwinChosen ?? 24
  const [num, setNum] = useState<number | null>(null)
  // Until the user picks, a working backup wins over a fresh build (the list may still be loading).
  const [picked, setSource] = useState<'backup' | 'fresh' | null>(p.backupId ? 'backup' : null)
  const source: 'backup' | 'fresh' = picked ?? (backups.length ? 'backup' : 'fresh')
  // Your own working EFI first; a backup of a fresh build isn't known to start macOS yet.
  const [chosen, setChosen] = useState<string | undefined>(p.backupId)
  const backupId = chosen ?? (backups.find((x) => !x.fresh) ?? backups[0])?.id
  useEffect(() => {
    api.usbDisks().then((l) => { setDisks(l); const ok = l.filter((d) => !d.why.length); setNum((n) => n ?? (ok.length === 1 ? ok[0].number : null)) }, (e) => { toast(e?.reason ?? String(e)); p.onClose() })
  }, [api]) // eslint-disable-line react-hooks/exhaustive-deps
  const disk = disks?.find((d) => d.number === num)
  const b = backups.find((x) => x.id === backupId)

  const steps = (
    <>
      <b className="pick-h">Stick to erase</b>
      <div className="pick" role="radiogroup" aria-label="USB stick to erase">
        {disks === null ? <p className="small">Reading the USB drives…</p> : null}
        {disks?.length === 0 ? <p className="small">No USB drive is plugged in.</p> : null}
        {disks?.map((d) => (
          <button key={`${d.number}-${d.uid}`} className="choice sq" role="radio" aria-checked={d.number === num} aria-disabled={d.why.length ? true : undefined} tabIndex={d.why.length ? -1 : 0}
            onClick={() => { if (!d.why.length) setNum(d.number) }}>
            <b><Icon name="usb" />{d.model}, {gb(d.sizeBytes)}{d.letters.length ? ` (${d.letters.map((l) => `${l}:`).join(' ')})` : ''}</b>
            <span>{d.why.length ? `Not offered: ${d.why.join('; ')}.` : d.isStick ? 'Your current 1401 stick. Everything on it is erased.' : `Disk ${d.number}. Everything on it is erased.`}</span>
          </button>
        ))}
      </div>
      <b className="pick-h">What goes on it</b>
      <div className="pick" role="radiogroup" aria-label="What goes on the stick">
        <button className="choice sq" role="radio" aria-checked={source === 'backup'} aria-disabled={!backups.length || undefined} onClick={() => { if (backups.length) setSource('backup') }}>
          <b><Icon name="backup" />Your working EFI{b ? `: ${b.label}` : ''}</b>
          <span>{!backups.length ? 'No backup yet.' : b?.fresh ? 'A backup of an earlier fresh build: not yet known to start macOS on this PC.' : 'Copied file for file, then read back. Recommended: it already starts macOS on this PC.'}</span>
        </button>
        {backups.length > 1 && source === 'backup' ? (
          <label className="small">Backup to write{' '}
            <select aria-label="Backup to write" value={backupId} onChange={(e) => setChosen(e.target.value)}>
              {backups.map((x) => <option key={x.id} value={x.id}>{x.label}{x.fresh ? ' (fresh build)' : ''}</option>)}
            </select>
          </label>
        ) : null}
        <button className="choice sq" role="radio" aria-checked={source === 'fresh'} onClick={() => setSource('fresh')}>
          <b><Icon name="chip" />A fresh build from 1401</b>
          <span>Built for this PC’s scan, with macOS recovery downloaded from Apple. Needs the internet.</span>
        </button>
      </div>
    </>
  )
  return (
    <Confirm title="Write the 1401 stick" runLabel="Erase and write" word="ERASE" steps={steps}
      lede={<>The stick is erased and checked again right before erasing: if it was swapped or renumbered, nothing is erased.</>}
      blocked={!disk ? 'Pick a stick above first.' : source === 'backup' && !b ? 'Pick what goes on the stick.' : undefined}
      checks={disk ? [{ id: 'pick', label: <>Erase <b>{disk.model}</b> ({gb(disk.sizeBytes)}). I don’t need anything on it.</> }] : undefined}
      run={(word) => {
        if (!disk) return Promise.reject({ kind: 'app', reason: 'Pick a stick first.' })
        return api.writeStick({ number: disk.number, uid: disk.uid, sizeBytes: disk.sizeBytes, model: disk.model, source, backupId: source === 'backup' ? backupId : undefined, darwin, word })
      }}
      onClose={p.onClose}
      onDone={(r) => { store.put('stick', r as StickStatus); store.load('backups', () => api.backups(), true); p.onClose() }} />
  )
}
