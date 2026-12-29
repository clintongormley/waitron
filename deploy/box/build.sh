#!/usr/bin/env bash
set -euo pipefail
inputs="${1:?input directory}"
output="${2:?new output directory}"
repo="$(cd "$(dirname "$0")/../.." && pwd)"
mkdir "$output"
output="$(realpath "$output")"

mkdir -p "$output/sandbox/etc/apt/sources.list.d" "$output/sandbox/usr/share/keyrings"
if [[ "$inputs" == --installer ]]; then
  packages=(--package=avahi-daemon --package=dnsmasq-base --package=nftables)
else
  inputs="$(realpath "$inputs")"
  curl --fail --retry 3 --connect-timeout 15 --max-time 60 \
    https://download.docker.com/linux/debian/gpg -o "$output/sandbox/usr/share/keyrings/docker.asc"
  cat > "$output/sandbox/etc/apt/sources.list.d/docker.sources" <<'EOF'
Types: deb
URIs: https://download.docker.com/linux/debian
Suites: trixie
Components: stable
Architectures: amd64
Signed-By: /usr/share/keyrings/docker.asc
EOF
  packages=(
    --package='docker-ce=5:29.9.3-1~debian.13~trixie'
    --package='docker-ce-cli=5:29.9.3-1~debian.13~trixie'
    --package='containerd.io=2.4.2-3~debian.13~trixie'
    --package='docker-compose-plugin=5.7.0-1~debian.13~trixie'
    --package='docker-buildx-plugin=0.39.0-1~debian.13~trixie'
  )
fi
cd "$output"
# Read before the packages are fetched, so the box never claims a day whose fixes it lacks.
system_date="$(date -u -d yesterday +%F)"
timeout -k 10 3600 mkosi --directory="$repo/deploy/box" --sandbox-tree="$output/sandbox" \
  --output-directory="$output" "${packages[@]}" build
root="$output/recipe-root"
install -d -m 0755 "$root/app/third-party"
chroot "$root" sh -c 'tar -chf - /usr/share/doc/*/copyright /usr/share/common-licenses/*' \
  | tar -xf - -C "$root/app/third-party"
# Debian's signed start files are copied, never installed: apt on a box would replace them and break
# the disk key. shim-unsigned is here only for shim's full licence text. The box is amd64 whatever
# machine builds it, so apt gets lists of its own.
mkdir -p "$output/start-files/apt/lists/partial" "$output/start-files/apt/cache/archives/partial"
(
  cd "$output/start-files"
  apt=(-o Acquire::Retries=3 -o Acquire::http::Timeout=20
    -o APT::Architecture=amd64 -o APT::Architectures=amd64
    -o Dir::State::lists="$PWD/apt/lists" -o Dir::Cache="$PWD/apt/cache")
  timeout -k 10 180 apt-get "${apt[@]}" update
  timeout -k 10 180 apt-get "${apt[@]}" download \
    shim-signed shim-unsigned shim-helpers-amd64-signed grub-efi-amd64-signed
  for package in ./*.deb; do dpkg-deb -x "$package" files; done
  efi="$root/usr/local/lib/waitron/efi"
  install -D -m 0644 files/usr/lib/shim/shimx64.efi.signed "$efi/BOOTX64.EFI"
  install -m 0644 files/usr/lib/shim/mmx64.efi.signed "$efi/mmx64.efi"
  install -m 0644 files/usr/lib/grub/x86_64-efi-signed/grubx64.efi.signed "$efi/grubx64.efi"
  tar -cf - files/usr/share/doc/*/copyright \
    | tar -xf - -C "$root/app/third-party" --strip-components=1
)
install -d -m 0755 "$root/opt/waitron" "$root/etc/dracut.conf.d"
install -D -m 0755 "$repo/scripts/box/upgrades/bootstrap.sh" "$root/opt/waitron-host/box/upgrades/bootstrap.sh"
(
  trap 'rm -f "$root/etc/resolv.conf"' EXIT
  cp /etc/resolv.conf "$root/etc/resolv.conf"
  chroot "$root" bash /opt/waitron-host/box/upgrades/bootstrap.sh /opt/waitron-host /opt/waitron
)
install -m 0644 "$root/opt/waitron-host/node/LICENSE" "$root/app/third-party/node-host-LICENSE"
mkdir -p "$root/etc/systemd/system-preset"
printf 'disable systemd-networkd.service\ndisable systemd-networkd.socket\ndisable systemd-networkd-wait-online.service\nenable NetworkManager.service\n' \
  > "$root/etc/systemd/system-preset/00-waitron.preset"
