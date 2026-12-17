# oneclickmac

Install macOS on a Windows PC from one app: check the hardware, make room on the disk, download the full macOS
installer from Apple, write the OpenCore USB stick, then one command in macOS Recovery. oneclickmac stops at macOS
Setup Assistant.

It is a continuation of [1401](https://github.com/nullmoth/1401) by NullMoth: 1401's engine scans the PC and builds
the EFI; oneclickmac adds the disk preparation, the offline installer and the Recovery script around it.

> **Read this first.** oneclickmac changes disk partitions and erases USB sticks. Every change is shown first, with the
> exact commands, and needs a typed word (ERASE, SHRINK or REMOVE) before it runs. Still: back up anything you care
> about before you start. Free and noncommercial, with no warranty (see LICENSE).

## What you need

- Windows 10 or 11, 64-bit, with UEFI and a GPT system disk.
- A PC that 1401 supports (the Check screen tells you).
- A USB stick of 4 GB or more that may be erased (not one you need).
- About 80 GB of free disk space: 60 GB or more for macOS, 20 GB for the INSTALL partition.
- Internet in Windows for the download (about 15 GB). macOS Recovery itself needs no internet.

## Install

Download `oneclickmac-<version>-setup.exe` from Releases and run it. It installs into Program Files, where only an
administrator can change it, because Windows asks for administrator rights each time oneclickmac starts: it changes
partitions. The installer is not code-signed, so SmartScreen may warn the
first time: choose **More info › Run anyway**.

## The steps in the app

1. **Check this PC.** 1401 scans the hardware and says which macOS versions it can run, and what needs a driver.
2. **Pick macOS.** macOS 15 Sequoia is preselected if this PC can run it, otherwise the newest version it supports.
3. **Make room.** Pick where macOS goes: old macOS space, free space, or shrink C:. oneclickmac shows the plan and
   the exact PowerShell, then makes MACOS (exFAT, no drive letter) and INSTALL (exFAT, 20 GB). BitLocker? Have the
   recovery key ready.
4. **USB stick.** Restore your working EFI backup to a stick, or have 1401 build a fresh one. The stick is checked
   again right before it is erased; disks over 256 GB and non-USB disks are never offered.
5. **Download macOS.** InstallAssistant.pkg goes onto INSTALL. Each 10 MB piece is checked against Apple's integrity
   data and the whole file against Apple's catalog. It resumes where it stopped.
6. **Restart and install.** Follow the five steps (put them on your phone, Windows won't be there). In Recovery ›
   Utilities › Terminal run:

   ```sh
   sh /Volumes/1401/mac-install.sh
   ```

   It checks Apple's signature, asks you to type YES before it erases the MACOS partition (only an exFAT MACOS on the
   same disk as INSTALL), installs, and opens the installer.

After macOS is installed, **Settings › Remove INSTALL** gives the 20 GB back as free space for Windows.

## Where things are

- Logs: `%LOCALAPPDATA%\oneclickmac\logs` (Settings › Logs › Open).
- EFI backups oneclickmac makes: `%LOCALAPPDATA%\oneclickmac\backups`, each with a `manifest.sha256`.

## Build from source

```sh
npm install
# 1401's engine isn't in git (its driver package is over GitHub's file limit). Download
# 1401-Windows-2.6.3.zip from 1401's releases, then (the script checks the zip's SHA-256):
npm run vendor -- path\to\1401-Windows-2.6.3.zip
npm test            # unit and screen tests
npm run dev:fake    # the window with recorded data; changes nothing
npm run build:win   # dist/oneclickmac-<version>-setup.exe
```

## Licence and credits

PolyForm Noncommercial 1.0.0, the same as 1401: see LICENSE. 1401 by NullMoth Systems; OpCore-Simplify and
Hardware-Sniffer; OpenCore, Lilu, WhateverGreen, AppleALC and VirtualSMC (BSD 3-Clause); TeX Gyre Heros (GUST Font
License). macOS is downloaded from Apple at run time and never redistributed.
