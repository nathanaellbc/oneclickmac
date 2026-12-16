import type { Disk, DiskOp, DiskPlan, Partition, SpaceCandidate } from '../shared/types'
import { appError } from '../shared/envelope'
import { gbNum } from '../shared/format'

const G = 1024 ** 3
export const MAC_MIN = 60
export const MAC_DEFAULT = 120
export const INSTALL_GB = 20
export const NEED_GB = 80 // macOS minimum plus INSTALL
export const WINDOWS_KEEP_GB = 25 // free space Windows keeps after a shrink
const SLACK = 2 * 1024 ** 2 // alignment slack when deciding two partitions touch

const r1 = (n: number): number => Math.round(n * 10) / 10

/** Internal GPT disks only: never USB, MBR, offline or read-only disks. */
export function eligible(d: Disk): boolean {
  return d.style === 'GPT' && !/USB|SD|MMC|1394/i.test(d.bus) && !d.offline && !d.readOnly
}

function gaps(d: Disk): { offset: number; size: number }[] {
  const out: { offset: number; size: number }[] = []
  let at = 1024 ** 2
  for (const p of d.partitions) {
    if (p.offset - at > SLACK) out.push({ offset: at, size: p.offset - at })
    at = Math.max(at, p.offset + p.size)
  }
  const end = d.size - 1024 ** 2 // the backup GPT lives at the end
  if (end - at > SLACK) out.push({ offset: at, size: end - at })
  return out
}

function ntfsBefore(d: Disk, first: Partition): Partition | undefined {
  return d.partitions.find((p) => p.kind === 'ntfs' && p.letter && Math.abs(p.offset + p.size - first.offset) <= SLACK)
}

export function findSpace(disks: Disk[]): SpaceCandidate[] {
  const out: SpaceCandidate[] = []
  for (const d of disks.filter(eligible)) {
    const apfs = d.partitions.filter((p) => p.kind === 'apfs')
    if (apfs.length) {
      const bytes = apfs.reduce((s, p) => s + p.size, 0)
      const contiguous = apfs.every((p, i) => i === 0 || Math.abs(apfs[i - 1].offset + apfs[i - 1].size - p.offset) <= SLACK)
      const grow = contiguous ? ntfsBefore(d, apfs[0]) : undefined
      const availableGB = Math.floor(bytes / G)
      out.push({
        id: `${d.number}-reuse`, disk: d.number, kind: 'reuse-apfs', title: 'Old macOS space',
        detail: `${d.model} · ${availableGB} GB in ${apfs.length === 1 ? 'one APFS partition' : `${apfs.length} APFS partitions`}${grow ? `, next to ${grow.letter}:` : ''}`,
        availableGB, partitions: apfs.map((p) => p.number), growsPartition: grow?.number,
        blockedReason: availableGB < NEED_GB ? `Only ${availableGB} GB of old macOS space. macOS needs ${NEED_GB} GB with the installer.` : undefined
      })
    }
    gaps(d).forEach((g, i) => {
      const availableGB = Math.floor(g.size / G)
      if (availableGB >= NEED_GB) out.push({ id: `${d.number}-gap-${i}`, disk: d.number, kind: 'gap', title: 'Empty space', detail: `${d.model} · ${availableGB} GB not used by any partition`, availableGB })
    })
    for (const p of d.partitions.filter((x) => x.kind === 'ntfs' && x.letter && x.free !== undefined)) {
      const free = p.free ?? 0
      const availableGB = Math.max(0, Math.floor((free - WINDOWS_KEEP_GB * G) / G))
      out.push({
        id: `${d.number}-shrink-${p.number}`, disk: d.number, kind: 'shrink', title: `Shrink ${p.letter}:`,
        detail: `${p.letter}: has ${gbNum(free)} GB free. Windows keeps ${WINDOWS_KEEP_GB} GB of it.`,
        availableGB, growsPartition: undefined, partitions: [p.number],
        blockedReason: availableGB < NEED_GB ? `${p.letter}: has only ${gbNum(free).toFixed(1)} GB free, so it can't spare ${NEED_GB} GB and keep ${WINDOWS_KEEP_GB} GB for Windows.` : undefined
      })
    }
  }
  return out
}

export function makePlan(c: SpaceCandidate, disks: Disk[], macGB: number): DiskPlan {
  if (c.blockedReason) throw appError(c.blockedReason)
  const d = disks.find((x) => x.number === c.disk)
  if (!d || !eligible(d)) throw appError(`Disk ${c.disk} can't hold macOS.`)
  const maxMac = c.availableGB - INSTALL_GB
  const mac = Math.max(MAC_MIN, Math.min(maxMac, Math.round(macGB)))
  const create: DiskOp[] = [
    { op: 'create', disk: d.number, label: 'MACOS', sizeGB: mac, fs: 'exFAT' },
    { op: 'create', disk: d.number, label: 'INSTALL', sizeGB: INSTALL_GB, fs: 'exFAT' }
  ]
  const part = (n?: number): Partition | undefined => d.partitions.find((p) => p.number === n)

  if (c.kind === 'reuse-apfs') {
    const grow = part(c.growsPartition)
    const back = grow ? maxMac - mac : 0
    const ops: DiskOp[] = (c.partitions ?? []).map((n) => {
      const p = part(n)!
      return { op: 'delete', disk: d.number, partition: n, label: p.label ?? 'APFS', sizeGB: gbNum(p.size) }
    })
    if (grow && back > 0) ops.push({ op: 'extend', disk: d.number, partition: grow.number, letter: grow.letter!, byGB: back, toGB: r1(gbNum(grow.size) + back) })
    return {
      ops: [...ops, ...create], confirmWord: 'ERASE', macGB: mac, installGB: INSTALL_GB, backToWindowsGB: back,
      cAfterGB: grow ? r1(gbNum(grow.size) + back) : undefined,
      cFreeAfterGB: grow?.free !== undefined ? r1(grow.free / G + back) : undefined,
      bitlockerWarning: !!grow?.bitlocker
    }
  }
  if (c.kind === 'shrink') {
    const p = part(c.partitions?.[0])!
    const by = mac + INSTALL_GB
    return {
      ops: [{ op: 'shrink', disk: d.number, partition: p.number, letter: p.letter!, byGB: by, toGB: r1(gbNum(p.size) - by) }, ...create],
      confirmWord: 'SHRINK', macGB: mac, installGB: INSTALL_GB, backToWindowsGB: 0,
      cAfterGB: r1(gbNum(p.size) - by), cFreeAfterGB: p.free !== undefined ? r1(p.free / G - by) : undefined,
      bitlockerWarning: !!p.bitlocker
    }
  }
  return { ops: create, confirmWord: 'SHRINK', macGB: mac, installGB: INSTALL_GB, backToWindowsGB: 0, bitlockerWarning: false }
}
