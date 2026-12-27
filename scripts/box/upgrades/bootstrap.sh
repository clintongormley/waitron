#!/usr/bin/env bash
set -euo pipefail
# The Node that the box's own tools run on: the version deploy/Dockerfile names, and its lines from
# https://nodejs.org/dist/v<version>/SHASUMS256.txt.
version=26.15.1
checksums='
47740c479c839dec174bfffccda8207540211c4d33031759fa168472f2fa6420  node-v26.15.1-linux-arm64.tar.xz
382e7f8a496c242fcfa2063d23d7904cb5b0629a6cb059e26548f047511e41ae  node-v26.15.1-linux-x64.tar.xz
'
refuse() { echo "upgrade bootstrap: $1" >&2; exit 1; }
[ "$#" -eq 2 ] || refuse "expected host directory and box directory"
host_dir="$1" box_dir="$2"
[[ "$host_dir" = /* && "$box_dir" = /* ]] || refuse "directories must be absolute"
[ "$(uname -s)" = Linux ] || refuse "Linux host required"
exec 9>"${box_dir}.upgrade.lock"
flock -n 9 || refuse "another host operation is running"
# One attempt folder, empty or with only the unfinished attempt.json.tmp, holds nothing to resolve;
# deploy/waitron.sh's upgrade_pending applies the same rule, and a folder find cannot read counts as
# held.
upgrade_pending() {
  local attempts
  [ -d "${box_dir}.upgrades" ] || return 1
  attempts="$(find "${box_dir}.upgrades" -mindepth 1 -maxdepth 2 ! -path '*.upgrades/*/attempt.json.tmp' -print)" || return 0
  [ -n "$attempts" ] || return 1
  [[ "$attempts" == *$'\n'* || ! -d "$attempts" || -L "$attempts" ]]
}
if upgrade_pending; then refuse "resolve the upgrade attempt before refreshing the host runtime"; fi
case "$(uname -m)" in
  x86_64) arch=x64 ;;
  aarch64 | arm64) arch=arm64 ;;
  *) refuse "unsupported host architecture" ;;
esac
runtime="$host_dir/node-v$version"
mkdir -p "$host_dir"
if [ ! -e "$runtime" ]; then
  name="node-v$version-linux-$arch"
  work="$(mktemp -d "$host_dir/.bootstrap.XXXXXX")"
  trap 'rm -rf -- "$work"' EXIT
  curl -fsSL --retry 3 --connect-timeout 10 --max-time 300 \
    "https://nodejs.org/dist/v$version/$name.tar.xz" -o "$work/$name.tar.xz"
  grep -F "  $name.tar.xz" <<<"$checksums" | (cd "$work" && sha256sum -c -) >/dev/null || refuse "checksum mismatch"
  tar --no-same-owner -xJf "$work/$name.tar.xz" -C "$work"
  [ -x "$work/$name/bin/node" ] && [ -f "$work/$name/LICENSE" ] || refuse "archive is incomplete"
  sync -f "$work"
  mv "$work/$name" "$runtime"
fi
[ "$("$runtime/bin/node" --version)" = "v$version" ] && [ -f "$runtime/LICENSE" ] || refuse "installed runtime is incomplete"
# The host scripts run Node through this link. Scripts from before the link name node-v26.7.0, so it
# stays.
ln -sfn "node-v$version" "$host_dir/node"
for old in "$host_dir"/node-v*; do
  [ "$old" = "$runtime" ] || [ "$old" = "$host_dir/node-v26.7.0" ] || rm -rf -- "$old"
done
sync -f "$host_dir"
