export type PartKind = 'efi' | 'msr' | 'ntfs' | 'apfs' | 'fat32' | 'exfat' | 'recovery' | 'other'
export interface Partition { disk: number; number: number; letter?: string; kind: PartKind; label?: string; offset: number; size: number; free?: number; bitlocker?: boolean }
export interface Disk { number: number; model: string; bus: string; style: 'GPT' | 'MBR' | 'RAW'; size: number; isSystem: boolean; isBoot: boolean; offline?: boolean; readOnly?: boolean; partitions: Partition[] }
export type SpaceKind = 'reuse-apfs' | 'gap' | 'shrink' | 'none'
export interface SpaceCandidate { id: string; disk: number; kind: SpaceKind; title: string; detail: string; availableGB: number; blockedReason?: string; partitions?: number[]; growsPartition?: number }
export type DiskOp =
  | { op: 'delete'; disk: number; partition: number; label: string; sizeGB: number }
  | { op: 'extend'; disk: number; partition: number; letter: string; byGB: number; toGB: number }
  | { op: 'shrink'; disk: number; partition: number; letter: string; byGB: number; toGB: number }
  | { op: 'create'; disk: number; label: 'MACOS' | 'INSTALL'; sizeGB: number; fs: 'exFAT' }
export interface DiskPlan { ops: DiskOp[]; confirmWord: 'ERASE' | 'SHRINK'; macGB: number; installGB: 20; backToWindowsGB: number; cAfterGB?: number; cFreeAfterGB?: number; bitlockerWarning: boolean; /** BitLocker state couldn't be read for the partition that changes. */ bitlockerUnknown?: boolean }
export interface MacVersion { name: string; version: string; build: string; darwin: number; productId: string; sizeBytes: number; url: string; sha1: string; integrityUrl: string; allowed: boolean; recommended: boolean; reason?: string }
export type CatalogEntry = Omit<MacVersion, 'allowed' | 'recommended' | 'reason'>
export interface Catalog { fetchedAt: string; fromCache: boolean; versions: CatalogEntry[] }
export interface HardwareRow { part: string; name: string; detail: string; status: 'works' | 'extra' | 'off' | 'no' }
export interface ScanResult { at: string; reportPath: string; acpiDir: string; cards: HardwareRow[]; rows: HardwareRow[]; notices: string[]; smbios: string; darwinChosen: number }
export interface StickStatus {
  state: 'none' | 'ready' | 'incomplete' | 'other'
  letter?: string; disk?: number; model?: string; sizeBytes?: number; freeBytes?: number
  parts?: { efi: number; recovery: number; nullmoth: number }
  missing?: string[]
  match?: { backupId: string; files: number; mismatched: string[] }
  others: { model: string; sizeBytes: number; why: string }[]
}
export interface BiosSetting { name: string; value: string; required: boolean; why: string; now?: string }
export interface BiosGuide { biosKey: string; bootKey: string; settings: BiosSetting[]; raw: string }
export interface Backup { id: string; path: string; label: string; createdAt: string; files: number; bytes: number }
export interface Settings { verbose: boolean; pickerTimeout: number; keepInstaller: boolean; removeInstall: boolean; theme: 'light' | 'dark'; backupSources: string[] }
export type { AppError as EngineError } from './envelope'
export type JobKind = 'disk' | 'stick' | 'download' | 'backup' | 'restart' | 'cleanup'
/** One line of a running change, sent from the main process to the window as it happens. */
export interface JobEvent { job: string; kind: JobKind; type: 'step' | 'ok' | 'progress' | 'text' | 'done' | 'failed'; text: string; pct?: number }
export interface OcmApi {
  scan(): Promise<ScanResult>
  lastScan(): Promise<ScanResult | null>
  versions(): Promise<{ catalog: Catalog; versions: MacVersion[] }>
  disks(): Promise<Disk[]>
  space(): Promise<SpaceCandidate[]>
  plan(candidateId: string, macGB: number): Promise<DiskPlan>
  stick(): Promise<StickStatus>
  bios(): Promise<BiosGuide>
  backups(): Promise<Backup[]>
  compareBackup(id: string): Promise<{ files: number; mismatched: string[] }>
  /** Folder picker; the chosen folder is read in place (never copied) and remembered in settings. */
  addBackupSource(): Promise<Backup[]>
  settings(): Promise<Settings>
  saveSettings(s: Settings): Promise<void>
  openPath(p: string): Promise<void>
  /** Live lines of the running change. Returns the unsubscribe. */
  onJob(cb: (e: JobEvent) => void): () => void
  /** Stops the running change where it can stop safely (a download; never half a partition step). */
  cancelJob(): Promise<void>
  minimize(): void
  close(): void
}
export const API_METHODS = ['scan', 'lastScan', 'versions', 'disks', 'space', 'plan', 'stick', 'bios', 'backups', 'compareBackup', 'addBackupSource', 'settings', 'saveSettings', 'openPath', 'cancelJob'] as const
