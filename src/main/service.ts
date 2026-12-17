import { copyFileSync, createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'fs'
import { copyFile } from 'fs/promises'
import { pipeline } from 'stream/promises'
import { dirname, join, resolve } from 'path'
import type { Backup, CatalogEntry, Disk, InstallerState, OcmApi, ScanResult, Settings } from '../shared/types'
import { gb } from '../shared/format'
import { download as fetchPkg, isNetworkTrouble, sha1File, STOPPED, type AllGet, type RangeGet } from './download'
import { appError, type AppError } from '../shared/envelope'
import { loadCatalog } from './catalog'
import { findSpace, makePlan } from './plan'
import { guide, parseLine, plan as enginePlan, planResult, runEngine, scan as engineScan, type EngineConfig, type PlanResult } from './engine'
import { formatStickScript, refind, stickPartBytes, usbWriteArgs, whyNotStick, type UsbDisk } from './stickwrite'
import { applyEfiSettings } from './efisettings'
import { listVersions } from './versions'
import { describeEfi, hardwareRows } from './efiinfo'
import { findStick, REQUIRED, stickStatus } from './stick'
import { compare, listBackups, makeBackup, manifest, MANIFEST, ownBackups, walkFiles } from './backups'
import { cleanSettings, loadSettings, saveSettings } from './settings'
import { appendLog } from './log'
import type { Jobs, Say } from './jobs'
import { diskScript, findInstall, removeInstallScript } from './diskops'
import { requireAdmin } from './admin'
import { import1401, KNOWN_1401, RELEASES_URL, status1401, type Known1401 } from './import1401'

export interface ServiceDeps {
  engine: EngineConfig
  /** A path inside %LOCALAPPDATA%\oneclickmac. */
  data(...parts: string[]): string
  readDisks(): Promise<Disk[]>
  fetch(url: string): Promise<Buffer>
  pickFolder(): Promise<string | null>
  open(path: string): Promise<void>
  /** Where a drive letter's files are read from (tests point it at a folder). */
  driveRoot(letter: string): string
  /** The one-change-at-a-time runner; its events go to the window. */
  jobs: Jobs
  isAdmin(): Promise<boolean>
  /** Runs a PowerShell script that changes something (see pswrite.ts). */
  ps(script: string, onLine?: (l: string) => void, signal?: AbortSignal): Promise<string>
  getRange: RangeGet
  getAll: AllGet
  /** Free bytes on the drive that holds this path. */
  freeBytes(path: string): number
  /** A file from resources/scripts (mac-install.sh). */
  resource(name: string): string
  sleep(ms: number): Promise<void>
  pickFile(): Promise<string | null>
  /** 1401's USB disk list, with serials and ids. */
  usbList(): Promise<UsbDisk[]>
  /** shutdown.exe with these arguments. */
  shutdown(args: string[]): Promise<void>
  /** The folder that holds 1401 (resources/vendor: inside Program Files when installed). */
  vendor: string
  /** File picker for 1401's zip. */
  pickZip(): Promise<string | null>
  /** Opens a web page in the user's browser. */
  openUrl(url: string): Promise<void>
  /** Unpacks a zip into a folder. */
  extract(zip: string, dest: string, signal: AbortSignal): Promise<void>
  /** The 1401 zips oneclickmac takes (tests use their own). */
  known1401?: Known1401[]
}
const BACKUP_SPARE = 1024 ** 3
const stamp = (): string => new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-')
const PKG = 'InstallAssistant.pkg', MARKER = 'InstallAssistant.ocm.json'
const KEEP_SPARE = 5 * 1024 ** 3
const RETRIES = 5
export type Service = Omit<OcmApi, 'minimize' | 'close' | 'onJob'>

/** The macOS versions 1401 is always asked about after a scan; every newer one in Apple's catalog is asked too. */
export const ASK_DARWIN = [24, 25, 26]
/** 1401 plans macOS 15 (Darwin 24) and later only. */
const MIN_ASK = 24
const PREFERRED = 24
/** Notes about what a fresh 1401 build would pick; a working EFI decides these instead. */
const FRESH_BUILD_ONLY = /^(Wi-Fi|Bluetooth|Audio|USB):/
const LOGS_TOKEN = '%localappdata%\\oneclickmac\\logs'
type Plans = Record<number, PlanResult | AppError>
/** PowerShell's STEP/OK lines become the window's steps; everything else is shown as plain text. */
export function relay(l: string, say: Say): void {
  const m = /^(STEP|OK) (.*)$/.exec(l)
  if (m) say(m[1] === 'STEP' ? 'step' : 'ok', m[2])
  else if (l.trim() && !/^[A-Z]+=/.test(l)) say('text', l)
}
const isPlan = (p: PlanResult | AppError | undefined): p is PlanResult => !!p && 'ok' in p && p.ok
const asError = (e: unknown): AppError => {
  const o = e as Partial<AppError> & { message?: string }
  return typeof o?.reason === 'string' ? { kind: o.kind ?? 'engine', reason: o.reason, ...(o.where ? { where: o.where } : {}) } : { kind: 'engine', reason: o?.message ?? String(e) }
}

export function makeService(d: ServiceDeps): Service {
  const settingsFile = (): string => d.data('settings.json')
  const lastFile = (): string => d.data('scan', 'last.json')
  let plans: Plans = {}
  let disksCache: Disk[] | null = null
  /** The plan each dry run showed, by candidate and size: a real run must match it exactly. */
  const shown = new Map<string, string>()
  const planFor = (all: Disk[], id: string, macGB: number): ReturnType<typeof makePlan> => {
    const c = findSpace(all).find((x) => x.id === id)
    if (!c) throw appError('That place for macOS isn’t available any more. The disks changed since they were read; open Make room again.')
    return makePlan(c, all, Number(macGB))
  }

  const settings = (): Settings => loadSettings(settingsFile())
  const sources = (): string[] => settings().backupSources
  const backups = async (): Promise<Backup[]> => (await listBackups([...sources(), ...ownBackups(d.data('backups'))]))
    .map((b) => (resolve(b.path).toLowerCase().startsWith(resolve(d.data('backups')).toLowerCase()) && /-fresh-/i.test(b.path) ? { ...b, fresh: true } : b))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  /** The NullMoth driver package and the 1401 Mac app, vendored next to the engine. */
  const nullmoth = (prefix: string): string | undefined => {
    const dir = join(d.engine.cwd, '..', '..', 'NullMoth')
    try { const f = readdirSync(dir).find((x) => x.startsWith(prefix)); return f ? join(dir, f) : undefined } catch { return undefined }
  }
  const backUp = async (root: string, label: string, say: Say): Promise<boolean> => {
    const files = walkFiles(root)
    const need = files.reduce((n, f) => { try { return n + statSync(join(root, f)).size } catch { return n } }, 0)
    const free = d.freeBytes(d.data())
    if (free < need + BACKUP_SPARE) { say('text', `No backup made: the drive with oneclickmac’s data has ${gb(free)} free; the stick needs ${gb(need)}.`); return false }
    mkdirSync(d.data('backups'), { recursive: true })
    say('step', 'Backing up the stick')
    await makeBackup(root, d.data('backups', `${stamp()}-${label}`))
    say('ok', 'Backed up, with a SHA-256 list')
    return true
  }
  /** The working config.plist from the first backup folder that has one. */
  const workingConfig = (): string | null => sources().map((s) => join(s, 'EFI', 'OC', 'config.plist')).find((p) => existsSync(p)) ?? null
  const freshDisks = async (): Promise<Disk[]> => (disksCache = await d.readDisks())
  const catalog = (): ReturnType<typeof loadCatalog> => loadCatalog({ fetch: d.fetch, cacheFile: d.data('catalog.json') })
  const toAsk = (darwins: number[]): number[] => [...new Set([...ASK_DARWIN, ...darwins.filter((n) => n >= MIN_ASK)])].sort((a, b) => a - b)
  const askPlans = async (reportPath: string, acpiDir: string, ns: number[]): Promise<void> => {
    const results = await Promise.all(ns.map((n) => enginePlan(d.engine, reportPath, acpiDir, n).catch(asError)))
    ns.forEach((n, i) => { plans[n] = results[i] })
  }

  const readLast = (): { scan: ScanResult; plans: Plans } | null => {
    try {
      const j = JSON.parse(readFileSync(lastFile(), 'utf8')) as { scan: ScanResult; plans: Plans }
      if (!j.scan || !existsSync(j.scan.reportPath)) return null
      plans = j.plans ?? {}
      return j
    } catch {
      return null
    }
  }

  const readMarker = (root: string): InstallerState['ready'] | null => {
    try { return JSON.parse(readFileSync(join(root, MARKER), 'utf8')) } catch { return null }
  }
  const installerState = async (): Promise<InstallerState> => {
    const p = findInstall(await freshDisks())
    if (!p?.letter) return { letter: null }
    const root = d.driveRoot(p.letter)
    const m = readMarker(root)
    const size = (f: string): number => { try { return statSync(join(root, f)).size } catch { return 0 } }
    let free: number | undefined
    try { free = d.freeBytes(root) } catch { free = undefined }
    return {
      letter: p.letter, ...(free !== undefined ? { freeBytes: free } : {}),
      ...(m && size(PKG) === m.sizeBytes ? { ready: m } : {}),
      ...(size(`${PKG}.part`) ? { partialBytes: size(`${PKG}.part`) } : {})
    }
  }
  /** After an installer is on INSTALL: the Recovery script beside it, and (if asked and there's room) a copy in the cache. */
  const afterInstaller = async (root: string, v: CatalogEntry, say: Say): Promise<void> => {
    writeFileSync(join(root, MARKER), JSON.stringify({ productId: v.productId, name: v.name, version: v.version, build: v.build, sizeBytes: v.sizeBytes, checkedAt: new Date().toISOString() }))
    const sh = d.resource('mac-install.sh')
    if (sh && existsSync(sh)) { copyFileSync(sh, join(root, 'mac-install.sh')); say('ok', 'Recovery script copied next to it') }
    if (!settings().keepInstaller) return
    const cacheDir = d.data('cache')
    const free = d.freeBytes(d.data())
    if (free < v.sizeBytes + KEEP_SPARE) { say('text', `No copy kept: the drive with oneclickmac’s data has ${gb(free)} free, and a copy needs ${gb(v.sizeBytes + KEEP_SPARE)} with room to spare.`); return }
    mkdirSync(cacheDir, { recursive: true })
    say('step', 'Keeping a copy for next time')
    const keep = join(cacheDir, `InstallAssistant-${v.version}-${v.build}.pkg`)
    try {
      await pipeline(createReadStream(join(root, PKG)), createWriteStream(`${keep}.part`))
      renameSync(`${keep}.part`, keep)
    } catch (e) {
      rmSync(`${keep}.part`, { force: true })
      say('text', `No copy kept: ${(e as Error).message}`)
      return
    }
    say('ok', 'Copy kept')
  }
  const progress = (say: Say): ((done: number, total: number) => void) => {
    let last = -1, t = Date.now(), at = 0
    return (done, total) => {
      const pct = Math.floor((done / total) * 100)
      if (pct === last) return
      const now = Date.now(), mbs = now > t ? ((done - at) / 1024 ** 2) / ((now - t) / 1000) : 0
      last = pct; t = now; at = done
      say('progress', `${gb(done)} of ${gb(total)}${mbs > 0 && mbs < 10_000 ? ` · ${mbs.toFixed(1)} MB/s` : ''}`, pct)
    }
  }

  return {
    async scan() {
      // 1401 refuses a folder that already holds a scan, so old hardware is never reused: a new folder each time.
      const out = d.data('scan', new Date().toISOString().replace(/[:.]/g, '-'))
      const [{ reportPath, acpiDir }, cat] = await Promise.all([engineScan(d.engine, out), catalog().catch(() => null)])
      const ask = toAsk(cat?.versions.map((v) => v.darwin) ?? [])
      plans = {}
      await askPlans(reportPath, acpiDir, ask)
      const ok = ask.filter((n) => isPlan(plans[n]))
      const chosen = ok.includes(PREFERRED) ? PREFERRED : ok.length ? Math.max(...ok) : 0
      const base = chosen ? (plans[chosen] as PlanResult) : null
      const cfg = workingConfig()
      let efi
      try { efi = cfg ? describeEfi(cfg) : undefined } catch (e) { appendLog('scan', `working config.plist not readable: ${String(e)}`) }
      const { cards, rows } = base ? hardwareRows(base, efi) : { cards: [], rows: [] }
      const scan: ScanResult = {
        at: new Date().toISOString(), reportPath, acpiDir, cards, rows,
        notices: base ? base.notices.filter((n) => !n.includes('\n') && !(efi && FRESH_BUILD_ONLY.test(n))) : [...new Set(Object.values(plans).map((p) => (p as AppError).reason))],
        smbios: efi?.smbios || base?.smbios || '', darwinChosen: chosen
      }
      mkdirSync(d.data('scan'), { recursive: true })
      writeFileSync(lastFile(), JSON.stringify({ scan, plans }))
      return scan
    },
    async lastScan() { return readLast()?.scan ?? null },
    async versions() {
      const last = Object.keys(plans).length ? null : readLast()
      const cat = await catalog()
      // A macOS newer than the last scan knew about: ask 1401 now, so its card carries 1401's own answer.
      const missing = toAsk(cat.versions.map((v) => v.darwin)).filter((n) => !(n in plans))
      const base = last ?? readLast()
      if (missing.length && base) {
        await askPlans(base.scan.reportPath, base.scan.acpiDir, missing)
        writeFileSync(lastFile(), JSON.stringify({ scan: base.scan, plans }))
      }
      return { catalog: cat, versions: listVersions(cat, plans) }
    },
    disks: freshDisks,
    async space() { return findSpace(await freshDisks()) },
    async plan(id, macGB) {
      return planFor(disksCache ?? (await freshDisks()), id, macGB)
    },
    async dryRunPlan(id, macGB) {
      const all = await freshDisks()
      const plan = planFor(all, id, macGB)
      const script = diskScript(plan, all)
      shown.set(`${id}:${plan.macGB}`, JSON.stringify(plan.ops))
      return { plan, script }
    },
    applyPlan(id, macGB, word, haveKey) {
      return d.jobs.run('disk', async (say) => {
        await requireAdmin(d.isAdmin)
        say('step', 'Reading the disks again')
        const all = await freshDisks()
        const plan = planFor(all, id, macGB)
        const was = shown.get(`${id}:${plan.macGB}`)
        if (!was) throw appError('Look at the plan first: press Make room… again. Nothing was changed.')
        if (was !== JSON.stringify(plan.ops)) throw appError('The disks changed since you saw the plan. Nothing was changed. Look at the new plan and confirm again.')
        if (String(word ?? '').trim() !== plan.confirmWord) throw appError(`Type ${plan.confirmWord} to confirm. Nothing was changed.`)
        if ((plan.bitlockerWarning || plan.bitlockerUnknown) && haveKey !== true) throw appError('Confirm that you have the BitLocker recovery key first. Nothing was changed.')
        say('ok', 'The disks are as planned')
        const out = await d.ps(diskScript(plan, all), (l) => relay(l, say))
        shown.clear()
        disksCache = null
        return { installLetter: /^INSTALL=([A-Za-z])/m.exec(out)?.[1]?.toUpperCase() ?? null }
      })
    },
    async stick() {
      const list = await backups()
      return stickStatus(await freshDisks(), list[0], d.driveRoot)
    },
    async engine1401() { return status1401(d.vendor, d.known1401 ?? KNOWN_1401) },
    async import1401() {
      const zip = await d.pickZip()
      if (!zip) return null
      return d.jobs.run('setup', (say, signal) => import1401({ zip, vendor: d.vendor, known: d.known1401 ?? KNOWN_1401, extract: d.extract, freeBytes: d.freeBytes, say, signal }))
    },
    async open1401Releases() { await d.openUrl(RELEASES_URL) },
    async bios() {
      const last = readLast()
      if (!last) throw appError('Scan this PC first. The BIOS list comes from the scan.')
      return guide(d.engine, last.scan.reportPath, workingConfig(), last.scan.darwinChosen || PREFERRED)
    },
    backups,
    async compareBackup(id) {
      const b = (await backups()).find((x) => x.id === id)
      if (!b) throw appError('That backup folder is gone.')
      const s = findStick(await freshDisks())
      if (!s) throw appError('Plug in the 1401 stick to compare it.')
      return compare(await manifest(d.driveRoot(s.letter)), await manifest(b.path))
    },
    async addBackupSource() {
      const dir = await d.pickFolder()
      if (!dir) return backups()
      if (!existsSync(join(dir, 'EFI'))) throw appError('That folder has no EFI folder in it. Pick the folder that holds EFI, like the root of a 1401 stick.')
      const s = settings()
      if (!s.backupSources.some((x) => resolve(x).toLowerCase() === resolve(dir).toLowerCase())) saveSettings(settingsFile(), { ...s, backupSources: [...s.backupSources, dir] })
      return backups()
    },
    async settings() { return settings() },
    // Backup folders are added only through addBackupSource; a window's copy may be older, so it's ignored here.
    async saveSettings(s) { saveSettings(settingsFile(), { ...cleanSettings(s), backupSources: settings().backupSources }) },
    async openPath(p) {
      let target = String(p)
      if (/^(\\\\|\/\/)/.test(target)) throw appError('oneclickmac doesn’t open network folders.')
      if (target.toLowerCase() === LOGS_TOKEN) { target = d.data('logs'); mkdirSync(target, { recursive: true }) }
      let dir: boolean
      try { dir = statSync(target).isDirectory() } catch { dir = false }
      if (!dir) throw appError(`oneclickmac only opens folders, and this isn’t one: ${target}`)
      await d.open(target)
    },
    async cancelJob() { d.jobs.cancel() },
    async usbDisks() {
      const [list, all] = await Promise.all([d.usbList(), freshDisks()])
      const stick = findStick(all)
      return list.filter((u) => u.BusType === 'USB').map((u) => ({
        number: u.Number, model: u.FriendlyName, sizeBytes: u.Size, uid: u.UniqueId ?? '',
        letters: all.find((x) => x.number === u.Number)?.partitions.flatMap((p) => (p.letter ? [p.letter] : [])) ?? [],
        isStick: stick?.disk === u.Number, why: whyNotStick(u)
      }))
    },
    writeStick(o) {
      return d.jobs.run('stick', async (say, signal) => {
        await requireAdmin(d.isAdmin)
        if (String(o.word ?? '').trim() !== 'ERASE') throw appError('Type ERASE to confirm. Nothing was erased.')
        const disk = refind(await d.usbList(), { uid: o.uid, size: o.sizeBytes, model: o.model })
        if (!disk) throw appError('The stick you picked isn’t plugged in any more (or two identical sticks are). Nothing was erased. Check again and pick it.')
        const why = whyNotStick(disk)
        if (why.length) throw appError(`That disk can’t be erased: ${why.join('; ')}. Nothing was erased.`)
        let root: string
        let writtenDisk = disk.Number
        if (o.source === 'backup') {
          const b = (await backups()).find((x) => x.id === o.backupId)
          if (!b) throw appError('That backup folder is gone. Nothing was erased.')
          const missing = REQUIRED.filter((r) => !existsSync(join(b.path, r)))
          if (missing.length) throw appError(`That backup can’t start the installer: it has no ${missing.join(', ')}. Nothing was erased.`)
          const onStick = (await freshDisks()).find((x) => x.number === disk.Number)?.partitions.flatMap((p) => (p.letter ? [p.letter.toUpperCase()] : [])) ?? []
          const bl = /^([A-Za-z]):/.exec(b.path)?.[1]?.toUpperCase()
          if (bl && onStick.includes(bl)) throw appError(`That backup is on the stick you’re about to erase (${bl}:). Copy it to the PC first (EFI backups › Back up the stick now), then restore from the copy. Nothing was erased.`)
          if (b.bytes > stickPartBytes(disk.Size) - 16 * 1024 ** 2) throw appError(`That backup (${gb(b.bytes)}) doesn’t fit on this stick (${gb(stickPartBytes(disk.Size))} usable). Nothing was erased.`)
          const out = await d.ps(formatStickScript(disk), (l) => relay(l, say))
          const letter = /^LETTER=([A-Za-z])/m.exec(out)?.[1]?.toUpperCase()
          if (!letter) throw appError('The stick was erased, but Windows gave it no drive letter. Unplug it, plug it in again, and restore again.')
          root = d.driveRoot(letter)
          const files = walkFiles(b.path).filter((f) => f !== MANIFEST)
          if (!files.length) throw appError('The backup folder is empty now, so nothing could be copied. The stick is erased; restore again from another backup.')
          say('step', `Copying ${files.length} files from ${b.label}`)
          for (const [i, f] of files.entries()) {
            mkdirSync(dirname(join(root, f)), { recursive: true })
            await copyFile(join(b.path, f), join(root, f)) // async: the window keeps responding during a 1 GB copy
            if (i % 10 === 9 || i === files.length - 1) say('progress', `${i + 1} of ${files.length} files`, Math.round(((i + 1) / files.length) * 100))
          }
          say('step', 'Reading every file back (SHA-256)')
          const cmp = compare(await manifest(root), await manifest(b.path))
          if (cmp.mismatched.length) throw appError(`${cmp.mismatched.length} files on the stick differ from the backup after copying (${cmp.mismatched.slice(0, 3).join(', ')}). The stick may be failing; try another one.`)
          say('ok', `All ${cmp.files} files match the backup`)
        } else {
          const last = readLast()
          if (!last) throw appError('Scan this PC first. The fresh build comes from the scan. Nothing was erased.')
          const out = d.data('build', stamp())
          say('step', 'Building the EFI for this PC with 1401')
          const r = await runEngine(d.engine, ['-m', 'p1401', 'build', last.scan.reportPath, last.scan.acpiDir, out, '--macos', String(o.darwin), '--json'], undefined, 0, signal)
          const j = r.out.indexOf('{') >= 0 ? (() => { try { return JSON.parse(r.out.slice(r.out.indexOf('{'))) } catch { return null } })() : null
          const built = planResult(j, r.code, r.out)
          if (!('ok' in built)) throw appError(`1401 couldn’t build the EFI: ${built.reason} Nothing was erased.`, 'engine', built.where)
          say('ok', 'EFI built')
          const args = usbWriteArgs({ disk, buildDir: out, darwin: o.darwin, driver: nullmoth('nullmoth-nvidia-'), extra: nullmoth('1401-Mac-'), report: last.scan.reportPath })
          const w = await runEngine(d.engine, args, (l) => {
            const p = parseLine(l)
            if (p.kind === 'PROGRESS') say('progress', p.text, p.pct)
            else if (p.kind === 'STEP') say('step', p.text)
            else if (p.kind === 'OK') say('ok', p.text)
            else if (p.kind === 'TEXT' && l.trim()) say('text', l)
          }, 0, signal)
          if (w.code !== 0) { const e = planResult(null, w.code, w.out) as AppError; throw appError(e.reason, 'engine', e.where) }
          // The stick just written, found again by its id: never another stick named 1401 (the user's own may be plugged in).
          const again = refind(await d.usbList(), { uid: o.uid, size: o.sizeBytes, model: o.model })
          const part = again ? (await freshDisks()).find((x) => x.number === again.Number)?.partitions.find((p) => p.kind === 'fat32' && p.letter && p.label?.toUpperCase() === '1401') : undefined
          if (!part?.letter || !again) throw appError('1401 wrote the stick, but Windows doesn’t show its 1401 drive now. Unplug it, plug it in again and check.')
          writtenDisk = again.Number
          root = d.driveRoot(part.letter)
          const cfg = join(root, 'EFI', 'OC', 'config.plist')
          const st = settings()
          if (existsSync(cfg) && applyEfiSettings(cfg, st)) say('ok', `Settings written: verbose boot ${st.verbose ? 'on' : 'off'}, menu wait ${st.pickerTimeout} s`)
        }
        const sh = d.resource('mac-install.sh')
        if (sh && existsSync(sh)) { copyFileSync(sh, join(root, 'mac-install.sh')); say('ok', 'Recovery script copied to the stick') }
        if (o.source === 'fresh') await backUp(root, `fresh-darwin${o.darwin}`, say)
        disksCache = null
        const list = await backups()
        return stickStatus(await freshDisks(), o.source === 'backup' ? list.find((x) => x.id === o.backupId) : list[0], d.driveRoot, writtenDisk)
      })
    },
    restart(toFirmware) {
      return d.jobs.run('restart', async (say) => {
        say('step', toFirmware ? 'Restarting into the BIOS setup in 5 seconds' : 'Restarting in 5 seconds')
        await d.shutdown(toFirmware ? ['/r', '/fw', '/t', '5'] : ['/r', '/t', '5'])
      })
    },
    removeInstall(word) {
      return d.jobs.run('cleanup', async (say) => {
        await requireAdmin(d.isAdmin)
        const all = await freshDisks()
        const inst = findInstall(all)
        if (!inst) throw appError('There’s no INSTALL partition. Nothing was changed.')
        const disk = all.find((x) => x.number === inst.disk)!
        if (disk.partitions.some((p) => p.kind === 'exfat' && p.label?.toUpperCase() === 'MACOS')) throw appError('macOS isn’t installed yet: the MACOS partition is still exFAT. INSTALL holds the installer, so it stays. Nothing was changed.')
        if (String(word ?? '').trim() !== 'REMOVE') throw appError('Type REMOVE to confirm. Nothing was changed.')
        say('step', `Removing INSTALL (${inst.letter ? `${inst.letter}:, ` : ''}${gb(inst.size)})`)
        await d.ps(removeInstallScript(disk, inst), (l) => relay(l, say))
        disksCache = null
      })
    },
    backupStick() {
      return d.jobs.run('backup', async (say) => {
        const s = findStick(await freshDisks())
        if (!s) throw appError('Plug in the 1401 stick to back it up.')
        if (!(await backUp(d.driveRoot(s.letter), 'stick', say))) throw appError('Not enough free space for a backup. Nothing was copied.')
        return backups()
      })
    },
    installerState,
    download(productId) {
      return d.jobs.run('download', async (say, signal) => {
        const v = (await catalog()).versions.find((x) => x.productId === productId)
        if (!v) throw appError('That macOS is no longer in Apple’s catalog. Pick macOS again.')
        const p = findInstall(await freshDisks())
        if (!p?.letter) throw appError('Make room first: the installer goes onto the INSTALL partition, and there isn’t one yet.')
        const root = d.driveRoot(p.letter), dest = join(root, PKG)
        const m = readMarker(root)
        if (m?.productId === v.productId && existsSync(dest) && statSync(dest).size === v.sizeBytes) { say('ok', `${v.name} ${v.version} is already on INSTALL and was checked`); return installerState() }
        if (m && m.productId !== v.productId) { rmSync(dest, { force: true }); rmSync(join(root, MARKER), { force: true }); say('text', `Removed ${m.name} ${m.version} from INSTALL to make room`) }
        const have = existsSync(`${dest}.part`) ? statSync(`${dest}.part`).size : 0
        const free = d.freeBytes(root)
        if (free + have < v.sizeBytes) throw appError(`INSTALL (${p.letter}:) has only ${gb(free)} free; ${v.name} ${v.version} needs ${gb(v.sizeBytes)}.`)
        say('step', `Downloading ${v.name} ${v.version} (${v.build}) from Apple`)
        for (let tries = 0; ; tries++) {
          try {
            await fetchPkg({ url: v.url, integrityUrl: v.integrityUrl, sizeBytes: v.sizeBytes, sha1: v.sha1, dest, getRange: d.getRange, getAll: d.getAll, signal, onProgress: progress(say), onStep: (t) => say('step', t) })
            break
          } catch (e) {
            if (signal.aborted) throw appError(STOPPED)
            if (!isNetworkTrouble(e) || tries >= RETRIES) throw e
            say('text', `The connection dropped (${(e as Error).message}). Picking up again in 5 seconds (${tries + 1} of ${RETRIES}).`)
            await d.sleep(5000)
            if (signal.aborted) throw appError(STOPPED)
          }
        }
        say('ok', `Every piece and the whole file match Apple’s catalog`)
        await afterInstaller(root, v, say)
        return installerState()
      })
    },
    async useLocalInstaller() {
      const file = await d.pickFile()
      if (!file) return null
      return d.jobs.run('download', async (say, signal) => {
        const size = statSync(file).size
        const same = (await catalog()).versions.filter((v) => v.sizeBytes === size && v.sha1)
        if (!same.length) throw appError('That file isn’t an InstallAssistant.pkg from Apple’s current catalog: its size matches none of them.')
        const p = findInstall(await freshDisks())
        if (!p?.letter) throw appError('Make room first: the installer goes onto the INSTALL partition, and there isn’t one yet.')
        say('step', 'Checking the file against Apple’s catalog (SHA-1)')
        const tick = progress(say)
        const sha = await sha1File(file, (n) => tick(n, size), signal)
        const v = same.find((x) => x.sha1.toLowerCase() === sha)
        if (!v) throw appError('That file’s SHA-1 matches nothing in Apple’s catalog. It may be damaged or changed; download it instead.')
        say('ok', `It is ${v.name} ${v.version} (${v.build}), unchanged`)
        const root = d.driveRoot(p.letter)
        // The old installer and any unfinished download are replaced, so their space counts as free.
        const freed = [PKG, `${PKG}.part`].reduce((n, f) => { try { return n + statSync(join(root, f)).size } catch { return n } }, 0)
        const free = d.freeBytes(root) + freed
        if (free < size) throw appError(`INSTALL (${p.letter}:) has only ${gb(free)} free; this file needs ${gb(size)}.`)
        say('step', 'Copying it onto INSTALL')
        // Everything this replaces goes first, so the space counted as free above really is free during the copy.
        for (const f of [MARKER, PKG, `${PKG}.part`, `${PKG}.ocm-state.json`, `${PKG}.copy`]) rmSync(join(root, f), { force: true })
        const copy = join(root, `${PKG}.copy`)
        try {
          await pipeline(createReadStream(file), createWriteStream(copy), { signal })
          say('step', 'Checking the copy on INSTALL (SHA-1)')
          const copied = await sha1File(copy, (n) => tick(n, size), signal)
          if (copied !== sha) throw appError('The copy on INSTALL doesn’t match the file you picked. It was deleted; INSTALL may be failing, so try again.')
        } catch (e) {
          rmSync(copy, { force: true })
          if (signal.aborted) throw appError('Stopped. Nothing was kept; pick the file again to copy it.')
          throw e
        }
        renameSync(copy, join(root, PKG))
        await afterInstaller(root, v, say)
        return installerState()
      })
    }
  }
}
