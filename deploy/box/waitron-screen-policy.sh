#!/bin/sh
set -eu

# Read only the two allowed origins. The Compose file is never executed as root.
read_origin() {
  [ -f "$2" ] || return 0
  awk -v key="$1" '$0 ~ "^[[:space:]]*(export[[:space:]]+)?" key "[[:space:]]*=" {
    sub(/^[^=]*=[[:space:]]*/, "")
    sub(/[[:space:]]*(#.*)?$/, "")
    if (/^".*"$/ || /^\047.*\047$/) $0 = substr($0, 2, length($0)-2)
    origin = $0
  } END { print origin }' "$2"
}
cloud=$(read_origin WAITRON_CLOUD_ORIGIN "${3:-}")
management=$(read_origin WAITRON_MANAGEMENT_ORIGIN "${3:-}")

tmp=$(mktemp "$2.XXXXXX")
trap 'unlink "$tmp"' EXIT
jq --arg cloud "$cloud" --arg management "$management" '
  reduce ($cloud, $management) as $origin (.;
  if $origin | test("^https://[a-z0-9][a-z0-9.-]*(:[0-9]+)?$") then
    ($origin | sub("^https://"; "") | split(":")) as $parts |
    .URLAllowlist += ["https://." + $parts[0] + ":" + ($parts[1] // "443")]
  else . end)
' "$1" > "$tmp"
chmod 644 "$tmp"
mv "$tmp" "$2"
trap - EXIT
