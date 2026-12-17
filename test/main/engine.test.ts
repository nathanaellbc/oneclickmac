import { mkdtempSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { describe, expect, test } from 'vitest'
import { engineConfig, guideArgs, parseLine, parseGuide, planResult, runEngine, type EngineConfig } from '../../src/main/engine'

const fake: EngineConfig = { python: process.execPath, cwd: process.cwd(), pre: [join('test', 'fixtures', 'fake-engine.mjs')] }
const guideTxt = readFileSync('test/fixtures/guide.txt', 'utf8')
const plan = (d: number) => JSON.parse(readFileSync(`test/fixtures/plan-${d}.json`, 'utf8'))

describe('engine output lines', () => {
  test('progress, stop and plain lines', () => {
    expect(parseLine('PROGRESS 42 downloading macOS recovery from Apple')).toEqual({ kind: 'PROGRESS', pct: 42, text: 'downloading macOS recovery from Apple' })
    expect(parseLine('STOP UsbError: disk 2 is not the USB stick you picked any more.')).toEqual({ kind: 'STOP', text: 'UsbError: disk 2 is not the USB stick you picked any more.' })
    expect(parseLine('OK the stick is ready at D:\\')).toEqual({ kind: 'OK', text: 'the stick is ready at D:\\' })
    expect(parseLine('  [*] Gathering bluetooth information')).toEqual({ kind: 'TEXT', text: '  [*] Gathering bluetooth information' })
  })
})

describe('running the engine', () => {
  test('lines stream to the callback and the exit code comes back', async () => {
    const lines: string[] = []
    const r = await runEngine(fake, ['stop'], (l) => lines.push(l))
    expect(r.code).toBe(1)
    expect(lines).toContain('PROGRESS 42 downloading macOS recovery from Apple')
  })
  test('a missing python.exe gives a readable reason', async () => {
    await expect(runEngine({ ...fake, python: 'C:\\nope\\python.exe' }, [])).rejects.toMatchObject({ kind: 'setup', reason: expect.stringMatching(/1401 isn’t added yet/) })
  })
})

describe('plan results', () => {
  test('an OK plan is allowed', () => {
    expect(planResult(plan(24), 0, '')).toMatchObject({ ok: true, smbios: 'MacPro7,1', macos_version: '24.99.99' })
  })
  test('a refused version becomes an engine error with its own reason', () => {
    const r = planResult(plan(26), 1, '')
    expect(r).toMatchObject({ kind: 'engine' })
    expect((r as { reason: string }).reason).toMatch(/^This PC is capped at macOS Tahoe 26/)
  })
  test('output that is not JSON keeps the STOP line as the reason', () => {
    expect(planResult(null, 1, 'STEP x\nSTOP UsbError: no stick\nWHERE a.py:1')).toEqual({ kind: 'engine', reason: 'UsbError: no stick', where: 'a.py:1' })
  })
  test('a crash with no STOP line keeps its last line', () => {
    expect(planResult(null, 1, 'Traceback\nModuleNotFoundError: No module named p1401')).toMatchObject({ kind: 'engine', reason: 'ModuleNotFoundError: No module named p1401' })
  })
})

describe('BIOS guide', () => {
  const g = parseGuide(guideTxt)
  test('keys for this board', () => {
    expect(g.biosKey).toBe('F2 or Del')
    expect(g.bootKey).toBe('F11')
  })
  test('settings in the guide order, with what the scan saw', () => {
    expect(g.settings.map((s) => `${s.name}=${s.value}${s.required ? '!' : ''}`)).toEqual([
      'Secure Boot=Off!', 'CSM=Off!', 'Fast Boot=Off', 'Above 4G Decoding=On!', 'Resizable BAR=On!', 'XHCI Hand-off=On', 'CFG Lock=Off', 'VT-d=Off!'
    ])
    expect(g.settings[0]).toMatchObject({ now: 'already off, nothing to change' })
    expect(g.settings[1].why).toBe('macOS starts only in pure UEFI mode. With CSM on, graphics often stall during boot.')
  })
  test('a format change fails loudly and keeps the raw text', () => {
    expect(parseGuide('garbage')).toEqual({ biosKey: '', bootKey: '', settings: [], raw: 'garbage' })
  })
})

describe('review fixes: engine flags', () => {
  test('Python writes no __pycache__ next to the app and talks UTF-8', () => {
    const c = engineConfig('R')
    expect(c.pre).toEqual(['-E', '-s', '-B', '-X', 'utf8'])
  })
})

describe('long engine runs', () => {
  test('no timeout when 0, and Stop (the signal) ends the run', async () => {
    const ac = new AbortController()
    const t = Date.now()
    setTimeout(() => ac.abort(), 150)
    const r = await runEngine(fake, ['sleep'], undefined, 0, ac.signal)
    expect(r.code).not.toBe(0)
    expect(Date.now() - t).toBeLessThan(3000)
    expect((await runEngine(fake, ['nap'], undefined, 0)).code).toBe(0)
  })
})

describe('1401 3.x guide text', () => {
  test('keys written as [[F2]] come out plain', () => {
    const g = parseGuide("If that doesn't work: restart and press [[F2]] repeatedly right after power-on.\nOr restart and press [[F11]] repeatedly as the PC starts, to open its boot menu.\n")
    expect(g.biosKey).toBe('F2')
    expect(g.bootKey).toBe('F11')
  })
})

describe('the BIOS guide before an EFI exists (1401 3.x)', () => {
  const dir = (receipt?: unknown): string => {
    const d = mkdtempSync(join(tmpdir(), 'ocm-scan-'))
    writeFileSync(join(d, 'Report.json'), '{}')
    if (receipt !== undefined) writeFileSync(join(d, 'scan-evidence.json'), JSON.stringify(receipt))
    return join(d, 'Report.json')
  }
  test('passes the scan’s run id, so 1401 knows the report is this PC’s own fresh scan', () => {
    const r = dir({ run_id: 'd240381665a9444aa8135eadfaccf0d8', phase: 'complete' })
    expect(guideArgs(r, null, 24)).toEqual(['-m', 'p1401.guide', '--bios-only', r, '--run-id', 'd240381665a9444aa8135eadfaccf0d8'])
  })
  test('no receipt, or an odd run id, passes none', () => {
    const a = dir(), b = dir({ run_id: '../../x' })
    expect(guideArgs(a, null, 24)).toEqual(['-m', 'p1401.guide', '--bios-only', a])
    expect(guideArgs(b, null, 24)).toEqual(['-m', 'p1401.guide', '--bios-only', b])
  })
  test('with a working config.plist, the full guide as before', () => {
    expect(guideArgs('R.json', 'C.plist', 25)).toEqual(['-m', 'p1401.guide', 'R.json', 'C.plist', '--macos', '25'])
  })
})
