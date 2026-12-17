import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'fs'
import { join, resolve } from 'path'
import type { Backup, Disk, OcmApi, ScanResult, Settings } from '../shared/types'
import { appError, type AppError } from '../shared/envelope'
import { loadCatalog } from './catalog'
import { findSpace, makePlan } from './plan'
import { guide, plan as enginePlan, scan as engineScan, type EngineConfig, type PlanResult } from './engine'
import { listVersions } from './versions'
import { describeEfi, hardwareRows } from './efiinfo'
import { findStick, stickStatus } from './stick'
import { compare, listBackups, manifest } from './backups'
import { cleanSettings, loadSettings, saveSettings } from './settings'
import { appendLog } from './log'
import type { Jobs, Say } from './jobs'
import { diskScript } from './diskops'
import { requireAdmin } from './admin'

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
}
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
  const backups = async (): Promise<Backup[]> => (await listBackups(sources())).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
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
      let dir = false
      try { dir = statSync(target).isDirectory() } catch { dir = false }
      if (!dir) throw appError(`oneclickmac only opens folders, and this isn’t one: ${target}`)
      await d.open(target)
    },
    async cancelJob() { d.jobs.cancel() }
  }
}
