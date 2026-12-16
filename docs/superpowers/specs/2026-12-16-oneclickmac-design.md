# oneclickmac: design

Date: 2026-12-16. Status: draft for approval.
Product facts: `PRODUCT.md`. Approved look: `mockups/app-v4.html` (all screens, animations, real values).

## Intent

One Windows app that takes a PC from "I want macOS" to macOS Setup Assistant, with no config editing and one
Terminal command in Recovery. It exists because the author's own install took days of troubleshooting. It is an
open-source continuation of 1401 (github.com/nullmoth/1401), credited as such, with a fresh UI.

Primary user: curious tinkerers who want it to just work but like seeing what's going on.

## Goals

- The eight screens of the approved mockup, working: Check this PC, Pick macOS, Make room, USB stick, Download
  macOS, Restart and install, EFI backups, Settings.
- Fully offline macOS install: the full InstallAssistant.pkg from Apple is downloaded in Windows onto an INSTALL
  partition. Recovery never needs the internet.
- Automatic disk preparation with an exact, previewed plan and a typed confirmation word.
- Backup and restore of a working EFI.

## Non-goals

- Anything after macOS Setup Assistant (the NVIDIA driver is installed by 1401's Mac app; we only point to it).
- macOS-side companion app. Linux or macOS hosts. AMD-specific work beyond what 1401 already does.
- Hosting or redistributing any Apple file.

## Anti-goals (failure even if it "works")

- Erasing or resizing anything the user did not see in the plan and confirm with the typed word.
- Offering the system disk's Windows partition contents, the EFI partition, the USB stick, or a USB hard drive as a
  macOS target. Offering an MBR disk as a macOS target.
- A UI that lies: a verdict, size or version not backed by a real reading.
- A generic-looking AI UI. The look is the approved mockup.

## Decisions made with the user

- Stack: Electron + React + TypeScript, built with electron-vite. Look, copy and animations from `app-v4.html`
  (squircle corners via `corner-shape: squircle`, Helvetica-style type, exponential ease-out motion, small hover
  scale-ups: cards 1.0125, version cards 1.0075, main buttons 1.015).
- Engine: **ship 1401 2.6.3's `engine/` folder unchanged** (its own embedded Python 3, 50 MB) inside the app and call
  it as a child process. Updating 1401 = replacing the folder. PolyForm Noncommercial 1.0.0 licence text and NOTICE
  ship with it; oneclickmac stays free and noncommercial.
- **The whole app runs elevated**: `requestedExecutionLevel: requireAdministrator` in the Windows manifest.
- Build order: (1) shell + all screens on real read-only data, (2) the changing operations behind a dry run, then for
  real after the typed word, (3) packaging and a GitHub repo, only when the user says so.
- All UI copy in English. App name: oneclickmac.
- **No native title bar or strip of any kind** (the user showed Windows' grey bar with the app name and min/max/close
  as what must not appear). The window is `frame: false` + `transparent: true` with no `titleBarOverlay`: the only
  thing on screen is the app's own squircle window from the mockup, with its own CSS shadow in a transparent margin.
  - Dragging: the top bar (verdict row) and the empty part of the rail are `-webkit-app-region: drag`; buttons inside
    them are `no-drag`.
  - Window controls: minimize and close drawn in the app's own style (squircle icon buttons, top-right of the top bar),
    calling `win.minimize()` / `win.close()` over IPC. No maximize: the wizard has a fixed layout.
  - Fixed size (window 1400 x 920 including the shadow margin, app 1340 x 860), not resizable: Windows cannot resize
    transparent frameless windows reliably anyway. If the screen is smaller, the window scales its content down
    (`webContents.setZoomFactor`) instead of cropping.
  - The taskbar still shows the oneclickmac icon and name; Alt+Tab and Win+Down keep working.
- Font: bundle TeX Gyre Heros (GUST Font License, free to redistribute); use installed Helvetica first if present.

## Approaches considered

1. **Vendor 1401's engine unchanged, call it as a process (chosen).** Clean credit, trivial updates, its safety checks
   (USB writer re-identifies the stick right before erasing) stay intact. Cost: we depend on its CLI output format.
2. Copy 1401's Python into our repo and modify it. More control; every 1401 release becomes a manual merge, and the
   licence notice burden grows.
3. Reimplement scan/EFI building in TypeScript. Rejected: months of work that 1401 and OpCore-Simplify already do.

Admin: whole-app elevation (chosen) vs a separate elevated helper (more code, more prompts, no real benefit for a
tool whose every important step needs admin).

## Architecture

```
oneclickmac/
  src/main/          Electron main process (Node): owns every system call
    engine.ts        runs vendor/1401/engine/python/python.exe -m p1401... ; parses JSON / "STEP|OK|PROGRESS|STOP" lines
    catalog.ts       Apple software catalog: list InstallAssistant products, versions, builds, sizes, digests
    download.ts      resumable HTTPS download + integrityDataV1 chunk check + SHA-1 of the whole file
    disks.ts         read: Get-Disk / Get-Partition / Get-Volume as JSON (PowerShell); write: the partition plan
    plan.ts          pure functions: disk state + user choice -> ordered list of operations (testable, no I/O)
    stick.ts         wraps p1401.usbwriter (list + write) and the "is this the 1401 stick, does it match the backup" check
    backup.ts        copy stick -> backup folder with a SHA-256 manifest; compare; restore
    bios.ts          wraps p1401.guide for this PC's BIOS settings and boot keys; "Restart into BIOS" (shutdown /r /fw /t 0)
    dryrun.ts        every writing operation goes through here: dry run returns the exact commands, real run executes
    ipc.ts           typed IPC surface exposed to the renderer through preload
  src/preload/       contextBridge, contextIsolation on, nodeIntegration off
  src/renderer/      React app: the eight screens, right panel, rail, theme; no Node access
  resources/vendor/1401/   1401 2.6.3 engine/ and NullMoth/ folders, unchanged, plus LICENSE.txt and NOTICE
  resources/scripts/mac-install.sh   the Recovery script (from Hackintosh-Kit, English messages)
  resources/fonts/   TeX Gyre Heros
```

### Engine calls (from reading 1401 2.6.3 source)

Run with `cwd = resources/vendor/1401/engine/app`, executable `../python/python.exe`.

- Scan: `-m p1401.scan <outDir>` writes `Report.json` and `ACPI/*.aml`. About 40 s.
- Plan (no downloads): `-m p1401 plan <Report.json> <ACPI> --macos <darwin> --json` gives the result JSON:
  macOS version chosen, SMBIOS, decisions, notices, hardware summary.
- Build the EFI: `-m p1401 build <Report.json> <ACPI> <outDir> --macos <darwin> --json`.
- USB: `-m p1401.usbwriter` prints the disk list as JSON; `-m p1401.usbwriter write <disk> <EFI dir> <darwin>
  --driver <nullmoth tar.gz> --extra <file> --profile <Report.json> --stick-id/--stick-size/--stick-name ...` writes the
  stick (GPT, FAT32 "1401", recovery image downloaded from Apple and chunk-verified) and prints `STEP|OK|PROGRESS|STOP`.
  Its docstring says it was not tested on real Windows when written; we treat it as untested until we've run it.
- BIOS guide: `-m p1401.guide` (settings list per PC; boot keys, e.g. ASRock: BIOS F2 or Del, boot menu F11).
- EFI check: `-m p1401.efidoctor <stick root> --report Report.json`.

### macOS versions

From Apple's catalog (`swscan.apple.com/.../index-26-15-14-...merged-1.sucatalog.gz`), products with
`InstallAssistant.pkg`; version and build read from each product's English `.dist`. Which ones are offered comes from
1401's plan result (Compatibility per GPU), never from our own table. On the author's PC today: Sequoia 15.8.3
(24H241, 15,667,278,673 bytes) recommended, Tahoe 26.7.3 (25G342) allowed, macOS 27 and 14-and-older blocked (no
NullMoth driver). Darwin major passed to the engine: 24 for macOS 15, 25 for macOS 26.

### Download

`swcdn.apple.com` URL from the catalog. Resumable (HTTP Range), survives restarts (state file next to the partial).
Verified three ways: each chunk against `InstallAssistant.pkg.integrityDataV1` as it lands, the whole file against the
catalog's `Digest` (SHA-1) and size, and in Recovery `pkgutil --check-signature` must show Apple Root CA. Target: the
INSTALL partition (exFAT). Optional cache copy (Settings) so a reinstall skips the download. "I already have it" accepts
a local pkg only if size and digest match a catalog entry.

### Make room: the plan

Read the disks. Candidates, in order of preference:
1. Existing non-Windows space on the system disk (old macOS APFS partitions, free gaps >= 80 GB).
2. Shrinking C: (or another NTFS partition on an internal GPT disk) while leaving at least 25 GB free.
Never: USB/external disks, MBR disks, the EFI and MSR partitions, Windows Recovery partitions.

The user picks the macOS size (min 60 GB, default 120 GB). INSTALL is 20 GB. When reusing space next to C:, what
macOS doesn't take goes back to C: (as in the mockup). `plan.ts` turns this into an ordered list (delete partition N,
extend/shrink C: to X, create MACOS exFAT size Y at offset Z, create INSTALL exFAT 20 GB); the right panel shows that
exact list, and the real run executes exactly that list after the user types ERASE (deleting) or SHRINK (shrink only).
Before executing, the disk is re-read and the plan recomputed; any difference stops the run.

