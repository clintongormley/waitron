#!/bin/sh
# Save the actual boot partition before replacing it. /run survives switch-root.
(
  set -e
  source_root=$(findmnt -rn -o SOURCE /sysroot)
  uuid=$(blkid -s UUID -o value "$source_root")
  epoch=$(stat -c %Y /sysroot/usr/lib/clock-epoch)
  mkdir /run/installer-root
  mount -t tmpfs -o size=75% tmpfs /run/installer-root
  echo installer.copy-start >/dev/console
  cp -ax /sysroot/. /run/installer-root/
  [ "$(stat -c %y /sysroot/usr/lib/clock-epoch)" = "$(stat -c %y /run/installer-root/usr/lib/clock-epoch)" ]
  umount /sysroot
  mount --bind /run/installer-root /sysroot
  umount /run/installer-root
  printf '%s\n%s\n%s\n' "$source_root" "$uuid" "$epoch" >/run/installer-source
)
if [ "$?" != 0 ]; then
  echo installer.copy-failed >/dev/console
  die "installer.copy-failed"
fi
