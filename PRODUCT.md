# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

(Desktop app for Windows: a React front end wrapped in Electron. Web technology, Windows-only target.)

## Stack

React front end, wrapped in Electron (the user's choice). The macOS-building engine is 1401's Python engine
(`python -m p1401 plan|build ... --json`, which uses OpCore-Simplify and Hardware-Sniffer), driven by the app.

## Users

Curious tinkerers on Windows PCs: they have heard of Hackintosh and OpenCore, may have tried and failed, and want it
to just work, while still liking to see what is going on (hardware verdicts, what the app is doing, logs on request).
They often have no Ethernet cable, so the macOS installer cannot download anything in Recovery.

## Product Purpose

oneclickmac installs macOS on a PC from one Windows app, from checking the hardware to the end of macOS Setup
Assistant. It exists because doing this by hand took the author days of troubleshooting. Success: someone with a
supported PC reaches the macOS desktop without editing a config.plist or typing more than one command.

## Positioning

A continuation of 1401 (github.com/nullmoth/1401), credited as such. What it adds over 1401:
- fully offline install: the full macOS installer (InstallAssistant.pkg from Apple, hash-checked) is downloaded in
  Windows and placed on its own INSTALL partition, so Wi-Fi in Recovery is not needed;
- automatic disk preparation: pick a drive and a size, the app shrinks and creates the MACOS and INSTALL partitions;
- one command in macOS Recovery that erases the right partition, installs, and opens the installer;
- backup and restore of a working EFI so a reinstall needs no troubleshooting.

## Operating Context

Runs in Windows as administrator. The user later restarts, sets BIOS options, boots the OpenCore USB stick (F11 on
ASRock), and in Recovery runs one Terminal command; during that part Windows is off, so steps must be readable on a
phone (photo or QR). Scope ends at macOS Setup Assistant; post-install drivers (NVIDIA via the 1401 Mac app,
HeliPort for Wi-Fi) are pointed to, not automated.

## Capabilities and Constraints

- Never erase or resize anything before an explicit confirmation word; never offer MBR disks or the USB stick as a
  macOS target.
- macOS version follows 1401's rules (an NVIDIA card in the NullMoth table means macOS 15).
- 1401 is PolyForm Noncommercial: oneclickmac must stay free and noncommercial and carry that licence for reused
  parts. OpCore-Simplify is BSD-3.
- Open source on GitHub. All UI copy in English.
- Reference implementation of the flow: `F:\14. MacOS\Hackintosh-Kit` (PowerShell preparer, Recovery script).
- Helvetica cannot be bundled (commercial); a free Helvetica-like font must be bundled instead.

## Brand Commitments

- Name: oneclickmac.
- The user asked for a fun look, squircle (superellipse) corners, and a Helvetica-style typeface. Reference they
  liked: a light project dashboard with a left menu, colourful cards, a timeline and a right task panel.
- Credit 1401 / NullMoth visibly.

## Evidence on Hand

Real hardware and flow data from the author's PC (i5-13600K, ASRock B760M-ITX/D4 WiFi, RTX 3060 Ti, Intel AX211,
Sequoia 15.8.2 install of 2026-10-28). No users, testimonials or success statistics exist yet: do not invent them.

## Product Principles

1. Nothing destructive happens without the user typing a confirmation; say plainly what will and will not be touched.
2. Show the work: every verdict and step can be expanded to what the app actually found or ran.
3. Plan for no internet in Recovery: offline is the default path, not a fallback.
4. Hand off cleanly to the parts Windows cannot do (BIOS, Recovery) with steps readable on a phone.
