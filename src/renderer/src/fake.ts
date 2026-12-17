import type { CatalogEntry, Engine1401, InstallerState, JobEvent, JobKind } from '../../shared/types'
import type { Backup, BiosGuide, Catalog, Disk, DiskPlan, MacVersion, OcmApi, ScanResult, Settings, SpaceCandidate, StickStatus } from '../../shared/types'

/** Read-only data recorded from the author's PC on 2026-12-16; used by `npm run dev:fake` and the UI tests. */
export const fakeScan: ScanResult = {
  at: '2026-12-16T19:30:00Z',
  reportPath: 'C:\\fake\\Report.json',
  acpiDir: 'C:\\fake\\ACPI',
  smbios: 'MacPro7,1',
  darwinChosen: 24,
  notices: [
    'NullMoth driver: NVIDIA GeForce RTX 3060 Ti selected for macOS 15 (Darwin 24).',
    'Intel UHD Graphics 770 is disabled: macOS drives the NVIDIA card.',
    'Above 4G Decoding and Resizable BAR must be on for the NVIDIA driver.'
  ],
  cards: [
    { part: 'Processor', name: 'Intel Core i5-13600K', detail: 'Works, 6 performance and 8 efficiency cores, shown to macOS by CpuTopologyRebuild.', status: 'works' },
    { part: 'Graphics', name: 'NVIDIA GeForce RTX 3060 Ti', detail: 'Basic display while installing. Full acceleration once the NullMoth driver is in, which is why macOS 15 or 26.', status: 'extra' },
    { part: 'Wi-Fi & Bluetooth', name: 'Intel AX211', detail: 'Works, Wi-Fi through ForbiddenItlwm, Bluetooth through IntelBluetoothFirmware.', status: 'works' },
    { part: 'Audio', name: 'Realtek ALC897', detail: 'Works through AppleALC, layout 12, with SimpleHDA.', status: 'works' }
  ],
  rows: [
    { part: 'Board', name: 'ASRock B760M-ITX/D4 WiFi', detail: 'Mac identity: MacPro7,1.', status: 'works' },
    { part: 'Processor ID', name: 'Shown to macOS as a Comet Lake CPU', detail: 'Raptor Lake is not in Apple’s list, so the EFI reports a close relative.', status: 'works' },
    { part: 'Built-in graphics', name: 'Intel UHD Graphics 770', detail: 'Turned off. The RTX card drives every screen.', status: 'off' },
    { part: 'HDMI audio', name: 'NVIDIA HD Audio', detail: 'Turned off. Use the Realtek output instead.', status: 'off' },
    { part: 'Ethernet', name: 'Realtek RTL8125', detail: 'Works through RealtekRTL8111.', status: 'works' },
    { part: 'USB', name: 'Mapped ports', detail: 'USBToolBox with UTBMap.', status: 'works' },
    { part: 'Storage', name: 'ADATA SX6000PNP', detail: 'Works, power fix from NVMeFix.', status: 'works' }
  ]
}

const entry = (name: string, version: string, build: string, darwin: number, productId: string, sizeBytes: number, sha1: string, path: string): CatalogEntry => ({
  name, version, build, darwin, productId, sizeBytes, sha1,
  url: `https://swcdn.apple.com/content/downloads/${path}/InstallAssistant.pkg`,
  integrityUrl: `https://swcdn.apple.com/content/downloads/${path}/InstallAssistant.pkg.integrityDataV1`
})
/** Apple's catalog as read on 2026-12-16: the newest installer per macOS. */
export const fakeCatalog: Catalog = {
  fetchedAt: '2026-12-16T19:30:00Z',
  fromCache: false,
  versions: [
    entry('macOS 27 Golden Gate', '27.3', '26C62', 26, '142-81311', 18036135133, 'd004012049e8465c53f32166fa4712c1fa8b5d47', '14/21/142-81311-A_95T7MUXHJI/cs1e1tighchvfvkr9nds7jeljkl08cf1e5'),
    entry('macOS Tahoe', '26.7.4', '25G429', 25, '142-74223', 18391199226, '13c7d3da6ab7f7628d088bcb9eb3702bea408294', '41/14/142-74223-A_H5G5MXYK6W/pda2h5x998ukm40i2pciefgiko6caf3llw'),
    entry('macOS Sequoia', '15.8.4', '24H326', 24, '142-73801', 15654809255, 'd02ea4817e8485199d8902c85a416ef50847cdcc', '23/16/142-73801-A_0DHIZZEYHL/j965qb841nvd926ss308m4recrivzmfo6g'),
    entry('macOS Sonoma', '14.8.9', '23J631', 23, '142-00001', 13900000000, '', 'fake/sonoma'),
    entry('macOS Ventura', '13.7.8', '22H730', 22, '142-00002', 12500000000, '', 'fake/ventura'),
    entry('macOS Monterey', '12.7.6', '21H1320', 21, '142-00003', 12400000000, '', 'fake/monterey')
  ]
}
const notAsked = (d: number): string => `1401 was not asked about macOS ${d - 9} on this PC.`
export const fakeVersions: MacVersion[] = [
  { ...fakeCatalog.versions[2], allowed: true, recommended: true },
  { ...fakeCatalog.versions[1], allowed: true, recommended: false },
  { ...fakeCatalog.versions[0], allowed: false, recommended: false, reason: 'This PC is capped at macOS Tahoe 26: OpenCore-Simplify\'s compatibility check offers macOS versions up to macOS Tahoe 26 for its hardware, and Darwin 26 is not among them. Pick macOS 26 Tahoe in 1401 and build again.' },
  ...fakeCatalog.versions.slice(3).map((v) => ({ ...v, allowed: false, recommended: false, reason: notAsked(v.darwin) }))
]

