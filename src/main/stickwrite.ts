import { appError } from '../shared/envelope'

/** A disk as 1401's `p1401.usbwriter` lists it (Get-Disk fields). */
export interface UsbDisk {
  Number: number; FriendlyName: string; SerialNumber?: string | null; UniqueId?: string | null; BusType: string; Size: number
  IsBoot: boolean; IsSystem: boolean; IsOffline: boolean; IsReadOnly: boolean; PartitionStyle?: string
}
const G = 1024 ** 3, M = 1024 ** 2
export const MIN_STICK = 2 * G
export const MAX_STICK = 256 * G
const PART_CAP = 16 * G // Windows formats FAT32 only up to 32 GB; EFI and recovery need about 1 GB
export const STICK_LABEL = '1401'
const q = (s: unknown): string => `'${String(s ?? '').replace(/'/g, "''")}'`

/** The size of the one FAT32 partition oneclickmac makes on a stick of this size. */
export const stickPartBytes = (size: number): number => Math.min(size - 64 * M, PART_CAP)

/** Every reason this disk must not be erased, in words; empty when it may be. 1401's rules, unchanged. */
export function whyNotStick(d: UsbDisk): string[] {
  const why: string[] = []
  if (d.BusType !== 'USB') why.push(`not a USB disk (bus: ${d.BusType})`)
  if (d.IsBoot) why.push('this is the disk the PC started from')
  if (d.IsSystem) why.push('this disk holds the system partition')
  if (d.IsOffline) why.push('the disk is offline')
  if (d.IsReadOnly) why.push('the disk is read-only (a lock switch, or a failing stick)')
  if (d.Size < MIN_STICK) why.push(`too small (${(d.Size / G).toFixed(1)} GB; the stick needs 2)`)
  if (d.Size > MAX_STICK) why.push(`${Math.round(d.Size / G)} GB is larger than any USB stick: it may be a backup drive`)
  return why
}

/** The stick the user picked, by what it is rather than its number (Windows renumbers USB disks). */
export function refind(disks: UsbDisk[], want: { uid?: string | null; size: number; model: string }): UsbDisk | null {
  const uid = (want.uid ?? '').trim()
  // A known id must match: falling back to size and model could take another stick of the same make (the user's own).
  if (uid) {
    const hit = disks.filter((d) => (d.UniqueId ?? '').trim() === uid)
    return hit.length === 1 ? hit[0] : null
  }
  const hit = disks.filter((d) => d.BusType === 'USB' && d.Size === want.size && d.FriendlyName.trim() === want.model.trim())
  return hit.length === 1 ? hit[0] : null
}

/**
 * Erases the stick for a restored backup: 1401's own sequence and its same-stick rule, re-checked in the same
 * PowerShell run right before Clear-Disk (serial, size, model, USB, not boot or system). Prints LETTER=<x>.
 */
export function formatStickScript(d: UsbDisk): string {
  const why = whyNotStick(d)
  if (why.length) throw appError(`That disk can’t be erased: ${why.join('; ')}.`)
  const n = d.Number, size = stickPartBytes(d.Size)
  const uid = (d.UniqueId ?? '').trim()
  return `$d = Get-Disk -Number ${n} -ErrorAction SilentlyContinue
if (-not $d) { throw 'Disk ${n} is not attached any more (Windows renumbered the stick). Nothing was erased. Check again and pick the stick again.' }
$sn = ${q((d.SerialNumber ?? '').trim())}
$same = (($d.SerialNumber + '').Trim() -eq $sn)
if (-not $same) {
  $twins = @(Get-Disk | Where-Object { $_.BusType -eq 'USB' -and $_.Size -eq ${d.Size} -and $_.FriendlyName -eq ${q(d.FriendlyName)} })
  $named = @(Get-Disk | Where-Object { $sn -and (($_.SerialNumber + '').Trim() -eq $sn) })
  $same = ($twins.Count -eq 1 -and $twins[0].Number -eq ${n} -and $named.Count -eq 0)
}
${uid ? `if ("$($d.UniqueId)".Trim() -ne ${q(uid)}) { throw 'Disk ${n} is not the USB stick you picked any more (its id changed). Nothing was erased.' }
` : ''}if (-not $same -or $d.Size -ne ${d.Size} -or $d.FriendlyName -ne ${q(d.FriendlyName)} -or $d.BusType -ne 'USB' -or $d.IsBoot -or $d.IsSystem) {
  throw 'Disk ${n} is not the USB stick you picked any more. Nothing was erased.'
}
Write-Output 'STEP Erasing ${d.FriendlyName.replace(/'/g, "''")}'
if ($d.PartitionStyle -ne 'RAW') { Clear-Disk -Number ${n} -RemoveData -RemoveOEM -Confirm:$false }
Initialize-Disk -Number ${n} -PartitionStyle GPT
$p = New-Partition -DiskNumber ${n} -Size ${size} -AssignDriveLetter
Format-Volume -Partition $p -FileSystem FAT32 -NewFileSystemLabel '${STICK_LABEL}' -Confirm:$false | Out-Null
$letter = (Get-Partition -DiskNumber ${n} -PartitionNumber $p.PartitionNumber).DriveLetter
Write-Output 'OK Erased: one FAT32 partition named ${STICK_LABEL}'
Write-Output ('LETTER=' + $letter)`
}

/** `p1401.usbwriter write`, with the stick named by id, size and model so a renumbered disk is found and another never taken. */
export function usbWriteArgs(o: { disk: UsbDisk; buildDir: string; darwin: number; driver?: string; extra?: string; report: string }): string[] {
  return ['-m', 'p1401.usbwriter', 'write', String(o.disk.Number), o.buildDir, String(o.darwin),
    ...(o.driver ? ['--driver', o.driver] : []), ...(o.extra ? ['--extra', o.extra] : []), '--profile', o.report,
    '--stick-id', o.disk.UniqueId ?? '', '--stick-size', String(o.disk.Size), '--stick-name', o.disk.FriendlyName]
}
