import type { Disk, DiskOp, DiskPlan, Partition, SpaceCandidate } from '../shared/types'
import { appError } from '../shared/envelope'
import { gbNum } from '../shared/format'

const G = 1024 ** 3
export const MAC_MIN = 60
export const MAC_DEFAULT = 120
export const INSTALL_GB = 20
export const NEED_GB = 80 // macOS minimum plus INSTALL
export const WINDOWS_KEEP_GB = 25 // free space Windows keeps after a shrink
const MIB = 1024 ** 2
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

function ntfsBefore(d: Disk, offset: number): Partition | undefined {
  return d.partitions.find((p) => p.kind === 'ntfs' && p.letter && Math.abs(p.offset + p.size - offset) <= SLACK)
}

const REMOVABLE = /USB|SD|MMC|1394/i
export const BLOCKED_GAP_MIN_GB = 10 // smaller gaps are alignment leftovers, not worth a card

/** Why an internal disk can't hold macOS, in words. */
function whyNot(d: Disk): string {
  if (d.offline) return 'This disk is offline in Windows.'
  if (d.readOnly) return 'This disk is read-only.'
  if (d.style === 'MBR') return 'This disk uses MBR. macOS needs a GPT disk.'
  return 'This disk isn’t set up yet (no partition table).'
}

/** APFS partitions with nothing but empty space between them form one block. */
function apfsBlocks(d: Disk): Partition[][] {
  const blocks: Partition[][] = []
  let cur: Partition[] = []
  for (const p of d.partitions) {
    if (p.kind === 'apfs') cur.push(p)
    else if (cur.length) { blocks.push(cur); cur = [] }
  }
  if (cur.length) blocks.push(cur)
  return blocks
}

/** Every internal disk appears: usable places, and blocked ones with the reason. USB disks never do. */
export function findSpace(disks: Disk[]): SpaceCandidate[] {
  const out: SpaceCandidate[] = []
  for (const d of disks.filter((x) => !REMOVABLE.test(x.bus))) {
    const before = out.length
    if (!eligible(d)) {
      out.push({ id: `${d.number}-none`, disk: d.number, kind: 'none', title: d.model, detail: '', availableGB: 0, blockedReason: whyNot(d) })
      continue
    }
    apfsBlocks(d).forEach((block, i) => {
      // What is really free once this block is deleted: the block plus any empty space touching it, in one run.
      const nums = new Set(block.map((p) => p.number))
      const run = gaps({ ...d, partitions: d.partitions.filter((p) => !nums.has(p.number)) }).find((g) => g.offset <= block[0].offset + SLACK && block[0].offset < g.offset + g.size)
      const grow = run ? ntfsBefore(d, run.offset) : undefined
      const availableGB = Math.floor((run?.size ?? 0) / G)
      out.push({
        id: i === 0 ? `${d.number}-reuse` : `${d.number}-reuse-${i}`, disk: d.number, kind: 'reuse-apfs', title: 'Old macOS space',
        detail: `${d.model} · ${availableGB} GB in ${block.length === 1 ? 'one APFS partition' : `${block.length} APFS partitions`}${grow ? `, next to ${grow.letter}:` : ''}`,
        availableGB, partitions: block.map((p) => p.number), growsPartition: grow?.number, offset: run?.offset ?? block[0].offset,
        blockedReason: availableGB < NEED_GB ? `Only ${availableGB} GB of old macOS space. macOS needs ${NEED_GB} GB with the installer.` : undefined
      })
    })
    gaps(d).forEach((g, i) => {
      const availableGB = Math.floor(g.size / G)
      if (availableGB >= NEED_GB) out.push({ id: `${d.number}-gap-${i}`, disk: d.number, kind: 'gap', title: 'Empty space', detail: `${d.model} · ${availableGB} GB not used by any partition`, availableGB, offset: g.offset })
      else if (availableGB >= BLOCKED_GAP_MIN_GB) out.push({ id: `${d.number}-gap-${i}`, disk: d.number, kind: 'gap', title: 'Empty space', detail: '', availableGB, blockedReason: `Only ${availableGB} GB not used by any partition on ${d.model}. macOS needs ${NEED_GB} GB with the installer.` })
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
    if (out.length === before) out.push({ id: `${d.number}-none`, disk: d.number, kind: 'none', title: d.model, detail: '', availableGB: 0, blockedReason: `${d.model}: no old macOS space, no empty space, and no Windows partition that can be shrunk.` })
  }
  return out
}

export function makePlan(c: SpaceCandidate, disks: Disk[], macGB: number): DiskPlan {
  if (c.blockedReason) throw appError(c.blockedReason)
  const d = disks.find((x) => x.number === c.disk)
  if (!d || !eligible(d)) throw appError(`Disk ${c.disk} can't hold macOS.`)
  const maxMac = c.availableGB - INSTALL_GB
  const mac = Math.max(MAC_MIN, Math.min(maxMac, Math.round(macGB)))
  const part = (n?: number): Partition | undefined => d.partitions.find((p) => p.number === n)
  const after = c.kind === 'shrink' ? c.partitions?.[0] : c.kind === 'reuse-apfs' ? part(c.growsPartition)?.number : undefined
  const at = after !== undefined ? { after } : { offset: Math.ceil((c.offset ?? MIB) / MIB) * MIB }
  const create: DiskOp[] = [
    { op: 'create', disk: d.number, label: 'MACOS', sizeGB: mac, fs: 'exFAT', at },
    { op: 'create', disk: d.number, label: 'INSTALL', sizeGB: INSTALL_GB, fs: 'exFAT' }
  ]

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
      bitlockerWarning: !!grow?.bitlocker, bitlockerUnknown: !!grow && grow.bitlocker === undefined
    }
  }
  if (c.kind === 'shrink') {
    const p = part(c.partitions?.[0])!
    const by = mac + INSTALL_GB
    return {
      ops: [{ op: 'shrink', disk: d.number, partition: p.number, letter: p.letter!, byGB: by, toGB: r1(gbNum(p.size) - by) }, ...create],
      confirmWord: 'SHRINK', macGB: mac, installGB: INSTALL_GB, backToWindowsGB: 0,
      cAfterGB: r1(gbNum(p.size) - by), cFreeAfterGB: p.free !== undefined ? r1(p.free / G - by) : undefined,
      bitlockerWarning: !!p.bitlocker, bitlockerUnknown: p.bitlocker === undefined
    }
  }
  return { ops: create, confirmWord: 'SHRINK', macGB: mac, installGB: INSTALL_GB, backToWindowsGB: 0, bitlockerWarning: false }
}