const G = 1024 ** 3
export const fakeDisks: Disk[] = [
  { number: 0, model: 'ADATA SX6000PNP', bus: 'NVMe', style: 'GPT', size: 476.9 * G, isSystem: true, isBoot: true, partitions: [
    { disk: 0, number: 1, kind: 'efi', offset: 1048576, size: 0.2 * G },
    { disk: 0, number: 2, kind: 'msr', offset: 0.2 * G, size: 16 * 1024 ** 2 },
    { disk: 0, number: 3, kind: 'ntfs', letter: 'C', label: '', offset: 0.22 * G, size: 257.1 * G, free: 9.3 * G },
    { disk: 0, number: 4, kind: 'apfs', label: 'Data', offset: 257.32 * G, size: 100 * G },
    { disk: 0, number: 5, kind: 'apfs', label: 'Macintosh HD', offset: 357.32 * G, size: 118 * G }
  ] },
  { number: 1, model: 'External USB 3.0', bus: 'USB', style: 'GPT', size: 931.5 * G, isSystem: false, isBoot: false, partitions: [
    { disk: 1, number: 1, kind: 'ntfs', letter: 'F', label: 'DATA', offset: 1048576, size: 931.5 * G, free: 104.1 * G }
  ] },
  { number: 2, model: 'USB SanDisk 3.2Gen1', bus: 'USB', style: 'MBR', size: 14.3 * G, isSystem: false, isBoot: false, partitions: [
    { disk: 2, number: 1, kind: 'fat32', letter: 'D', label: '1401', offset: 1048576, size: 14.3 * G, free: 13.1 * G }
  ] }
]
export const fakeSpace: SpaceCandidate[] = [
  { id: '0-reuse', disk: 0, kind: 'reuse-apfs', title: 'Old macOS space', detail: 'ADATA SX6000PNP · 218 GB in two APFS partitions, next to C:', availableGB: 218, partitions: [4, 5], growsPartition: 3 },
  { id: '0-shrink-3', disk: 0, kind: 'shrink', title: 'Shrink C:', detail: 'C: has 9.3 GB free.', availableGB: 0, blockedReason: 'C: has only 9.3 GB free, so it can’t spare 80 GB and keep 25 GB for Windows.' }
]
export function fakePlan(macGB: number): DiskPlan {
  const mac = Math.max(60, Math.min(198, Math.round(macGB)))
  const back = 198 - mac
  return {
    ops: [
      { op: 'delete', disk: 0, partition: 4, label: 'Data', sizeGB: 100 },
      { op: 'delete', disk: 0, partition: 5, label: 'Macintosh HD', sizeGB: 118 },
      ...(back > 0 ? [{ op: 'extend' as const, disk: 0, partition: 3, letter: 'C', byGB: back, toGB: Math.round((257.1 + back) * 10) / 10 }] : []),
      { op: 'create', disk: 0, label: 'MACOS', sizeGB: mac, fs: 'exFAT' },
      { op: 'create', disk: 0, label: 'INSTALL', sizeGB: 20, fs: 'exFAT' }
    ],
    confirmWord: 'ERASE', macGB: mac, installGB: 20, backToWindowsGB: back,
    cAfterGB: Math.round((257.1 + back) * 10) / 10, cFreeAfterGB: Math.round((9.3 + back) * 10) / 10, bitlockerWarning: false
  }
}
export const fakeStick: StickStatus = {
  state: 'ready', letter: 'D', disk: 2, model: 'USB SanDisk 3.2Gen1', sizeBytes: 14.3 * G, freeBytes: 13.1 * G,
  parts: { efi: 62075063, recovery: 888618627, nullmoth: 270985952 },
  match: { backupId: '2026-10-28-working', files: 185, mismatched: [] },
  others: [{ model: 'External USB 3.0', sizeBytes: 931.5 * G, why: 'It’s larger than any USB stick and holds your files.' }]
}
export const fakeBios: BiosGuide = {
  biosKey: 'F2 or Del', bootKey: 'F11', raw: '',
  settings: [
    { name: 'Secure Boot', value: 'Off', required: true, why: 'The stick isn’t signed by Microsoft.' },
    { name: 'CSM', value: 'Off', required: true, why: 'macOS starts only in pure UEFI mode.' },
    { name: 'VT-d', value: 'Off', required: true, why: 'On 12th-gen and newer, macOS hangs at EXITBS:START with it on.' },
    { name: 'Above 4G Decoding', value: 'On', required: true, why: 'The NVIDIA driver maps the card’s memory above 4 GB.' },
    { name: 'Resizable BAR', value: 'On', required: true, why: 'Without it the screen stays on the startup logo once the driver is in.' },
    { name: 'XHCI Hand-off', value: 'On', required: false, why: 'Lets macOS take over the USB ports.' },
    { name: 'Fast Boot', value: 'Off', required: false, why: 'Fast Boot can skip USB, so the stick never shows.' },
    { name: 'CFG Lock', value: 'Off if shown', required: false, why: 'Most ASRock BIOSes hide it. Your EFI already works around it.' }
  ]
}
export const fakeBackups: Backup[] = [
  { id: '2026-10-28-working', path: 'F:\\14. MacOS\\Hackintosh-Kit\\stick', label: 'Working EFI, Sequoia', createdAt: '2026-10-28T12:00:00Z', files: 185, bytes: 1221679642 }
]
export const fakeSettings: Settings = { verbose: false, pickerTimeout: 20, keepInstaller: true, removeInstall: true, theme: 'light', backupSources: ['F:\\14. MacOS\\Hackintosh-Kit\\stick'] }

