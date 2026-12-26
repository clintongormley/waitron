#!/usr/bin/env bash
set -euo pipefail
refuse() { printf 'install.refused:%s\n' "$1" >&2; exit 1; }
[ "$#" = 0 ] || refuse arguments
[ "$(cat /sys/class/dmi/id/product_name)" = Waitron-B3-dev ] || refuse machine
check_drives() {
  local root devices stick payload target size mounts holders serial
  root="$(readlink -f /run/systemd/volatile-root)" || refuse source
  [ -n "$root" ] || refuse source
  devices="$(lsblk --json --tree -o PATH,TYPE,TRAN,SERIAL,LABEL)" || refuse inventory
  stick="$(jq -er --arg root "$root" '
    [.blockdevices[] | . as $disk | .children[]? | select(.path == $root and .type == "part") | $disk]
    | select(length == 1) | .[0]
    | select(.type == "disk" and .tran == "usb" and .serial == "waitron-dev-stick")
    | .path // empty
  ' <<< "$devices")" || refuse source
  payload="$(jq -er --arg stick "$stick" --arg root "$root" '
    [.. | objects | select(.label == "WAITRON_PAYLOAD")] as $labels
    | select(($labels | length) == 1)
    | .blockdevices[] | select(.path == $stick) | .children[]?
    | select(. == $labels[0] and .type == "part" and .path != $root)
    | .path // empty
  ' <<< "$devices")" || refuse payload
  target="$(jq -ec --arg stick "$stick" '
    [.blockdevices[] | select(.type == "disk" and .path != $stick)]
    | select(length == 1) | .[0]
  ' <<< "$devices")" || refuse disk-count
  [ "$(jq -r '.serial' <<< "$target")" = waitron-dev-target ] || refuse serial
  target="$(jq -er '.path' <<< "$target")" || refuse device
  [[ "$target" = /dev/vd? ]] || refuse device
  size="$(blockdev --getsize64 "$target")" || refuse size
  [ "$size" -ge 12884901888 ] || refuse size
  if [ "$#" = 0 ]; then
    boot_root="$root"
    source_disk="$stick"
    source_payload="$payload"
    destination="$target"
    capacity="$size"
  else
    [ "$root" = "$boot_root" ] && [ "$stick" = "$source_disk" ] || refuse source
    [ "$payload" = "$source_payload" ] || refuse payload
    [ "$target" = "$destination" ] || refuse device
    [ "$size" = "$capacity" ] || refuse size
    serial="$(lsblk -nro SERIAL "$target")" || refuse serial
    [ "$serial" = waitron-dev-target ] || refuse serial
  fi
  mounts="$(lsblk -nro MOUNTPOINTS "$target")" || refuse mounted
  [ -z "$mounts" ] || refuse mounted
  holders="$(ls -A "/sys/class/block/${target##*/}/holders")" || refuse holders
  [ -z "$holders" ] || refuse holders
}
check_drives
target="$destination"
cmp -n "$capacity" "$target" /dev/zero >/dev/null 2>&1 || {
  [ "$?" = 1 ] || refuse compare
  node /opt/waitron-host/box/installer-return.mjs "$target"
  exit 0
}
not_locked=false
if [ "${WAITRON_DISK_NOT_LOCKED:-}" = yes ]; then not_locked=true; fi
hardware="$(node /opt/waitron-host/box/installer-hardware.mjs)" || refuse hardware
case "$hardware" in
  ready) ;;
  no-tpm|secure-boot-off) "$not_locked" || refuse "$hardware" ;;
  *) refuse hardware ;;
esac
check_drives again
sfdisk "$target" <<'LAYOUT'
label: gpt
size=512M, type=U
size=1G, type=L
 type=a8aaea61-baef-47f4-9cff-c4c967ee12c7, name="waitron-box"
LAYOUT
udevadm settle
mkfs.vfat "${target}1"
mkfs.ext4 -q -F "${target}2"
work="$(mktemp -d /run/waitron-install.XXXXXX)"
opened=false
cleanup() {
  umount -R "$work/root" 2>/dev/null || true
  umount "$work/top" "$work/payload" 2>/dev/null || true
  if "$opened"; then cryptsetup close waitron-dev-root; opened=false; fi
  rm -f "$work/empty-password"
  rmdir "$work/root" "$work/top" "$work/payload" "$work" 2>/dev/null || true
}
trap cleanup EXIT
: > "$work/empty-password"
cryptsetup --type luks2 --batch-mode --subsystem waitron-box-1 --key-file "$work/empty-password" luksFormat "${target}3"
if "$not_locked"; then
  printf '%s\n' '{"type":"waitron-disk-not-locked","keyslots":[]}' | cryptsetup token import --json-file - "${target}3"
