# oneclickmac Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A working Electron app with all eight screens of `mockups/app-v4.html`, frameless, showing this PC's real data from read-only sources (1401 scan and plan, Apple catalog, disks, USB stick, BIOS guide, EFI backups). Nothing on the PC is changed.

**Architecture:** The Electron main process owns every system call (child processes, PowerShell, HTTPS, file reads) and exposes a typed API through a preload bridge. The React renderer only calls that API. Each system source is one module in `src/main/` with a pure parser that is unit-tested against output recorded on this PC.

**Tech Stack:** Electron (latest stable), electron-vite, React 19, TypeScript (strict), Vitest + @testing-library/react + jsdom, `plist` (npm), `qrcode` (npm). Node 24 is installed.

**Spec:** `docs/superpowers/specs/2026-12-16-oneclickmac-design.md` (approved 2026-12-16). Look and copy: `mockups/app-v4.html`.

## Global Constraints

- Phase 1 is read-only: no partition, stick, download, BIOS restart or config.plist writes. Buttons for those show a toast: "Coming in the next version. Nothing was changed."
- Window: `frame: false`, `transparent: true`, no `titleBarOverlay`, not resizable, no maximize; window 1400 x 920, app 1340 x 860 inside a transparent shadow margin; content zooms down (`webContents.setZoomFactor`) when the work area is smaller.
- Drag regions: top bar and empty rail space `-webkit-app-region: drag`; every button `no-drag`. Own minimize and close buttons, top-right of the top bar.
- The whole app runs elevated: `requestedExecutionLevel: requireAdministrator` (electron-builder `win.requestedExecutionLevel`), and the dev script must be started from an elevated terminal.
- Security: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` for the renderer.
- Engine: `resources/vendor/1401/` holds 1401 2.6.3's `engine/` and `NullMoth/` folders unchanged, plus `LICENSE.txt` and `NOTICE.md`. Run with cwd `resources/vendor/1401/engine/app` and exe `../python/python.exe`.
- UI copy in English, exactly as in `app-v4.html` wherever the mockup has it.
- Motion: ease `cubic-bezier(.16,1,.3,1)`. Hover scale: hardware cards 1.0125, version cards 1.0075, `.go` buttons 1.015. No translateY lift on hover. No infinite pulsing animations. Respect `prefers-reduced-motion`.
- Fonts: `local("Helvetica Neue")`/`local("Helvetica")` first, then bundled TeX Gyre Heros (`resources/fonts/texgyreheros-{regular,bold}.otf` from CTAN `fonts/tex-gyre/opentype/`, GUST Font License).
- Sizes shown as Windows does (GiB with "GB" label, one decimal), e.g. 15,667,278,673 bytes → "14.6 GB".
- Logs: every child-process line and command to `%LOCALAPPDATA%\oneclickmac\logs\<YYYY-MM-DD>.log`.

## Review Focus

1. **No internet:** catalog fetch fails → Pick macOS shows an error card with "Try again" and the last cached catalog (if any) marked with its date; scan, disks and stick still work. Test in Task 5.
2. **Engine fails or Python missing:** a `STOP …` line or non-zero exit → error card showing the engine's own reason line, never a blank screen. Test in Task 6.
3. **No space anywhere:** no APFS, no gap ≥ 80 GB, no NTFS that can spare 60 GB + 20 GB while keeping 25 GB free → Make room shows each disk with its blocked reason and the continue button disabled. Test in Task 4.
4. **No stick, or a "1401" stick missing files:** USB screen shows "Plug in a USB stick" or lists the missing paths. Test in Task 8.
5. **BitLocker-encrypted C: chosen for shrink:** the plan carries `bitlockerWarning: true` and the screen shows the recovery-key warning. Test in Task 4.

---

## File Structure

```
oneclickmac/
  package.json, electron.vite.config.ts, tsconfig*.json, vitest.config.ts, electron-builder.yml, .gitignore, LICENSE (PolyForm NC 1.0.0 + notices)
  resources/vendor/1401/{engine,NullMoth,LICENSE.txt,NOTICE.md}
  resources/fonts/texgyreheros-regular.otf, texgyreheros-bold.otf
  src/shared/types.ts          every type crossing IPC
  src/shared/format.ts         gb(bytes), bytes formatting, darwin <-> macOS mapping
  src/main/index.ts            app start, single instance
  src/main/window.ts           windowOptions(), createWindow(), fitToWorkArea()
  src/main/log.ts              appendLog(source, line)
  src/main/ps.ts               runPowerShellJson<T>(script): Promise<T>
  src/main/disks.ts            readDisks(): Promise<Disk[]>; parseDisks(raw): Disk[]
  src/main/plan.ts             findSpace(disks), makePlan(candidate, macGB)  (pure)
  src/main/catalog.ts          loadCatalog(), parseCatalog(plistObj), parseDist(xml)
  src/main/engine.ts           runEngine(args, onLine), scan(), plan(), guide(); parseLine(), parseGuide()
  src/main/versions.ts         listVersions(scan, catalog)
  src/main/efiinfo.ts          describeEfi(configPlistPath): EfiFacts
  src/main/stick.ts            findStick(volumes), checkStick(root, backup)
  src/main/backups.ts          listBackups(), manifest(dir), compare(a, b)
  src/main/settings.ts         loadSettings(), saveSettings()
  src/main/api.ts              registerIpc(): every ipcMain.handle
  src/preload/index.ts         contextBridge.exposeInMainWorld('ocm', api)
  src/renderer/index.html, src/renderer/main.tsx, App.tsx
  src/renderer/styles/app.css  ported from app-v4.html
  src/renderer/api.ts          typed window.ocm + fakeApi (fixtures) for tests and `npm run dev:fake`
  src/renderer/components/     Rail.tsx, TopBar.tsx, WindowControls.tsx, Stage.tsx, Side.tsx, Toast.tsx, Icon.tsx (SVG sprite), ThemeSwitch.tsx
  src/renderer/screens/        Check.tsx, PickMacos.tsx, MakeRoom.tsx, UsbStick.tsx, Download.tsx, Restart.tsx, Backups.tsx, Settings.tsx
  test/fixtures/               disks.json, catalog-subset.json, dist/*.dist, plan-24.json, plan-25.json, plan-26-stop.txt, guide.txt, config.plist, scan/Report.json
  test/main/*.test.ts, test/renderer/*.test.tsx
```

## Shared types (Task 2 creates them; all later tasks use exactly these names)

```ts
export type PartKind = 'efi' | 'msr' | 'ntfs' | 'apfs' | 'fat32' | 'exfat' | 'recovery' | 'other';
export interface Partition { disk: number; number: number; letter?: string; kind: PartKind; label?: string; offset: number; size: number; free?: number; bitlocker?: boolean }
export interface Disk { number: number; model: string; bus: string; style: 'GPT' | 'MBR' | 'RAW'; size: number; isSystem: boolean; isBoot: boolean; partitions: Partition[] }
export type SpaceKind = 'reuse-apfs' | 'gap' | 'shrink';
export interface SpaceCandidate { id: string; disk: number; kind: SpaceKind; title: string; detail: string; availableGB: number; blockedReason?: string; partitions?: number[]; growsPartition?: number }
export type DiskOp =
  | { op: 'delete'; disk: number; partition: number; label: string; sizeGB: number }
  | { op: 'extend'; disk: number; partition: number; letter: string; byGB: number; toGB: number }
  | { op: 'shrink'; disk: number; partition: number; letter: string; byGB: number; toGB: number }
  | { op: 'create'; disk: number; label: 'MACOS' | 'INSTALL'; sizeGB: number; fs: 'exFAT' };
export interface DiskPlan { ops: DiskOp[]; confirmWord: 'ERASE' | 'SHRINK'; macGB: number; installGB: 20; backToWindowsGB: number; cAfterGB?: number; cFreeAfterGB?: number; bitlockerWarning: boolean }
export interface MacVersion { name: string; version: string; build: string; darwin: number; productId: string; sizeBytes: number; url: string; sha1: string; integrityUrl: string; allowed: boolean; recommended: boolean; reason?: string }
export interface Catalog { fetchedAt: string; fromCache: boolean; versions: Omit<MacVersion, 'allowed' | 'recommended' | 'reason'>[] }
export interface HardwareRow { part: string; name: string; detail: string; status: 'works' | 'extra' | 'off' | 'no' }
export interface ScanResult { at: string; reportPath: string; acpiDir: string; cards: HardwareRow[]; rows: HardwareRow[]; notices: string[]; smbios: string; darwinChosen: number }
export interface StickStatus { state: 'none' | 'ready' | 'incomplete' | 'other'; letter?: string; disk?: number; model?: string; sizeBytes?: number; freeBytes?: number; parts?: { efi: number; recovery: number; nullmoth: number }; missing?: string[]; match?: { backupId: string; files: number; mismatched: string[] }; others: { model: string; sizeBytes: number; why: string }[] }
export interface BiosSetting { name: string; value: string; required: boolean; why: string }
export interface BiosGuide { biosKey: string; bootKey: string; settings: BiosSetting[]; raw: string }
export interface Backup { id: string; path: string; label: string; createdAt: string; files: number; bytes: number }
export interface Settings { verbose: boolean; pickerTimeout: number; keepInstaller: boolean; removeInstall: boolean; theme: 'light' | 'dark'; backupSources: string[] }
export interface EngineError { kind: 'engine'; reason: string; where?: string }
export interface OcmApi {
  scan(): Promise<ScanResult>; lastScan(): Promise<ScanResult | null>;
  versions(): Promise<{ catalog: Catalog; versions: MacVersion[] }>;
  disks(): Promise<Disk[]>; space(): Promise<SpaceCandidate[]>; plan(candidateId: string, macGB: number): Promise<DiskPlan>;
  stick(): Promise<StickStatus>; bios(): Promise<BiosGuide>;
  backups(): Promise<Backup[]>; compareBackup(id: string): Promise<{ files: number; mismatched: string[] }>;
  settings(): Promise<Settings>; saveSettings(s: Settings): Promise<void>;
  openPath(p: string): Promise<void>; minimize(): void; close(): void;
}
```

---

### Task 1: Project, frameless window, vendored engine

**Files:**
- Create: the scaffold (see Step 1), `src/main/window.ts`, `src/main/log.ts`, `electron-builder.yml`, `LICENSE`, `resources/vendor/1401/**`, `resources/fonts/*`
- Test: `test/main/window.test.ts`

**Interfaces:**
- Produces: `windowOptions(): BrowserWindowConstructorOptions`, `fitZoom(workArea: {width:number;height:number}): number`, `appendLog(source: string, line: string): void`

- [ ] **Step 1: Scaffold.** `F:\14. MacOS\oneclickmac` already holds `PRODUCT.md`, `docs/`, `mockups/`. Run `npm create @quick-start/electron@latest ocm-tmp -- --template react-ts` in the scratchpad, move its contents into `F:\14. MacOS\oneclickmac` (keep existing files), `git init`, add `.gitignore` (`node_modules/ out/ dist/ .superpowers/`), install `vitest @testing-library/react @testing-library/jest-dom jsdom plist qrcode @types/qrcode`. Add scripts `test: vitest run`, `dev`, `dev:fake` (renderer uses `fakeApi`, sets `VITE_FAKE=1`).
- [ ] **Step 2: Vendor.** Copy `1401/engine`, `1401/NullMoth`, `1401/LICENSE.txt`, `1401/engine/NOTICE.md` from `F:\14. MacOS\macOS Laptop\1401-Windows-2.6.3.zip` (SHA-256 `12b24d2af012881730919e4bb4c97a0ff762b51a1598afe7b28958efc2fe80a1`, verify first) into `resources/vendor/1401/`. Download TeX Gyre Heros regular+bold OTF from `https://mirrors.ctan.org/fonts/tex-gyre/opentype/` into `resources/fonts/`. Root `LICENSE`: PolyForm Noncommercial 1.0.0 text + `Required Notice: Copyright (c) 2026 NullMoth Systems (https://nullmothsystems.com)` + a line crediting oneclickmac as a continuation of 1401.
- [ ] **Step 3: Write the failing test** `test/main/window.test.ts`:

```ts
test('window has no native frame of any kind', () => {
  const o = windowOptions();
  expect(o.frame).toBe(false); expect(o.transparent).toBe(true); expect(o.titleBarOverlay).toBeUndefined();
  expect(o.resizable).toBe(false); expect(o.maximizable).toBe(false);
  expect([o.width, o.height]).toEqual([1400, 920]);
  expect(o.webPreferences).toMatchObject({ contextIsolation: true, nodeIntegration: false, sandbox: true });
});
test('content zooms down to fit a small screen', () => {
  expect(fitZoom({ width: 1920, height: 1040 })).toBe(1);
  expect(fitZoom({ width: 1366, height: 728 })).toBeCloseTo(728 / 920, 3);
});
```
- [ ] **Step 4:** Run `npx vitest run test/main/window.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 5:** Implement `window.ts` (`backgroundColor: '#00000000'`, `hasShadow: false`, `show: false` then show on `ready-to-show`, apply `fitZoom(screen.getPrimaryDisplay().workAreaSize)`), IPC `win:minimize` / `win:close`, `log.ts`. In `electron-builder.yml`: `win.requestedExecutionLevel: requireAdministrator`, `extraResources: resources/vendor, resources/fonts, resources/scripts`.
- [ ] **Step 6:** Run tests: PASS. Run `npm run dev` from an elevated terminal: an empty transparent window with no title bar appears.
- [ ] **Step 7: Commit** `git add -A && git commit -m "scaffold oneclickmac: frameless window, vendored 1401 2.6.3"`

### Task 2: Shared types, formatting, preload bridge, fake API

**Files:**
- Create: `src/shared/types.ts` (exactly the block above), `src/shared/format.ts`, `src/preload/index.ts`, `src/renderer/api.ts`, `test/fixtures/*` (copied from Task 4–8 recordings as they are made; start with hand-written fixtures matching this PC's values from the spec)
- Test: `test/main/format.test.ts`

**Interfaces:**
- Produces: `gb(bytes: number): string` ("14.6 GB"), `gbNum(bytes: number): number` (one decimal), `darwinOf(version: string): number`, `macosOf(darwin: number): string`; `window.ocm: OcmApi`; `fakeApi: OcmApi` built from fixtures.

- [ ] **Step 1: Failing test:**

```ts
expect(gb(15667278673)).toBe('14.6 GB'); expect(gb(18388869343)).toBe('17.1 GB');
expect(darwinOf('15.8.3')).toBe(24); expect(darwinOf('26.7.3')).toBe(25); expect(darwinOf('27.2.1')).toBe(26);
expect(macosOf(24)).toBe('macOS 15');
```
- [ ] **Step 2:** Run: FAIL. **Step 3:** Implement. Preload exposes each `OcmApi` method as `ipcRenderer.invoke('ocm:<name>', …)`. `fakeApi` returns the fixtures with a 300 ms delay. **Step 4:** PASS. **Step 5: Commit** "shared types, IPC bridge, fake API".

### Task 3: App shell (rail, top bar, stage, side panel, theme, toast)

**Files:**
- Create: `src/renderer/styles/app.css`, `App.tsx`, `components/*`
- Test: `test/renderer/shell.test.tsx`

**Interfaces:**
- Consumes: `OcmApi` (fake in tests).
- Produces: `<App api={OcmApi} />`; screen ids `'check' | 'macos' | 'room' | 'usb' | 'download' | 'restart' | 'efi' | 'settings'`; `useToast(): (msg: string) => void`; each screen component gets `{ api: OcmApi; go(id): void; toast(msg): void }`.

- [ ] **Step 1: Failing test:**

```tsx
test('rail moves the current step and marks earlier steps done', async () => {
  render(<App api={fakeApi} />);
  await user.click(screen.getByRole('button', { name: /USB stick/ }));
  expect(screen.getByRole('button', { name: /USB stick/ })).toHaveAttribute('aria-current', 'step');
  expect(screen.getByRole('button', { name: /Make room/ })).toHaveClass('done');
});
test('window controls are app buttons, not native', () => {
  render(<App api={fakeApi} />);
  expect(screen.getByRole('button', { name: 'Minimize' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
});
test('theme switch sets data-theme', async () => {
  render(<App api={fakeApi} />); await user.click(screen.getByRole('button', { name: /Dark/ }));
  expect(document.documentElement.dataset.theme).toBe('dark');
});
```
- [ ] **Step 2:** Run: FAIL. **Step 3:** Port `app-v4.html`'s `<style>` into `app.css` unchanged except: `body` becomes a transparent 1400 x 920 frame with the `.app` centred and its shadow inside the margin; add `.drag { -webkit-app-region: drag }` / `.no-drag`; add `.winctl` buttons (same style as `.icon-btn`). Port the SVG sprite into `Icon.tsx` (`<Icon name="arrow" />`). Port the JS behaviours (rail indicator, screen in/out, stagger, sliding tab indicator, theme view-transition, toast, count bump) into the components. Theme persists via `api.saveSettings`.
- [ ] **Step 4:** PASS. `npm run dev:fake`: visually matches `app-v4.html` side by side. **Step 5: Commit** "app shell ported from mockup".

### Task 4: Disks and the space plan

**Files:**
- Create: `src/main/ps.ts`, `src/main/disks.ts`, `src/main/plan.ts`, `test/fixtures/disks.json`
- Test: `test/main/plan.test.ts`, `test/main/disks.test.ts`

**Interfaces:**
- Produces: `runPowerShellJson<T>(script: string): Promise<T>`; `readDisks(): Promise<Disk[]>`; `parseDisks(raw: RawDisks): Disk[]`; `findSpace(disks: Disk[]): SpaceCandidate[]`; `makePlan(c: SpaceCandidate, disks: Disk[], macGB: number): DiskPlan`.

- [ ] **Step 1: Record the fixture.** `readDisks` script: `Get-Disk`, `Get-Partition`, `Get-Volume`, `Get-BitLockerVolume` (ignore errors), each `| ConvertTo-Json -Depth 4` combined in one object. Save this PC's output to `test/fixtures/disks.json`. Partition kind from GPT type GUID: `C12A7328-…` efi, `E3C9E316-…` msr, `EBD0A0A2-…` ntfs/basic, `DE94BBA4-…` recovery, `7C3457EF-0000-11AA-AA11-00306543ECAC` apfs.
- [ ] **Step 2: Failing tests** (values are this PC's):

```ts
const disks = parseDisks(fixture);
test('reads this PC', () => {
  expect(disks.find(d => d.number === 0)).toMatchObject({ model: 'ADATA SX6000PNP', bus: 'NVMe', style: 'GPT', isSystem: true });
  expect(disks[0].partitions.filter(p => p.kind === 'apfs').map(p => p.number)).toEqual([4, 5]);
});
test('offers only the old macOS space', () => {
  const c = findSpace(disks);
  expect(c.find(x => x.kind === 'reuse-apfs')).toMatchObject({ disk: 0, availableGB: 218, partitions: [4, 5], growsPartition: 3 });
  expect(c.find(x => x.kind === 'shrink' && x.disk === 0)!.blockedReason).toMatch(/4.2 GB free/);
  expect(c.some(x => x.disk === 1 || x.disk === 2)).toBe(false); // USB HDD and the stick never appear
});
test('plan for 120 GB gives 78 GB back to C:', () => {
  const c = findSpace(disks).find(x => x.kind === 'reuse-apfs')!;
  const p = makePlan(c, disks, 120);
  expect(p.ops.map(o => o.op)).toEqual(['delete', 'delete', 'extend', 'create', 'create']);
  expect(p).toMatchObject({ confirmWord: 'ERASE', macGB: 120, installGB: 20, backToWindowsGB: 78, cAfterGB: 335.1, cFreeAfterGB: 82.2 });
});
test('plan at maximum skips the extend', () => {
  const p = makePlan(findSpace(disks).find(x => x.kind === 'reuse-apfs')!, disks, 198);
  expect(p.ops.some(o => o.op === 'extend')).toBe(false);
});
test('clamps macOS to 60..available-20', () => { /* makePlan(c, disks, 10).macGB === 60; 500 → 198 */ });
test('no space anywhere: every candidate blocked', () => { /* fixture with apfs removed and C: 4.2 GB free → all blockedReason set */ });
test('shrink-only plan uses SHRINK and flags BitLocker', () => { /* synthetic disk: C: 500 GB, 300 free, bitlocker true → confirmWord SHRINK, bitlockerWarning true, ops shrink+create+create */ });
```
- [ ] **Step 3:** Run: FAIL. **Step 4:** Implement. Rules from the spec: internal GPT disks only (bus not USB, style GPT, not offline/read-only); APFS partitions and unallocated gaps ≥ 80 GB may be consumed; NTFS may be shrunk keeping ≥ 25 GB free, never deleted; MACOS and INSTALL on the same disk; macOS min 60 GB, default 120 GB, INSTALL 20 GB; space adjacent to a Windows NTFS partition that macOS doesn't take is added to it (`extend`). Any `delete` → `ERASE`, else `SHRINK`. **Step 5:** PASS. **Step 6: Commit** "read disks and compute the space plan".

### Task 5: Apple catalog

**Files:**
- Create: `src/main/catalog.ts`, `test/fixtures/catalog-subset.json`, `test/fixtures/dist/*.dist`
- Test: `test/main/catalog.test.ts`

**Interfaces:**
- Produces: `loadCatalog(): Promise<Catalog>` (cache file `%LOCALAPPDATA%\oneclickmac\catalog.json`); `parseCatalog(products: Record<string, unknown>): {productId; url; sizeBytes; sha1; integrityUrl; distUrl}[]`; `parseDist(xml: string): { name: string; version: string; build: string }`.

- [ ] **Step 1: Record fixtures:** from `https://swscan.apple.com/content/catalogs/others/index-26-15-14-13-12-10.16-10.15-10.14-10.13-10.12-10.11-10.10-10.9-mountainlion-lion-snowleopard-leopard.merged-1.sucatalog.gz`, keep products `142-54123`, `142-54128`, `142-52990` as JSON, plus their `.English.dist` files.
- [ ] **Step 2: Failing tests:**

```ts
const v = parseCatalog(subset).find(x => x.productId === '142-54123')!;
expect(v).toMatchObject({ sizeBytes: 15667278673, sha1: '7d502ecd6d44cc6434f6d47ff235070554c1c612' });
expect(v.integrityUrl).toMatch(/InstallAssistant\.pkg\.integrityDataV1$/);
expect(parseDist(dist54123)).toEqual({ name: 'macOS Sequoia', version: '15.8.3', build: '24H241' });
expect(parseDist(dist52990)).toEqual({ name: 'macOS 27 Golden Gate', version: '27.2.1', build: '26B131' });
test('offline falls back to the cache, marked', async () => { /* fetch rejects, cache exists → fromCache true, fetchedAt = cache date */ });
test('offline with no cache throws a readable error', async () => { /* rejects with message "Can't reach Apple's software catalog. Check the internet connection and try again." */ });
```
- [ ] **Step 3:** FAIL. **Step 4:** Implement: gunzip with `zlib`, parse with `plist`, keep products whose `Packages` contain `InstallAssistant.pkg`, fetch each `.dist` (keep newest per major), dist CRLF-safe. **Step 5:** PASS. **Step 6: Commit** "read Apple's software catalog".

### Task 6: Engine wrapper (scan, plan, guide)

**Files:**
- Create: `src/main/engine.ts`, `test/fixtures/scan/Report.json`, `plan-24.json`, `plan-25.json`, `plan-26-stop.txt`, `guide.txt`
- Test: `test/main/engine.test.ts`

**Interfaces:**
- Produces: `runEngine(args: string[], onLine?: (l: string) => void): Promise<{ code: number; out: string }>`; `scan(): Promise<{ reportPath: string; acpiDir: string }>` (out dir `%LOCALAPPDATA%\oneclickmac\scan\<timestamp>`); `plan(reportPath, acpiDir, darwin: number): Promise<PlanResult | EngineError>`; `guide(reportPath, configPath): Promise<BiosGuide>`; `parseLine(l: string): { kind: 'STEP' | 'OK' | 'PROGRESS' | 'STOP' | 'WHERE' | 'TEXT'; text: string; pct?: number }`; `parseGuide(text: string): BiosGuide`. `PlanResult` = the `--json` object's fields used: `ok`, `macos_version`, `smbios`, `notices`, `decisions`, `hardware_summary`, `error`.

- [ ] **Step 1: Record fixtures on this PC** (elevated): `python -m p1401.scan <dir>`, then `python -m p1401 plan <Report.json> <ACPI> --macos 24 --json` and `--macos 25`, and `--macos 26` (expected to stop; save the output), and `python -m p1401.guide` for this report and the backup's `config.plist` (check `guide.py`'s `__main__` for the exact arguments; record whatever form prints the settings list).
- [ ] **Step 2: Failing tests:**

```ts
expect(parseLine('PROGRESS 42 downloading macOS recovery from Apple')).toEqual({ kind: 'PROGRESS', pct: 42, text: 'downloading macOS recovery from Apple' });
expect(parseLine('STOP UsbError: disk 2 is not the USB stick you picked any more. Nothing was erased.').kind).toBe('STOP');
const g = parseGuide(guideTxt);
expect(g.bootKey).toBe('F11'); expect(g.biosKey).toBe('F2 or Del');
expect(g.settings.filter(s => s.required).map(s => s.name)).toEqual(expect.arrayContaining(['Secure Boot', 'VT-d', 'Above 4G Decoding']));
test('engine failure becomes an EngineError with its own reason', async () => { /* runEngine stub exits 1 with "STOP X: reason" → plan() resolves { kind: 'engine', reason: 'X: reason' } */ });
test('missing python.exe gives a readable reason', async () => { /* reason matches /1401 engine is missing/ */ });
test('a guide format change fails loudly and keeps raw text', () => { /* parseGuide('garbage') → settings [] and raw 'garbage' */ });
```
- [ ] **Step 3:** FAIL. **Step 4:** Implement with `child_process.spawn`, `windowsHide: true`, UTF-8, every line to `appendLog('engine', …)`. **Step 5:** PASS. **Step 6: Commit** "wrap the 1401 engine".

### Task 7: Versions and the Check screen data

**Files:**
- Create: `src/main/versions.ts`, `src/main/efiinfo.ts`, `test/fixtures/config.plist` (copy of `F:\14. MacOS\Hackintosh-Kit\stick\EFI\OC\config.plist`)
- Test: `test/main/versions.test.ts`, `test/main/efiinfo.test.ts`

**Interfaces:**
- Consumes: `Catalog`, `plan()`.
- Produces: `listVersions(catalog: Catalog, plans: Record<number, PlanResult | EngineError>): MacVersion[]`; `describeEfi(configPath: string): { smbios: string; kexts: { name: string; enabled: boolean }[]; disabledDevices: string[]; bootArgs: string }`; `hardwareRows(plan: PlanResult, efi?: ReturnType<typeof describeEfi>): { cards: HardwareRow[]; rows: HardwareRow[] }`.

- [ ] **Step 1: Failing tests:**

```ts
const vs = listVersions(catalog, { 24: plan24, 25: plan25, 26: plan26stop });
expect(vs.map(v => [v.version, v.allowed, v.recommended])).toEqual([['15.8.3', true, true], ['26.7.3', true, false], ['27.2.1', false, false]]);
expect(vs[2].reason).toMatch(/.+/);           // the engine's own message
const efi = describeEfi(configFixture);
expect(efi.smbios).toBe('MacPro7,1');
expect(efi.kexts.filter(k => !k.enabled).map(k => k.name)).toEqual(['IntelBTPatcher.kext', 'AirportItlwm.kext']);
const { cards } = hardwareRows(plan24, efi);
expect(cards.map(c => c.part)).toEqual(['Processor', 'Graphics', 'Wi-Fi & Bluetooth', 'Audio']);
expect(cards[1]).toMatchObject({ name: 'NVIDIA GeForce RTX 3060 Ti', status: 'extra' });
expect(cards[3].detail).toMatch(/AppleALC, layout 12, with SimpleHDA/);
```
- [ ] **Step 2:** FAIL. **Step 3:** Implement. Recommended = allowed and darwin 24 when present (1401's `DEFAULT_DARWIN`), else the newest allowed. Kext→part text table lives in `efiinfo.ts` (Lilu family omitted; AppleALC+SimpleHDA → Audio; ForbiddenItlwm/AirportItlwm → Wi-Fi; IntelBluetoothFirmware+BlueToolFixup → Bluetooth; RealtekRTL8111 → Ethernet; USBToolBox+UTBMap → USB; NVMeFix → Storage; CpuTopologyRebuild → Processor). Without a matching backup, rows come from `hardware_summary` and `notices` only. **Step 4:** PASS. **Step 5: Commit** "versions and hardware rows".

### Task 8: USB stick, backups, settings

**Files:**
- Create: `src/main/stick.ts`, `src/main/backups.ts`, `src/main/settings.ts`
- Test: `test/main/stick.test.ts`, `test/main/backups.test.ts`

**Interfaces:**
- Consumes: `Disk[]` from Task 4.
- Produces: `findStick(disks: Disk[]): { letter: string; disk: number } | null` (FAT32, label `1401`, USB); `checkStick(root: string, backup?: Backup): Promise<StickStatus>`; `manifest(dir: string): Promise<Map<string, string>>` (relative path → SHA-256, `/` separators, skipping `System Volume Information`); `compare(a, b): { files: number; mismatched: string[] }`; `listBackups(s: Settings): Promise<Backup[]>`; `loadSettings(): Promise<Settings>` (defaults: verbose false, pickerTimeout 20, keepInstaller true, removeInstall true, theme light, backupSources `['F:\\14. MacOS\\Hackintosh-Kit\\stick']` if it exists).

- [ ] **Step 1: Failing tests** (temp dirs built in the test):

```ts
test('a complete 1401 stick that matches the backup is ready', async () => { /* both dirs have EFI/OC/OpenCore.efi, com.apple.recovery.boot/BaseSystem.dmg, NullMoth/x → state 'ready', match.files 3, mismatched [] */ });
test('a stick missing the recovery image is incomplete', async () => { /* missing ['com.apple.recovery.boot/BaseSystem.dmg'] */ });
test('no stick', () => { expect(findStick(disksWithoutStick)).toBeNull(); });
test('the USB hard drive is listed under others with its reason', async () => { /* this PC's fixture: others[0] = { model: 'External USB 3.0', why: /larger than any USB stick/ } */ });
test('a changed file is reported by path', async () => { /* one byte differs in EFI/OC/config.plist → mismatched ['EFI/OC/config.plist'] */ });
```
- [ ] **Step 2:** FAIL. **Step 3:** Implement (stream hashing with `crypto.createHash('sha256')`). **Step 4:** PASS. Manual check: against the real D: and the Hackintosh-Kit folder → 185 files, 0 mismatched. **Step 5: Commit** "stick check, backups, settings".

### Task 9: IPC wiring and the eight screens

**Files:**
- Create: `src/main/api.ts`, `src/renderer/screens/*.tsx`
- Modify: `src/main/index.ts`, `src/renderer/App.tsx`
- Test: `test/renderer/screens.test.tsx`

**Interfaces:**
- Consumes: everything above. `api.ts` maps each `OcmApi` method to its module; `scan()` also runs `plan()` for darwin 24, 25, 26 in parallel and caches results for `versions()`.

- [ ] **Step 1: Failing tests** (with `fakeApi`):

```tsx
test('Check shows the four cards and the table from the scan', /* 'NVIDIA GeForce RTX 3060 Ti' and 'MacPro7,1' visible */);
test('Pick macOS: blocked versions cannot be picked and show the reason', /* click Golden Gate → still Sequoia checked; toast 'Not available with the RTX 3060 Ti' */);
test('Make room: preset 160 updates the size and the plan panel', /* '160' in size; 'Grow C: by 38 GB' visible */);
test('Make room continue is disabled when every candidate is blocked', /* fakeApi.space returns all blocked */);
test('USB shows "Plug in a USB stick" when there is none');
test('Download shows the real file facts and a not-started state', /* '15,667,278,673 bytes', 'SHA-1 7d502ecd…' and button 'Start download' → toast 'Coming in the next version. Nothing was changed.' */);
test('Restart lists required BIOS settings from the guide and copies the command', /* 'VT-d' REQUIRED; clipboard 'sh /Volumes/1401/mac-install.sh' */);
test('engine error shows its reason on Check', /* fakeApi.scan rejects { kind:'engine', reason:'X' } → 'X' visible and 'Scan again' button */);
test('catalog offline shows Try again', /* versions rejects → "Can't reach Apple's software catalog" + 'Try again' */);
```
- [ ] **Step 2:** FAIL. **Step 3:** Build each screen from its section of `app-v4.html`, replacing hard-coded values with API data; loading states use a skeleton of the same layout (no spinners on blank pages). Download screen in phase 1: file facts, chunk grid empty, `Start download` button (toast). Restart screen: `Restart now` and `Restart into BIOS setup` show the phase-1 toast; the QR code is generated with `qrcode` from the five steps' plain text. **Step 4:** PASS. **Step 5:** `npm run dev` elevated on this PC: walk all eight screens and compare against the values in the spec (15.8.3 24H241; 218 GB reuse, 78 GB back at 120; D: 185/185 match; F: listed as not offered). **Step 6: Commit** "eight screens on real read-only data".

---

## Self-review notes

- Spec coverage: window (T1), engine calls scan/plan/guide (T6), catalog + versions via per-version plan (T5, T7), disks + plan rules + typed words + BitLocker (T4), stick check + backups + settings (T8), screens (T3, T9), logs (T1, T6). Writing operations, download, stick write, efidoctor, packaging: phase 2/3, out of scope by the spec's build order.
- Proportion: code bodies omitted except the tests and the CSS port instruction.
