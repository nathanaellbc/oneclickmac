import { useEffect, useRef, useState } from 'react'
import { useApp } from '../components/context'
import { useReadAgainOnOpen, useRes } from '../components/data'
import { ErrorCard, Skel } from '../components/bits'
import { Confirm } from '../components/Confirm'
import { Icon } from '../components/Icon'
import { tween, useSlider } from '../components/motion'
import { gbNum } from '../../../shared/format'
import type { Disk, DiskOp, DiskPlan, SpaceCandidate } from '../../../shared/types'

const MIN = 60, INST = 20
const KIND_ICON: Record<SpaceCandidate['kind'], string> = { 'reuse-apfs': 'disk', shrink: 'minus', gap: 'plus', none: 'x' }

export function installPartition(disks?: Disk[]): { letter?: string; disk: number } | null {
  for (const d of disks ?? []) {
    if (/usb|sd|mmc|1394/i.test(d.bus)) continue
    const p = d.partitions.find((x) => x.kind === 'exfat' && x.label?.toUpperCase() === 'INSTALL')
    if (p) return { letter: p.letter, disk: d.number }
  }
  return null
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- one inferred shape shared by RoomMain and RoomSide
function useRoom() {
  const { api, shared } = useApp()
  const [space, reloadSpace] = useRes('space', () => api.space())
  const [disks, reloadDisks] = useRes('disks', () => api.disks())
  const list = space.value ?? []
  const cand = list.find((c) => c.id === shared.candidateId && !c.blockedReason) ?? list.find((c) => !c.blockedReason) ?? null
  const max = cand ? cand.availableGB - INST : MIN
  const mac = Math.max(MIN, Math.min(max, shared.macGB))
  const disk = cand ? disks.value?.find((d) => d.number === cand.disk) : undefined
  // The Windows partition this plan touches: the one that grows, the one that shrinks, or (empty space) the drive's own.
  const partNo = cand?.kind === 'shrink' ? cand.partitions?.[0] : cand?.growsPartition
  const part = cand && disk ? (partNo !== undefined ? disk.partitions.find((p) => p.number === partNo) : cand.kind === 'gap' ? disk.partitions.find((p) => p.kind === 'ntfs' && p.letter) : undefined) : undefined
  /** Space left over goes back to Windows only when the plan really grows a Windows partition. */
  const givesBack = cand?.kind === 'reuse-apfs' && cand.growsPartition !== undefined
  /** Room already made: an INSTALL partition on an internal disk. */
  const install = installPartition(disks.value)
  return { space, reloadSpace, disks, reloadDisks, list, cand, max, mac, disk, part, givesBack, install }
}

/** The latest plan for (candidate, size); keeps showing the previous one while the next is on its way. */
function usePlan(id: string | null, mac: number): DiskPlan | null {
  const { api } = useApp()
  const [r] = useRes(id ? `plan:${id}:${mac}` : null, () => api.plan(id!, mac))
  const [last, setLast] = useState<DiskPlan | null>(null)
  if (r.status === 'ok' && r.value !== last) setLast(r.value) // React's "adjust state while rendering" pattern
  return id ? (r.status === 'ok' ? r.value : last) : null
}

export function RoomMain(): React.JSX.Element {
  const { api, go, setShared, shared, toast } = useApp()
  const { space, reloadSpace, disks, reloadDisks, list, cand, max, mac, part, givesBack, install } = useRoom()
  const [sheet, setSheet] = useState<{ plan: DiskPlan; script: string } | null>(null)
  const [asking, setAsking] = useState(false)
  const ask = (): void => {
    if (!cand || asking) return
    setAsking(true)
    api.dryRunPlan(cand.id, mac).then(setSheet, (e) => toast(e?.reason ?? String(e))).finally(() => setAsking(false))
  }
  useReadAgainOnOpen(space, reloadSpace)
  useReadAgainOnOpen(disks, reloadDisks)
  const plan = usePlan(cand?.id ?? null, mac)
  const [shown, setShown] = useState(mac)
  const shownRef = useRef(mac)
  const dragging = useRef(false)
  useEffect(() => {
    if (dragging.current) { shownRef.current = mac; setShown(mac); return }
    return tween(shownRef.current, mac, 750, (v) => { shownRef.current = v; setShown(Math.round(v)) })
  }, [mac])
  useEffect(() => { if (cand && shared.candidateId !== cand.id) setShared({ candidateId: cand.id }) }, [cand, shared.candidateId, setShared])
  const set = (v: number): void => setShared({ macGB: Math.max(MIN, Math.min(max, Math.round(v))) })
  const presets = [80, 120, 160].filter((g) => g < max).concat(cand ? [max] : [])
  const group = useRef<HTMLDivElement>(null), pill = useRef<HTMLSpanElement>(null)
  useSlider(group, pill, '[aria-pressed="true"]', 'x', [mac, presets.length])

  const cNow = part ? gbNum(part.size) : 0
  const cFree = part?.free !== undefined ? gbNum(part.free) : 0
  const avail = cand?.availableGB ?? 0
  const total = cand?.kind === 'shrink' ? cNow : cNow + avail
  const back = cand?.kind === 'shrink' ? 0 : Math.max(0, avail - INST - shown)
  const win = cand?.kind === 'shrink' ? Math.max(0, cNow - shown - INST) : cNow
  const pct = (g: number): string => `${total ? (g / total) * 100 : 0}%`
  const map = useRef<HTMLDivElement>(null)
  const fromX = (x: number): number => { const r = map.current!.getBoundingClientRect(); return total - INST - ((x - r.left) / r.width) * total }
  const vendorUSB = (disks.value ?? []).filter((d: Disk) => /usb|sd/i.test(d.bus) && d.size > 256 * 1024 ** 3)
  const blockedAll = space.status === 'ok' && !cand

  return (
    <>
      <div className="head"><div><h1 className="h1">{blockedAll ? 'There’s no room for macOS yet.' : 'Where should macOS live?'}</h1>
        <p className="lede">{!cand ? (blockedAll ? 'macOS needs 80 GB: 60 for itself and 20 for its installer. None of the places below can give that without squeezing Windows.' : 'Reading the disks…')
          : cand.kind === 'reuse-apfs' ? `There’s an old macOS install on this drive. We’ll reuse its ${avail} GB: some for the new macOS, the rest back to Windows.`
          : cand.kind === 'gap' ? `There’s ${avail} GB of unused space on this drive. macOS goes there.`
          : `C: has ${cFree.toFixed(1)} GB free. We’ll take ${mac + INST} GB from it for macOS and its installer.`}</p></div></div>
      {space.status === 'error' ? <ErrorCard title="Couldn’t read the disks" error={space.error} retry={reloadSpace} /> : null}
      <div className="choices" role="radiogroup" aria-label="Space to use">
        {space.status === 'loading' && !list.length ? [0, 1, 2].map((i) => <div key={i} className="choice sq" aria-hidden="true"><Skel h={16} w="60%" /><Skel h={30} /></div>) : null}
        {list.map((c) => (
          <button key={c.id} className="choice sq" role="radio" aria-checked={c.id === cand?.id} aria-disabled={!!c.blockedReason || undefined} tabIndex={c.blockedReason ? -1 : 0}
            onClick={() => { if (!c.blockedReason) setShared({ candidateId: c.id }) }}>
            <b><Icon name={KIND_ICON[c.kind]} />{c.title}</b><span>{c.blockedReason ?? c.detail}</span>
          </button>
        ))}
        {vendorUSB.map((d) => (
          <button key={`usb-${d.number}`} className="choice sq" role="radio" aria-checked={false} aria-disabled tabIndex={-1}>
            <b><Icon name="usb" />{d.model}{d.partitions.some((p) => p.letter) ? ` (${d.partitions.filter((p) => p.letter).map((p) => `${p.letter}:`).join(' ')})` : ''}</b><span>A USB drive. macOS won’t start reliably from it.</span>
          </button>
        ))}
      </div>
      {cand ? (
        <>
          <div className="map sq" ref={map}>
            {part ? <div className="seg seg-win" style={{ width: pct(win) }}><b>Windows · {part?.letter ?? 'C'}:</b><span className="num">{(cand.kind === 'shrink' ? win : cNow).toFixed(1)} GB, {(cand.kind === 'shrink' ? Math.max(0, cFree - shown - INST) : cFree).toFixed(1)} free</span></div> : null}
            <div className="seg seg-back" style={{ width: pct(back) }}><b>{givesBack ? `Back to ${part?.letter}:` : 'Left free'}</b><span className="num">+{back} GB</span></div>
            <div className="seg seg-mac" style={{ width: pct(shown) }}><b>macOS</b><span className="num">{shown} GB</span></div>
            <div className="seg seg-inst" style={{ width: pct(INST) }} title="INSTALL partition, 20 GB, holds the macOS installer. Delete it after setup." />
            <div className="handle sq" role="slider" tabIndex={0} aria-label="macOS size" aria-valuemin={MIN} aria-valuemax={max} aria-valuenow={mac} aria-valuetext={`${mac} GB for macOS`}
              style={{ left: pct(total - INST - shown) }}
              onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); dragging.current = true; e.currentTarget.classList.add('drag'); map.current?.classList.add('dragging') }}
              onPointerMove={(e) => { if (dragging.current) set(fromX(e.clientX)) }}
              onPointerUp={(e) => { dragging.current = false; e.currentTarget.classList.remove('drag'); map.current?.classList.remove('dragging'); const near = presets.find((g) => Math.abs(g - mac) <= 3); if (near) set(near) }}
              onKeyDown={(e) => { const s = e.shiftKey ? 10 : 1; if (e.key === 'ArrowRight') set(mac - s); else if (e.key === 'ArrowLeft') set(mac + s); else if (e.key === 'Home') set(max); else if (e.key === 'End') set(MIN); else return; e.preventDefault() }} />
          </div>
          <div className="key">
            {part ? <span><i style={{ background: 'var(--win-seg)' }} />Windows, {cNow.toFixed(1)} GB today</span> : null}
            <span><i style={{ background: 'var(--back-seg)' }} />{givesBack ? `Added to ${part?.letter}:` : 'Left free'}</span>
            <span><i style={{ background: 'var(--blue)' }} />macOS</span>
            <span><i style={{ background: 'var(--violet)' }} />INSTALL, 20 GB, delete after setup</span>
          </div>
        </>
      ) : null}
      <div className="commit">
        <div className="size num">{shown}<small>GB</small></div>
        <div className="seg-ctl" role="group" aria-label="Quick sizes" ref={group}><span className="pill" aria-hidden="true" ref={pill} />
          {presets.map((g) => <button key={g} className="sq" aria-pressed={g === mac} disabled={!cand} onClick={() => set(g)}>{g === max ? 'All' : String(g)}</button>)}
        </div>
        {install
          ? <button className="go sq" onClick={() => go('usb')}>Continue<Icon name="arrow" /></button>
          : <button className="go sq" disabled={!cand || asking} onClick={ask}>Make room for <span className="num">{mac}</span> GB…<Icon name="arrow" /></button>}
      </div>
      {install ? <div className="note sq"><Icon name="check" /><span>Room is already made: the INSTALL partition is {install.letter ? <b>{install.letter}:</b> : 'there'}. Nothing more changes here.</span></div> : null}
      {sheet ? (
        <Confirm title="Make room for macOS" runLabel={sheet.plan.confirmWord === 'ERASE' ? 'Erase and make room' : 'Make room'} word={sheet.plan.confirmWord} script={sheet.script}
          lede={<>These steps run in this order. The disks are read again first: if anything changed since now, nothing runs.</>}
          steps={<ul className="list">{sheet.plan.ops.map(opRow)}</ul>}
          checks={sheet.plan.bitlockerWarning || sheet.plan.bitlockerUnknown ? [{ id: 'key', label: <>I have the BitLocker recovery key for {part?.letter ?? 'C'}: saved somewhere other than this PC.</> }] : undefined}
          run={(w, c) => api.applyPlan(cand!.id, sheet.plan.macGB, w, !!c.key)}
          onClose={() => { setSheet(null); reloadSpace(); reloadDisks() }}
          onDone={() => { setSheet(null); setShared({ macGB: sheet.plan.macGB }); reloadSpace(); reloadDisks(); go('usb') }} />
      ) : null}
      {plan?.bitlockerUnknown && !plan.bitlockerWarning ? <div className="note warn sq"><Icon name="lock" /><span>Couldn’t check whether {part?.letter ?? 'C'}: uses BitLocker. If it does, save its recovery key before anything changes: Windows may ask for it after the partitions move.</span></div> : null}
      {plan?.bitlockerWarning ? <div className="note warn sq"><Icon name="lock" /><span>{part?.letter ?? 'C'}: is encrypted with BitLocker. Save its recovery key before anything changes: Windows may ask for it after the partitions move.</span></div> : null}
      {cand && plan ? (
        <div className="note warn sq"><Icon name="alert" /><span>
          {cand.kind === 'reuse-apfs' ? <>The old macOS partitions are erased, along with anything still on them. Nothing changes until you’ve seen the plan on the right and typed <b>{plan.confirmWord}</b>.{plan.cAfterGB ? <> {part?.letter ?? 'C'}: grows to <b className="num">{plan.cAfterGB.toFixed(1)} GB</b> with <b className="num">{plan.cFreeAfterGB?.toFixed(1)} GB</b> free.</> : null}</>
            : <>{part?.letter ?? 'C'}: gets smaller. Its files stay. Nothing changes until you’ve seen the plan on the right and typed <b>{plan.confirmWord}</b>.</>}
        </span></div>
      ) : null}
    </>
  )
}

