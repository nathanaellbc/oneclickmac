# oneclickmac phase 2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the phase 1 app (which only reads and plans) into one that does the work: make room on the disk, write the 1401 stick, download and check macOS, and restart into the installer. Every change goes through a dry run first, then runs for real only after the typed word.

**Architecture:** Every change is described as an exact command list (pure functions, unit-tested). One job runner in the main process checks admin rights, the typed word and that only one job runs at a time, streams progress to the window, and logs every line. The window shows the dry run, takes the typed word, then shows live progress.

**Tech Stack:** Electron 44, React 19, TypeScript, Vitest. PowerShell storage cmdlets (`Remove-Partition`, `Resize-Partition`, `New-Partition`, `Format-Volume`, `Clear-Disk`), 1401 2.6.3's `build` and `usbwriter write`, Node `https` with HTTP Range.

**Spec:** `docs/superpowers/specs/2026-12-16-oneclickmac-design.md` (build order step 2: "the changing operations behind a dry run, then for real after the typed word").

## Global Constraints

- Typed words: plans that delete use **ERASE**, shrink-only plans use **SHRINK**, stick writes use **ERASE**. The main process checks the word, not only the window.
- Before a disk plan runs: re-read the disks and recompute the plan; any difference stops the run with nothing changed.
- Never offer or touch: USB/external disks as macOS targets, MBR disks, EFI, MSR, Windows Recovery partitions. NTFS may be shrunk or grown, never deleted. Only APFS partitions and gaps may be consumed.
- Stick writes re-identify the stick (number, serial, size, model, USB bus, not boot/system) in the same PowerShell run, right before `Clear-Disk` (1401's rule).
- Downloads: every 10 MiB chunk checked against `InstallAssistant.pkg.integrityDataV1` as it lands, then size and SHA-1 against the catalog. Resumable across restarts.
- A working backup beats a fresh build; restoring copies files exactly. Fresh builds get the verbose and menu-wait settings, then are backed up.
- Logs: every command and every line to `%LOCALAPPDATA%\oneclickmac\logs`.
- No real disk or stick write is run by the builder on this PC without the user's explicit yes. Never the D: "1401" stick.
- All UI copy in English.

## Review Focus

1. The disks change between the plan and the run (a stick plugged in, a partition renumbered): the run must stop before changing anything.
2. Windows refuses to shrink C: as far as planned (unmovable files): the script must find out before any partition is deleted or created.
3. A download interrupted at any byte, and resumed after an app restart: no bad bytes kept, no restart from zero.
4. A job started twice (double click, two screens): the second must be refused.
5. The app not running as administrator (dev mode): every writing job must stop with a clear reason before running anything.

---

### Task 1: Job runner

**Files:** Create `src/main/jobs.ts`, `src/main/admin.ts`, `src/main/pswrite.ts`. Modify `src/shared/types.ts`, `src/main/api.ts`, `src/preload/index.ts`, `src/preload/index.d.ts`. Test `test/main/jobs.test.ts`.

**Produces:**
- `type JobKind = 'disk' | 'stick' | 'download' | 'backup' | 'restart'`; `interface JobEvent { job: string; kind: JobKind; type: 'step' | 'ok' | 'progress' | 'text' | 'done' | 'failed'; text: string; pct?: number }`.
- `class Jobs { run(kind, fn: (say: Say, signal: AbortSignal) => Promise<T>): Promise<T>; cancel(): void; busy(): JobKind | null }` refuses a second job ("Another step is still running: …").
- `isAdmin(): Promise<boolean>`; `requireAdmin()` throws "oneclickmac needs to run as administrator for this step. Nothing was changed."
- `runPowerShellScript(script, onLine): Promise<string>` runs with `-EncodedCommand` (UTF-16LE base64), streams lines, rejects with the script's own `throw` message.
- `OcmApi.onJob(cb): () => void` (preload event `ocm:job`), `cancelJob(): Promise<void>`.

- [ ] Tests: second `run` while one is running rejects; events carry the job id; cancel aborts the signal; a failed fn emits `failed` with the reason; `encodeCommand('x')` is UTF-16LE base64.
- [ ] Implement, run, commit "job runner: one change at a time, admin check, progress to the window".

### Task 2: Make room for real

**Files:** Create `src/main/diskops.ts`. Modify `src/shared/types.ts` (`create` op gains `at: { after: number } | { offset: number }`), `src/main/plan.ts`, `src/main/service.ts`, `src/renderer/src/screens/MakeRoom.tsx`. Test `test/main/diskops.test.ts`, `test/main/plan.test.ts`.

**Produces:** `diskScript(plan: DiskPlan, disks: Disk[]): string` (pure); `OcmApi.dryRunPlan(id, macGB): Promise<{ plan: DiskPlan; script: string }>`; `OcmApi.applyPlan(id, macGB, word): Promise<{ installLetter: string }>`.

Script rules: `$ErrorActionPreference='Stop'`; for every partition it deletes or resizes, first check `GptType` and `Size` still match the plan, else throw "Disk N changed since the plan was made. Nothing was changed." For a shrink, check `Get-PartitionSupportedSize` `SizeMin` ≤ target before any change. Deletes, then resize, then `New-Partition -Offset` (1 MiB aligned, from the plan's `at`), `Format-Volume exFAT` labels MACOS and INSTALL, print `INSTALL=<letter>`.

- [ ] Tests: exact script for reuse+extend, shrink, gap fixtures; SizeMin check precedes `Resize-Partition`; checks precede `Remove-Partition`; `applyPlan` with a wrong word or a changed disk list throws and runs nothing.
- [ ] MakeRoom: "Make room…" opens a confirm panel: the exact steps, the script under "Show the commands", the typed word box; Run shows live progress.
- [ ] Commit "make room for real: rechecked plan, dry run, typed word".

### Task 3: Download macOS

**Files:** Create `src/main/chunklist.ts`, `src/main/download.ts`. Modify `service.ts`, `Download.tsx`, `Settings.tsx`. Test `test/main/download.test.ts`.

**Produces:** `parseChunklist(buf): { size: number; sha256: string }[]` (CNKL v1, method 2 trailer = SHA-256 of the body); `download({ url, integrityUrl, sizeBytes, sha1, dest, get, onProgress, signal })` with state file `<dest>.ocm-state.json` (`{ url, verifiedChunks }`), resuming at the first unverified chunk, re-fetching a chunk that fails its hash once, then stopping; final SHA-1 + size check, then rename `.part` → `InstallAssistant.pkg`. `findInstallVolume(disks)`; `OcmApi.download(productId)`, `OcmApi.useLocalInstaller()` (file picker; accepted only when size and SHA-1 match a catalog entry), `OcmApi.installerState()`.

- [ ] Tests (local HTTP server, synthetic 3-chunk file): resumes after an abort mid-chunk; a corrupted chunk is fetched again; a wrong SHA-1 fails and keeps nothing; a server ignoring Range is refused; chunklist parser refuses a bad trailer.
- [ ] Keep-a-copy: after a good download, copy to `%LOCALAPPDATA%\oneclickmac\cache` only if that drive has the room plus 5 GB; else log and say so.
- [ ] Commit "download macOS: resumable, every chunk checked".

### Task 4: The stick

**Files:** Create `src/main/stickwrite.ts`, `src/main/efisettings.ts`, `resources/scripts/mac-install.sh`. Modify `engine.ts` (`build`, `usbList`, `usbWrite`), `backups.ts` (`makeBackup`, data backups listed), `service.ts`, `UsbStick.tsx`, `Backups.tsx`. Tests `test/main/stickwrite.test.ts`, `test/main/efisettings.test.ts`.

**Produces:**
- `formatStickScript(disk: UsbDisk): string` — 1401's same-stick check, refuses non-USB/boot/system/<2 GiB, `Clear-Disk`, GPT, FAT32 `1401` ≤16 GiB, prints `LETTER=`.
- Restore path: format, copy backup files, verify with `compare`, copy `mac-install.sh`.
- Fresh path: `engine build` to `%LOCALAPPDATA%\oneclickmac\build\<ts>`, apply settings to its config.plist, `usbwriter write <n> <EFI> <darwin> --driver --extra --profile --stick-id --stick-size --stick-name`, copy `mac-install.sh`, back up.
- `applyEfiSettings(plistPath, { verbose, pickerTimeout })`: `-v` added/removed in `NVRAM.Add.7C436110-AB2A-4BBB-A880-FE41995C9F82.boot-args`, `Misc.Boot.Timeout`.
- `makeBackup(root, dir)` writes `manifest.sha256`; `OcmApi.writeStick(diskNumber, source: 'backup' | 'fresh', backupId?, word)`, `OcmApi.backupStick()`, `OcmApi.usbDisks()`.
- `mac-install.sh`: English, any macOS version, same safety as the kit's script.

- [ ] Tests: format script refuses a non-USB/boot disk and contains the identity check before `Clear-Disk`; verbose on/off round-trip keeps other boot-args; usbwriter argv exact; backup manifest lines `sha256  path`.
- [ ] Commit "write the stick: restore a working backup or build fresh".

### Task 5: Restart and clean-up

**Files:** Modify `service.ts`, `Restart.tsx`, `Settings.tsx`, `types.ts`. Test `test/main/service.test.ts`.

**Produces:** `OcmApi.restart(toFirmware: boolean)` → `shutdown.exe /r /fw /t 5` or `/r /t 5` (only after the window's confirm); `OcmApi.removeInstall(word)` deletes the INSTALL partition only when it is exFAT labelled INSTALL on an internal disk and the MACOS partition is no longer exFAT (macOS is installed).

- [ ] Tests: exact shutdown argv; removeInstall refuses while MACOS is still exFAT.
- [ ] Settings copy: remove-INSTALL text says it frees 20 GB for Windows; About says 0.2.
- [ ] Commit "restart into the installer, remove INSTALL afterwards".

### Task 6: Fake backend and screen tests

Fake jobs in `fake.ts` (events with timers, every write a no-op) so `npm run dev:fake` shows every flow; screen tests for the confirm panel (Run disabled until the word matches) and progress.

### Final

Full suite, both typechecks, final reviewer on the branch, fix pass.
