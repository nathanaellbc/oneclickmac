import { existsSync } from 'fs'
import { join } from 'path'
import type { Backup, Disk, StickStatus } from '../shared/types'
import { compare, manifest } from './backups'

export const STICK_LABEL = '1401'
/** What a stick needs before it can start the installer. */
export const REQUIRED = ['EFI/BOOT/BOOTx64.efi', 'EFI/OC/OpenCore.efi', 'EFI/OC/config.plist', 'com.apple.recovery.boot/BaseSystem.dmg']
const HARD_DRIVE_BYTES = 256 * 1024 ** 3

const usb = (d: Disk): boolean => /usb|sd/i.test(d.bus)

/** The 1401 stick: a FAT32 volume labelled "1401" on a USB disk. Only reads. */
export function findStick(disks: Disk[], prefer?: number): { letter: string; disk: number } | null {
  const order = disks.filter(usb).sort((a, b) => (a.number === prefer ? -1 : 0) - (b.number === prefer ? -1 : 0))
  for (const d of order) {
    const p = d.partitions.find((x) => x.kind === 'fat32' && x.letter && x.label?.toUpperCase() === STICK_LABEL)
    if (p) return { letter: p.letter!, disk: d.number }
  }
  return null
}

export async function stickStatus(disks: Disk[], backup: Backup | undefined, rootOf: (letter: string) => string = (l) => `${l}:\\`, prefer?: number): Promise<StickStatus> {
  const found = findStick(disks, prefer)
  const others = disks.filter((d) => usb(d) && d.number !== found?.disk).map((d) => ({
    model: d.model, sizeBytes: d.size,
    why: d.size > HARD_DRIVE_BYTES ? 'It’s larger than any USB stick and may hold your files.' : 'It isn’t a 1401 stick (no FAT32 volume named 1401), so it’s left alone.'
  }))
  if (!found) return { state: others.some((o) => o.sizeBytes <= HARD_DRIVE_BYTES) ? 'other' : 'none', others }
  const disk = disks.find((d) => d.number === found.disk)!
  const part = disk.partitions.find((p) => p.letter === found.letter)
  const root = rootOf(found.letter)
  const files = await manifest(root)
  const sum = (prefix: string): number => [...files.values()].filter((f) => f.path.toLowerCase().startsWith(prefix.toLowerCase())).reduce((n, f) => n + f.size, 0)
  const missing = REQUIRED.filter((r) => !existsSync(join(root, r)))
  const base = { letter: found.letter, disk: found.disk, model: disk.model, sizeBytes: disk.size, freeBytes: part?.free, parts: { efi: sum('EFI/'), recovery: sum('com.apple.recovery.boot/'), nullmoth: sum('NullMoth/') }, others }
  if (missing.length) return { state: 'incomplete', missing, ...base }
  const match = backup ? { backupId: backup.id, ...compare(files, await manifest(backup.path)) } : undefined
  return { state: 'ready', ...base, ...(match ? { match } : {}) }
}