const later = <T>(v: T, ms = 300): Promise<T> => new Promise((r) => setTimeout(() => r(structuredClone(v)), ms))

/** Fake changes: the same events a real job sends, on a timer. Nothing on the PC changes. */
export function fakeJobs(step = 250): { on(cb: (e: JobEvent) => void): () => void; run<T>(kind: JobKind, lines: [JobEvent['type'], string, number?][], value: T): Promise<T>; cancel(): void } {
  const subs = new Set<(e: JobEvent) => void>()
  let stop = false
  return {
    on(cb) { subs.add(cb); return () => { subs.delete(cb) } },
    async run(kind, lines, value) {
      const job = `${kind}-fake-${Date.now()}`
      stop = false
      for (const [type, text, pct] of lines) {
        await new Promise((r) => setTimeout(r, step))
        if (stop) { subs.forEach((f) => f({ job, kind, type: 'failed', text: 'Stopped.' })); throw Object.assign(new Error('Stopped.'), { kind: 'app', reason: 'Stopped.' }) }
        subs.forEach((f) => f(pct === undefined ? { job, kind, type, text } : { job, kind, type, text, pct }))
      }
      subs.forEach((f) => f({ job, kind, type: 'done', text: '' }))
      return value
    },
    cancel() { stop = true }
  }
}

