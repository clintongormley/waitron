#!/bin/sh
waitron_master_unlock() (
  export LC_ALL=C
  device="$1"
  decoder="$2"
  clear_console() {
    printf '\033[2J\033[3J\033[H'
  }
  disk_failure() {
    stty -echo 2>/dev/null || :
    clear_console
    printf 'Waitron\nWaitron no puede abrir el disco. / Waitron cannot open the disk.\n'
    sleep infinity
    exit 1
  }
  header=$(cryptsetup luksDump --dump-json-metadata "$device" 2>/dev/null) || exit 1
  slots=$(printf '%s\n' "$header" | jq -r '
    select(all(.tokens[]; .type != "waitron-disk-not-locked")) |
    . as $header | .tokens[] | select(.type == "waitron-master-key") |
    select(.boxId | strings | test("^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$")) |
    (.keyslots[0] // .slot) as $slot |
    select($slot | strings | test("^([0-9]|[12][0-9]|3[01])$")) |
    select($header.keyslots | has($slot)) | "\($slot):\(.boxId)"
  ' 2>/dev/null) || disk_failure
  [ -n "$slots" ] || disk_failure
  clear_console
  printf '%s\n' 'Waitron' 'Waitron necesita la clave maestra para arrancar.' \
    'Waitron needs the master key to start.' 'Está en tu paquete de recuperación.' \
    'It is in your recovery pack.'
  while :; do
    typed=$(systemd-ask-password --timeout=0 --emoji=no --echo=yes 'Clave maestra / Master key:') || {
      clear_console
      exit 1
    }
    clear_console
    if ! master=$(printf '%s\n' "$typed" | awk -f "$decoder"); then
      unset typed master
      printf 'Clave maestra incorrecta. / Wrong master key.\n'
      continue
    fi
    root=$(printf '%s\n' "$master" |
      openssl pkeyutl -kdf HKDF -kdflen 32 -pkeyopt digest:SHA256 -pkeyopt_passin hexkey:stdin 2>/dev/null \
        -pkeyopt salt:waitron.master-key.v1 -pkeyopt info:disk-root | od -An -tx1 -v | tr -d ' \n')
    unset typed master
    [ "${#root}" -eq 64 ] || exit 1
    for slot in $slots; do
      disk_key=$(printf '%s\n' "$root" |
        openssl pkeyutl -kdf HKDF -kdflen 32 -pkeyopt digest:SHA256 -pkeyopt_passin hexkey:stdin 2>/dev/null \
          -pkeyopt "info:disk.${slot#*:}" | od -An -tx1 -v | tr -d ' \n' |
        tr '0123456789abcdef' 'cbdefghijklnrtuv' | fold -w 8 | paste -s -d - -)
      [ "${#disk_key}" -eq 71 ] || exit 1
      result=0
      printf '%s' "$disk_key" | cryptsetup open --type luks --key-slot "${slot%%:*}" \
        --key-file - "$device" waitron-data 2>/dev/null || result=$?
      unset disk_key
      case "$result" in
        0) exit 0 ;;
        2) ;;
        *) exit 1 ;;
      esac
    done
    unset root
    printf 'Clave maestra incorrecta. / Wrong master key.\n'
  done
)