systemctl --root="$root" preset systemd-networkd.service systemd-networkd.socket systemd-networkd-wait-online.service NetworkManager.service
if [[ "$inputs" == --installer ]]; then
  bash "$repo/deploy/box/firmware-image.sh" "$root" --installer "$output/waitron-installer.img"
  sha256sum "$output/waitron-installer.img" > "$output/SHA256SUMS"
  exit 0
fi
install -D -m 0755 "$repo/deploy/box/start-dev.sh" "$root/usr/local/sbin/waitron-dev-start"
install -D -m 0644 "$repo/deploy/box/waitron-dev.service" "$root/etc/systemd/system/waitron-dev.service"
systemctl --root="$root" enable waitron-dev.service
install -D -m 0755 "$repo/deploy/waitron.sh" "$root/opt/waitron-host/waitron.sh"
install -D -m 0755 "$repo/deploy/box/upgrade-restart.sh" "$root/usr/local/lib/waitron/upgrade-restart.sh"
for unit in waitron-app.service waitron-upgrade-recovery.service waitron-upgrade.service waitron-upgrade-interrupted.service waitron-upgrade.timer; do
  install -m 0644 "$repo/deploy/box/$unit" "$root/etc/systemd/system/"
done
install -D -m 0644 "$repo/deploy/box/docker-waitron-disk.conf" "$root/etc/systemd/system/waitron-upgrade-recovery.service.d/waitron-disk.conf"
# Recovery precedes Docker; only the disk gate may precede recovery.
sed -i 's/ waitron-upgrade-recovery.service//g' "$root/etc/systemd/system/waitron-upgrade-recovery.service.d/waitron-disk.conf"
systemctl --root="$root" enable waitron-app.service waitron-upgrade-recovery.service waitron-upgrade.timer
for module in cli host transaction copy candidate; do
  install -D -m 0644 "$repo/scripts/box/upgrades/$module.mjs" "$root/opt/waitron-host/box/upgrades/$module.mjs"
done
install -d -m 0755 "$root/opt/waitron-host/box"
for module in disk-start disk-key disk-recovery-key preboot disk-state name-tag name-tag-host network-host network-manager network-change host-protocol wifi-record wifi-boot-copy; do
  install -m 0644 "$repo/scripts/box/$module.mjs" "$root/opt/waitron-host/box/"
done
install -D -m 0644 "$repo/scripts/box/upgrades/contracts.mjs" "$root/opt/waitron-host/box/upgrades/contracts.mjs"
# The system update's own set, laid out as deploy/waitron.sh's install_upgrade_driver replaces it.
system_update="$root/opt/waitron-host/box/.system-update.recipe/set"
for file in system/update.mjs system/copy.sh system/start-record.mjs system/checks.mjs system/trial.mjs system/notes.mjs system/state.mjs disk-start.mjs disk-key.mjs disk-recovery-key.mjs disk-state.mjs preboot.mjs network-manager.mjs upgrades/contracts.mjs upgrades/copy.mjs upgrades/transaction.mjs; do
  install -D -m 0644 "$repo/scripts/box/$file" "$system_update/$file"
