# Read-only: lists disks, partitions, volumes and BitLocker state as one JSON object. Changes nothing.
$ErrorActionPreference = 'SilentlyContinue'
$disks = Get-Disk | Select-Object Number, FriendlyName, BusType, PartitionStyle, Size, IsSystem, IsBoot, IsOffline, IsReadOnly
$parts = Get-Partition | Select-Object DiskNumber, PartitionNumber, DriveLetter, GptType, MbrType, Type, Offset, Size
$vols = Get-Volume | Where-Object DriveLetter | Select-Object DriveLetter, FileSystemLabel, FileSystem, Size, SizeRemaining
$bl = @(Get-BitLockerVolume | Select-Object MountPoint, ProtectionStatus, VolumeStatus)
[pscustomobject]@{ disks = @($disks); partitions = @($parts); volumes = @($vols); bitlocker = $bl } | ConvertTo-Json -Depth 4 -Compress
