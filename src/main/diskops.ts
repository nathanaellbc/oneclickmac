import type { Disk, DiskOp, DiskPlan, Partition } from '../shared/types'
import { appError } from '../shared/envelope'
import { eligible } from './plan'

export const APFS_GUID = '{7c3457ef-0000-11aa-aa11-00306543ecac}'
export const BASIC_GUID = '{ebd0a0a2-b9e5-4433-87c0-68b6b72699c7}'
const G = 1024 ** 3, M = 1024 ** 2
/** INSTALL is a hair under 20 GB so the 1 MiB alignment of MACOS never pushes it past the free run. */
export const INSTALL_BYTES = 20 * G - 16 * M
/** The INSTALL partition (exFAT, labelled INSTALL) on an internal disk, if room has been made. */
export function findInstall(disks: Disk[]): Partition | null {
  for (const d of disks) {
    if (/USB|SD|MMC|1394/i.test(d.bus)) continue
    const p = d.partitions.find((x) => x.kind === 'exfat' && x.label?.toUpperCase() === 'INSTALL')
    if (p) return p
  }
  return null
}
/** Deletes INSTALL after checking, in the same run, that it is still that exFAT INSTALL and that no exFAT MACOS is left. */
export function removeInstallScript(disk: Disk, p: Partition): string {
  // oneclickmac makes 20 GB minus 16 MB; the Hackintosh-Kit made exactly 20 GB. Anything else isn't ours to delete.
  if (p.size < 19 * 1024 ** 3 || p.size > 21 * 1024 ** 3) throw appError(`That partition (${(p.size / 1024 ** 3).toFixed(1)} GB) isn’t the 20 GB INSTALL partition oneclickmac makes, so it stays. Nothing was changed.`)
  return [
    `$p = Get-Partition -DiskNumber ${disk.number} -PartitionNumber ${p.number} -ErrorAction SilentlyContinue`,
    `if (-not $p -or $p.Size -ne ${p.size} -or $p.GptType -ne '${BASIC_GUID}') { throw 'Partition ${p.number} on disk ${disk.number} is not the INSTALL partition any more. Nothing was changed.' }`,
    `$v = $p | Get-Volume`,
    `if ($v.FileSystemLabel -ne 'INSTALL' -or $v.FileSystem -ne 'exFAT') { throw 'Partition ${p.number} is not labelled INSTALL any more. Nothing was changed.' }`,
    `if (@(Get-Partition -DiskNumber ${disk.number} | Get-Volume -ErrorAction SilentlyContinue | Where-Object { $_.FileSystemLabel -eq 'MACOS' -and $_.FileSystem -eq 'exFAT' }).Count) { throw 'MACOS is still exFAT: macOS isn''t installed yet. Nothing was changed.' }`,
    `Remove-Partition -DiskNumber ${disk.number} -PartitionNumber ${p.number} -Confirm:$false`,
    `Write-Output 'OK INSTALL removed: ${Math.round(p.size / 1024 ** 3)} GB is unallocated now'`
  ].join('\n')
}
const q = (s: string): string => `'${s.replace(/'/g, "''")}'`
const say = (kind: 'STEP' | 'OK', text: string): string => `Write-Output ${q(`${kind} ${text}`)}`

/**
 * The exact PowerShell for a plan, built from the disks as they were just read. Pure: the dry run shows this text and
 * the real run executes this text. Every partition it deletes or resizes is re-checked (type and exact size) before
 * the first change; Windows is asked how far a partition can really shrink or grow before it is resized.
 */
