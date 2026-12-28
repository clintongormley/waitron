#!/usr/bin/env bash
set -euo pipefail
root="${1:?guest root}"
payload="${2:?preloaded ext4 payload}"
output="${3:?new image}"
repo="$(cd "$(dirname "$0")/../.." && pwd)"
work="$(mktemp -d "$(dirname "$output")/firmware.XXXXXX")"
cleanup() { rm -rf "$work"; }
trap cleanup EXIT
cp -a --reflink=auto "$root" "$work/root"
installer="$work/root"
boot="systemd.volatile=overlay systemd.unit=waitron-dev-install.service"
if [[ "$payload" == --installer ]]; then
  # A check of even a clean ext4 filesystem can update the installer stick.
  boot="fsck.mode=skip systemd.unit=waitron-installer.service"
  for module in installer-{memory,inventory,drive,hardware,policy,reinstall,name-notice,clock,wifi,cable,network,hotspot} \
      disk-{start,key,recovery-key,state} preboot storage-host host-protocol name-tag network-{manager,change,host} \
      wifi-{boot-copy,record} upgrades/{transaction,copy,host,contracts} i18n/installer; do
    install -D -m 0644 "$repo/scripts/box/$module.mjs" "$installer/opt/waitron-host/box/$module.mjs"
  done
  install -D -m 0644 "$repo/deploy/box/waitron-installer.service" "$installer/etc/systemd/system/waitron-installer.service"
  sed -i 's/^#*host-name=.*/host-name=waitron-instalar/' "$installer/etc/avahi/avahi-daemon.conf"
  install -d "$installer/usr/lib/dracut/modules.d/96installer"
  install -m 0755 "$repo/deploy/box/dracut/96installer/"*.sh "$installer/usr/lib/dracut/modules.d/96installer/"
  kernel="$(basename "$installer"/usr/lib/modules/*)"
  timeout -k 10 1800 chroot "$installer" dracut --force --no-hostonly --add installer "/boot/initrd.img-$kernel" "$kernel"
else
  install -m 0644 "$repo/scripts/box/installer-name-notice.mjs" "$installer/opt/waitron-host/box/"
  install -D -m 0644 "$repo/scripts/box/i18n/installer.mjs" "$installer/opt/waitron-host/box/i18n/installer.mjs"
  for module in installer-return installer-policy installer-hardware; do
    install -m 0644 "$repo/scripts/box/$module.mjs" "$installer/opt/waitron-host/box/"
  done
  install -D -m 0755 "$repo/deploy/box/install-dev.sh" "$installer/usr/local/sbin/waitron-dev-install"
  install -D -m 0644 "$repo/deploy/box/waitron-dev-install.service" "$installer/etc/systemd/system/waitron-dev-install.service"
fi
installer_uuid="$(cat /proc/sys/kernel/random/uuid)"
kernel="$(basename "$installer"/usr/lib/modules/*)"
cat > "$work/grub.cfg" <<CONFIG
serial --unit=0 --speed=115200
terminal_input serial
terminal_output serial
set timeout=0
search --no-floppy --fs-uuid --set=root $installer_uuid
linux /boot/vmlinuz-$kernel root=UUID=$installer_uuid rootfstype=ext4 ro $boot console=ttyS0,115200 rd.shell=0
initrd /boot/initrd.img-$kernel
boot
CONFIG
truncate -s 2G "$work/installer.img"
mkfs.ext4 -q -F -U "$installer_uuid" -d "$installer" "$work/installer.img"
payload_bytes=0
partition=
if [[ "$payload" != --installer ]]; then
  payload_bytes="$(stat -c %s "$payload")"
  partition="type=L"
fi
truncate -s "$((payload_bytes + 2684354560 + 2097152))" "$output"
sfdisk "$output" <<LAYOUT
label: gpt
size=512M, type=U
size=2G, type=L
$partition
LAYOUT
truncate -s 512M "$work/efi.img"
mkfs.vfat "$work/efi.img"
mmd -i "$work/efi.img" ::/EFI ::/EFI/BOOT
mcopy -i "$work/efi.img" "$installer/usr/local/lib/waitron/efi/"* "$work/grub.cfg" ::/EFI/BOOT/
if [[ "$payload" != --installer ]]; then
  cp --reflink=auto --sparse=always "$payload" "$work/payload.img"
  tune2fs -L WAITRON_PAYLOAD "$work/payload.img"
  dd if="$work/payload.img" of="$output" bs=1M seek=2561 conv=notrunc,sparse status=progress
fi
dd if="$work/efi.img" of="$output" bs=1M seek=1 conv=notrunc,sparse status=progress
dd if="$work/installer.img" of="$output" bs=1M seek=513 conv=notrunc,sparse status=progress
sync
printf 'B3_FIRMWARE_IMAGE:%s\n' "$output"