done
ln -s .system-update.recipe/set "$root/opt/waitron-host/box/system-update"
install -m 0644 "$repo/deploy/box/waitron-system-update@.service" "$root/etc/systemd/system/"
printf '%s\n' "$system_date" > "$root/etc/waitron-system"
# The USB drive module's own set, laid out as deploy/waitron.sh's install_storage_modules replaces it.
for module in storage-host.mjs host-protocol.mjs name-tag.mjs upgrades/contracts.mjs wifi-boot-copy.mjs disk-key.mjs wifi-record.mjs; do
  install -D -m 0644 "$repo/scripts/box/$module" "$root/opt/waitron-host/box/.storage.recipe/$module"
done
ln -s .storage.recipe "$root/opt/waitron-host/box/storage"
trust="$root/opt/waitron-host/.release-trust.recipe/trust"
for file in verify-release.mjs release-list.mjs upgrades/contracts.mjs; do
  install -D -m 0644 "$repo/scripts/box/$file" "$trust/$file"
done
keys="$repo/deploy/box/release-keys"
if [ -s "$keys/current.pem" ] && [ -s "$keys/spare.pem" ]; then
  for file in current.pem spare.pem; do install -m 0644 "$keys/$file" "$trust/$file"; done
fi
ln -s .release-trust.recipe/trust "$root/opt/waitron-host/release-trust"
install -D -m 0755 "$repo/deploy/box/waitron-box.sh" "$root/usr/local/lib/waitron/waitron-box.sh"
for unit in waitron-box.socket waitron-box@.service waitron-network-change.service waitron-network-monitor.service; do
  install -m 0644 "$repo/deploy/box/$unit" "$root/etc/systemd/system/"
done
chroot "$root" groupadd --system --gid 10001 waitron-box
systemctl --root="$root" enable waitron-box.socket waitron-network-change.service waitron-network-monitor.service
for unit in waitron-disk-start waitron-disk-ready; do
  install -m 0644 "$repo/deploy/box/$unit.service" "$root/etc/systemd/system/"
done
for unit in docker.service docker.socket; do
  install -D -m 0644 "$repo/deploy/box/docker-waitron-disk.conf" "$root/etc/systemd/system/$unit.d/waitron-disk.conf"
done
# On the system part itself: a trial's checks must run even if /opt is never mounted.
for file in system/services.mjs system/checks.mjs system/trial.mjs system/notes.mjs system/state.mjs disk-start.mjs disk-key.mjs disk-recovery-key.mjs disk-state.mjs preboot.mjs network-manager.mjs upgrades/contracts.mjs upgrades/copy.mjs upgrades/transaction.mjs; do
  install -D -m 0644 "$repo/scripts/box/$file" "$root/usr/local/lib/waitron/box/$file"
done
for unit in waitron-system-trial waitron-system-settle; do
  install -m 0644 "$repo/deploy/box/$unit.service" "$root/etc/systemd/system/"
done
systemctl --root="$root" enable waitron-system-trial.service waitron-system-settle.service
install -d -m 0755 "$root/usr/lib/dracut/modules.d/95waitron"
install -m 0755 "$repo/deploy/box/dracut/95waitron/"*.sh "$root/usr/lib/dracut/modules.d/95waitron/"
install -m 0644 "$repo/deploy/box/dracut/95waitron/decode-master-key.awk" "$root/usr/lib/dracut/modules.d/95waitron/"
install -m 0644 "$repo/deploy/compose.yml" "$root/opt/waitron/compose.yml"
mkdir "$output/input-stage"
for kind in app agent tunnel mailpit; do
  archive="$inputs/$kind.tar"
  cp --reflink=auto "$archive" "$output/input-stage/$kind.tar"
  config="$(tar -xOf "$archive" manifest.json | jq -er '.[0].Config')"
  digest="$(tar -xOf "$archive" -- "$config" | sha256sum | cut -d' ' -f1)"
  name="$kind"
  if [ "$kind" = agent ]; then name=print-agent; fi
  printf '%s\t%s\n' "$name" "$digest" >> "$output/input-stage/expected-configs.tsv"
