#!/bin/sh
waitron_master_unlock() (
  export LC_ALL=C
  device="$1"
  decoder="$2"
  slots=$(cryptsetup luksDump --dump-json-metadata "$device" | jq -r '
    . as $header | .tokens[] | select(.type == "waitron-master-key") |
    select(.boxId | strings | test("^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$")) |
    (.keyslots[0] // .slot) as $slot |
    select($slot | strings | test("^([0-9]|[12][0-9]|3[01])$")) |
    select($header.keyslots | has($slot)) | "\($slot):\(.boxId)"
  ') || exit 1
  [ -n "$slots" ] || exit 1
  tries=3
  while [ "$tries" -gt 0 ]; do
    typed=$(systemd-ask-password --timeout=0 --emoji=no --echo=yes 'Disk locked. Type the master key:
Disco bloqueado. Escribe la clave maestra:') || exit 1
    if ! master=$(printf '%s\n' "$typed" | awk -f "$decoder"); then
      printf '\nCode mistyped. Tries left: %s.\nComprueba la clave. Intentos restantes: %s.\n\n' "$tries" "$tries"
      continue
    fi
    root=$(printf '%s\n' "$master" |
      openssl pkeyutl -kdf HKDF -kdflen 32 -pkeyopt digest:SHA256 -pkeyopt_passin hexkey:stdin \
        -pkeyopt salt:waitron.master-key.v1 -pkeyopt info:disk-root | od -An -tx1 -v | tr -d ' \n')
    unset typed master
    [ "${#root}" -eq 64 ] || exit 1
    for slot in $slots; do
      disk_key=$(printf '%s\n' "$root" |
        openssl pkeyutl -kdf HKDF -kdflen 32 -pkeyopt digest:SHA256 -pkeyopt_passin hexkey:stdin \
          -pkeyopt "info:disk.${slot#*:}" | od -An -tx1 -v | tr -d ' \n' |
        tr '0123456789abcdef' 'cbdefghijklnrtuv' | fold -w 8 | paste -s -d - -)
      [ "${#disk_key}" -eq 71 ] || exit 1
      result=0
      printf '%s' "$disk_key" | cryptsetup open --type luks --key-slot "${slot%%:*}" \
        --key-file - "$device" waitron-data || result=$?
      unset disk_key
      case "$result" in
        0) exit 0 ;;
        2) ;;
        *) exit 1 ;;
      esac
    done
    unset root
    tries=$((tries - 1))
    if [ "$tries" -gt 0 ]; then
      printf '\nWrong key. Tries left: %s.\nClave incorrecta. Intentos restantes: %s.\n\n' "$tries" "$tries"
    fi
  done
  printf '\nDisk still locked. The box will restart.\nEl disco sigue bloqueado. El servidor se reiniciará.\n'
  sleep 4
  exit 1
)
