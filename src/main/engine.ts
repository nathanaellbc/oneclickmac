import { spawn } from 'child_process'
import { existsSync, mkdirSync, readFileSync } from 'fs'
import { dirname, join } from 'path'
import type { BiosGuide, BiosSetting } from '../shared/types'
import { appError, type AppError } from '../shared/envelope'
import { appendLog } from './log'

/** How to start 1401's bundled Python: `-E -s` keeps a PC's own Python install out, as 1401's app does; `-B` writes no __pycache__ next to the app; `-X utf8` because `-E` ignores PYTHONUTF8. */
export interface EngineConfig { python: string; cwd: string; pre: string[] }
export function engineConfig(resources: string): EngineConfig {
  const engine = join(resources, 'vendor', '1401', 'engine')
  return { python: join(engine, 'python', 'python.exe'), cwd: join(engine, 'app'), pre: ['-E', '-s', '-B', '-X', 'utf8'] }
}

export type Line = { kind: 'STEP' | 'OK' | 'STOP' | 'WHERE' | 'TEXT'; text: string } | { kind: 'PROGRESS'; pct: number; text: string }
export function parseLine(l: string): Line {
  const p = /^PROGRESS (\d+)\s*(.*)$/.exec(l)
  if (p) return { kind: 'PROGRESS', pct: Number(p[1]), text: p[2] }
  const m = /^(STEP|OK|STOP|WHERE) (.*)$/.exec(l)
  if (m) return { kind: m[1] as 'STEP', text: m[2] }
  return { kind: 'TEXT', text: l }
}

export function runEngine(cfg: EngineConfig, args: string[], onLine?: (l: string) => void, timeoutMs = 15 * 60_000, signal?: AbortSignal): Promise<{ code: number; out: string }> {
  return new Promise((resolve, reject) => {
    if (!existsSync(cfg.python)) return reject(appError('1401 isn’t added yet. Add it on the Check this PC screen: oneclickmac needs 1401 to read this PC and build the EFI.', 'setup'))
    const argv = [...cfg.pre, ...args]
    appendLog('engine', `run ${argv.join(' ')}`)
    const child = spawn(cfg.python, argv, { cwd: cfg.cwd, windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } })
    let out = '', buf = ''
    const take = (s: string, isErr: boolean): void => {
      out += s
      if (isErr) { appendLog('engine!', s.trimEnd()); return }
      buf += s
      const lines = buf.split(/\r?\n/)
      buf = lines.pop() ?? ''
      for (const l of lines) { appendLog('engine', l); onLine?.(l) }
    }
    // setEncoding keeps a multi-byte character whole when it is split across two chunks.
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8')
    child.stdout.on('data', (c: string) => take(c, false))
    child.stderr.on('data', (c: string) => take(c, true))
    // 0 = no time limit (writing a stick can take longer than any fixed limit); Stop ends it through the signal.
    const timer = timeoutMs > 0 ? setTimeout(() => child.kill(), timeoutMs) : undefined
    const stop = (): void => { child.kill() }
    if (signal?.aborted) stop(); else signal?.addEventListener('abort', stop, { once: true })
    child.on('error', (e) => { clearTimeout(timer); reject(appError(`The 1401 engine is missing or can't start: ${e.message}`, 'engine')) })
    child.on('close', (code) => {
      clearTimeout(timer); signal?.removeEventListener('abort', stop)
      if (buf) { appendLog('engine', buf); onLine?.(buf) }
      resolve({ code: code ?? -1, out })
    })
  })
}

/** 1401's own USB disk list (`p1401.usbwriter` with no arguments prints it as JSON). */
export async function usbList(cfg: EngineConfig): Promise<import('./stickwrite').UsbDisk[]> {
  const r = await runEngine(cfg, ['-m', 'p1401.usbwriter'])
  const i = r.out.indexOf('[')
  try { if (r.code === 0 && i >= 0) return JSON.parse(r.out.slice(i)) } catch { /* below */ }
  const e = planResult(null, r.code, r.out) as AppError
  throw appError(`1401 couldn’t list the USB disks: ${e.reason}`, 'engine', e.where)
}

export interface PlanResult { ok: true; macos_version: string; smbios: string; notices: string[]; decisions: { prompt: string; answer: string }[]; hardware_summary: Record<string, unknown>; kexts: string[]; disabled_devices: Record<string, string>; bios_requirements: string[]; needs_oclp: boolean }

