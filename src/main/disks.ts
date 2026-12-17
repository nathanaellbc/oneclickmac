import { join } from 'path'
import type { Disk, PartKind, Partition } from '../shared/types'
import { runPowerShellJson } from './ps'

export interface RawDisks {
  disks: { Number: number; UniqueId?: string | null; FriendlyName: string; BusType: string; PartitionStyle: string; Size: number; IsSystem: boolean; IsBoot: boolean; IsOffline: boolean; IsReadOnly: boolean }[]
  partitions: { DiskNumber: number; PartitionNumber: number; DriveLetter: string | null; GptType: string | null; MbrType: number | null; Type: string; Offset: number; Size: number }[]
  volumes: { DriveLetter: string; FileSystemLabel: string; FileSystem: string; Size: number; SizeRemaining: number }[]
  bitlocker: { MountPoint: string; ProtectionStatus: string | number; VolumeStatus: string | number }[]
  /** Set when Get-BitLockerVolume failed: every partition's BitLocker state is then unknown, never "off". */
  bitlockerError?: string | null
}

const GPT: Record<string, PartKind> = {
  'c12a7328-f81f-11d2-ba4b-00a0c93ec93b': 'efi',
  'e3c9e316-0b5c-4db8-817d-f92df00215ae': 'msr',
  'ebd0a0a2-b9e5-4433-87c0-68b6b72699c7': 'ntfs', // "basic data": refined by the volume's file system below
  'de94bba4-06d1-4d40-a16a-bfd50179d6ac': 'recovery',
  '7c3457ef-0000-11aa-aa11-00306543ecac': 'apfs'
}
const FS: Record<string, PartKind> = { NTFS: 'ntfs', FAT32: 'fat32', exFAT: 'exfat' }

const arr = <T>(x: T[] | T | null | undefined): T[] => (x == null ? [] : Array.isArray(x) ? x : [x])

export function parseDisks(raw: RawDisks): Disk[] {
  const vols = new Map(arr(raw.volumes).map((v) => [v.DriveLetter, v]))
  const locked = new Set(
    arr(raw.bitlocker)
      .filter((b) => String(b.ProtectionStatus) === 'On' || String(b.ProtectionStatus) === '1' || !/FullyDecrypted|^0$/.test(String(b.VolumeStatus)))
      .map((b) => String(b.MountPoint).replace(/[:\\]/g, ''))
  )
  return arr(raw.disks)
    .map((d): Disk => ({
      number: d.Number,
      ...((d.UniqueId ?? '').trim() ? { uid: (d.UniqueId ?? '').trim() } : {}),
      model: d.FriendlyName,
      bus: d.BusType,
      style: d.PartitionStyle === 'GPT' ? 'GPT' : d.PartitionStyle === 'MBR' ? 'MBR' : 'RAW',
      size: d.Size,
      isSystem: !!d.IsSystem,
      isBoot: !!d.IsBoot,
      offline: !!d.IsOffline,
      readOnly: !!d.IsReadOnly,
      partitions: arr(raw.partitions)
        .filter((p) => p.DiskNumber === d.Number)
        .sort((a, b) => a.Offset - b.Offset)
        .map((p): Partition => {
          const letter = p.DriveLetter && /^[A-Z]$/i.test(p.DriveLetter) ? p.DriveLetter.toUpperCase() : undefined
          const v = letter ? vols.get(letter) : undefined
          const guid = (p.GptType ?? '').replace(/[{}]/g, '').toLowerCase()
          const kind: PartKind = (v && FS[v.FileSystem]) || GPT[guid] || 'other'
          return {
            disk: p.DiskNumber, number: p.PartitionNumber, letter, kind,
            label: v?.FileSystemLabel || undefined, offset: p.Offset, size: p.Size,
            free: v ? v.SizeRemaining : undefined,
            bitlocker: letter && !raw.bitlockerError ? locked.has(letter) : undefined
          }
        })
    }))
    .sort((a, b) => a.number - b.number)
}

/** Read-only PowerShell: Get-Disk, Get-Partition, Get-Volume, Get-BitLockerVolume. */
export async function readDisks(scriptsDir: string): Promise<Disk[]> {
  return parseDisks(await runPowerShellJson<RawDisks>(join(scriptsDir, 'read-disks.ps1')))
}