export function diskScript(plan: DiskPlan, disks: Disk[]): string {
  const n = plan.ops[0]?.disk
  const d = disks.find((x) => x.number === n)
  if (!d || !eligible(d)) throw appError(`Disk ${n} can’t hold macOS.`)
  if (plan.ops.some((o) => o.disk !== n)) throw appError('A plan changes one disk only.')
  const part = (num: number): Partition => {
    const p = d.partitions.find((x) => x.number === num)
    if (!p) throw appError(`Partition ${num} is not on disk ${n} any more. Open Make room again.`)
    return p
  }
  const lines: string[] = [
    `$d = Get-Disk -Number ${n}`,
    ...(d.uid ? [`if ("$($d.UniqueId)".Trim() -ne ${q(d.uid)}) { throw 'Disk ${n} is a different disk now (its id changed). Nothing was changed.' }`] : []),
    `if (-not $d -or $d.PartitionStyle -ne 'GPT' -or $d.BusType -in @('USB', 'SD', 'MMC', '1394') -or $d.IsReadOnly -or $d.IsOffline -or $d.Size -ne ${d.size}) { throw 'Disk ${n} changed since the plan was made. Nothing was changed.' }`,
    `function Assert-Part($num, $type, $size) {`,
    `  $p = Get-Partition -DiskNumber ${n} -PartitionNumber $num -ErrorAction SilentlyContinue`,
    `  if (-not $p -or $p.GptType -ne $type -or [int64]$p.Size -ne [int64]$size) { throw "Disk ${n} changed since the plan was made (partition $num is not what it was). Nothing was changed." }`,
    `}`
  ]
  const body: string[] = []
  for (const op of plan.ops) {
    if (op.op === 'delete') {
      const p = part(op.partition)
      if (p.kind !== 'apfs') throw appError('oneclickmac deletes only old macOS (APFS) partitions.')
      lines.push(`Assert-Part ${p.number} '${APFS_GUID}' ${p.size}`)
      body.push(say('STEP', `Deleting partition ${p.number} (${op.label}, ${op.sizeGB} GB)`),
        `Remove-Partition -DiskNumber ${n} -PartitionNumber ${p.number} -Confirm:$false`,
        say('OK', `Partition ${p.number} deleted`))
    } else if (op.op === 'extend' || op.op === 'shrink') {
      const p = part(op.partition)
      if (p.kind !== 'ntfs' || !p.letter) throw appError('Only a Windows (NTFS) partition can be resized.')
      lines.push(`Assert-Part ${p.number} '${BASIC_GUID}' ${p.size}`)
      const target = Math.floor((op.op === 'extend' ? p.size + op.byGB * G : p.size - op.byGB * G) / M) * M
      const ask = `$s = Get-PartitionSupportedSize -DiskNumber ${n} -PartitionNumber ${p.number}`
      if (op.op === 'shrink') {
        // Asked before anything changes: Windows can't move some files (page file, hibernation, restore points).
        lines.push(ask, `if ([int64]$s.SizeMin -gt ${target}) { throw "Windows can shrink ${op.letter}: only to $([math]::Ceiling($s.SizeMin / 1GB)) GB right now: some files can't be moved. Pick a smaller macOS size or free up space on ${op.letter}:. Nothing was changed." }`)
        body.push(say('STEP', `Shrinking ${op.letter}: by ${op.byGB} GB`))
      } else {
        body.push(say('STEP', `Growing ${op.letter}: by ${op.byGB} GB`), ask,
          `if ([int64]$s.SizeMax -lt ${target}) { throw "The old macOS partitions are deleted, but Windows can grow ${op.letter}: only to $([math]::Floor($s.SizeMax / 1GB)) GB. Open Make room again: the freed space is listed there." }`)
      }
      body.push(`Resize-Partition -DiskNumber ${n} -PartitionNumber ${p.number} -Size ${target}`, say('OK', `${op.letter}: is now ${Math.round((target / G) * 10) / 10} GB`))
    } else {
      body.push(...createLines(op, n as number, plan, part))
    }
  }
  return [...lines, ...body].join('\n')
}

function createLines(op: Extract<DiskOp, { op: 'create' }>, n: number, plan: DiskPlan, part: (num: number) => Partition): string[] {
  const macBytes = plan.macGB * G
  if (op.label === 'INSTALL') {
    return [say('STEP', `Creating INSTALL (${op.sizeGB} GB)`),
      `$i = New-Partition -DiskNumber ${n} -Offset ($off + ${macBytes}) -Size ${INSTALL_BYTES} -GptType '${BASIC_GUID}' -AssignDriveLetter`,
      `Format-Volume -Partition $i -FileSystem exFAT -NewFileSystemLabel 'INSTALL' -Confirm:$false | Out-Null`,
      `$letter = (Get-Partition -DiskNumber ${n} -PartitionNumber $i.PartitionNumber).DriveLetter`,
      say('OK', 'INSTALL created'),
      `Write-Output ('INSTALL=' + $letter)`]
  }
  const at = op.at ?? { offset: M }
  const start = 'after' in at
    ? [`$at = Get-Partition -DiskNumber ${n} -PartitionNumber ${part(at.after).number}`, `$off = [int64]([math]::Ceiling(([int64]$at.Offset + [int64]$at.Size) / 1MB) * 1MB)`]
    : [`$off = [int64]${at.offset}`]
  return [...start,
    // Nothing may sit where MACOS and INSTALL go.
    `$clash = @(Get-Partition -DiskNumber ${n} | Where-Object { [int64]$_.Offset -lt ($off + ${macBytes + INSTALL_BYTES}) -and ([int64]$_.Offset + [int64]$_.Size) -gt $off })`,
    `if ($clash.Count) { throw ('The space for macOS is not empty: partition ' + $clash[0].PartitionNumber + ' is there. Open Make room again.') }`,
    say('STEP', `Creating MACOS (${op.sizeGB} GB)`),
    `$m = New-Partition -DiskNumber ${n} -Offset $off -Size ${macBytes} -GptType '${BASIC_GUID}'`,
    `Format-Volume -Partition $m -FileSystem exFAT -NewFileSystemLabel 'MACOS' -Confirm:$false | Out-Null`,
    say('OK', 'MACOS created')]
}