fi
cryptsetup open --key-file "$work/empty-password" "${target}3" waitron-dev-root
opened=true
mapped=/dev/mapper/waitron-dev-root
mkfs.btrfs -q -f "$mapped"
mkdir "$work/top" "$work/root" "$work/payload"
mount "$mapped" "$work/top"
for area in rootfs-a opt images volumes logs host-state; do btrfs subvolume create "$work/top/@$area"; done
mount -o subvol=@rootfs-a "$mapped" "$work/root"
root="$work/root"
mkdir -p "$root/boot/efi" "$root/opt" "$root/var/lib/waitron-images" "$root/var/lib/waitron-host"
mount -o subvol=@opt "$mapped" "$root/opt"
mount "${target}2" "$root/boot"
mkdir -p "$root/boot/efi"
mount "${target}1" "$root/boot/efi"
mount -o subvol=@images "$mapped" "$root/var/lib/waitron-images"
mkdir -p "$root/var/lib/waitron-images/docker" "$root/var/lib/waitron-images/containerd" "$root/var/lib/docker" "$root/var/lib/containerd"
mount --bind "$root/var/lib/waitron-images/docker" "$root/var/lib/docker"
mount --bind "$root/var/lib/waitron-images/containerd" "$root/var/lib/containerd"
mkdir -p "$root/var/lib/docker/volumes"
mount -o subvol=@volumes "$mapped" "$root/var/lib/docker/volumes"
mkdir -p "$root/var/lib/docker/volumes/waitron_logs/_data"
mount -o subvol=@logs "$mapped" "$root/var/lib/docker/volumes/waitron_logs/_data"
mount -o subvol=@host-state "$mapped" "$root/var/lib/waitron-host"
chmod 0700 "$root/var/lib/waitron-host"
mount -o ro "$source_payload" "$work/payload"
cp -a --sparse=always "$work/payload/." "$root/"
tar -C "$work/payload" -cpf - . | tar -C "$root" -df -
uuid="$(blkid -s UUID -o value "$mapped")"
luks_uuid="$(cryptsetup luksUUID "${target}3")"
boot_uuid="$(blkid -s UUID -o value "${target}2")"
efi_uuid="$(blkid -s UUID -o value "${target}1")"
printf '%s\n' "$uuid" > "$root/etc/waitron-dev-root"
printf '%s\n' "$luks_uuid" > "$root/etc/waitron-dev-luks"
: > "$root/etc/crypttab"
cat > "$root/etc/fstab" <<FSTAB
UUID=$uuid / btrfs defaults,subvol=@rootfs-a 0 0
UUID=$uuid /opt btrfs defaults,subvol=@opt 0 0
UUID=$boot_uuid /boot ext4 defaults 0 2
UUID=$efi_uuid /boot/efi vfat defaults 0 2
UUID=$uuid /var/lib/waitron-images btrfs defaults,subvol=@images 0 0
/var/lib/waitron-images/docker /var/lib/docker none bind,x-systemd.requires-mounts-for=/var/lib/waitron-images 0 0
/var/lib/waitron-images/containerd /var/lib/containerd none bind,x-systemd.requires-mounts-for=/var/lib/waitron-images 0 0
UUID=$uuid /var/lib/docker/volumes btrfs defaults,subvol=@volumes 0 0
UUID=$uuid /var/lib/docker/volumes/waitron_logs/_data btrfs defaults,subvol=@logs 0 0
UUID=$uuid /var/lib/waitron-host btrfs defaults,subvol=@host-state 0 0
FSTAB
kernel="$(basename "$root"/usr/lib/modules/*)"
# Moved, not copied: the boot part has to hold two systems' files.
mkdir "$root/boot/a"
mv "$root/boot/vmlinuz-$kernel" "$root/boot/a/vmlinuz"
mv "$root/boot/initrd.img-$kernel" "$root/boot/a/initrd.img"
grub-editenv "$root/boot/once.env" create
grub-editenv "$root/boot/usual.env" create
grub-editenv "$root/boot/usual.env" set usual=a
mkdir -p "$root/boot/efi/EFI/BOOT"
cp "$root/usr/local/lib/waitron/efi/"* "$root/boot/efi/EFI/BOOT/"
# Debian's signed GRUB reads the grub.cfg beside it, which stays the same for the life of the box: the
# disk key covers it, and every command GRUB runs with its variables filled in. So the commands may
# depend only on which system starts, never on why: no `test` and no `set`. `if`, `for` and a loop's
# own variable are not covered. once.env is blanked before the system it names starts; if that fails,
# the usual one starts. A line after `source` is reached only when that system does not start.
cat > "$root/boot/efi/EFI/BOOT/grub.cfg" <<CONFIG
search --no-floppy --fs-uuid --set=root $boot_uuid
load_env --skip-sig --file /usual.env usual
load_env --skip-sig --file /once.env once
for trial in "\$once"; do unset once; done
if save_env --file /once.env once; then
  for start in \$trial; do source /\$start/start.cfg; reboot; done
fi
for start in \$usual a b; do source /\$start/start.cfg; done
reboot
CONFIG
cat > "$root/boot/a/start.cfg" <<CONFIG
linux /\$start/vmlinuz root=UUID=$uuid rootfstype=btrfs rootflags=subvol=@rootfs-\$start rw console=ttyS0,115200 console=tty1 quiet rd.shell=0 rd.emergency=reboot rd.luks=0 rd.waitron.luks.uuid=$luks_uuid panic=30 rd.waitron.system=\$start
if initrd /\$start/initrd.img; then boot; fi
CONFIG
if "$not_locked"; then
  start_cfg="$(sed '/^linux /s/$/ rd.waitron.not-locked/' "$root/boot/a/start.cfg")"
  printf '%s\n' "$start_cfg" > "$root/boot/a/start.cfg"
fi
sync
cleanup
trap - EXIT
printf 'B3_INSTALL_OK:%s\n' "$uuid"
systemctl poweroff --no-block
