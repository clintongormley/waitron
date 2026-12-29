#!/usr/bin/env bash
# One step of making the updated copy of the running system. update.mjs runs the steps in order, in a
# service with mounts of its own, so what is mounted here ends with that service.
set -euo pipefail
step="$1" from="$2" to="$3" root="${4%/}" date="${5:-}" disk="${6:-}"
[[ "$from$to" = ab || "$from$to" = ba ]] || exit 64
top="$root/run/waitron-system-copy"
copy="$top/@rootfs-$to"
boot="$root/boot"

mkdir -p "$top"
mountpoint -q "$top" || mount -o subvolid=5 "UUID=$(cat "$root/etc/waitron-dev-root")" "$top"

# Runs a command in the copy, at most so many seconds, with /proc and /dev of its own and nothing of
# the running system: no /sys, no /boot, no /opt and no sales data. With "offline", no network either.
inside() {
  local seconds="$1" network="$2" walls=(--mount --pid --fork --kill-child)
  shift 2
  [ "$network" = online ] || walls+=(--net)
  timeout -k 10 "$seconds" unshare "${walls[@]}" bash -euc '
    copy="$1"
    shift
    mount -t proc proc "$copy/proc"
    mount -t tmpfs -o mode=0755 tmpfs "$copy/dev"
    mkdir "$copy/dev/pts" "$copy/dev/shm"
    mount -t devpts -o newinstance,ptmxmode=0666 devpts "$copy/dev/pts"
    ln -s pts/ptmx "$copy/dev/ptmx"
    ln -s /proc/self/fd "$copy/dev/fd"
    for node in null zero full random urandom; do
      : > "$copy/dev/$node"
      mount --bind "/dev/$node" "$copy/dev/$node"
    done
    exec chroot "$copy" "$@"
  ' wall "$copy" env DEBIAN_FRONTEND=noninteractive INITRD=No LC_ALL=C.UTF-8 "$@" </dev/null
}

# The copy's own package sources, so any source added to the running system is left out.
apt() {
  local seconds="$1" network="$2" sources=/etc/apt/waitron-system
  shift 2
  inside "$seconds" "$network" apt-get -y \
    -o Dir::Etc::sourcelist=/dev/null -o "Dir::Etc::sourceparts=$sources/sources" \
    -o "Dir::Etc::preferences=$sources/preferences" -o Dir::Etc::preferencesparts=/dev/null \
    -o Acquire::Retries=3 -o Acquire::http::Timeout=30 -o Acquire::https::Timeout=30 \
    -o APT::Update::Error-Mode=any -o Dpkg::Options::=--force-confold "$@"
}

download() {
  local attempt
  for attempt in 1 2 3; do
    if apt "$1" online "${@:2}"; then return 0; fi
    echo "copy.sh: attempt $attempt of 3 failed or stalled: apt-get ${*:2}" >&2
  done
  return 1
}