BitLocker: if C: is encrypted, show the recovery-key warning and require the user to confirm they have it before a
shrink (Windows can shrink BitLocker volumes; the BIOS changes later may ask for the key).

### USB stick

If a FAT32 volume labelled `1401` with `EFI/OC/OpenCore.efi` and `com.apple.recovery.boot/BaseSystem.dmg` is present,
compare it with the latest backup (SHA-256 manifest) and offer "Use this stick". Otherwise, or on "Erase and rewrite",
build the EFI with the engine and write with `p1401.usbwriter write` after the typed word ERASE. Then copy
`mac-install.sh` to the stick root and back up the stick.

### Restart and install

Shows the five steps from the mockup, filled from the engine and the stick: boot key, the OpenCore entry name, the
command `sh /Volumes/1401/mac-install.sh`, Macintosh HD, Setup Assistant. Right panel: checklist + this PC's BIOS
settings from `p1401.guide`. "Put these steps on your phone": a QR code of a self-contained text page generated
locally (no upload; QR encodes the text itself, chunked if needed). "Restart into BIOS setup": `shutdown /r /fw /t 0`
after a confirm.

### EFI backups

Backups live in `%LOCALAPPDATA%\oneclickmac\backups\<date>-<label>\` with `manifest.sha256`. Made automatically after
every stick write. Restore = write that backup onto a stick (typed ERASE). Import: the existing
`F:\14. MacOS\Hackintosh-Kit\stick` can be imported as the first backup.

### Errors and logs

Every child-process line and every command run is logged to `%LOCALAPPDATA%\oneclickmac\logs\<date>.log`. Engine
`STOP` lines become a blocking error card with the engine's own reason. Nothing is retried silently.

## Testing

- `plan.ts`, catalog parsing, download verification, engine-output parsing: unit tests (Vitest) with recorded real
  outputs from this PC as fixtures (disk JSON, catalog plist, 1401 plan JSON).
- Disk and stick writes: dry-run tests assert the exact command list. A first real run on a spare USB stick before
  any internal-disk operation.
- UI: the renderer runs against a fake IPC backed by the same fixtures, so screens can be developed without admin.

## Left to the builder

- Component structure, state management (plain React state/context is enough), CSS approach (port the mockup's CSS).
- Exact IPC shapes, log format, file layout inside `src/`.
- Electron/electron-vite versions (latest stable), packaging tool (electron-builder) for phase 3.

## Calls made after the builder review (marked "my call": the user can overrule any)

1. **A working backup beats a fresh build (my call).** The author's working EFI carries hand-made fixes (SimpleHDA,
   Bluetooth, ForbiddenItlwm, NVIDIA boot arguments) that a fresh engine build would not reproduce. So:
   - Fresh stick, no backup for this PC: build with the engine, write with `p1401.usbwriter write`.
   - A verified backup for this PC exists (matched by board + CPU + GPU from Report.json): the USB step offers it first,
     and restoring it **copies the files exactly**. Our own `stick.ts` erases and formats the stick for that path, and
     copies 1401's safety rule: re-identify the stick by number, serial, size and model in the same PowerShell run, right
     before `Clear-Disk`, and refuse system/boot/non-USB disks. Recovery comes from the backup, so no download is needed.
2. **EFI-changing settings are applied by oneclickmac after the build (my call).** Verbose boot (`-v` in boot-args) and the
   OpenCore menu wait (`Misc.Boot.Timeout`) are written to the stick's config.plist with a plist library, logged, and
   then the backup manifest is regenerated. "No config editing" means the user never edits it by hand.
3. **"Remove INSTALL after setup" (my call):** Windows deletes the INSTALL partition. Windows cannot grow APFS, so the
   setting text says: "frees 20 GB; add it to macOS later in Disk Utility". No macOS-side automation.
4. **macOS targets (my call):** any internal GPT disk (system disk or a second internal disk). MACOS and INSTALL are
   always on the same disk. Only **APFS** partitions and unallocated gaps may be consumed; NTFS partitions may be shrunk,
   never deleted. Linux, FAT, unknown and every other partition type is never offered.
5. **The NullMoth driver and the 1401 Mac app (my call):** vendor the 1401 package's `NullMoth/` folder
   (`nullmoth-nvidia-2.6.3.tar.gz`, `1401-Mac-2.6.3.zip`) next to `engine/`. Same PolyForm Noncommercial licence and
   its Required Notice ("Copyright (c) 2026 NullMoth Systems"). Keeps the install offline. Not vendored: 1401.exe.
6. **Version list (my call):** run `plan --json --macos <darwin>` once per catalog version (parallel, no downloads). An
   OK result means allowed. A "not offered" stop means blocked, with the engine's own message as the reason. Plans are
   cached per scan.
7. **Typed words (my call):** any plan that deletes a partition uses **ERASE**, even if it also shrinks. Shrink-only plans
   use **SHRINK**. Stick writes use **ERASE**.
8. **BIOS list:** parsed from `p1401.guide` text output, with recorded output from this PC as a test fixture. If the
   format changes, the parser fails loudly and the panel falls back to showing the guide's own text.

## Open questions for the user

None blocking phase 1.