/** `no1401`: start as a fresh install, before 1401 is added (the first-run panel). */
export function makeFakeApi(delay = 300, opts: { no1401?: boolean } = {}): OcmApi {
  let has1401 = !opts.no1401
  const need1401 = (): Promise<never> => Promise.reject(Object.assign(new Error('setup'), { kind: 'setup', reason: '1401 isn’t added yet. Add it on the Check this PC screen: oneclickmac needs 1401 to read this PC and build the EFI.' }))
  const status = (): Engine1401 => ({ installed: has1401, version: has1401 ? '3.4.1' : null, supported: '3.4.1' })
  let settings = structuredClone(fakeSettings)
  const jobs = fakeJobs(delay)
  let installer: InstallerState = { letter: 'G', freeBytes: 20 * G }
  return {
    onJob: (cb) => jobs.on(cb),
    cancelJob: async () => jobs.cancel(),
    scan: () => (has1401 ? later(fakeScan, delay) : need1401()),
    lastScan: () => (has1401 ? later(fakeScan, delay) : need1401()),
    engine1401: () => later(status(), 0),
    import1401: async () => {
      await jobs.run('setup', [['step', 'Copying the zip and checking its SHA-256'], ['ok', 'It is 1401 3.4.1 for Windows, unchanged'], ['step', 'Unpacking'], ['step', 'Checking every file against 1401’s BUILD-MANIFEST.json'], ['ok', 'Every file matches'], ['ok', '1401 3.4.1 added']], null)
      has1401 = true
      return status()
    },
    open1401Releases: async () => {},
    versions: () => later({ catalog: fakeCatalog, versions: fakeVersions }, delay),
    disks: () => later(fakeDisks, delay),
    space: () => later(fakeSpace, delay),
    plan: (_id, macGB) => later(fakePlan(macGB), 0),
    dryRunPlan: (_id, macGB) => later({ plan: fakePlan(macGB), script: '# recorded data: the real app shows the exact PowerShell here\nRemove-Partition -DiskNumber 0 -PartitionNumber 4 -Confirm:$false' }, delay),
    applyPlan: async (_id, macGB, word) => {
      const p = fakePlan(macGB)
      if (word !== p.confirmWord) throw Object.assign(new Error('word'), { kind: 'app', reason: `Type ${p.confirmWord} to confirm. Nothing was changed.` })
      return jobs.run('disk', [['step', 'Reading the disks again'], ['ok', 'The disks are as planned'], ...p.ops.map((o): [JobEvent['type'], string] => ['step', o.op === 'create' ? `Creating ${o.label} (${o.sizeGB} GB)` : o.op === 'delete' ? `Deleting partition ${o.partition}` : `Growing C: by ${'byGB' in o ? o.byGB : 0} GB`]), ['ok', 'INSTALL created']], { installLetter: 'G' })
    },
    stick: () => later(fakeStick, delay),
    installerState: () => later(installer, delay),
    download: async (productId) => {
      const v = fakeCatalog.versions.find((x) => x.productId === productId)!
      const steps: [JobEvent['type'], string, number?][] = [['step', `Downloading ${v.name} ${v.version} (${v.build}) from Apple`]]
      for (let p = 0; p <= 100; p += 10) steps.push(['progress', `${(v.sizeBytes * p / 100 / G).toFixed(1)} GB of ${(v.sizeBytes / G).toFixed(1)} GB · 41.2 MB/s`, p])
      steps.push(['ok', 'Every piece and the whole file match Apple’s catalog'])
      await jobs.run('download', steps, null)
      installer = { ...installer, ready: { productId, name: v.name, version: v.version, build: v.build, sizeBytes: v.sizeBytes, checkedAt: new Date().toISOString() } }
      return structuredClone(installer)
    },
    useLocalInstaller: async () => null,
    usbDisks: () => later([
      { number: 2, model: fakeStick.model ?? 'USB SanDisk 3.2Gen1', sizeBytes: fakeStick.sizeBytes ?? 15401484288, uid: 'USBSTOR\\FAKE', letters: [fakeStick.letter ?? 'D'], isStick: true, why: [] },
      { number: 3, model: 'WD Elements 25A3', sizeBytes: 2000398934016, uid: 'USBSTOR\\WD', letters: ['E'], isStick: false, why: ['1863 GB is larger than any USB stick: it may be a backup drive'] }
    ], delay),
    writeStick: async (o) => {
      if (o.word !== 'ERASE') throw Object.assign(new Error('word'), { kind: 'app', reason: 'Type ERASE to confirm. Nothing was erased.' })
      const steps: [JobEvent['type'], string, number?][] = o.source === 'backup'
        ? [['step', 'Erasing ' + o.model], ['ok', 'Erased: one FAT32 partition named 1401'], ['step', 'Copying 185 files'], ['progress', '185 of 185 files', 100], ['ok', 'All 185 files match the backup'], ['ok', 'Recovery script copied to the stick']]
        : [['step', 'Building the EFI for this PC with 1401'], ['ok', 'EFI built'], ['progress', 'downloading macOS recovery from Apple', 50], ['ok', 'the stick is ready'], ['ok', 'Recovery script copied to the stick'], ['ok', 'Backed up, with a SHA-256 list']]
      return jobs.run('stick', steps, structuredClone(fakeStick))
    },
    restart: async (fw) => { await jobs.run('restart', [['step', fw ? 'Restarting into the BIOS setup in 5 seconds' : 'Restarting in 5 seconds']], undefined) },
    removeInstall: async (word) => {
      if (word !== 'REMOVE') throw Object.assign(new Error('word'), { kind: 'app', reason: 'Type REMOVE to confirm. Nothing was changed.' })
      await jobs.run('cleanup', [['step', 'Removing INSTALL (G:, 20.0 GB)'], ['ok', 'INSTALL removed: 20 GB is unallocated now']], undefined)
    },
    backupStick: () => jobs.run('backup', [['step', 'Backing up the stick'], ['ok', 'Backed up, with a SHA-256 list']], structuredClone(fakeBackups)),
    bios: () => later(fakeBios, delay),
    backups: () => later(fakeBackups, delay),
    compareBackup: () => later({ files: 185, mismatched: [] }, delay),
    addBackupSource: () => later(fakeBackups, delay),
    settings: () => later(settings, delay),
    saveSettings: async (s) => { settings = structuredClone(s) },
    openPath: async () => {},
    minimize: () => {},
    close: () => {}
  }
}