# Named versions, so that apt fails when one is gone instead of keeping the old Docker.
install_docker() {
  local packages line='[^[:space:]=]+=[^[:space:]=]+'
  packages="$(cat "${0%/*}/docker-packages.txt")"
  if ! [[ "$packages" =~ ^($line$'\n'){4}$line$ ]]; then
    echo "copy.sh: docker-packages.txt does not name five packages, each as name=version" >&2
    exit 1
  fi
  # shellcheck disable=SC2086 # One word for each package.
  "$@" --no-install-recommends install $packages
}

source_of() {
  printf 'Types: deb\nURIs: %s\nSuites: %s\nComponents: main\n' "$1" "$2"
  printf 'Signed-By: /usr/share/keyrings/debian-archive-keyring.gpg\n'
}

case "$step" in
  remove)
    rm -rf "${boot:?}/$to"
    # A system that has run can hold subvolumes that systemd made.
    if [ -e "$copy" ]; then btrfs subvolume delete --recursive "$copy"; fi
    ;;
  copy)
    btrfs subvolume snapshot "$top/@rootfs-$from" "$copy"
    ;;
  fetch)
    apt="$copy/etc/apt/waitron-system"
    dated=https://snapshot.debian.org/archive day="${date//-/}T235959Z"
    mkdir -p "$apt/sources"
    {
      source_of https://deb.debian.org/debian 'trixie trixie-updates'
      echo
      source_of https://deb.debian.org/debian-security trixie-security
    } > "$apt/sources/1-ordinary.sources"
    {
      source_of "$dated/debian/$day" 'trixie trixie-updates'
      printf 'Check-Valid-Until: no\n\n'
      source_of "$dated/debian-security/$day" trixie-security
      echo 'Check-Valid-Until: no'
    } > "$apt/sources/2-dated.sources"
    cat > "$apt/sources/3-docker.sources" <<'EOF'
Types: deb
URIs: https://download.docker.com/linux/debian
Suites: trixie
Components: stable
Signed-By: /usr/share/keyrings/docker.asc
EOF
    # Only versions of that day are chosen; the ordinary servers may still deliver those files.
    printf 'Package: *\nPin: origin "deb.debian.org"\nPin-Priority: -1\n' > "$apt/preferences"
    # Below an installed package's 100, so only a named version comes from Docker's server.
    printf '\nPackage: *\nPin: origin "download.docker.com"\nPin-Priority: 1\n' >> "$apt/preferences"
    download 300 update
    download 1800 --download-only dist-upgrade
    install_docker download 600 --download-only
    ;;
  install)
    printf '#!/bin/sh\nexit 101\n' > "$copy/usr/sbin/policy-rc.d"
    chmod 0755 "$copy/usr/sbin/policy-rc.d"
    apt 1800 offline --no-download dist-upgrade
    install_docker apt 600 offline --no-download
    unfinished="$(inside 60 offline dpkg --audit)"
    if [ -n "$unfinished" ]; then
      printf '%s\n' "$unfinished" >&2
      exit 1
    fi
    apt 1800 offline autoremove
    apt 60 offline distclean
    rm "$copy/usr/sbin/policy-rc.d"
    ;;
  start-files)
    # The trial must understand what this release records, so it runs this release's scripts.
    box="$copy/usr/local/lib/waitron/box"
    rm -rf "$box"
    mkdir -p "$box"
    cp -R "${0%/*}/../." "$box"
    kernel="$(cd "$copy/usr/lib/modules" && printf '%s\n' */kernel | sed 's|/kernel$||' | sort -V | tail -n 1)"
    inside 1800 offline dracut --force --no-hostonly "/boot/initrd.img-$kernel" "$kernel"
    mkdir "$boot/$to"
    mv "$copy/boot/initrd.img-$kernel" "$boot/$to/initrd.img"
    vmlinuz="$copy/boot/vmlinuz-$kernel"
    # Without a new kernel the copy holds none: the installer moved it to the boot part.
    [ -e "$vmlinuz" ] || vmlinuz="$boot/$from/vmlinuz"
    cp "$vmlinuz" "$boot/$to/vmlinuz"
    start_cfg="$(sed -E '/^linux /s/ rd\.waitron\.not-locked(=[^ ]*)?//g' "$boot/$from/start.cfg")"
    if [ "$disk" = not-locked ]; then
      start_cfg="$(sed '/^linux /s/$/ rd.waitron.not-locked/' <<< "$start_cfg")"
    fi
    printf '%s\n' "$start_cfg" > "$boot/$to/start.cfg"
    fstab="$(sed "s/subvol=@rootfs-$from /subvol=@rootfs-$to /" "$copy/etc/fstab")"
    printf '%s\n' "$fstab" > "$copy/etc/fstab"
    printf '%s\n' "$date" > "$copy/etc/waitron-system"
    sync
    # GRUB does not read the boot part's journal, so nothing may be left in it.
    trap 'fsfreeze -u "$boot" || true' EXIT
    fsfreeze -f "$boot"
    fsfreeze -u "$boot"
    trap - EXIT
    ;;
  settings)
    # Changed by people on the running system, perhaps days after it was copied.
    for path in etc/NetworkManager/system-connections var/lib/bluetooth; do
      rm -rf "${copy:?}/$path"
      if [ -e "$root/$path" ]; then cp -a "$root/$path" "$copy/$path"; fi
    done
    ;;
esac