function opRow(op: DiskOp, i: number): React.JSX.Element {
  const row = (cls: string, icon: string, title: string, sub: string): React.JSX.Element => (
    <li key={i} className="card sq"><span className={`ix ${cls} sq`}><Icon name={icon} style={{ width: 14 }} /></span><span className="t"><b>{title}</b><span>{sub}</span></span></li>
  )
  switch (op.op) {
    case 'delete': return row('del', 'x', `Delete partition ${op.partition}, "${op.label}"`, `APFS, ${op.sizeGB} GB, old macOS`)
    case 'extend': return row('grow', 'plus', `Grow ${op.letter}: by ${op.byGB} GB`, `to ${op.toGB.toFixed(1)} GB. Files stay where they are.`)
    case 'shrink': return row('del', 'minus', `Shrink ${op.letter}: by ${op.byGB} GB`, `to ${op.toGB.toFixed(1)} GB. Files stay where they are.`)
    case 'create': return row('add', 'plus', `Create ${op.label}, ${op.sizeGB} GB`, op.label === 'MACOS' ? 'exFAT for now. Recovery turns it into APFS "Macintosh HD".' : 'exFAT. Holds the macOS installer.')
  }
}

export function RoomSide(): React.JSX.Element {
  const { cand, mac, disk, disks } = useRoom()
  const plan = usePlan(cand?.id ?? null, mac)
  const touched = new Set(plan?.ops.flatMap((o) => ('partition' in o ? [o.partition] : [])) ?? [])
  const letters = (disks.value ?? []).flatMap((d) => d.partitions.filter((p) => p.letter && !(d.number === disk?.number && touched.has(p.number))).map((p) => `${p.letter}:`))
  const efi = disk?.partitions.find((p) => p.kind === 'efi')
  return (
    <>
      <div className="side-h"><h2>The exact plan</h2><span>{disk?.model ?? ''}</span></div>
      <p className="small">{plan ? `What happens when you type ${plan.confirmWord}, in this order.` : 'Pick a place for macOS to see the plan.'}</p>
      <ul className="list">{plan?.ops.map(opRow)}</ul>
      {plan ? <div className="note sq" style={{ margin: '0 14px 16px' }}><Icon name="shield" /><span>Untouched: {[efi ? `the EFI partition (partition ${efi.number})` : '', ...[...touched].filter((n) => disk?.partitions.find((p) => p.number === n)?.kind === 'ntfs').map((n) => `${disk?.partitions.find((p) => p.number === n)?.letter}:’s files`), ...letters].filter(Boolean).join(', ').replace(/, ([^,]*)$/, ' and $1')}.</span></div> : null}
      <p className="small">{plan ? `Nothing changes until you’ve seen these steps again and typed ${plan.confirmWord}.` : ''}</p>
    </>
  )
}