done
app="$(tar -xOf "$inputs/app.tar" manifest.json | jq -er '.[0].RepoTags[0]')"
agent="$(tar -xOf "$inputs/agent.tar" manifest.json | jq -er '.[0].RepoTags[0]')"
tunnel="$(tar -xOf "$inputs/tunnel.tar" manifest.json | jq -er '.[0].RepoTags[0]')"
printf 'WAITRON_IMAGE=%s\nWAITRON_PRINT_AGENT_IMAGE=%s\nWAITRON_TUNNEL_IMAGE=%s\nWAITRON_INSTALLATION_ORIGIN=usb\nCOMPOSE_PROFILES=practice-inbox\nWAITRON_BOX_SOCKET_DIR=/run/waitron-box\nWAITRON_BOX_DRIVES_MOUNT=/run/waitron-drives:/run/waitron-drives:ro,rslave\n' "$app" "$agent" "$tunnel" > "$root/opt/waitron/.env"
chmod 0600 "$root/opt/waitron/.env"
install -D -m 0644 "$output/sandbox/usr/share/keyrings/docker.asc" "$root/usr/share/keyrings/docker.asc"
install -D -m 0644 "$output/sandbox/etc/apt/sources.list.d/docker.sources" "$root/etc/apt/sources.list.d/docker.sources"
install -m 0644 "$repo/deploy/apparmor/waitron-print-agent" "$root/etc/apparmor.d/waitron-print-agent"
mkdir -p "$root/etc/systemd/system/bluetooth.service.d"
bluez="$(sed -n 's/^ExecStart=//p' "$root/usr/lib/systemd/system/bluetooth.service")"
printf '[Service]\nExecStart=\nExecStart=%s --noplugin=autopair\n' "$bluez" \
  > "$root/etc/systemd/system/bluetooth.service.d/waitron-noautopair.conf"
printf 'hostonly="no"\nadd_drivers+=" virtio_pci virtio_blk ext4 btrfs dm_crypt tpm_crb tpm_tis "\nadd_dracutmodules+=" crypt waitron "\n' > "$root/etc/dracut.conf.d/waitron.conf"
printf '{"features":{"containerd-snapshotter":true}}\n' > "$root/etc/docker/daemon.json"
systemctl --root="$root" enable docker.service NetworkManager.service
kernel="$(basename "$root"/usr/lib/modules/*)"
timeout -k 10 1800 chroot "$root" dracut --force --no-hostonly "/boot/initrd.img-$kernel" "$kernel"
cp "$root/boot/vmlinuz-$kernel" "$output/kernel"
cp "$root/boot/initrd.img-$kernel" "$output/initrd"
uuid="$(cat /proc/sys/kernel/random/uuid)"
truncate -s 8G "$output/waitron-box-dev.img"
mkfs.ext4 -q -F -U "$uuid" -d "$root" "$output/waitron-box-dev.img"
bytes="$(du -sb "$output/input-stage" | cut -f1)"
truncate -s "$((bytes + 134217728))" "$output/inputs.img"
mkfs.ext4 -q -F -d "$output/input-stage" "$output/inputs.img"
printf '%s\n' "$uuid" > "$output/uuid"
B3_RECIPE_IMAGE="$output/waitron-box-dev.img" B3_POPULATE=1 \
  node "$repo/bench/box-installer/run.mjs" --case recipe-setup --run-dir "$output/populate"
bash "$repo/deploy/box/firmware-image.sh" "$root" "$output/waitron-box-dev.img" "$output/waitron-install-dev.img"
sha256sum "$output/waitron-install-dev.img" "$output/waitron-box-dev.img" "$output/kernel" "$output/initrd" > "$output/SHA256SUMS"
chroot "$root" dpkg-query -W > "$output/packages.txt"
for package in "$output"/start-files/*.deb; do dpkg-deb -W "$package"; done >> "$output/packages.txt"
printf 'Recipe assembled at %s\n' "$output"
