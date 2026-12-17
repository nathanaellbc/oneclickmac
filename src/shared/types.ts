export type PartKind = 'efi' | 'msr' | 'ntfs' | 'apfs' | 'fat32' | 'exfat' | 'recovery' | 'other'
export interface Partition { disk: number; number: number; letter?: string; kind: PartKind; label?: string; offset: number; size: number; free?: number; bitlocker?: boolean }
export interface Disk { number: number; /** Windows' UniqueId for the disk, when it has one. */ uid?: string; model: string; bus: string; style: 'GPT' | 'MBR' | 'RAW'; size: number; isSystem: boolean; isBoot: boolean; offline?: boolean; readOnly?: boolean; partitions: Partition[] }
export type SpaceKind = 'reuse-apfs' | 'gap' | 'shrink' | 'none'
export interface SpaceCandidate { id: string; disk: number; kind: SpaceKind; title: string; detail: string; availableGB: number; blockedReason?: string; partitions?: number[]; growsPartition?: number; /** Where the free run starts, in bytes (old macOS space and gaps). */ offset?: number }
export type DiskOp =
  | { op: 'delete'; disk: number; partition: number; label: string; sizeGB: number }
  | { op: 'extend'; disk: number; partition: number; letter: string; byGB: number; toGB: number }
  | { op: 'shrink'; disk: number; partition: number; letter: string; byGB: number; toGB: number }
  /** MACOS says where it starts: right after a partition (once that one has been resized), or at a byte offset. INSTALL always follows MACOS. */
  | { op: 'create'; disk: number; label: 'MACOS' | 'INSTALL'; sizeGB: number; fs: 'exFAT'; at?: { after: number } | { offset: number } }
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
export interface Backup { id: string; path: string; label: string; createdAt: string; files: number; bytes: number; /** Made by oneclickmac after a fresh build: not yet known to start macOS. */ fresh?: boolean }
export interface Settings { verbose: boolean; pickerTimeout: number; keepInstaller: boolean; removeInstall: boolean; theme: 'light' | 'dark'; backupSources: string[] }
export type { AppError as EngineError } from './envelope'
export type JobKind = 'disk' | 'stick' | 'download' | 'backup' | 'restart' | 'cleanup' | 'setup'
/** Is 1401 added, which version, and which version oneclickmac takes. */
export interface Engine1401 { installed: boolean; version: string | null; supported: string }
/** One line of a running change, sent from the main process to the window as it happens. */
export interface JobEvent { job: string; kind: JobKind; type: 'step' | 'ok' | 'progress' | 'text' | 'done' | 'failed'; text: string; pct?: number }
/** What is on the INSTALL partition: a checked installer, part of one, or nothing. */
export interface InstallerState {
  letter: string | null
  freeBytes?: number
  ready?: { productId: string; name: string; version: string; build: string; sizeBytes: number; checkedAt: string }
  partialBytes?: number
}
/** A USB disk the stick can be written to, or why it can't. */
export interface UsbChoice { number: number; model: string; sizeBytes: number; uid: string; letters: string[]; isStick: boolean; why: string[] }
export interface WriteStick { number: number; uid: string; sizeBytes: number; model: string; source: 'backup' | 'fresh'; backupId?: string; darwin: number; word: string }
export interface OcmApi {
  scan(): Promise<ScanResult>
  lastScan(): Promise<ScanResult | null>
  versions(): Promise<{ catalog: Catalog; versions: MacVersion[] }>
  disks(): Promise<Disk[]>
  space(): Promise<SpaceCandidate[]>
  plan(candidateId: string, macGB: number): Promise<DiskPlan>
  /** The plan and the exact PowerShell it runs, from the disks as they are now. Changes nothing. */
  dryRunPlan(candidateId: string, macGB: number): Promise<{ plan: DiskPlan; script: string }>
  /** Runs the plan shown by the last dry run, after re-reading the disks. `word` must be the plan's confirm word. */
  applyPlan(candidateId: string, macGB: number, word: string, haveRecoveryKey: boolean): Promise<{ installLetter: string | null }>
  stick(): Promise<StickStatus>
  installerState(): Promise<InstallerState>
  usbDisks(): Promise<UsbChoice[]>
  /** Erases the picked USB stick (typed ERASE) and writes a backup onto it exactly, or a fresh 1401 build. */
  writeStick(o: WriteStick): Promise<StickStatus>
  /** Copies the 1401 stick into oneclickmac's backups folder, with a SHA-256 list. */
  backupStick(): Promise<Backup[]>
  /** Restarts the PC in 5 seconds, into the BIOS setup when toFirmware. */
  restart(toFirmware: boolean): Promise<void>
  /** Deletes the INSTALL partition (typed REMOVE), only once macOS is installed. Leaves 20 GB unallocated. */
  removeInstall(word: string): Promise<void>
  /** Downloads the catalog's InstallAssistant.pkg onto INSTALL, every chunk checked; resumes a partial one. */
  download(productId: string): Promise<InstallerState>
  /** File picker; the file is used only when its size and SHA-1 match a catalog entry, then copied onto INSTALL. */
  useLocalInstaller(): Promise<InstallerState | null>
  bios(): Promise<BiosGuide>
  /** Is 1401 added yet. */
  engine1401(): Promise<Engine1401>
  /** File picker for 1401-Windows-<version>.zip; checked and unpacked next to oneclickmac. Null when the picker was cancelled. */
  import1401(): Promise<Engine1401 | null>
  /** Opens 1401's releases page on GitHub in the browser. */
  open1401Releases(): Promise<void>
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
export const API_METHODS = ['scan', 'lastScan', 'versions', 'disks', 'space', 'plan', 'dryRunPlan', 'applyPlan', 'stick', 'installerState', 'usbDisks', 'writeStick', 'backupStick', 'restart', 'removeInstall', 'download', 'useLocalInstaller', 'bios', 'engine1401', 'import1401', 'open1401Releases', 'backups', 'compareBackup', 'addBackupSource', 'settings', 'saveSettings', 'openPath', 'cancelJob'] as const
