# Read-only: lists disks, partitions, volumes and BitLocker state as one JSON object. Changes nothing.
$ErrorActionPreference = 'SilentlyContinue'
$disks = Get-Disk | Select-Object Number, UniqueId, FriendlyName, BusType, PartitionStyle, Size, IsSystem, IsBoot, IsOffline, IsReadOnly
$parts = Get-Partition | Select-Object DiskNumber, PartitionNumber, DriveLetter, GptType, MbrType, Type, Offset, Size
$vols = Get-Volume | Where-Object DriveLetter | Select-Object DriveLetter, FileSystemLabel, FileSystem, Size, SizeRemaining
$blErr = $null
try { $bl = @(Get-BitLockerVolume -ErrorAction Stop | Select-Object MountPoint, ProtectionStatus, VolumeStatus) } catch { $bl = @(); $blErr = "$($_.Exception.Message)" }
[pscustomobject]@{ disks = @($disks); partitions = @($parts); volumes = @($vols); bitlocker = $bl; bitlockerError = $blErr } | ConvertTo-Json -Depth 4 -Compress
