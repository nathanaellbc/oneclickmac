#!/bin/sh
# oneclickmac: run in macOS Recovery > Utilities > Terminal:   sh /Volumes/1401/mac-install.sh
# Erases the partition labelled MACOS to APFS "Macintosh HD" (after you type YES), installs the macOS
# installer from the INSTALL partition onto it and opens the installer window.
# Never touches Windows, INSTALL, EFI or any other partition.

say() { printf '\n== %s\n' "$1"; }
die() { printf '\n!! %s\n!! Take a photo of this screen: it says where it stopped.\n' "$1"; exit 1; }
part_id() { diskutil list | grep -E "[[:space:]]$1[[:space:]]" | awk '{print $NF}' | head -1; }

say "1/4 The INSTALL partition"
INST=$(part_id INSTALL)
[ -n "$INST" ] || die "No partition named INSTALL (diskutil list doesn't show one)."
if [ ! -f /Volumes/INSTALL/InstallAssistant.pkg ]; then
  diskutil mount "$INST" >/dev/null 2>&1 || { fsck_exfat -y "/dev/$INST"; diskutil mount "$INST"; }
fi
PKG=/Volumes/INSTALL/InstallAssistant.pkg
[ -f "$PKG" ] || die "InstallAssistant.pkg is not on INSTALL ($INST). Download it in oneclickmac first."
echo "INSTALL is $INST, the installer is there."

say "2/4 Apple's signature"
pkgutil --check-signature "$PKG" | grep -q "Apple Root CA" || die "The installer is not signed by Apple. Don't use it."
echo "Signed by Apple."

say "3/4 The partition for macOS"
if [ -d "/Volumes/Macintosh HD" ]; then
  echo "Macintosh HD already exists (erased on an earlier run). Not erased again."
else
  MAC=$(part_id MACOS)
  [ -n "$MAC" ] || die "No partition named MACOS, and no Macintosh HD yet."
  diskutil info "$MAC" | grep -E "Volume Name|Disk Size|File System Personality|Device Identifier"
  printf '\nThe partition above (%s) will be ERASED and become APFS "Macintosh HD".\nType YES and press Return: ' "$MAC"
  read ans
  [ "$ans" = "YES" ] || die "Cancelled. Nothing was erased."
  diskutil eraseVolume APFS "Macintosh HD" "$MAC" || die "Erasing failed."
fi

say "4/4 Putting the installer on Macintosh HD (a few minutes)"
APP=$(ls -d "/Volumes/Macintosh HD/Applications/Install macOS"*.app 2>/dev/null | head -1)
if [ -z "$APP" ]; then
  installer -pkg "$PKG" -target "/Volumes/Macintosh HD" || die "installer -pkg failed."
  APP=$(ls -d "/Volumes/Macintosh HD/Applications/Install macOS"*.app 2>/dev/null | head -1)
fi
[ -n "$APP" ] || die "The installer app did not appear on Macintosh HD."
echo "Opening: $APP"
echo "In the installer pick the disk \"Macintosh HD\". When the PC restarts, pick \"macOS Installer\" in OpenCore."
"$APP/Contents/MacOS/InstallAssistant_springboard"
