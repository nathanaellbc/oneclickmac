<div align="center">

<img src="build/icon.png" width="96" alt="oneclickmac icon">

# oneclickmac

**Install macOS on your Windows PC from one app.**<br>
Check the hardware, make room on the disk, download macOS from Apple, write the OpenCore stick,
then type one command in Recovery. Done at Setup Assistant.

[![Platform](https://img.shields.io/badge/Windows-10%20%7C%2011-0078D4?logo=windows&logoColor=white)](#what-you-need)
[![Release](https://img.shields.io/github/v/release/nathanaellbc/oneclickmac?label=release&color=1f6feb)](https://github.com/nathanaellbc/oneclickmac/releases)
[![macOS](https://img.shields.io/badge/macOS-15%20%E2%80%93%2026-000000?logo=apple&logoColor=white)](#how-it-works)
[![Built on 1401](https://img.shields.io/badge/built%20on-1401-8a2be2)](https://github.com/nullmoth/1401)
[![License](https://img.shields.io/badge/license-PolyForm%20Noncommercial-lightgrey)](LICENSE)
[![Tests](https://img.shields.io/badge/tests-232%20passing-2ea043)](#build-from-source)

[**Download**](https://github.com/nathanaellbc/oneclickmac/releases) ·
[How it works](#how-it-works) ·
[Screenshots](#screenshots) ·
[Safety](#safety-first) ·
[FAQ](#faq)

<br>

<img src="docs/screenshots/hero-dark.png" width="880" alt="oneclickmac: the Check this PC screen in dark mode">

</div>

<br>

> [!WARNING]
> oneclickmac changes disk partitions and erases USB sticks. Every change is shown first, with the exact commands,
> and needs a typed word before it runs. Still: **back up anything you care about before you start.**
> Free and noncommercial, with no warranty.

## Why

Installing macOS on a PC usually means a dozen guides, a Mac or a VM to make the installer, and a lot of
copy-pasting into Terminal. oneclickmac keeps it all in one Windows app, and every step tells you what it will do
before it does it.

It continues [**1401**](https://github.com/nullmoth/1401) by NullMoth. 1401's engine scans the PC and builds the
EFI. oneclickmac adds the disk preparation, the offline installer and the Recovery script around it, in a new
interface.

## Highlights

|     |     |
| --- | --- |
| 🔍 **Knows your PC** | 1401 reads the hardware and the firmware's ACPI tables, then picks a driver for every part. You see which macOS versions it can run, and why. |
| 💽 **Makes room safely** | Reuse old macOS space, use free space, or shrink C:. You see the plan and the exact PowerShell before anything changes. |
| 📦 **Offline installer** | The full InstallAssistant.pkg comes straight from Apple onto its own partition, so Recovery never needs the internet. |
| ✅ **Checked three times** | Each 10 MB piece against Apple's integrity data, the whole file against Apple's catalog, and Apple's signature again in Recovery. |
| ⏯️ **Resumes** | Close the app, lose Wi-Fi, restart the PC. The download picks up where it stopped. |
| 🔌 **Stick done right** | Restore your known-good EFI backup or build a fresh one. Big disks and non-USB disks are never offered. |
| 🗂️ **EFI backups** | Every stick you write gets a backup with a SHA-256 manifest, so a working EFI is never lost. |
| 🌗 **Light and dark** | A calm interface with macOS-style corners, in both themes. |

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/pick.png" alt="Pick macOS"><br><sub><b>Pick macOS.</b> Only versions this PC can run, with the reason for each.</sub></td>
    <td width="50%"><img src="docs/screenshots/room.png" alt="Make room"><br><sub><b>Make room.</b> Drag to size macOS. The exact plan is on the right.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/stick.png" alt="USB stick"><br><sub><b>USB stick.</b> Checked file by file against your EFI backup.</sub></td>
    <td><img src="docs/screenshots/download.png" alt="Download macOS"><br><sub><b>Download.</b> Straight from Apple, every piece verified.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/restart.png" alt="Restart and install"><br><sub><b>Restart and install.</b> Five steps, with a QR code for your phone.</sub></td>
    <td><img src="docs/screenshots/room-dark.png" alt="Make room in dark mode"><br><sub><b>Dark mode.</b></sub></td>
  </tr>
</table>

## How it works

```mermaid
flowchart LR
    A[Check this PC] --> B[Pick macOS]
    B --> C[Make room]
    C --> D[USB stick]
    D --> E[Download macOS]
    E --> F[Restart]
    F --> G["Recovery:<br/>sh /Volumes/1401/mac-install.sh"]
    G --> H((Setup<br/>Assistant))
```

1. **Check this PC.** 1401 scans the hardware and says which macOS versions it can run, and what needs a driver.
2. **Pick macOS.** macOS 15 Sequoia is preselected if this PC can run it, otherwise the newest version it supports.
3. **Make room.** Pick where macOS goes. oneclickmac makes `MACOS` (exFAT, no drive letter) and `INSTALL` (exFAT,
   20 GB). BitLocker on? Have the recovery key ready.
4. **USB stick.** Restore your EFI backup to a stick, or have 1401 build a fresh one. The stick is checked again
   right before it is erased.
5. **Download macOS.** InstallAssistant.pkg goes onto `INSTALL`, verified as it lands.
6. **Restart and install.** Boot the stick, pick macOS Recovery, open **Utilities › Terminal** and run:

   ```sh
   sh /Volumes/1401/mac-install.sh
   ```

   It checks Apple's signature, asks you to type `YES` before it erases `MACOS`, installs, and opens the installer.

When macOS is up, **Settings › Remove INSTALL…** gives the 20 GB back to Windows.

## Safety first

oneclickmac is built so that a mistake stops it instead of erasing the wrong thing:

- **Typed confirmation.** Erasing, shrinking and removing need `ERASE`, `SHRINK` or `REMOVE` typed out. The check
  happens in the app's main process, not just in the window.
- **Checked twice.** Each disk is checked again by its unique ID right before the change, in the same PowerShell
  run. If anything moved, nothing is changed.
- **Never the wrong disk.** Disks over 256 GB and non-USB disks are never offered as a stick. In Recovery, only an
  exFAT `MACOS` on the same disk as `INSTALL` can be erased.
- **One job at a time.** The window won't close while a disk or stick job is running.
- **Installed where only admins can change it.** The app runs as administrator, so it installs under Program Files.

## What you need

- Windows 10 or 11, 64-bit, with UEFI and a GPT system disk
- A PC that 1401 supports (the Check screen tells you)
- [1401 for Windows](https://github.com/nullmoth/1401/releases) 3.4.1, downloaded from NullMoth
- A USB stick of 4 GB or more that may be erased
- About **80 GB** free: 60 GB or more for macOS, 20 GB for `INSTALL`
- Internet in Windows for the download (about 15 GB). Recovery itself needs none.

## Install

1. Download `oneclickmac-<version>-setup.exe` from [**Releases**](https://github.com/nathanaellbc/oneclickmac/releases).
2. Run it. Windows asks for administrator rights, because oneclickmac changes partitions.
3. The installer isn't code-signed yet, so SmartScreen may warn the first time: **More info › Run anyway**.
4. **Add 1401.** On first start, oneclickmac asks for 1401. Download `1401-Windows-3.4.1.zip` from
   [1401's releases](https://github.com/nullmoth/1401/releases) and choose it. oneclickmac checks the zip's SHA-256
   and every file against 1401's own `BUILD-MANIFEST.json`, then keeps it next to the app.

<img src="docs/screenshots/add-1401.png" width="640" alt="The first-run screen that adds 1401">

> [!NOTE]
> **Why 1401 isn't inside the installer.** 1401's NVIDIA driver package carries NVIDIA firmware, whose licence
> doesn't let others pass it on for macOS. So 1401 comes straight from NullMoth, the same way macOS comes straight
> from Apple. After updating oneclickmac, add 1401 again.

## FAQ

<details>
<summary><b>Will this touch my Windows files?</b></summary>

Only if you choose **Shrink C:**, and then only free space at the end of C:. Windows keeps working. The plan shows
the exact sizes before you type `SHRINK`.
</details>

<details>
<summary><b>Do I need a Mac?</b></summary>

No. Everything up to Recovery happens in Windows, including the download.
</details>

<details>
<summary><b>Do I need internet in Recovery?</b></summary>

No. That is what the `INSTALL` partition is for: the full installer is already on the disk.
</details>

<details>
<summary><b>Something went wrong. Where are the logs?</b></summary>

`%LOCALAPPDATA%\oneclickmac\logs`, or **Settings › Logs › Open**. EFI backups are in
`%LOCALAPPDATA%\oneclickmac\backups`, each with a `manifest.sha256`.
</details>

<details>
<summary><b>Can I sell it or use it commercially?</b></summary>

No. It is free and noncommercial, under the same PolyForm Noncommercial license as 1401.
</details>

## Build from source

```sh
npm install
# 1401 isn't in git or in the installer. Download 1401-Windows-3.4.1.zip from 1401's releases, then
# (the script checks the zip's SHA-256; the app's own first-run screen does the same):
npm run vendor -- path\to\1401-Windows-3.4.1.zip

npm test            # unit and screen tests
npm run dev:fake    # the window with recorded data; changes nothing (add ?no1401 to the URL for the first run)
npm run build:win   # dist/oneclickmac-<version>-setup.exe
```

Electron, React and TypeScript. Disk work goes through PowerShell, and the EFI through 1401's engine.

## Credits

- [**1401**](https://github.com/nullmoth/1401) by NullMoth Systems, the engine this is built on
- OpCore-Simplify and Hardware-Sniffer
- OpenCore, Lilu, WhateverGreen, AppleALC and VirtualSMC (BSD 3-Clause)
- TeX Gyre Heros (GUST Font License)

macOS is downloaded from Apple when you run the app. It is never redistributed.

## License

[PolyForm Noncommercial 1.0.0](LICENSE), the same as 1401.

<div align="center"><sub>Not affiliated with Apple. macOS is a trademark of Apple Inc.</sub></div>
