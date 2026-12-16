import { describe, expect, test } from 'vitest'
import { parseDisks } from '../../src/main/disks'

const raw = {
  disks: [{ Number: 0, FriendlyName: 'X', BusType: 'NVMe', PartitionStyle: 'GPT', Size: 1e12, IsSystem: true, IsBoot: true, IsOffline: false, IsReadOnly: false }],
  partitions: [{ DiskNumber: 0, PartitionNumber: 1, DriveLetter: 'C', GptType: '{ebd0a0a2-b9e5-4433-87c0-68b6b72699c7}', MbrType: null, Type: 'Basic', Offset: 1048576, Size: 5e11 }],
  volumes: [{ DriveLetter: 'C', FileSystemLabel: '', FileSystem: 'NTFS', Size: 5e11, SizeRemaining: 1e11 }],
  bitlocker: []
}
describe('BitLocker state', () => {
  test('read fine and not encrypted: false', () => {
    expect(parseDisks(raw)[0].partitions[0].bitlocker).toBe(false)
  })
  test('could not be read: unknown, never "not encrypted"', () => {
    expect(parseDisks({ ...raw, bitlockerError: 'Access denied' })[0].partitions[0].bitlocker).toBeUndefined()
  })
})
