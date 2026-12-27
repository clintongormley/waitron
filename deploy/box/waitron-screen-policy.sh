#!/bin/sh
set -eu

# Read only the Cloud setting. The Compose file is never executed as root.
cloud=
if [ -f "${3:-}" ]; then
  cloud=$(awk '/^[[:space:]]*(export[[:space:]]+)?WAITRON_CLOUD_ORIGIN[[:space:]]*=/ {
    sub(/^[^=]*=[[:space:]]*/, "")
    sub(/[[:space:]]*(#.*)?$/, "")
    if (/^".*"$/ || /^\047.*\047$/) $0 = substr($0, 2, length($0)-2)
    origin = $0
  } END { print origin }' "$3")
fi

tmp=$(mktemp "$2.XXXXXX")
trap 'unlink "$tmp"' EXIT
jq --arg cloud "$cloud" '
  if $cloud | test("^https://[a-z0-9][a-z0-9.-]*(:[0-9]+)?$") then
    ($cloud | sub("^https://"; "") | split(":")) as $parts |
    .URLAllowlist += ["https://." + $parts[0] + ":" + ($parts[1] // "443")]
  else . end
' "$1" > "$tmp"
chmod 644 "$tmp"
mv "$tmp" "$2"
trap - EXIT