/** The engine's own reason, never a guess: the JSON error, else the STOP line, else the last line it printed. */
export function planResult(json: (Partial<PlanResult> & { ok?: boolean; error?: string }) | null, code: number, out: string): PlanResult | AppError {
  if (json && json.ok) return json as PlanResult
  if (json && json.error) return { kind: 'engine', reason: json.error.replace(/^[A-Z][A-Za-z]+: /, '') }
  const lines = out.split(/\r?\n/).map((l) => l.trimEnd()).filter(Boolean)
  const stop = lines.map(parseLine).find((l) => l.kind === 'STOP')
  const where = lines.map(parseLine).find((l) => l.kind === 'WHERE')
  if (stop) return where ? { kind: 'engine', reason: stop.text, where: where.text } : { kind: 'engine', reason: stop.text }
  return { kind: 'engine', reason: lines.at(-1) ?? `The 1401 engine stopped with exit code ${code} and printed nothing.` }
}

const tryJson = (s: string): Record<string, unknown> | null => {
  const i = s.indexOf('{')
  if (i < 0) return null
  try { return JSON.parse(s.slice(i)) } catch { return null }
}

export async function scan(cfg: EngineConfig, outDir: string, onLine?: (l: string) => void): Promise<{ reportPath: string; acpiDir: string }> {
  mkdirSync(outDir, { recursive: true })
  const r = await runEngine(cfg, ['-m', 'p1401.scan', outDir], onLine)
  const reportPath = join(outDir, 'Report.json'), acpiDir = join(outDir, 'ACPI')
  if (r.code !== 0 || !existsSync(reportPath)) {
    const e = planResult(null, r.code, r.out) as AppError
    throw appError(e.reason, 'engine', e.where)
  }
  return { reportPath, acpiDir }
}

/** 1401's `plan` takes no output folder (only `build` does); it works in its own temporary folder, so plans can run side by side. */
export async function plan(cfg: EngineConfig, reportPath: string, acpiDir: string, darwin: number): Promise<PlanResult | AppError> {
  const r = await runEngine(cfg, ['-m', 'p1401', 'plan', reportPath, acpiDir, '--macos', String(darwin), '--json'])
  return planResult(tryJson(r.out) as Parameters<typeof planResult>[0], r.code, r.out)
}

/**
 * With a working config.plist, the full guide; without one, 1401's firmware-only review from the scan. 1401 3.x
 * trusts that review only when told the scan's run id (from scan-evidence.json, which its scan writes beside Report.json).
 */
export function guideArgs(reportPath: string, configPlist: string | null, darwin: number): string[] {
  if (configPlist) return ['-m', 'p1401.guide', reportPath, configPlist, '--macos', String(darwin)]
  let run: unknown
  try { run = JSON.parse(readFileSync(join(dirname(reportPath), 'scan-evidence.json'), 'utf8')).run_id } catch { run = undefined }
  return ['-m', 'p1401.guide', '--bios-only', reportPath, ...(typeof run === 'string' && /^[0-9a-f]{32}$/.test(run) ? ['--run-id', run] : [])]
}
export async function guide(cfg: EngineConfig, reportPath: string, configPlist: string | null, darwin: number): Promise<BiosGuide> {
  const r = await runEngine(cfg, guideArgs(reportPath, configPlist, darwin))
  if (r.code !== 0) {
    const e = planResult(null, r.code, r.out) as AppError
    throw appError(e.reason, 'engine', e.where)
  }
  return parseGuide(r.out)
}

const SKIP = "If your BIOS doesn't have this setting, skip it."
/** Parses `p1401.guide`'s text. If its format changes, settings come back empty and the raw text is kept for display. */
export function parseGuide(raw: string): BiosGuide {
  // 1401 3.x marks keys as [[F2]] for its own window; plain text here.
  const text = raw.replace(/\[\[([^\]]+)\]\]/g, '$1')
  const biosKey = /press (.+?) repeatedly right after power-on/.exec(text)?.[1] ?? ''
  const bootKey = /press (\S+) repeatedly as the PC starts/.exec(text)?.[1] ?? ''
  const settings: BiosSetting[] = []
  for (const m of text.matchAll(/^\s+- \*\*(.+?) -> (.+?)\*\* \((must|recommended)\)\. (.*)$/gm)) {
    const name = m[1].replace(/\s*\(.*\)\s*$/, '').split(' / ')[0].trim()
    let rest = m[4]
    const nowM = /\s*\[([^\]]+)\]/.exec(rest)
    const now = nowM?.[1]
    if (nowM) rest = rest.slice(0, nowM.index)
    const why = rest.replace(SKIP, '').trim()
    settings.push({ name, value: m[2].trim(), required: m[3] === 'must', why, ...(now ? { now } : {}) })
  }
  if (!settings.length) appendLog('guide', 'could not read any BIOS settings from the guide text; showing it as is')
  return { biosKey, bootKey, settings, raw: text }
}
