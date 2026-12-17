#!/bin/sh
# oneclickmac: run in macOS Recovery > Utilities > Terminal:   sh /Volumes/1401/mac-install.sh
# Erases the partition labelled MACOS to APFS "Macintosh HD" (after you type YES), installs the macOS
# installer from the INSTALL partition onto it and opens the installer window.
# Never touches Windows, INSTALL, EFI or any other partition.

say() { printf '\n== %s\n' "$1"; }
die() { printf '\n!! %s\n!! Take a photo of this screen: it says where it stopped.\n' "$1"; exit 1; }
# One field of `diskutil info` for a device or mount point, e.g. info disk0s4 "Volume Name".
info() { diskutil info "$1" 2>/dev/null | sed -n "s/^ *$2: *//p" | head -1; }
# The one partition whose volume name is exactly $1 (checked with diskutil info, not by reading diskutil list).
# Prints nothing when there is none; exits 2 (prints nothing) when there is more than one.
part_id() {
  n=0; hit=""
  for id in $(diskutil list | awk '$NF ~ /^disk[0-9]+s[0-9]+$/ {print $NF}'); do
    [ "$(info "$id" "Volume Name")" = "$1" ] && { n=$((n+1)); hit=$id; }
  done
  [ $n -gt 1 ] && return 2
  echo "$hit"
}

say "1/4 The INSTALL partition"
INST=$(part_id INSTALL) || die "There is more than one partition named INSTALL. Rename or unplug the others, then run this again."
[ -n "$INST" ] || die "No partition named INSTALL (diskutil list doesn't show one)."
if [ ! -f /Volumes/INSTALL/InstallAssistant.pkg ]; then
  diskutil mount "$INST" >/dev/null 2>&1 || { fsck_exfat -y "/dev/$INST"; diskutil mount "$INST"; }
fi
[ "$(info /Volumes/INSTALL "Device Identifier")" = "$INST" ] || die "/Volumes/INSTALL is not the INSTALL partition ($INST). Unplug other drives named INSTALL, then run this again."
PKG=/Volumes/INSTALL/InstallAssistant.pkg
[ -f "$PKG" ] || die "InstallAssistant.pkg is not on INSTALL ($INST). Download it in oneclickmac first."
DISK=$(info "$INST" "Part of Whole")
echo "INSTALL is $INST on $DISK, the installer is there."

say "2/4 Apple's signature"
pkgutil --check-signature "$PKG" | grep -q "Apple Root CA" || die "The installer is not signed by Apple. Don't use it."
echo "Signed by Apple."

say "3/4 The partition for macOS"
STORE=$(info "/Volumes/Macintosh HD" "APFS Physical Store")
if [ -n "$STORE" ] && [ "$(info "$STORE" "Part of Whole")" = "$DISK" ]; then
  echo "Macintosh HD already exists on $DISK (erased on an earlier run). Not erased again."
else
  [ -d "/Volumes/Macintosh HD" ] && die "A volume named Macintosh HD exists on another disk. Unplug or rename it, then run this again."
  MAC=$(part_id MACOS) || die "There is more than one partition named MACOS. Rename or unplug the others. Nothing was erased."
  [ -n "$MAC" ] || die "No partition named MACOS, and no Macintosh HD yet."
  [ "$(info "$MAC" "Part of Whole")" = "$DISK" ] || die "MACOS ($MAC) is not on the same disk as INSTALL ($DISK). Nothing was erased."
  info "$MAC" "File System Personality" | grep -qi exfat || die "MACOS ($MAC) is not exFAT, so it isn't the partition oneclickmac made. Nothing was erased."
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
