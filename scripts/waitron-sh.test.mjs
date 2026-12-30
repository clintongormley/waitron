import { VENUE_DIR_NAME, VENUE_FILE } from "../packages/store/src/state-layout.js";
import { spawn, spawnSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdtempSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { clearTimeout, setTimeout } from "node:timers";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { signReleaseList } from "./box/release-list.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, "..", "deploy", "waitron.sh");

// The two closes of the host lock around refresh_self's hand-over, each as [the text, what is left
// without it], for the sandbox variants that leave one out.
const OUTGOING_LOCK_CLOSE = [
  "  exec 9>&-\n  WAITRON_SH_REFRESHED=1 exec ",
  "  WAITRON_SH_REFRESHED=1 exec ",
];
const INHERITED_LOCK_CLOSE = ['[ -z "${WAITRON_SH_REFRESHED:-}" ] || exec 9>&-\n', ""];
function without(text, [part, rest]) {
  if (!text.includes(part)) {
    throw new Error(`deploy/waitron.sh no longer contains ${JSON.stringify(part)}`);
  }
  return text.replace(part, rest);
}

const dirs = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

// The stub bin is built ONCE for the whole file. Executing a FRESHLY WRITTEN file costs about 120ms
// on macOS against about 12ms to execute the same file again (docs/developers/testing-guide.md).
// Nothing in the bin is per-case state — the knobs travel as WT_* environment variables the stubs
// read at run time.
//
// The docker stub reads a compose call only after dropping `compose` and one leading `-f <file>`,
// because that file's path carries the sandbox's temporary folder, whose name the suite does not
// choose. It takes the subcommand by position and matches flags and names anywhere in the rest, so
// their order does not matter. A call whose first remaining word has no arm (an option ahead of the
// subcommand, or a subcommand nothing here answers) lands in the refusing arm and exits 97.
// Set WT_TRADING_ENV to "__ABSENT__" to model an unprovisioned box whose
// state volume has no trading.env. WT_HANG is the one knob that changes the shared stub's behaviour
// unconditionally: the `docker` stub sleeps that many seconds on EVERY invocation.
// `docker image inspect` reports an image absent when its name contains WT_IMAGE_MISSING, and
// `docker pull` fails when its arguments contain WT_IMAGE_PULL_FAIL; every other image is present.
// `docker volume ls` prints WT_STATE_VOLUME (`waitron_state` unless a case sets it) when the call's
// filter names exactly that volume, prints nothing when WT_STATE_VOLUME_ABSENT=1, and fails when
// WT_VOLUME_LIST_FAIL=1.
// `compose up` and `compose down` leave a marker file beside the case's log, and `ps -q` answers no
// container after a `down` until the next `up`, as real compose does once `down` has removed them.
// WT_NO_CONTAINERS=1 answers no container at all; =before answers none until the first `up`, a first
// install. WT_OLD_IMAGES=1 makes `inspect -f {{.Image}}` answer sha256:old-app and sha256:old-agent
// until the first `up`, a box that ran older images before the upgrade. WT_IMAGE_STORE=containerd
// models Docker's containerd image store, where an image whose tag moved is gone already, so
// `docker image inspect` reports a sha256:old-* id absent; the default models the classic store,
// which keeps it. `docker image rm` fails when WT_RMI_FAIL=1.
// `systemctl` and `sudo` are stubbed so ensure_docker's `sudo -n systemctl enable --now docker` is a
// no-op (except under WT_RECOVERY_UNIT=1, below) and the suite is hermetic on Linux with or without passwordless sudo (not just on macOS,
// which has no systemctl). `timedatectl` is stubbed so no case reaches a real one on a Linux machine,
// and fails when WT_TIMEDATECTL_FAIL=1; WT_LOCAL_RTC_FAIL=1 fails only `set-local-rtc`, and
// `show -p LocalRTC --value` prints WT_LOCAL_RTC. WT_TIMESYNCD_RESTART_FAIL fails `systemctl try-restart systemd-timesyncd`, and
// WT_TIMESYNCD_MISSING=1 answers both as systemd does when the unit does not exist. `aa-enabled`, `apparmor_parser` and `install` are stubbed for the same
// reason: `aa-enabled` answers "off" unless a case sets WT_AA_ENABLED, so an AppArmor host runs the
// suite as a Mac does, and `install` and `apparmor_parser` never write /etc/apparmor.d or load a
// profile into the running kernel. WT_AA_PARSE_FAIL makes `apparmor_parser` refuse the profile.
// `install` copies a file only when the destination is inside the case's own directory (WT_SANDBOX),
// which is where each case points the Bluetooth drop-in and the box's clock service, and applies
// its `-m` mode there; it fails when its destination ends with WT_INSTALL_FAIL. WT_BOX_ENABLE_FAIL=1 makes `systemctl enable --now waitron-box.socket` fail. `systemctl show … FragmentPath` answers
// WT_BT_UNIT, the path of a stand-in bluetooth.service, or nothing, as a host without Bluetooth
// does, and `systemctl show … DropInPaths` lists the `.conf` files in the drop-in's folder, sorted by
// name, so the drop-in counts only once it exists; WT_BT_RESTART_FAIL=1 makes every
// `systemctl restart bluetooth` fail, and =first only the first one in a case. `rm` is logged and
// then run for real. `mktemp` fails when its arguments contain WT_MKTEMP_FAIL, and otherwise runs
// the real one; `cp` does the same with WT_CP_FAIL. `cmp` exits 2, its status for trouble, when
// WT_CMP_FAIL=1, and is the one stub not logged (see `quietStub`). `curl` asked for the script itself
// copies WT_SELF_SCRIPT's file into the existing output file, keeping that file's mode as the real
// curl does, and fails when WT_SELF_FETCH_FAIL=1; asked for a scripts/box module it writes the one
// line `source:<url>`, except release-trust files, which come from WT_RELEASE_TRUST_SOURCE when a case
// sets it. WT_UPGRADE_BUSY=1 makes every `flock` fail, as when
// another host operation holds the lock; WT_REAL_FLOCK=1 makes `flock -n <fd>` take a real lock on that
// fd, so a lock held elsewhere refuses it. WT_RECOVERY_UNIT=1 models Docker's dependency on
// the upgrade recovery service, which takes the host lock itself: once a `flock -n 9` has succeeded
// in the case, `systemctl start waitron-upgrade-recovery.service` and `systemctl enable --now docker`
// fail until that service has run; with WT_UPGRADE_BUSY=1 as well, the service exits 75, as it does
// while another host operation holds the lock, and `systemctl start` then fails (status 1).
// WT_RECOVERY_FAIL=1 makes that start fail whatever the lock's state. Each case runs its OWN copy of the script
// (`sb.script`), because install may replace the copy it runs from.
const STUB_BIN = mkdtempSync(join(tmpdir(), "waitron-sh-bin-"));
afterAll(() => rmSync(STUB_BIN, { recursive: true, force: true }));

// Resolved to an absolute path because STUB_BIN is first on PATH — a bare `exec mv` would re-enter
// the `mv` stub.
const REAL_MV = spawnSync("bash", ["-c", "command -v mv"], { encoding: "utf8" }).stdout.trim();

// A newline inside an argument is logged as `\n`, so every call is exactly one line of the log.
function stub(name, body) {
  const p = join(STUB_BIN, name);
  writeFileSync(
    p,
    `#!/usr/bin/env bash\nnl=$'\\n'; esc='\\n'\nprintf '%s %s\\n' "${name}" "\${*//$nl/$esc}" >> "$WT_LOG"\n${body}\n`,
  );
  chmodSync(p, 0o755);
}

stub(
  "docker",
  `
args="$*"
[ -n "\${WT_HANG}" ] && sleep "\${WT_HANG}"
case "$args" in
  *'--format {{.Manifest.Digest}}'*) printf 'sha256:%064d\\n' 1; exit 0 ;;
  "buildx imagetools inspect"*) printf '%s\\n' "\${WT_REGISTRY_REVISION:-}"; exit 0 ;;
  "compose version"*) exit "\${WT_COMPOSE_BROKEN:-0}" ;;
esac
case "$1" in
  compose)
    case "$args" in *"ps -q app"*) [ "\${WT_LOOKUP_FAIL}" = ps ] && exit 1 ;; esac
    [ "\${WT_REQUIRE_BOX_CWD}" = 1 ] && [ "$PWD" != "$WAITRON_DIR" ] && exit 96
    shift
    [ "$1" = "-f" ] && shift 2
    args="$*"
    profiles="\${COMPOSE_PROFILES:-$(sed -n 's/^COMPOSE_PROFILES=//p' "$WAITRON_DIR/.env" 2>/dev/null)}"
    case "$1" in
      pull)
        # Mimics real compose, which exits 0 on a failed pull when given --ignore-pull-failures
        # (probed on Compose v5.1.0). install must not pass the flag; if it does, this stub exits 0
        # and the pull-failure test fails.
        case "$args" in *--ignore-pull-failures*) exit 0 ;; esac
        printf '%s\\n' "$profiles" >> "\${WT_LOG}.pull-profiles"
        if [ "\${WT_OBSERVE_RELEASE_IMAGES:-0}" = 1 ]; then
          printf '%s\\n' "\${WAITRON_IMAGE:-}" "\${WAITRON_PRINT_AGENT_IMAGE:-}" "\${WAITRON_TUNNEL_IMAGE:-}" > "\${WT_LOG}.pull-images"
        fi
        [ "\${WT_PULL_FAIL}" = "1" ] && exit 1 ;;
      ps)
        case "$args" in
          *"-q app"|*"-q print-agent"|*"-q tunnel")
            if [ "\${WT_STOPPED_APP:-0}" = 1 ] && [ "$args" = "ps -q app" ]; then exit 0; fi
            [ "\${WT_NO_CONTAINERS}" = 1 ] && exit 0
            [ "\${WT_NO_CONTAINERS}" = before ] && [ ! -e "\${WT_LOG}.up" ] && exit 0
            { [ ! -e "\${WT_LOG}.down" ] || [ -e "\${WT_LOG}.up" ]; } || exit 0
            case "$args" in *"-q app") echo app-container ;; *"-q tunnel") echo tunnel-container ;; *) echo agent-container ;; esac
            exit 0 ;;
        esac
        # WT_DOCKER_PS_PENDING probes answer empty before the box reports WT_DOCKER_PS: a container
        # that has no health verdict yet. The counter is a file in the case's own directory, so cases
        # cannot see each other's, and it is what the probe-count assertions read.
        n=$(cat "\${WT_LOG}.probes" 2>/dev/null || echo 0); n=$((n + 1)); echo "$n" > "\${WT_LOG}.probes"
        if [ "$n" -le "\${WT_DOCKER_PS_PENDING:-0}" ]; then echo ""; else echo "\${WT_DOCKER_PS}"; fi ;;
      logs)
        [ "\${WT_AHEAD_LOGS}" = "1" ] && echo "provisioning.database_ahead: the database is newer" ;;
      run)
        # Every throwaway container the script runs against the state volume is built from the APP
        # image, whose ENTRYPOINT is node /app/node-entry.js. An invocation that does not override it
        # has its arguments APPENDED to that entrypoint, which refuses them instead of reading the
        # volume: the server.boot_failed line below on stdout and exit 1.
        case "$args" in
          *--entrypoint*) ;;
          *) echo '{"errorCode":"server.entry_arguments_refused","event":"server.boot_failed"}'; exit 1 ;;
        esac
        [ "\${WT_READ_ERROR}" = "1" ] && exit 1
        case "$args" in *"module-records handover problem-reports"*) [ "$WT_ARCHIVE_FAIL" = 1 ] && exit 1 ;; esac
        # Answered by what the command NAMES, so a read pointed at the wrong file reads empty.
        case "$args" in
          *venue.db*) echo "\${WT_DB_STAMP}" ;;
          *trading.env*) echo "\${WT_TRADING_ENV}" ;;
        esac ;;
      exec)
        # Nothing on a box answers psql any more — the storage is a file, and no cluster on it
        # carries a database named waitron. No shipped command reaches this arm; it is kept as a trap
        # for the one route back it can see: a stamp read rewritten as docker compose exec ... psql,
        # which ERRORS here rather than reading an empty stamp as "nothing there". That is ALL it
        # catches — a client reintroduced as docker run postgres, or as compose run --entrypoint
        # psql, is taken by another arm or by none, and reads as a clean empty stamp.
        case "$args" in *psql*) exit 1 ;; esac ;;
      config)
        # Compose lists the active profiles' images, one per line.
        case "$args" in
          *"--format json")
            extra=''
            case "\${WT_LEGACY_TUNNEL:-no}" in
              no) extra=',"tunnel":{"image":"tunnel:default"}' ;;
              optional) extra=',"tunnel":{"image":"tunnel:dev","profiles":["staff-tunnel"]}' ;;
            esac
            printf '{"services":{"app":{"image":"%s"}%s}}\\n' "\${WAITRON_IMAGE:-waitron:configured}" "$extra" ;;
          *--environment*) printf 'COMPOSE_PROFILES=%s\\n' "\${WT_COMPOSE_ENV_PROFILES-$profiles}" ;;
          *--images*)
            printf '%s\\n' "$profiles" >> "\${WT_LOG}.images-profiles"
            printf '%s\\n' waitron:stub waitron-print-agent:stub
            case ",$profiles," in *,practice-inbox,*) echo axllent/mailpit:v1.31.2 ;; esac ;;
          *) echo "docker stub: no arm for compose $args" >&2; exit 97 ;;
        esac ;;
      rm) exit 0 ;;
      up)
        printf '%s\\n' "$profiles" >> "\${WT_LOG}.up-profiles"; : > "\${WT_LOG}.up"
        if [ "\${WT_OBSERVE_RELEASE_IMAGES:-0}" = 1 ]; then
          printf '%s\\n' "\${WAITRON_IMAGE:-}" "\${WAITRON_PRINT_AGENT_IMAGE:-}" "\${WAITRON_TUNNEL_IMAGE:-}" > "\${WT_LOG}.up-images"
        fi ;;
      down) printf '%s\\n' "\${COMPOSE_PROFILES:-}" >> "\${WT_LOG}.profiles"; : > "\${WT_LOG}.down" ;;
      *) echo "docker stub: no arm for compose $args" >&2; exit 97 ;;
    esac ;;
  inspect)
    [ "\${WT_LOOKUP_FAIL}" = inspect ] && [ "\${@: -1}" = app-container ] && exit 1
    case "$args" in
      *app-container*)
        case "$args" in
          *"-f {{.Image}}"*)
            if [ "\${WT_OLD_IMAGES}" = 1 ] && [ ! -e "\${WT_LOG}.up" ]; then echo sha256:old-app; else echo sha256:running-app; fi ;;
          *"-f {{.Config.Image}}"*) echo waitron:newer-tag ;;
          *) exit 97 ;;
        esac ;;
      *agent-container*)
        case "$args" in
          *"-f {{.Image}}"*)
            if [ "\${WT_OLD_IMAGES}" = 1 ] && [ ! -e "\${WT_LOG}.up" ]; then echo sha256:old-agent; else echo sha256:running-agent; fi ;;
          *"-f {{.Config.Image}}"*) echo waitron-print-agent:newer-tag ;;
          *) exit 97 ;;
        esac ;;
      *tunnel-container*)
        case "$args" in
          *"-f {{.Image}}"*)
            if [ "\${WT_OLD_IMAGES}" = 1 ] && [ ! -e "\${WT_LOG}.up" ]; then echo sha256:old-tunnel; else echo sha256:running-tunnel; fi ;;
          *) exit 97 ;;
        esac ;;
    esac ;;
  image)
    [ "\${WT_LOOKUP_FAIL}" = labels ] && [ "\${@: -1}" = sha256:running-app ] && exit 1
    case "$args" in
      *'--format {{index .Config.Labels "org.opencontainers.image.ref.name"}}'*)
        case "$args" in
          *sha256:running-app*|*waitron:configured*)
            if [ -n "\${WT_RELEASE_AFTER_OFFER:-}" ] && grep -q ' check-offered-upgrade ' "$WT_LOG"; then
              printf '%s\\n' "$WT_RELEASE_AFTER_OFFER"
            else
              printf '%s\\n' "\${WT_INSTALLED_RELEASE_REF-<no value>}"
            fi ;;
          *override:app*) printf 'main\\n' ;;
          *) exit 97 ;;
        esac
        exit 0 ;;
      *'--format {{index .Config.Labels "org.opencontainers.image.revision"}}'*)
        revision="\${WT_CANDIDATE_REVISION:-0123456789abcdef0123456789abcdef01234567}"
        case "$args" in *sha256:candidate-tunnel*) revision="\${WT_TUNNEL_REVISION:-$revision}" ;; esac
        printf '%s\\n' "$revision"; exit 0 ;;
      *'{{.Id}}'*) case "$args" in *tunnel*) echo sha256:candidate-tunnel ;; *print-agent*) echo sha256:candidate-agent ;; *) echo sha256:candidate-app ;; esac; exit 0 ;;
      *--format*waitron:newer-tag*|*--format*waitron-print-agent:newer-tag*) echo 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa|2026-10-12T12:00:00Z|newer-tag'; exit 0 ;;
      *--format*sha256:running-app*) printf '%s\\n' "\${WT_APP_LABELS}"; exit 0 ;;
      *--format*sha256:running-tunnel*) printf '%s\\n' "\${WT_APP_LABELS}"; exit 0 ;;
      *--format*sha256:running-agent*) printf '%s\\n' "\${WT_AGENT_LABELS}"; exit 0 ;;
    esac
    if [ "$2" = inspect ] && [ "\${WT_IMAGE_STORE}" = containerd ]; then
      case "$3" in sha256:old-*) exit 1 ;; esac
    fi
    if [ "$2" = inspect ] && [ -n "\${WT_IMAGE_MISSING}" ]; then
      case "$args" in *"\${WT_IMAGE_MISSING}"*) exit 1 ;; esac
    fi
    [ "$2" = rm ] && [ "\${WT_RMI_FAIL}" = 1 ] && exit 1 ;;
  build)
    previous=""; for value in "$@"; do
      if [ "$previous" = --iidfile ]; then
        case "$value" in */tunnel.id) echo sha256:candidate-tunnel > "$value" ;; */agent.id) echo sha256:candidate-print-agent > "$value" ;; *) echo sha256:candidate-app > "$value" ;; esac
      fi
      previous="$value"
    done ;;
  pull)
    if [ -n "\${WT_IMAGE_PULL_FAIL}" ]; then
      case "$args" in *"\${WT_IMAGE_PULL_FAIL}"*) exit 1 ;; esac
    fi ;;
  volume)
    case "$2" in
      ls)
        [ "\${WT_VOLUME_LIST_FAIL}" = 1 ] && exit 1
        [ "\${WT_STATE_VOLUME_ABSENT}" = 1 ] && exit 0
        case "$args" in *"name=^\${WT_STATE_VOLUME:-waitron_state}\\$"*) echo "\${WT_STATE_VOLUME:-waitron_state}" ;; esac
        exit 0 ;;
      inspect) exit 0 ;;
      rm)
        if [ -n "\${WT_RM_FAIL}" ]; then
          case "$args" in *"waitron_\${WT_RM_FAIL}"*) exit 1 ;; esac
        fi
        exit 0 ;;
    esac ;;
esac
exit 0
`,
);
stub(
  "mv",
  `[ "\${WT_MV_FAIL}" = "1" ] && [ "\${@: -1}" = "\${WT_MV_FAIL_TARGET}" ] && exit 1\nexec "${REAL_MV}" "$@"`,
);
stub(
  "curl",
  `
out=""; url=""; while [ $# -gt 0 ]; do case "$1" in -o) out="$2"; shift 2;; -*) shift;; *) url="$1"; shift;; esac; done
case "$url" in *"\${WT_DRIVER_MISSING:-__never__}"*) exit 22 ;; esac
case "$url" in
  */releases/download/*/waitron-release.json)
    [ -n "\${WT_RELEASE_ASSET:-}" ] || exit 22
    cat "$WT_RELEASE_ASSET"; exit 0 ;;
  */scripts/box/upgrades/contracts.mjs)
    if [ -n "\${WT_RELEASE_TRUST_SOURCE:-}" ]; then cp "$WT_RELEASE_TRUST_SOURCE/contracts.mjs" "$out"; exit $?; fi
    printf 'source:%s\\n' "$url" > "$out"; exit 0 ;;
  */deploy/box/release-keys/*|*/scripts/box/verify-release.mjs|*/scripts/box/release-list.mjs)
    [ -n "\${WT_RELEASE_TRUST_SOURCE:-}" ] || exit 22
    cp "$WT_RELEASE_TRUST_SOURCE/\${url##*/}" "$out"; exit $? ;;
  https://api.github.com/repos/clintongormley/waitron/commits/*)
    [ "\${WT_REF_FAIL}" = 1 ] && exit 22
    printf '{"sha":"%s","commit":{"committer":{"date":"%s"}}}\\n' "\${WT_REF_SHA:-0123456789abcdef0123456789abcdef01234567}" "\${WT_REF_TIME-2026-10-15T11:00:00Z}"; exit 0 ;;
  */deploy/waitron.sh)
    [ "\${WT_SELF_FETCH_FAIL}" = "1" ] && exit 22
    cp "\${WT_SELF_SCRIPT}" "$out"; exit 0 ;;
  */scripts/box/upgrades/*)
    if [[ "$url" == */bootstrap.sh ]]; then cp "$WT_BOOTSTRAP" "$out"; else printf 'source:%s\\n' "$url" > "$out"; fi
    exit 0 ;;
  */scripts/box/*.mjs) printf 'source:%s\\n' "$url" > "$out"; exit 0 ;;
  */deploy/box/waitron-upgrade.service) cp "\${WT_UPGRADE_SERVICE:-${HERE}/../deploy/box/waitron-upgrade.service}" "$out"; exit 0 ;;
  */deploy/compose.yml)
    if [ "\${WT_COMPOSE_FETCH_FAIL}" = 1 ]; then printf 'partial' > "$out"; exit 22; fi ;;
esac
[ -n "$out" ] && printf 'stub\\n' > "$out"
exit 0
`,
);
const REAL_RM = spawnSync("bash", ["-c", "command -v rm"], { encoding: "utf8" }).stdout.trim();
stub("rm", `exec "${REAL_RM}" "$@"`);
const REAL_MKTEMP = spawnSync("bash", ["-c", "command -v mktemp"], {
  encoding: "utf8",
}).stdout.trim();
stub(
  "mktemp",
  `case "$*" in *"\${WT_MKTEMP_FAIL:-__never__}"*) exit 1 ;; esac\nexec "${REAL_MKTEMP}" "$@"`,
);
const REAL_CP = spawnSync("bash", ["-c", "command -v cp"], { encoding: "utf8" }).stdout.trim();
stub("cp", `case "$*" in *"\${WT_CP_FAIL:-__never__}"*) exit 1 ;; esac\nexec "${REAL_CP}" "$@"`);
// Not logged: the Bluetooth case whose drop-in is already there expects no logged call ending with
// the drop-in's path, which a logged `cmp` against it would be.
function quietStub(name, body) {
  const p = join(STUB_BIN, name);
  writeFileSync(p, `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(p, 0o755);
}
const REAL_CMP = spawnSync("bash", ["-c", "command -v cmp"], { encoding: "utf8" }).stdout.trim();
quietStub("cmp", `[ "\${WT_CMP_FAIL}" = "1" ] && exit 2\nexec "${REAL_CMP}" "$@"`);
stub("qrencode", "exit 0");
// `ip` prints WT_IP_ADDRS (the lines `ip -4 -o addr show` would) and exits WT_IP_STATUS, so no case
// reads the machine's real interfaces.
stub(
  "ip",
  `[ -n "\${WT_IP_ADDRS}" ] && printf '%s\\n' "\${WT_IP_ADDRS}"\nexit "\${WT_IP_STATUS:-0}"`,
);
// `apt-get` fails, exiting 100 as apt does, for the first WT_APT_FAIL calls in a case, counted in a
// file beside the case's log, and for every call whose last argument is WT_APT_INSTALL_FAIL, and
// prints WT_APT_STDOUT on standard output when a case sets it. It writes `null` to a file beside
// the case's log when its standard input is /dev/null, and `other` when it is anything else.
// `timeout` and `gtimeout` drop the limit and run the rest. `dpkg-query` answers `installed`, so no
// case reaches a real one on a Linux machine, and `not-installed` with status 1 for libatomic1 when
// WT_LIBATOMIC_MISSING=1 and for bluez when WT_BLUEZ_MISSING=1. An unknown firmware-realtek
// package exits 1 with no status on stdout.
stub(
  "apt-get",
  `n=$(cat "\${WT_LOG}.apt" 2>/dev/null || echo 0); n=$((n + 1)); echo "$n" > "\${WT_LOG}.apt"
if [ /dev/stdin -ef /dev/null ]; then echo null; else echo other; fi > "\${WT_LOG}.apt-stdin"
[ -n "\${WT_APT_STDOUT}" ] && printf '%s\\n' "\${WT_APT_STDOUT}"
[ "$n" -le "\${WT_APT_FAIL:-0}" ] && exit 100
[ -n "\${WT_APT_INSTALL_FAIL}" ] && [ "\${@: -1}" = "\${WT_APT_INSTALL_FAIL}" ] && exit 100
exit 0`,
);
stub(
  "dpkg-query",
  `case "\${@: -1}" in
  libatomic1) [ "\${WT_LIBATOMIC_MISSING}" = 1 ] && { echo not-installed; exit 1; } ;;
  bluez) [ "\${WT_BLUEZ_MISSING}" = 1 ] && { echo not-installed; exit 1; } ;;
  firmware-realtek) [ "\${WT_REALTEK_FIRMWARE_MISSING}" = 1 ] && exit 1 ;;
esac
echo installed`,
);
stub(
  "apt-cache",
  `[ "$*" = 'policy firmware-realtek' ] && [ "\${LC_ALL}" = C ] || exit 97
printf '%s\\n' "\${WT_FIRMWARE_POLICY}"`,
);
stub("timeout", `shift; exec "$@"`);
stub("gtimeout", `shift; exec "$@"`);
stub("aa-enabled", `[ "\${WT_AA_ENABLED}" = "1" ]`);
stub("apparmor_parser", `[ "\${WT_AA_PARSE_FAIL}" = "1" ] && exit 1; exit 0`);
stub(
  "install",
  `
dest="\${@: -1}"
case "$dest" in *"\${WT_INSTALL_FAIL:-__never__}") exit 1 ;; esac
case "$dest" in
  "\${WT_SANDBOX}"/*)
    if [ "$1" != "-d" ]; then [ -f "\${@: -2:1}" ] || exit 1; fi
    if [ "$1" = "-d" ]; then mkdir -p "$dest"; else cp "\${@: -2:1}" "$dest"; fi
    mode=""; prev=""; for a in "$@"; do [ "$prev" = "-m" ] && mode="$a"; prev="$a"; done
    [ -n "$mode" ] && chmod "$mode" "$dest" ;;
esac
exit 0
`,
);
stub(
  "systemctl",
  `
case "$*" in
  "show -p FragmentPath --value bluetooth.service") [ -n "\${WT_BT_UNIT}" ] && echo "\${WT_BT_UNIT}" ;;
  "show -p DropInPaths --value bluetooth.service")
    find "\${WAITRON_TEST_HOST_ROOT}/etc/systemd/system/bluetooth.service.d" -maxdepth 1 -name '*.conf' 2>/dev/null | LC_ALL=C sort | tr '\n' ' ' ;;
  "enable --now waitron-box.socket") [ "\${WT_BOX_ENABLE_FAIL}" = "1" ] && exit 1 ;;
  "start waitron-upgrade-recovery.service")
    if [ "\${WT_RECOVERY_FAIL}" = "1" ]; then
      echo "Job for waitron-upgrade-recovery.service failed because the control process exited with error code." >&2; exit 1
    fi
    if [ "\${WT_RECOVERY_UNIT}" = "1" ] && [ "\${WT_UPGRADE_BUSY:-0}" = "1" ]; then
      echo "Job for waitron-upgrade-recovery.service failed because the control process exited with error code." >&2; exit 1
    fi
    if [ "\${WT_RECOVERY_UNIT}" = "1" ] && [ -e "\${WT_LOG}.locked" ] && [ ! -e "\${WT_LOG}.recovered" ]; then
      echo "Job for waitron-upgrade-recovery.service failed because the control process exited with error code." >&2; exit 1
    fi
    : > "\${WT_LOG}.recovered" ;;
  "enable --now docker")
    if [ "\${WT_RECOVERY_UNIT}" = "1" ] && [ -e "\${WT_LOG}.locked" ] && [ ! -e "\${WT_LOG}.recovered" ]; then
      echo "A dependency job for docker.service failed. See 'journalctl -xe' for details." >&2; exit 1
    fi ;;
  "is-active --quiet systemd-timesyncd") [ "\${WT_TIMESYNCD_MISSING}" = "1" ] && exit 4 ;;
  "try-restart systemd-timesyncd")
    [ "\${WT_TIMESYNCD_MISSING}" = "1" ] && { echo "Failed to try-restart systemd-timesyncd.service: Unit systemd-timesyncd.service not found." >&2; exit 5; }
    [ "\${WT_TIMESYNCD_RESTART_FAIL}" = "1" ] && exit 1 ;;
  "restart bluetooth")
    n=$(cat "\${WT_LOG}.restarts" 2>/dev/null || echo 0); n=$((n + 1)); echo "$n" > "\${WT_LOG}.restarts"
    [ "\${WT_BT_RESTART_FAIL}" = "1" ] && exit 1
    [ "\${WT_BT_RESTART_FAIL}" = "first" ] && [ "$n" = "1" ] && exit 1 ;;
esac
exit 0
`,
);
stub(
  "timedatectl",
  `[ "\${WT_TIMEDATECTL_FAIL}" = "1" ] && { echo "Failed to set ntp: NTP not supported" >&2; exit 1; }
[ "$1" = "set-local-rtc" ] && [ "\${WT_LOCAL_RTC_FAIL}" = "1" ] && { echo "Failed to set local RTC: Access denied" >&2; exit 1; }
[ "$*" = "show -p LocalRTC --value" ] && echo "\${WT_LOCAL_RTC}"
exit 0`,
);
// `getent group <key>` prints the WT_GROUPS entry (space-separated `name:x:gid:` lines) whose name
// or number is the key, and exits 2, getent's "not found", when none is.
stub(
  "getent",
  `for entry in \${WT_GROUPS}; do
  IFS=: read -r name _ gid _ <<< "$entry"
  if [ "$name" = "$2" ] || [ "$gid" = "$2" ]; then echo "$entry"; exit 0; fi
done
exit 2`,
);
stub("groupadd", "exit 0");
// as_root calls `sudo -n <cmd>`; drop the -n and exec the rest so it lands on the stubbed systemctl.
stub("sudo", `[ "$1" = "-n" ] && shift; exec "$@"`);
stub(
  "flock",
  `[ "\${WT_UPGRADE_BUSY:-0}" != 1 ] || exit 1
if [ "\${WT_REAL_FLOCK:-0}" = 1 ] && [ "$1" = "-n" ]; then
  perl -MFcntl=:flock -e 'open(my $fh, ">&=", $ARGV[0]) or exit 1; flock($fh, LOCK_EX|LOCK_NB) or exit 1' "$2" || exit 1
fi
[ "$*" = "-n 9" ] && [ -n "\${WT_TRUST_AT_LOCK:-}" ] && ln -sfn "$WT_TRUST_AT_LOCK" "$WAITRON_HOST_DIR/release-trust"
[ "\${WT_RECOVERY_UNIT}" = "1" ] && [ "$*" = "-n 9" ] && : > "\${WT_LOG}.locked"
{ : >&"$2"; } 2>/dev/null || exit 1
[ "\${WT_OPENS_NOW:-0}" != 1 ] || rm -r "\${WAITRON_DIR}.upgrades"/*/copies`,
);

const HOST_NODE_STUB = join(STUB_BIN, "host-node");
writeFileSync(
  HOST_NODE_STUB,
  `#!/bin/bash
printf 'host:%s\\n' "$*" >> "$WT_LOG"
if [ "\${WT_HOST_ERROR:-0}" = 1 ]; then echo 'unreadable attempt' >&2; exit 1; fi
case "$1" in
  -e|*/verify-release.mjs) exec "$WT_REAL_NODE" "$@" ;;
esac
case "$2" in
  download-upgrade-offer)
    if [ "\${WT_OFFER_DOWN:-0}" = 1 ]; then printf cut; exit 1; fi
    printf 'signed fixture\n'; exit 0 ;;
  check-offered-upgrade)
    if [ "$WT_SLOW_OFFER" = 1 ]; then sleep 1; fi
    if [ "\${WT_OFFER_DOWN:-0}" = 1 ]; then test ! -s "$6" && echo '{"status":"none"}'; exit; fi
    test "$(cat "$6")" = 'signed fixture' || exit 90
    printf '{"status":"offered","version":"1.2.3"}\n'; exit 0 ;;
  read-upgrade-settings)
    [ "\${WT_LEGACY_SETTINGS_DRIVER:-0}" = 0 ] || exit 1
    printf '{"ok":true,"result":{"version":1,"revision":0,"automatic":true,"start":"03:00","end":"05:00"}}\n'; exit 0 ;;
  release-held)
    [ "$4" = 1.2.3 ] || exit 92
    echo "\${WT_RELEASE_HELD-false}"; exit 0 ;;
  apply-offered-upgrade)
    printf '{"status":"upgraded"}\n'; exit 0 ;;
  apply)
    if [ -n "\${WT_OUTCOME:-}" ]; then echo "$WT_OUTCOME"; exit 0; fi
    if [ "\${WT_CANCELLED:-0}" = 1 ]; then
      echo '{"phase":"committed","target":"old","failure":"A receipt, invoice or tax agency record was made or cancelled during the upgrade, so the backup outside this box may not include that change."}'
      exit 0
    fi
    if [ -n "\${WT_LEAVES:-}" ]; then
      if [ "$WT_LEAVES" = empty ]; then mkdir -p "\${WAITRON_DIR}.upgrades/attempt"; kill -HUP $$; fi
      mkdir -p "\${WAITRON_DIR}.upgrades/attempt/copies"
      printf '%s\n' "$WT_LEAVES" > "\${WAITRON_DIR}.upgrades/attempt/attempt.json"
      exit 1
    fi
    if [ "\${WT_RUN_CANDIDATE:-0}" = 1 ]; then
      shift 3
      if [ "$1" = --release ]; then shift 2; fi
      if [ "$1" = --from ]; then shift 2; fi
      "$@" > "\${WT_LOG}.candidate" || exit $?
    fi ;;
  restore|keep)
    if [ ! -d "\${WAITRON_DIR}.upgrades" ]; then printf 'null\\n'; exit 0; fi
    rm -rf "\${WAITRON_DIR}.upgrades" ;;
esac
if [ "\${WT_UPGRADE_HELD:-0}" != 0 ]; then
  mkdir -p "\${WAITRON_DIR}.upgrades/attempt"
  printf '{"phase":"awaiting-choice","copied":%s}\\n' "$WT_UPGRADE_HELD" | tee "\${WAITRON_DIR}.upgrades/attempt/attempt.json"
else
  printf '{"phase":"committed"}\\n'
fi
`,
  { mode: 0o700 },
);
const BOOTSTRAP_STUB = join(STUB_BIN, "bootstrap");
writeFileSync(
  BOOTSTRAP_STUB,
  `#!/bin/bash
printf 'bootstrap %s\\n' "$*" >> "$WT_LOG"
mkdir -p "$1/node/bin"
cp "$WT_HOST_NODE" "$1/node/bin/node"
`,
  { mode: 0o700 },
);

const GIT_LOCATION_OVERRIDES = [
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_INDEX_FILE",
  "GIT_COMMON_DIR",
  "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_NAMESPACE",
];

function isolatedGitEnv() {
  const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };
  for (const name of GIT_LOCATION_OVERRIDES) delete env[name];
  return env;
}

function sandbox({
  tradingEnv = "",
  dbStamp = "",
  aheadLogs = false,
  dockerPs = "healthy",
  dockerPsPending = 0,
  readError = false,
  rmFail = "",
  envWriteFail = false,
  pullFail = false,
  hang = "",
  apparmor = false,
  apparmorParseFail = false,
  bluetoothExecStart = null,
  bluetoothRestartFail = false,
  bluetoothDropIns = {},
  mktempFail = "",
  cpFail = "",
  cmpFail = false,
  runningScript = "repo",
  refScript = "repo",
  scriptInCheckout = false,
  viaSymlink = false,
  selfFetchFail = false,
  selfReplaceFail = false,
  imageMissing = "",
  imagePullFail = "",
  directorySuffix = "",
  timedatectlFail = false,
  localRtcFail = false,
  localRtc = "no",
  timesyncdRestartFail = false,
  timesyncdMissing = false,
  oldImages = false,
  imageStore = "classic",
  rmiFail = false,
  systemd = false,
  groups = "",
  boxEnableFail = false,
} = {}) {
  const root = mkdtempSync(join(tmpdir(), `waitron-sh-${directorySuffix}`));
  dirs.push(root);
  const boxDir = join(root, "box");
  const log = join(root, "calls.log");
  mkdirSync(boxDir, { recursive: true });
  // runningScript is the copy the case runs and refScript the one the ref serves. "repo" is this
  // repository's script; "marked" is that plus a line logging `waitron.sh-start` and each argument
  // in <>, so a case can count the runs and see where each argument begins and ends. "pre-reset"
  // stands in for a ref whose waitron.sh predates `--reset`: it logs its start as "marked" does, exits
  // 0 when its first argument is `install`, and otherwise refuses that argument as an unknown
  // command, which is what such a copy does with `--reset`. "passes-lock" is this repository's script
  // without refresh_self's close of the host lock, standing in for an installed copy from before it:
  // it runs the ref's copy with the locked descriptor still open (its own top-level close acts only
  // in a copy run again, so it does nothing as the running copy). "marked-keeps-lock" is "marked"
  // without the top-level close of a lock handed on, standing in for a ref whose copy predates it.
  const startLine = `printf 'waitron.sh-start %s\\n' "$(printf '<%s>' "$@")" >> "$WT_LOG"\n`;
  const variants = {
    marked: () =>
      readFileSync(SCRIPT, "utf8").replace(
        "set -euo pipefail\n",
        `set -euo pipefail\n${startLine}`,
      ),
    "pre-reset": () =>
      `#!/usr/bin/env bash\n${startLine}[ "$1" = install ] && exit 0\necho "waitron.sh: unknown command '$1'" >&2\nexit 2\n`,
    "passes-lock": () => without(readFileSync(SCRIPT, "utf8"), OUTGOING_LOCK_CLOSE),
    "marked-keeps-lock": () => without(variants.marked(), INHERITED_LOCK_CLOSE),
  };
  const pick = (which) => {
    if (!(which in variants)) return SCRIPT;
    const file = join(root, `${which}-waitron.sh`);
    if (!existsSync(file)) writeFileSync(file, variants[which]());
    return file;
  };
  // scriptInCheckout: "repository" makes the checkout with `git init`; "worktree" writes the `.git`
  // FILE a linked worktree has, pointing nowhere, with no git involved.
  const scriptDir = scriptInCheckout ? join(root, "checkout", "deploy") : root;
  mkdirSync(scriptDir, { recursive: true });
  if (scriptInCheckout === "repository") {
    const init = spawnSync("git", ["init", "-q", join(root, "checkout")], {
      encoding: "utf8",
      env: isolatedGitEnv(),
    });
    if (init.status !== 0) throw new Error(`git init failed: ${init.stderr}`);
  } else if (scriptInCheckout === "worktree") {
    writeFileSync(join(root, "checkout", ".git"), `gitdir: ${join(root, "elsewhere")}\n`);
  }
  const script = join(scriptDir, "waitron.sh");
  copyFileSync(pick(runningScript), script);
  let entry = script;
  if (viaSymlink) {
    mkdirSync(join(root, "bin"));
    entry = join(root, "bin", "waitron.sh");
    symlinkSync(script, entry);
  }
  let unit = "";
  if (bluetoothExecStart !== null) {
    unit = join(root, "bluetooth.service");
    writeFileSync(
      unit,
      `[Unit]\nDescription=Bluetooth service\n\n[Service]\nType=dbus\nBusName=org.bluez\nExecStart=${bluetoothExecStart}\n`,
    );
  }
  // The box's clock service is installed only on a host that booted with systemd, which a case asks
  // for with `systemd: true`; every other case is a host without it, so that step adds no calls.
  const systemdDir = join(root, "run/systemd/system");
  if (systemd) mkdirSync(systemdDir, { recursive: true });
  mkdirSync(join(root, "etc/systemd/system"), { recursive: true });
  const dropIn = join(root, "etc/systemd/system/bluetooth.service.d/waitron-noautopair.conf");
  // Other drop-ins of bluetooth.service, by file name: written beside ours before the case runs.
  for (const [name, body] of Object.entries(bluetoothDropIns)) {
    mkdirSync(dirname(dropIn), { recursive: true });
    writeFileSync(join(dirname(dropIn), name), body);
  }
  return {
    boxDir,
    log,
    root,
    dropIn,
    script,
    scriptDir,
    entry,
    env: {
      WT_SELF_SCRIPT: pick(refScript),
      WT_SELF_FETCH_FAIL: selfFetchFail ? "1" : "0",
      WT_CMP_FAIL: cmpFail ? "1" : "0",
      WT_CP_FAIL: cpFail,
      WT_SANDBOX: root,
      WT_BT_UNIT: unit,
      WT_BT_RESTART_FAIL: bluetoothRestartFail === true ? "1" : bluetoothRestartFail || "0",
      WT_MKTEMP_FAIL: mktempFail,
      WAITRON_TEST_HOST_ROOT: root,
      WT_LOG: log,
      WT_TRADING_ENV: tradingEnv,
      WT_DB_STAMP: dbStamp,
      WT_AHEAD_LOGS: aheadLogs ? "1" : "0",
      WT_DOCKER_PS: dockerPs,
      WT_DOCKER_PS_PENDING: String(dockerPsPending),
      WT_READ_ERROR: readError ? "1" : "0",
      WT_RM_FAIL: rmFail,
      WT_MV_FAIL: envWriteFail || selfReplaceFail ? "1" : "0",
      WT_MV_FAIL_TARGET: selfReplaceFail ? script : join(boxDir, ".env"),
      WT_PULL_FAIL: pullFail ? "1" : "0",
      WT_HANG: hang,
      WT_AA_ENABLED: apparmor ? "1" : "0",
      WT_AA_PARSE_FAIL: apparmorParseFail ? "1" : "0",
      WT_IMAGE_MISSING: imageMissing,
      WT_IMAGE_PULL_FAIL: imagePullFail,
      WT_TIMEDATECTL_FAIL: timedatectlFail ? "1" : "0",
      WT_LOCAL_RTC_FAIL: localRtcFail ? "1" : "0",
      WT_LOCAL_RTC: localRtc,
      WT_TIMESYNCD_RESTART_FAIL: timesyncdRestartFail ? "1" : "0",
      WT_TIMESYNCD_MISSING: timesyncdMissing ? "1" : "0",
      WT_OLD_IMAGES: oldImages ? "1" : "0",
      WT_IMAGE_STORE: imageStore,
      WT_RMI_FAIL: rmiFail ? "1" : "0",
      WT_GROUPS: groups,
      WT_BOX_ENABLE_FAIL: boxEnableFail ? "1" : "0",
    },
  };
}

// Two budgets, protecting against different failures. Vitest's per-test timeout bounds how long the
// whole TEST may take, and a test it fails for its duration alone is a healthy run reported as
// broken. The bound is set above one `run()`'s spawn timeout; a test that waits twice can outlast
// such a bound. Guard: `scripts/spawn-timeout-budget.test.ts`.
//
// spawnSync's timeout is the OTHER side, and it kills a child that is still working. It therefore
// has to clear the child's own worst case: `wait_healthy` in `deploy/waitron.sh` retries for about
// three minutes by default, which no per-test bound can rescue. `WAITRON_TEST_HEALTH_DELAY` below
// shrinks that budget for every case while leaving the retrying in place. Receipt in
// `docs/developers/testing-guide.md`.
const RUN_TIMEOUT_MS = 20_000;
vi.setConfig({ testTimeout: RUN_TIMEOUT_MS + 10_000 });

function run(sb, args, extraEnv = {}, { timeoutMs = RUN_TIMEOUT_MS } = {}) {
  const result = spawnSync("bash", [sb.entry, ...args], {
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${STUB_BIN}${delimiter}${process.env.PATH}`,
      COMPOSE_PROJECT_NAME: "",
      WAITRON_DIR: sb.boxDir,
      WAITRON_HOST_DIR: join(sb.root, "host"),
      WT_HOST_NODE: HOST_NODE_STUB,
      WT_REAL_NODE: process.execPath,
      WT_BOOTSTRAP: BOOTSTRAP_STUB,
      // The child's whole health-retry budget, shrunk from ~175s to ~2s.
      WAITRON_TEST_HEALTH_DELAY: "0.05",
      ...sb.env,
      ...extraEnv,
    },
    timeout: timeoutMs,
  });
  // A child killed by that timeout comes back with `status: null`, and every case below asserts on
  // `status` — so the whole report would read `expected null to be +0`, naming neither the run nor
  // the command that hung.
  if (result.error) {
    const recorded = existsSync(sb.log)
      ? readFileSync(sb.log, "utf8").trimEnd().split("\n").slice(-5)
      : [];
    // `error` covers more than the timeout kill — a missing interpreter arrives here as ENOENT with
    // no signal at all.
    const timedOut = result.error.code === "ETIMEDOUT";
    throw new Error(
      (timedOut
        ? `waitron.sh ${args.join(" ")} did not finish within ${timeoutMs}ms ` +
          `(ETIMEDOUT, killed with ${result.signal}). `
        : `waitron.sh ${args.join(" ")} could not be run (${result.error.code}). `) +
        `Last stub calls:\n  ${recorded.join("\n  ") || "(none recorded)"}`,
    );
  }
  return result;
}

// Every recorded call, in order. A `docker compose` call is shortened to `compose` and the rest, less
// the box's own `-f <compose file>`, which is removed by its exact path because the path carries the
// sandbox's temporary folder.
function loggedCalls(sb) {
  const boxFile = `-f ${join(sb.boxDir, "compose.yml")} `;
  return readFileSync(sb.log, "utf8")
    .trimEnd()
    .split("\n")
    .map((line) =>
      line.startsWith("docker compose ")
        ? `compose ${line.slice("docker compose ".length).replace(boxFile, "")}`
        : line,
    );
}

// The `compose` calls loggedCalls reads, without that word. A match anchored at the start reads the
// subcommand only while nothing else precedes it, so a check that a subcommand never ran looks for its
// word anywhere in the call.
function composeCalls(sb) {
  return loggedCalls(sb)
    .filter((call) => call.startsWith("compose "))
    .map((call) => call.slice("compose ".length));
}

describe("waitron.sh pending manual upgrade", () => {
  it.each([["install"], ["--reset", "--yes", "install"], ["reset", "--yes"]])(
    "refuses %j before refreshing the script or touching Docker",
    (...args) => {
      const sb = sandbox();
      writeFileSync(sb.log, "");
      mkdirSync(`${sb.boxDir}.upgrades/interrupted`, { recursive: true });
      writeFileSync(`${sb.boxDir}.upgrades/interrupted/partial`, "intact evidence");
      const result = run(sb, args);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("upgrade pending");
      expect(readFileSync(sb.log, "utf8")).toBe("");
      expect(readFileSync(`${sb.boxDir}.upgrades/interrupted/partial`, "utf8")).toBe(
        "intact evidence",
      );
    },
  );

  it.each([
    [["install", "my-branch"]],
    [["--reset", "--yes", "install", "my-branch"]],
    [["reset", "--yes"]],
  ])("goes on with %j past an empty attempt folder", (args) => {
    const sb = sandbox({ systemd: true });
    installedBox(sb);
    mkdirSync(`${sb.boxDir}.upgrades/interrupted`, { recursive: true });
    const result = run(sb, args, { WAITRON_SH_REFRESHED: "1" });
    expect(result.stderr).not.toContain("restore or keep");
    expect(result.status, result.stderr).toBe(0);
  });

  it.each([
    [["interrupted"], ["partial"]],
    [["interrupted"], [".partial"]],
    [["one", "two"], []],
    [["interrupted", ".stray"], []],
  ])("still refuses install when the attempts are %j holding %j", (attempts, files) => {
    const sb = sandbox();
    installedBox(sb);
    for (const attempt of attempts)
      mkdirSync(`${sb.boxDir}.upgrades/${attempt}`, { recursive: true });
    for (const file of files) writeFileSync(`${sb.boxDir}.upgrades/${attempts[0]}/${file}`, "");
    const result = run(sb, ["install", "my-branch"], { WAITRON_SH_REFRESHED: "1" });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("upgrade pending");
  });

  it
    .skipIf(process.getuid?.() === 0)
    .each([
      [["install", "my-branch"]],
      [["--reset", "--yes", "install", "my-branch"]],
      [["reset", "--yes"]],
    ])("refuses %j when it cannot read the one attempt folder", (args) => {
    const sb = sandbox();
    installedBox(sb);
    const attempt = `${sb.boxDir}.upgrades/interrupted`;
    mkdirSync(attempt, { recursive: true });
    writeFileSync(join(attempt, "attempt.json"), "{}");
    writeFileSync(sb.log, "");
    chmodSync(attempt, 0o000);
    let result;
    try {
      result = run(sb, args, { WAITRON_SH_REFRESHED: "1" });
    } finally {
      chmodSync(attempt, 0o700);
    }
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("upgrade pending");
    expect(composeCalls(sb).some((line) => line.startsWith("down"))).toBe(false);
  });

  it.each([[false], [true]])(
    "says no upgrade is waiting without the retained runtime (empty attempt folder: %s)",
    (empty) => {
      const sb = sandbox();
      writeFileSync(join(sb.boxDir, "compose.yml"), "services: {}\n");
      if (empty) mkdirSync(`${sb.boxDir}.upgrades/interrupted`, { recursive: true });
      const result = run(sb, ["status"]);
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout.split("\n")[0]).toBe("upgrade: none waiting");
    },
  );

  it("says in words that no upgrade is waiting, instead of printing null", () => {
    const sb = sandbox();
    writeFileSync(join(sb.boxDir, "compose.yml"), "services: {}\n");
    const host = join(sb.root, "host");
    mkdirSync(join(host, "node/bin"), { recursive: true });
    writeFileSync(join(host, "node/bin/node"), "#!/bin/bash\nprintf 'null\\n'\n", {
      mode: 0o700,
    });
    const result = run(sb, ["status"], { WAITRON_HOST_DIR: host });
    expect(result.status).toBe(0);
    expect(result.stdout.split("\n")[0]).toBe("upgrade: none waiting");
    expect(result.stdout).not.toMatch(/^null$/m);
  });

  it.each(["status", "restore", "keep"])(
    "dispatches %s through the retained runtime without downloads",
    (verb) => {
      const sb = sandbox();
      writeFileSync(join(sb.boxDir, "compose.yml"), "services: {}\n");
      const host = join(sb.root, "host");
      mkdirSync(join(host, "node/bin"), { recursive: true });
      writeFileSync(
        join(host, "node/bin/node"),
        '#!/bin/bash\nprintf "host:%s\\n" "$*" >> "$WT_LOG"\nprintf \'{"phase":"awaiting-choice"}\\n\'\n',
        { mode: 0o700 },
      );
      const result = run(sb, [verb], { WAITRON_HOST_DIR: host });
      expect(result.status).toBe(0);
      expect(result.stdout).toContain('"phase":"awaiting-choice"');
      const calls = readFileSync(sb.log, "utf8");
      expect(calls).toContain(`host:${host}/box/upgrades/cli.mjs ${verb} ${sb.boxDir}\n`);
      expect(calls).not.toContain("curl ");
      expect(calls).not.toContain("wget ");
      expect(calls).not.toContain("bootstrap");
      if (verb !== "status") expect(calls).not.toContain("docker ");
    },
  );
  it("refuses a recovery choice when another host operation holds the lock", () => {
    const sb = sandbox();
    const result = run(sb, ["restore"], { WT_UPGRADE_BUSY: "1" });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("another host operation");
    expect(readFileSync(sb.log, "utf8")).not.toContain("host:");
  });
});

describe("waitron.sh and a system update", () => {
  const REFUSAL =
    "waitron.sh: this box is checking a system update; nothing was refreshed or reset";
  const record = (sb) => `${sb.boxDir}.system-update.json`;
  /** An installed box whose recorded system update is `state`. */
  function updatingBox(state) {
    const sb = sandbox({ systemd: true });
    installedBox(sb);
    writeFileSync(record(sb), JSON.stringify({ state, step: null }));
    const node = join(sb.root, "host/node/bin");
    mkdirSync(node, { recursive: true });
    copyFileSync(HOST_NODE_STUB, join(node, "node"));
    return sb;
  }
  const upgrade = (sb, env) =>
    run(sb, ["install", "my-branch"], { WAITRON_SH_REFRESHED: "1", ...env });

  it.each([
    [["install", "my-branch"]],
    [["--reset", "--yes", "install", "my-branch"]],
    [["reset", "--yes"]],
  ])("an upgrade during a trial is refused before it touches anything: %j", (args) => {
    const sb = updatingBox("trial");
    writeFileSync(sb.log, "");
    const saved = readFileSync(record(sb), "utf8");
    const result = run(sb, args);
    expect(result.status).toBe(1);
    expect(result.stderr).toBe(`${REFUSAL}\n`);
    expect(readFileSync(sb.log, "utf8")).toBe("");
    expect(readFileSync(record(sb), "utf8")).toBe(saved);
  });

  it("puts off the nightly offer during a trial without a failure", () => {
    const sb = updatingBox("trial");
    const result = run(sb, ["check-upgrade-offer"], { WT_INSTALLED_RELEASE_REF: "v1.2.2" });
    expect(result.status).toBe(75);
    expect(result.stdout).toBe('{"status":"deferred","reason":"system-update-trial"}\n');
  });

  it("still lets the box start Waitron during a trial", () => {
    const sb = updatingBox("trial");
    const result = run({ ...sb, entry: join(HERE, "../deploy/box/upgrade-restart.sh") }, ["run"]);
    expect(result.status, result.stderr).toBe(0);
    expect(loggedCalls(sb)).toContainEqual("compose up -d --pull never");
  });

  it("an upgrade deletes a prepared system update before it renews the host scripts, and a refused one keeps it", () => {
    const sb = updatingBox("ready");
    expect(upgrade(sb, { WT_UPGRADE_BUSY: "1" }).status).toBe(1);
    expect(existsSync(record(sb))).toBe(true);
    expect(upgrade(sb, { WT_INSTALL_FAIL: "/host/box/upgrades/candidate.mjs" }).status).toBe(1);
    expect(loggedCalls(sb).filter((call) => call.startsWith("install "))).toHaveLength(1);
    expect(existsSync(record(sb))).toBe(false);
  });

  it("an upgrade replaces the system-update files as one set, by the new version's own list", () => {
    const sb = updatingBox("ready");
    writeFileSync(join(sb.root, "etc/waitron-system"), "2026-12-20\n");
    const box = join(sb.root, "host/box");
    mkdirSync(join(box, ".system-update.recipe/set"), { recursive: true });
    symlinkSync(".system-update.recipe/set", join(box, "system-update"));
    // The disk check that starts the box is not renewed.
    writeFileSync(join(box, "disk-start.mjs"), "old\n");
    const files = ["disk-start.mjs", "system/added.mjs"];
    const newer = join(sb.root, "newer-waitron.sh");
    const list = /^BOX_SYSTEM_UPDATE_FILES=.*$/m;
    const script = readFileSync(SCRIPT, "utf8");
    writeFileSync(newer, script.replace(list, `BOX_SYSTEM_UPDATE_FILES="${files.join(" ")}"`));
    const env = { WT_SELF_SCRIPT: newer };

    expect(upgrade(sb, { ...env, WT_DRIVER_MISSING: "/system/added.mjs" }).status).toBe(1);
    expect(readlinkSync(join(box, "system-update"))).toBe(".system-update.recipe/set");

    const result = upgrade(sb, env);
    expect(result.status, result.stderr).toBe(0);
    for (const file of files)
      expect(readFileSync(join(box, "system-update", file), "utf8")).toMatch(
        new RegExp(`^source:.*/scripts/box/${file}\n$`),
      );
    expect(readFileSync(join(box, "disk-start.mjs"), "utf8")).toBe("old\n");
    expect(existsSync(join(box, ".system-update.recipe"))).toBe(false);
  });

  it.each([
    ["a checked upgrade on a two-system box installs no Debian package on the running system", 1],
    ["a hand-installed box still gets the ones it needs, without qrencode", 0],
  ])("%s", (_name, twoSystems) => {
    const sb = updatingBox("ready");
    writeFileSync(join(sb.root, "etc/os-release"), "ID=debian\n");
    if (twoSystems) writeFileSync(join(sb.root, "etc/waitron-system"), "2026-12-20\n");
    const noQrencode = join(sb.root, "no-qrencode.sh");
    writeFileSync(noQrencode, 'command() { [ "$*" != "-v qrencode" ] && builtin command "$@"; }\n');
    const result = upgrade(sb, {
      BASH_ENV: noQrencode,
      WT_LIBATOMIC_MISSING: "1",
      WT_BLUEZ_MISSING: "1",
      WT_REALTEK_FIRMWARE_MISSING: "1",
      WT_FIRMWARE_POLICY: "firmware-realtek:\n  Candidate: 20250410-2",
    });
    expect(result.status, result.stderr).toBe(0);
    const apt = loggedCalls(sb).filter((call) => call.startsWith("apt-get "));
    const packages = apt.filter((call) => / install /.test(call)).map((c) => c.split(" ").at(-1));
    if (twoSystems) expect(apt).toEqual([]);
    else expect(packages).toEqual(["libatomic1", "bluez", "firmware-realtek"]);
  });

  it("a two-system box whose Docker does not answer is refused before anything is installed", () => {
    const sb = updatingBox("ready");
    writeFileSync(join(sb.root, "etc/waitron-system"), "2026-12-20\n");
    const result = upgrade(sb, { WT_COMPOSE_BROKEN: "1" });
    expect(result.status).toBe(2);
    expect(result.stderr).toBe("waitron.sh: Docker or its Compose part does not answer\n");
    expect(loggedCalls(sb).filter((call) => /^(apt-get|curl) /.test(call))).toEqual([]);
  });
});

describe("waitron.sh candidate preparation", () => {
  it("builds one resolved source in a private folder without replacing the installed files", () => {
    const sb = sandbox();
    installedBox(sb);
    const original = readFileSync(join(sb.boxDir, "compose.yml"), "utf8");
    writeFileSync(join(sb.boxDir, ".env"), "WAITRON_IMAGE=old:app\nKEEP=value\n");
    const host = join(sb.root, "host");
    mkdirSync(host);
    const result = run(
      sb,
      [
        "__candidate",
        "my-branch",
        "0123456789abcdef0123456789abcdef01234567:1792062000",
        sb.boxDir,
      ],
      { WAITRON_HOST_DIR: host },
    );
    expect(result.status).toBe(0);
    const prepared = JSON.parse(result.stdout);
    expect(prepared.images).toEqual({
      app: "sha256:candidate-app",
      "print-agent": "sha256:candidate-agent",
      tunnel: "sha256:candidate-tunnel",
    });
    expect(prepared.compose).toBe("stub\n");
    expect(readFileSync(join(sb.boxDir, "compose.yml"), "utf8")).toBe(original);
    expect(readFileSync(join(sb.boxDir, ".env"), "utf8")).toBe(
      "WAITRON_IMAGE=old:app\nKEEP=value\n",
    );
    const builds = loggedCalls(sb).filter((line) => line.startsWith("docker build "));
    expect(builds).toHaveLength(3);
    expect(builds.every((line) => line.includes("--iidfile "))).toBe(true);
    expect(builds.some((line) => line.includes("-t waitron:my-branch"))).toBe(false);
    expect(readFileSync(sb.log, "utf8")).not.toMatch(/docker compose .*\b(up|stop|down)\b/);
    expect(readdirSync(host)).toEqual([]);
  });
});

describe("waitron.sh published candidate", () => {
  it.each([undefined, "a".repeat(40)])("checks the published tunnel revision %s", (revision) => {
    const sb = sandbox();
    installedBox(sb);
    const host = join(sb.root, "host");
    mkdirSync(host);
    const result = run(
      sb,
      ["__candidate", "main", "0123456789abcdef0123456789abcdef01234567:1792062000", sb.boxDir],
      { WAITRON_HOST_DIR: host, ...(revision && { WT_TUNNEL_REVISION: revision }) },
    );
    expect(result.status, result.stderr).toBe(revision ? 1 : 0);
    if (revision)
      expect(result.stderr).toContain("candidate app and tunnel name different source revisions");
    const pulls = loggedCalls(sb).filter((line) => line.startsWith("docker pull "));
    expect(pulls).toHaveLength(3);
    expect(pulls.some((line) => line.includes("/waitron-tunnel@sha256:"))).toBe(true);
    expect(pulls.every((line) => line.includes("@sha256:"))).toBe(true);
    expect(pulls.some((line) => line.endsWith(":main"))).toBe(false);
  });
});

it.each([
  ["main", "missing"],
  ["my-branch", "optional"],
])("selects only app and agent for %s with a %s companion", (ref, legacy) => {
  const sb = sandbox();
  installedBox(sb);
  const host = join(sb.root, "host");
  mkdirSync(host);
  const result = run(
    sb,
    ["__candidate", ref, "0123456789abcdef0123456789abcdef01234567:1792062000", sb.boxDir],
    { WT_LEGACY_TUNNEL: legacy, WAITRON_HOST_DIR: host },
  );
  expect(result.status, result.stderr).toBe(0);
  expect(JSON.parse(result.stdout).images).toEqual({
    app: "sha256:candidate-app",
    "print-agent": "sha256:candidate-agent",
  });
  expect(
    loggedCalls(sb).filter(
      (line) => line.startsWith("docker build ") || line.startsWith("docker pull "),
    ),
  ).toHaveLength(2);
});

describe("waitron.sh recovery owner", () => {
  it.each(["restore", "keep"])(
    "leaves a trading box alone when %s has no pending attempt",
    (verb) => {
      const sb = sandbox({ systemd: true });
      const host = join(sb.root, "host");
      mkdirSync(join(host, "node/bin"), { recursive: true });
      copyFileSync(HOST_NODE_STUB, join(host, "node/bin/node"));
      writeFileSync(join(sb.root, "etc/systemd/system/waitron-app.service"), "installed owner");
      const result = run(sb, [verb]);
      expect(result.status).toBe(0);
      expect(loggedCalls(sb).some((line) => line.includes("restart waitron-app.service"))).toBe(
        false,
      );
    },
  );
  it("still shows image versions when the attempt cannot be read", () => {
    const sb = sandbox({ systemd: true });
    installedBox(sb);
    const host = join(sb.root, "host");
    mkdirSync(join(host, "node/bin"), { recursive: true });
    copyFileSync(HOST_NODE_STUB, join(host, "node/bin/node"));
    mkdirSync(`${sb.boxDir}.upgrades/unreadable`, { recursive: true });
    const result = run(sb, ["status"], { WT_HOST_ERROR: "1" });
    expect(result.status).toBe(1);
    expect(loggedCalls(sb).some((line) => line.startsWith("docker inspect"))).toBe(true);
    expect(result.stderr).toContain("unreadable attempt");
  });

  it.each([
    [{ target: "old", restored: true, failure: "checks failed" }, "The old version was put back."],
    [{ target: "old", restored: true, copied: false }, "Waitron was not upgraded."],
    [{ target: "candidate", notOpened: "sales", failedParts: ["print-agent"] }, "print agent"],
    [{ target: "candidate", notOpened: "sales", failedParts: ["app"] }, "server"],
    [{ target: "candidate", notOpened: "sales" }, "The new version stayed installed"],
  ])("reports a failed manual install %j", (outcome, sentence) => {
    const sb = sandbox({ systemd: true });
    installedBox(sb);
    const result = run(sb, ["install", "my-branch"], {
      WAITRON_SH_REFRESHED: "1",
      WT_OUTCOME: JSON.stringify(outcome),
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(sentence);
    expect(result.stdout).not.toContain("Waitron is ready");
  });

  it.each([
    [{}, 0, "The new version is installed. This box waits for the spare box before it sells."],
    [
      { notOpened: "sales", failedParts: ["print-agent"] },
      1,
      "The print agent failed the health check. This box waits for the spare box before it sells.",
    ],
  ])("says that a manual install waits for the spare box %j", (more, status, sentence) => {
    const sb = sandbox({ systemd: true });
    installedBox(sb);
    const result = run(sb, ["install", "my-branch"], {
      WAITRON_SH_REFRESHED: "1",
      WT_OUTCOME: JSON.stringify({ target: "candidate", waitsForSpare: true, ...more }),
    });
    expect(result.status, result.stderr).toBe(status);
    expect(result.stdout + result.stderr).toContain(sentence);
    expect(result.stdout).not.toContain("Waitron is ready");
    expect(result.stdout.includes("/setup/trust")).toBe(status === 0);
  });

  it.each(["empty", "candidate", "committed"])("recovers after interruption in %s", (phase) => {
    const sb = sandbox({ systemd: true });
    installedBox(sb);
    const result = run(sb, ["install", "my-branch"], {
      WAITRON_SH_REFRESHED: "1",
      WT_LEAVES: phase === "empty" ? phase : JSON.stringify({ mode: "manual", phase }),
    });
    expect(result.status).toBe(phase === "empty" ? 129 : 1);
    expect(loggedCalls(sb)).toContain("systemctl --no-block restart waitron-app.service");
  });

  it("says when a manual opening is unfinished", () => {
    const sentence = "The manual upgrade has not finished opening Waitron.";
    const saved = { mode: "manual", phase: "committed", copied: true, target: "candidate" };
    const sb = sandbox({ systemd: true });
    installedBox(sb);
    const install = (marker) =>
      run(sb, ["install", "my-branch"], {
        WAITRON_SH_REFRESHED: "1",
        WT_LEAVES: JSON.stringify(marker),
      });
    expect(install(saved).stderr.split("\n")).toContain(sentence);
    expect(run(sb, ["status"]).stdout.split("\n")).toContain(sentence);
    expect(run(sb, ["status"], { WT_UPGRADE_BUSY: "1" }).stdout).not.toContain(sentence);
    const next = install(saved);
    expect(next.status).toBe(1);
    expect(next.stderr).toContain(sentence);
    expect(next.stderr).not.toContain("restore or keep");
    const attempts = `${sb.boxDir}.upgrades`;
    expect(run(sb, ["status"], { WT_OPENS_NOW: "1" }).stdout).not.toContain(sentence);
    for (const other of [{ target: "old" }, { phase: "awaiting-choice" }, { mode: "automatic" }]) {
      rmSync(attempts, { recursive: true });
      expect(install({ ...saved, ...other }).stderr).not.toContain(sentence);
      expect(run(sb, ["status"], { WT_OPENS_NOW: "1" }).stdout).not.toContain(sentence);
    }
    expect(existsSync(`${attempts}/attempt/copies`)).toBe(true);
  });

  it.each(["restore", "keep"])("restarts the installed owner after a successful %s", (verb) => {
    const sb = sandbox({ systemd: true });
    const host = join(sb.root, "host");
    mkdirSync(join(host, "node/bin"), { recursive: true });
    copyFileSync(HOST_NODE_STUB, join(host, "node/bin/node"));
    mkdirSync(`${sb.boxDir}.upgrades/attempt`, { recursive: true });
    writeFileSync(join(sb.root, "etc/systemd/system/waitron-app.service"), "installed owner");
    const result = run(sb, [verb]);
    expect(result.status).toBe(0);
    expect(result.stderr.includes("Health was not checked")).toBe(verb === "keep");
    expect(loggedCalls(sb)).toContain("systemctl --no-block restart waitron-app.service");
  });
});

describe("waitron.sh manual upgrade invocation", () => {
  it("prepares through the retained script from the same fixed driver revision", () => {
    const sb = sandbox({ systemd: true });
    installedBox(sb);
    const result = run(sb, ["install", "my-branch"]);
    expect(result.status).toBe(0);
    const script = join(sb.root, "host/waitron.sh");
    expect(existsSync(script)).toBe(true);
    expect(readFileSync(sb.log, "utf8")).toContain(
      `cli.mjs apply ${sb.boxDir} bash ${script} __candidate my-branch`,
    );
  });

  it.each(["", "false", "true"])(
    "uses the checked host transaction for an installed box (held %s)",
    (held) => {
      const sb = sandbox({ systemd: true });
      installedBox(sb);
      const result = run(sb, ["install", "my-branch"], {
        WT_UPGRADE_HELD: held || "0",
        WAITRON_SH_REFRESHED: "1",
      });
      expect(result.status).toBe(held ? 1 : 0);
      const calls = readFileSync(sb.log, "utf8");
      expect(calls).toContain(
        `cli.mjs apply ${sb.boxDir} bash ${join(sb.root, "host/waitron.sh")} __candidate my-branch 0123456789abcdef0123456789abcdef01234567:`,
      );
      expect(calls.indexOf("bootstrap ")).toBeLessThan(calls.indexOf("flock -n 9"));
      expect(composeCalls(sb).some((call) => /^up\b/.test(call))).toBe(false);
      if (held) {
        expect(result.stderr).toContain("upgrade pending");
        expect(result.stderr).toContain("waitron.sh restore");
        expect(result.stderr.includes("waitron.sh keep")).toBe(held === "true");
        expect(calls).not.toContain("restart waitron-app.service");
        expect(result.stdout).not.toContain("Waitron is ready");
      }
    },
  );

  it("reports cancellation when a late sale reopens the old version", () => {
    const sb = sandbox({ systemd: true });
    installedBox(sb);
    const result = run(sb, ["install", "my-branch"], {
      WAITRON_SH_REFRESHED: "1",
      WT_CANCELLED: "1",
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      "A receipt, invoice or tax agency record was made or cancelled",
    );
    expect(result.stdout).not.toContain(
      "A receipt, invoice or tax agency record was made or cancelled",
    );
    expect(result.stderr).toContain("Waitron was not upgraded. The old version is running.");
    expect(result.stdout).not.toContain("Waitron is ready");
  });

  it("fetches and installs the upgrade units and switches the timer on", () => {
    const sb = sandbox({ systemd: true });
    installedBox(sb);
    const result = run(sb, ["install", "my-branch"], { WAITRON_SH_REFRESHED: "1" });
    expect(result.status, result.stderr).toBe(0);
    const calls = loggedCalls(sb);
    for (const name of [".service", "-interrupted.service", ".timer"]) {
      const unit = `waitron-upgrade${name}`;
      expect(
        calls.some((line) => line.includes(`/deploy/box/${unit}`)),
        unit,
      ).toBe(true);
      expect(existsSync(join(sb.root, "etc/systemd/system", unit))).toBe(true);
    }
    const enabled = calls.indexOf("systemctl enable --now waitron-upgrade.timer");
    expect(enabled).toBeGreaterThan(calls.indexOf("systemctl daemon-reload"));
  });

  it("installs libatomic1 before the host's Node is fetched when the box has none", () => {
    const sb = sandbox({ systemd: true });
    installedBox(sb);
    const result = run(sb, ["install", "my-branch"], {
      WT_LIBATOMIC_MISSING: "1",
      WAITRON_SH_REFRESHED: "1",
    });
    expect(result.status, result.stderr).toBe(0);
    const calls = loggedCalls(sb);
    const library = calls.findIndex((call) =>
      /^apt-get .* install -y --no-install-recommends libatomic1$/.test(call),
    );
    const bootstrap = calls.findIndex((call) => call.startsWith("bootstrap "));
    expect(library).toBeGreaterThanOrEqual(0);
    expect(bootstrap).toBeGreaterThan(library);
  });

  it("leaves apt alone on an upgrade when libatomic1 is already installed", () => {
    const sb = sandbox({ systemd: true });
    installedBox(sb);
    const result = run(sb, ["install", "my-branch"], { WAITRON_SH_REFRESHED: "1" });
    expect(result.status, result.stderr).toBe(0);
    const calls = loggedCalls(sb);
    expect(calls).toContainEqual(expect.stringMatching(/^bootstrap /));
    expect(calls.filter((call) => call.startsWith("apt-get "))).toEqual([]);
  });

  it("still upgrades an installed box when Docker cannot list its volumes", () => {
    const sb = sandbox({ systemd: true });
    installedBox(sb);
    const result = run(sb, ["install", "my-branch"], {
      WT_VOLUME_LIST_FAIL: "1",
      WAITRON_SH_REFRESHED: "1",
    });
    expect(result.status, result.stderr).toBe(0);
    expect(loggedCalls(sb)).toContainEqual(expect.stringMatching(/^bootstrap /));
    expect(composeCalls(sb).some((call) => /^up\b/.test(call))).toBe(false);
  });

  it("upgrades an installed box whose state volume carries an overridden project name", () => {
    const sb = sandbox({ systemd: true });
    installedBox(sb);
    const result = run(sb, ["install", "my-branch"], {
      COMPOSE_PROJECT_NAME: "waitron-dev",
      WT_STATE_VOLUME: "waitron-dev_state",
      WAITRON_SH_REFRESHED: "1",
    });
    expect(result.status, result.stderr).toBe(0);
    expect(loggedCalls(sb)).toContainEqual(expect.stringMatching(/^bootstrap /));
    expect(composeCalls(sb).some((call) => /^up\b/.test(call))).toBe(false);
  });

  it("falls back as one whole driver when the registry revision lacks a required module", () => {
    const sb = sandbox({ systemd: true });
    installedBox(sb);
    const preferred = "a".repeat(40);
    const result = run(sb, ["install"], {
      WT_REGISTRY_REVISION: preferred,
      WT_DRIVER_MISSING: `${preferred}/scripts/box/upgrades/candidate.mjs`,
      WAITRON_SH_REFRESHED: "1",
    });
    expect(result.status).toBe(0);
    for (const name of ["cli", "host", "candidate", "copy", "transaction"]) {
      expect(readFileSync(join(sb.root, "host", "box/upgrades", `${name}.mjs`), "utf8")).toContain(
        `/0123456789abcdef0123456789abcdef01234567/scripts/box/upgrades/${name}.mjs`,
      );
    }
    expect(existsSync(join(sb.root, "host/box/upgrades/restart.mjs"))).toBe(false);
    expect(result.stderr).toContain("resolved Git fallback");
  });
});

describe("waitron.sh image provenance", () => {
  const app = "0123456789abcdef0123456789abcdef01234567";
  const agent = "fedcba9876543210fedcba9876543210fedcba98";
  const labels = {
    WT_APP_LABELS: `${app}|2026-10-11T12:00:00Z|main`,
    WT_AGENT_LABELS: `${agent}|2026-10-11T11:30:00Z|feat/box`,
    TZ: "Europe/Rome",
  };

  it.each([
    ["install", ""],
    ["update", ""],
    ["status", ""],
    ["status", "up-build-pull-"],
  ])(
    "reports running image IDs and local build times after %s with path suffix %j",
    (verb, directorySuffix) => {
      const sb = sandbox({ directorySuffix, systemd: verb !== "status" });
      writeFileSync(join(sb.boxDir, "compose.yml"), "stub\n");
      const r = run(sb, [verb], labels);
      expect(r.status, r.stderr).toBe(0);
      expect(r.stdout).toContain(
        `app: running 0123456789ab (main), built 2026-10-11 14:00:00 CEST https://github.com/clintongormley/waitron/commit/${app}`,
      );
      expect(r.stdout).toContain(
        `print-agent: running fedcba987654 (feat/box), built 2026-10-11 13:30:00 CEST https://github.com/clintongormley/waitron/commit/${agent}`,
      );
      const calls = readFileSync(sb.log, "utf8");
      expect(calls).toContain("sha256:running-app");
      expect(calls).toContain("sha256:running-agent");
      if (verb === "status") {
        expect(calls).not.toMatch(/docker (build|pull)|curl /);
        expect(
          composeCalls(sb).filter((call) =>
            call.split(/\s+/).some((word) => ["up", "build", "pull"].includes(word)),
          ),
        ).toEqual([]);
      }
    },
  );

  it("reads status from the installed box directory", () => {
    const sb = sandbox();
    writeFileSync(join(sb.boxDir, "compose.yml"), "stub\n");
    const r = run(sb, ["status"], { ...labels, WT_REQUIRE_BOX_CWD: "1" });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("app: running 0123456789ab (main)");
  });

  it.each(["ps", "inspect", "labels"])(
    "keeps the setup links and the other image when %s lookup fails",
    (failure) => {
      const sb = sandbox();
      const r = run(sb, ["install"], { ...labels, WT_LOOKUP_FAIL: failure });
      expect(r.status, r.stderr).toBe(0);
      expect(r.stdout).toContain("app: version unavailable");
      expect(r.stdout).toContain("print-agent: running fedcba987654");
      expect(r.stdout).toContain("Waitron is ready.");
      expect(r.stdout).toContain("http://waitron.local/setup/trust");
      expect(readFileSync(sb.log, "utf8")).toContain("qrencode");
    },
  );

  it("identifies a development image without claiming it predates source labels", () => {
    const sb = sandbox();
    writeFileSync(join(sb.boxDir, "compose.yml"), "stub\n");
    const r = run(sb, ["status"], { ...labels, WT_APP_LABELS: "development||" });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("app: development — source unknown");
  });

  it("hands update to the refreshed script as install", () => {
    const sb = sandbox({ runningScript: "marked", refScript: "pre-reset" });
    const r = run(sb, ["update", "my-branch"]);
    expect(r.status, r.stderr).toBe(0);
    expect(readFileSync(sb.log, "utf8")).toContain("waitron.sh-start <install><my-branch>");
  });

  it("reports unlabelled running images as unknown", () => {
    const sb = sandbox();
    writeFileSync(join(sb.boxDir, "compose.yml"), "stub\n");
    const r = run(sb, ["status"]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("app: unknown — built before A490");
    expect(r.stdout).toContain("print-agent: unknown — built before A490");
    expect(r.stdout).not.toContain("/commit/");
  });

  it("reports a labelled image with an invalid build time without inventing a date", () => {
    const sb = sandbox();
    writeFileSync(join(sb.boxDir, "compose.yml"), "stub\n");
    const r = run(sb, ["status"], { ...labels, WT_APP_LABELS: `${app}|bad-date|main` });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain(
      `app: running 0123456789ab (main), built unknown https://github.com/clintongormley/waitron/commit/${app}`,
    );
  });

  it("does not describe absent containers as running", () => {
    const sb = sandbox();
    writeFileSync(join(sb.boxDir, "compose.yml"), "stub\n");
    const r = run(sb, ["status"], { ...labels, WT_NO_CONTAINERS: "1" });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("app: not running");
    expect(r.stdout).toContain("print-agent: not running");
    expect(r.stdout).toContain("tunnel: not running");
    expect(r.stdout).not.toContain("built");
  });

  it.each(["my-branch", "0123456", "release/v1", "feature#one"])(
    "pins all builds of %s to the resolved commit and stamps the requested ref",
    (ref) => {
      const sb = sandbox();
      const r = run(sb, ["install", ref], { WT_REF_SHA: app });
      expect(r.status, r.stderr).toBe(0);
      const calls = readFileSync(sb.log, "utf8").split("\n");
      const builds = calls.filter((line) => line.startsWith("docker build "));
      expect(builds).toHaveLength(3);
      for (const line of builds.slice(0, 2)) {
        expect(line).toContain(`waitron.git#${app}`);
        expect(line).toContain(`--build-arg WAITRON_BUILD_ID=${app}`);
        expect(line).toContain(`--build-arg WAITRON_IMAGE_REF=${ref}`);
        expect(line).toMatch(
          /--build-arg WAITRON_IMAGE_CREATED=\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z/,
        );
      }
      expect(builds[1]).toContain("--target print-agent");
      expect(builds[2]).toContain("-f deploy/tunnel/Dockerfile");
      expect(builds[2]).toContain(`waitron.git#${app}`);
      expect(builds[2]).toContain(`--build-arg WAITRON_BUILD_ID=${app}`);
      expect(builds[2]).toContain(`--label org.opencontainers.image.ref.name=${ref}`);
      expect(calls.filter((line) => line.includes("api.github.com"))).toHaveLength(1);
      if (ref.includes("#")) expect(calls.join("\n")).toContain("commits/feature%23one");
    },
  );

  it("passes the resolved commit time into both pinned builds", () => {
    const sb = sandbox();
    const r = run(sb, ["install", "my-branch"], { WT_REF_SHA: app });
    expect(r.status, r.stderr).toBe(0);
    const builds = readFileSync(sb.log, "utf8")
      .split("\n")
      .filter((line) => line.startsWith("docker build "));
    expect(builds).toHaveLength(3);
    for (const line of builds.slice(0, 2))
      expect(line).toContain(`--build-arg WAITRON_SOURCE_METADATA=${app}:1792062000`);
  });

  it.each([false, true])("installs a missing metadata reader, with apt failure = %s", (fails) => {
    const sb = sandbox();
    const startup = join(sb.root, "hide-jq.sh");
    writeFileSync(
      startup,
      'command() { if [ "$1" = -v ] && [ "$2" = jq ]; then return 1; fi; builtin command "$@"; }\n',
    );
    const r = run(sb, ["install", "my-branch"], {
      BASH_ENV: startup,
      WT_APT_FAIL: fails ? "3" : "0",
    });
    const calls = readFileSync(sb.log, "utf8");
    if (fails) {
      expect(r.status).not.toBe(0);
      expect(r.stderr).toContain("apt-get update failed or stalled");
      expect(calls).not.toContain("docker build");
      expect(existsSync(join(sb.boxDir, ".env"))).toBe(false);
    } else {
      expect(r.status, r.stderr).toBe(0);
      expect(calls).toContain("install -y --no-install-recommends jq");
      expect(calls).toContain("docker build");
    }
  });

  it("builds from the resolved commit when apt-get prints while installing the metadata reader", () => {
    const sb = sandbox();
    const startup = join(sb.root, "hide-jq.sh");
    writeFileSync(
      startup,
      'command() { if [ "$1" = -v ] && [ "$2" = jq ]; then return 1; fi; builtin command "$@"; }\n',
    );
    const r = run(sb, ["install", "my-branch"], {
      BASH_ENV: startup,
      WT_REF_SHA: app,
      WT_APT_STDOUT: "Hit:1 http://security.debian.org/debian-security trixie-security InRelease",
    });
    expect(r.status, r.stderr).toBe(0);
    const calls = loggedCalls(sb);
    expect(calls).toContainEqual(expect.stringMatching(/^apt-get .* install .* jq$/));
    const builds = calls.filter((line) => line.startsWith("docker build "));
    expect(builds).toHaveLength(3);
    for (const line of builds) {
      expect(line).toContain(`https://github.com/clintongormley/waitron.git#${app}`);
      expect(line).toContain(`--build-arg WAITRON_BUILD_ID=${app} `);
      expect(line).not.toContain("#Hit");
    }
  });

  it.each(["invalid", "", "2026-10-15T11:00:00+02:00"])(
    "refuses unusable source commit time %s before building or pinning an image",
    (time) => {
      const sb = sandbox();
      const r = run(sb, ["install", "my-branch"], { WT_REF_TIME: time });
      expect(r.status).not.toBe(0);
      expect(r.stderr).toContain("could not resolve");
      expect(readFileSync(sb.log, "utf8")).not.toContain("docker build");
      expect(existsSync(join(sb.boxDir, ".env"))).toBe(false);
    },
  );

  it.each([{ WT_REF_FAIL: "1" }, { WT_REF_SHA: "not-a-commit" }])(
    "refuses unresolved refs before either build or image pin",
    (env) => {
      const sb = sandbox();
      const r = run(sb, ["install", "my-branch"], env);
      expect(r.status).not.toBe(0);
      expect(r.stderr).toContain("could not resolve");
      expect(readFileSync(sb.log, "utf8")).not.toContain("docker build");
      expect(existsSync(join(sb.boxDir, ".env"))).toBe(false);
    },
  );
});

describe("waitron.sh install where Docker has no state volume", () => {
  const HINT = "so this is treated as a first install";

  it("carries on as a first install when an earlier install failed after writing compose.yml", () => {
    const sb = sandbox({ systemd: true, readError: true });
    const failed = run(
      sb,
      ["install", "my-branch"],
      { WT_STATE_VOLUME_ABSENT: "1", WT_REF_FAIL: "1" },
      { timeoutMs: 5_000 },
    );
    expect(failed.status).not.toBe(0);
    expect(failed.stderr).not.toContain(HINT);
    expect(existsSync(join(sb.boxDir, "compose.yml"))).toBe(true);
    expect(existsSync(`${sb.log}.up`)).toBe(false);
    writeFileSync(sb.log, "");

    const r = run(sb, ["install", "my-branch"], { WT_STATE_VOLUME_ABSENT: "1" });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).toContain(HINT);
    const calls = loggedCalls(sb);
    expect(composeCalls(sb).filter((call) => /^up\b/.test(call))).toHaveLength(1);
    expect(calls.filter((call) => call === "systemctl enable --now docker")).toHaveLength(1);
    expect(calls.filter((call) => /bootstrap|^host:/.test(call))).toEqual([]);
    expect(calls.filter((call) => call.includes("trading.env"))).toEqual([]);
    expect(readFileSync(`${sb.log}.up-profiles`, "utf8").trim()).toBe("practice-inbox");
  });

  it("a first install runs neither the upgrade bootstrap nor the host's Node", () => {
    const sb = sandbox({ systemd: true });
    const r = run(sb, ["install", "my-branch"], {
      WT_LIBATOMIC_MISSING: "1",
      WT_STATE_VOLUME_ABSENT: "1",
    });
    expect(r.status, r.stderr).toBe(0);
    const calls = loggedCalls(sb);
    expect(composeCalls(sb).filter((call) => /^up\b/.test(call))).toHaveLength(1);
    expect(calls.filter((call) => /bootstrap|^host:|libatomic1/.test(call))).toEqual([]);
  });

  it("--reset install installs, wiping nothing and without reading the box's mode", () => {
    const sb = sandbox({ readError: true });
    installedBox(sb);
    const r = run(sb, ["--reset", "install", "my-branch"], { WT_STATE_VOLUME_ABSENT: "1" });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).toContain(
      `waitron.sh: Docker has no waitron_state volume for the box at ${sb.boxDir}, so nothing is wiped — installing`,
    );
    expect(composeCalls(sb).filter((call) => /^run\b/.test(call))).toEqual([]);
    expect(loggedCalls(sb).filter((call) => call.startsWith("docker volume rm "))).toEqual([]);
    expect(composeCalls(sb).filter((call) => /^up\b/.test(call))).toHaveLength(1);
  });
});

describe("waitron.sh install (published main)", () => {
  it("a cut compose.yml download leaves the old file", () => {
    const sb = sandbox();
    writeFileSync(join(sb.boxDir, "compose.yml"), "old complete compose\n");
    const r = run(sb, ["install"], { WT_COMPOSE_FETCH_FAIL: "1" });
    expect(r.status).not.toBe(0);
    expect(readFileSync(join(sb.boxDir, "compose.yml"), "utf8")).toBe("old complete compose\n");
    expect(existsSync(join(sb.boxDir, "compose.yml.tmp"))).toBe(false);
  });

  it("install removes an old .env.example and keeps .env", () => {
    const sb = sandbox();
    writeFileSync(join(sb.boxDir, ".env.example"), "old example\n");
    writeFileSync(join(sb.boxDir, ".env"), "WAITRON_LOG_LEVEL=debug\n");
    const r = run(sb, ["install"]);
    expect(r.status).toBe(0);
    expect(existsSync(join(sb.boxDir, ".env.example"))).toBe(false);
    expect(readFileSync(join(sb.boxDir, ".env"), "utf8")).toBe(
      "WAITRON_LOG_LEVEL=debug\nCOMPOSE_PROFILES=practice-inbox\n",
    );
  });

  it("pulls, starts, records no image override, and prints the links", () => {
    const sb = sandbox();
    const r = run(sb, ["install"]);
    expect(r.status).toBe(0);
    const compose = composeCalls(sb);
    expect(compose).toContainEqual(expect.stringMatching(/^pull\b/));
    expect(compose).toContainEqual(expect.stringMatching(/^up -d --remove-orphans\b/));
    expect(readFileSync(join(sb.boxDir, ".env"), "utf8")).toBe("COMPOSE_PROFILES=practice-inbox\n");
    expect(r.stdout).toMatch(/POS +https:\/\/waitron\.local\/app\//);
    expect(r.stdout).toMatch(/Dashboard +https:\/\/waitron\.local\//);
    expect(r.stdout).toContain("https://waitron.local/email");
    expect(r.stdout).not.toContain("http://waitron.local:9110");
    expect(r.stdout).toContain("http://waitron.local/setup/trust");
    expect(r.stdout).toContain("https://waitron.local/setup/trust");
  });
});

describe("waitron.sh install and the box's own setup address", () => {
  const ADDRS = [
    "1: lo    inet 127.0.0.1/8 scope host lo\\       valid_lft forever preferred_lft forever",
    "2: eth0    inet 192.168.10.5/24 brd 192.168.10.255 scope global dynamic eth0\\       valid_lft 86000sec preferred_lft 86000sec",
    "3: docker0    inet 172.17.0.1/16 brd 172.17.255.255 scope global docker0\\       valid_lft forever preferred_lft forever",
    "4: br-1a2b3c    inet 172.18.0.1/16 brd 172.18.255.255 scope global br-1a2b3c\\       valid_lft forever preferred_lft forever",
    "5: wlan0    inet 10.0.0.7/24 brd 10.0.0.255 scope global wlan0\\       valid_lft forever preferred_lft forever",
  ].join("\n");
  const ROUTE_HEADER =
    "Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT";
  const WORDS =
    "If this venue already has a Waitron box, waitron.local reaches that box instead. Use";

  function routeFile(sb, rows) {
    const p = join(sb.root, "proc/net/route");
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, [ROUTE_HEADER, ...rows].join("\n") + "\n");
    return p;
  }

  it("gives the box's own setup address on the default-route interface", () => {
    const sb = sandbox();
    routeFile(sb, [
      "docker0\tAC110000\t00000000\t0001\t0\t0\t0\t0000FFFF\t0\t0\t0",
      // A zero destination with a non-zero mask (0.0.0.0/1) is not the default route.
      "wlan0\t00000000\t0100000A\t0003\t0\t0\t50\t00000080\t0\t0\t0",
      "eth0\t00000000\t010AA8C0\t0003\t0\t0\t100\t00000000\t0\t0\t0",
    ]);
    const r = run(sb, ["install"], { WT_IP_ADDRS: ADDRS });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain(WORDS);
    expect(r.stdout).toContain("http://192.168.10.5/setup/trust");
    expect(r.stdout).not.toContain("http://172.17.0.1/setup/trust");
    expect(r.stdout).not.toContain("http://10.0.0.7/setup/trust");
    expect(r.stdout).not.toContain("http://127.0.0.1/setup/trust");
    // The new lines follow "Start here", and the QR code still encodes waitron.local.
    expect(r.stdout.indexOf("Start here")).toBeLessThan(r.stdout.indexOf(WORDS));
    expect(loggedCalls(sb)).toContain("qrencode -t ANSIUTF8 http://waitron.local/setup/trust");
  });

  it("picks the lowest-metric default route when there are several", () => {
    const sb = sandbox();
    routeFile(sb, [
      "eth0\t00000000\t010AA8C0\t0003\t0\t0\t600\t00000000\t0\t0\t0",
      "wlan0\t00000000\t0100000A\t0003\t0\t0\t100\t00000000\t0\t0\t0",
    ]);
    const r = run(sb, ["install"], { WT_IP_ADDRS: ADDRS });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("http://10.0.0.7/setup/trust");
    expect(r.stdout).not.toContain("http://192.168.10.5/setup/trust");
  });

  it("without a default route, it skips Docker's and other virtual interfaces", () => {
    const sb = sandbox();
    routeFile(sb, ["docker0\tAC110000\t00000000\t0001\t0\t0\t0\t0000FFFF\t0\t0\t0"]);
    const r = run(sb, ["install"], { WT_IP_ADDRS: ADDRS });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain(WORDS);
    expect(r.stdout).toContain("http://192.168.10.5/setup/trust");
    expect(r.stdout).toContain("http://10.0.0.7/setup/trust");
    expect(r.stdout).not.toContain("http://172.17.0.1/setup/trust");
    expect(r.stdout).not.toContain("http://172.18.0.1/setup/trust");
    expect(r.stdout).not.toContain("http://127.0.0.1/setup/trust");
  });

  it("with no route file at all, it also falls back to the non-virtual interfaces", () => {
    const sb = sandbox();
    const r = run(sb, ["install"], { WT_IP_ADDRS: ADDRS });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("http://192.168.10.5/setup/trust");
    expect(r.stdout).not.toContain("http://172.17.0.1/setup/trust");
  });

  it("when the default-route interface has no IPv4 address, it falls back to the non-virtual ones", () => {
    const sb = sandbox();
    routeFile(sb, ["ppp0\t00000000\t00000000\t0001\t0\t0\t0\t00000000\t0\t0\t0"]);
    const r = run(sb, ["install"], { WT_IP_ADDRS: ADDRS });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("http://192.168.10.5/setup/trust");
    expect(r.stdout).toContain("http://10.0.0.7/setup/trust");
    expect(r.stdout).not.toContain("http://172.17.0.1/setup/trust");
  });

  it("skips the same interface-name prefixes as the server's VIRTUAL_IFACE_PREFIXES", () => {
    const server = readFileSync(join(HERE, "..", "apps/server/src/box-reach.ts"), "utf8");
    const script = readFileSync(SCRIPT, "utf8");
    const listed = server.match(/const VIRTUAL_IFACE_PREFIXES = \[([^\]]*)\]/);
    const cased = script.match(/^\s*case "\$iface" in ([^)]*)\) continue ;; esac$/m);
    expect(listed, "VIRTUAL_IFACE_PREFIXES in box-reach.ts").not.toBeNull();
    expect(cased, "the virtual-interface case in box_own_ipv4").not.toBeNull();
    const fromServer = [...listed[1].matchAll(/"([^"]*)"/g)].map((m) => m[1]);
    const fromScript = cased[1].split("|").map((p) => p.trim().replace(/\*$/, ""));
    expect(fromScript).toEqual(fromServer);
  });

  it.each([
    ["prints addresses and then fails", { WT_IP_ADDRS: ADDRS, WT_IP_STATUS: "1" }],
    [
      "prints nothing and exits 127, as a missing command does",
      { WT_IP_ADDRS: "", WT_IP_STATUS: "127" },
    ],
    ["prints nothing", { WT_IP_ADDRS: "" }],
  ])("when `ip` %s, prints no own setup address and the install still succeeds", (_, env) => {
    const sb = sandbox();
    const r = run(sb, ["install"], env);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("http://waitron.local/setup/trust");
    expect(r.stdout).not.toContain(WORDS);
    expect(r.stdout).not.toMatch(/http:\/\/\d+\.\d+\.\d+\.\d+\/setup\/trust/);
  });
});

describe("waitron.sh install (published main) when the pull fails", () => {
  it("stops with a message naming the likely causes and never starts the containers", () => {
    const sb = sandbox({ pullFail: true });
    const r = run(sb, ["install"]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("could not pull the box's images");
    expect(r.stderr).toContain("registries");
    expect(r.stderr).toContain("architecture");
    const compose = composeCalls(sb);
    expect(compose).toContainEqual(expect.stringMatching(/^pull\b/));
    expect(compose.filter((call) => call.split(/\s+/).includes("up"))).toEqual([]);
  });
});

describe("waitron.sh install <ref>", () => {
  it("builds all three images from the git context and records them in .env", () => {
    const sb = sandbox();
    const r = run(sb, ["install", "my-branch"]);
    expect(r.status).toBe(0);
    const calls = readFileSync(sb.log, "utf8");
    expect(calls).toMatch(
      /docker build .*-f deploy\/Dockerfile .*github\.com\/clintongormley\/waitron\.git#0123456789abcdef0123456789abcdef01234567/,
    );
    expect(calls).toMatch(
      /docker build .*--target print-agent .*waitron\.git#0123456789abcdef0123456789abcdef01234567/,
    );
    const env = readFileSync(join(sb.boxDir, ".env"), "utf8");
    expect(env).toMatch(/^WAITRON_IMAGE=waitron:my-branch$/m);
    expect(env).toMatch(/^WAITRON_PRINT_AGENT_IMAGE=waitron-print-agent:my-branch$/m);
    expect(env).toMatch(/^WAITRON_TUNNEL_IMAGE=waitron-tunnel:my-branch$/m);
  });
});

const signedSource = "fedcba9876543210fedcba9876543210fedcba98";
const appDigest = `sha256:${"a".repeat(64)}`;
const agentDigest = `sha256:${"b".repeat(64)}`;
const tunnelDigest = `sha256:${"d".repeat(64)}`;
const signedApp = `ghcr.io/clintongormley/waitron@${appDigest}`;
const signedAgent = `ghcr.io/clintongormley/waitron-print-agent@${agentDigest}`;
const signedTunnel = `ghcr.io/clintongormley/waitron-tunnel@${tunnelDigest}`;
const releaseKey = () =>
  generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
const releaseKeys = [releaseKey(), releaseKey()];

function writeSignedRelease(asset, version, key, prerelease = false) {
  writeFileSync(
    asset,
    signReleaseList(
      {
        format: 1,
        kind: "release",
        sourceSha: signedSource,
        platform: "linux/amd64",
        version,
        prerelease,
        images: { app: appDigest, printAgent: agentDigest, tunnel: tunnelDigest },
      },
      key.privateKey,
    ),
  );
}

function signedRelease(
  sb,
  { version = "1.2.3", key = releaseKeys[1], retain = true, prerelease = false } = {},
) {
  const source = join(sb.root, "trust-source");
  mkdirSync(source);
  for (const [file, name] of [
    ["box/verify-release.mjs", "verify-release.mjs"],
    ["box/release-list.mjs", "release-list.mjs"],
    ["box/upgrades/contracts.mjs", "contracts.mjs"],
  ]) {
    copyFileSync(join(HERE, file), join(source, name));
  }
  writeFileSync(join(source, "current.pem"), releaseKeys[0].publicKey);
  writeFileSync(join(source, "spare.pem"), releaseKeys[1].publicKey);
  const asset = join(sb.root, "waitron-release.json");
  writeSignedRelease(asset, version, key, prerelease);
  const host = join(sb.root, "host");
  if (retain) {
    const trust = join(host, ".release-trust.seed");
    mkdirSync(join(trust, "upgrades"), { recursive: true });
    for (const file of readdirSync(source)) {
      const target = file === "contracts.mjs" ? join(trust, "upgrades", file) : join(trust, file);
      copyFileSync(join(source, file), target);
    }
    symlinkSync(".release-trust.seed", join(host, "release-trust"));
    const runtime = join(host, "node/bin");
    mkdirSync(runtime, { recursive: true });
    copyFileSync(HOST_NODE_STUB, join(runtime, "node"));
    copyFileSync(sb.script, join(host, "waitron.sh"));
    sb.entry = join(host, "waitron.sh");
  }
  return {
    WT_RELEASE_ASSET: asset,
    WT_RELEASE_TRUST_SOURCE: source,
    WT_REF_SHA: signedSource,
    WT_OBSERVE_RELEASE_IMAGES: "1",
  };
}

describe("waitron.sh install of a release", () => {
  it.each(["manual", "automatic", "repair", "clear"])(
    "checks Cloud before replacing the driver (%s)",
    (mode) => {
      const sb = sandbox({ systemd: true });
      installedBox(sb);
      const result = run(
        sb,
        mode === "automatic" ? ["install-offered-upgrade"] : ["install", "v1.2.3"],
        {
          ...signedRelease(sb),
          WT_INSTALLED_RELEASE_REF: mode === "repair" ? "v1.2.3" : "v1.2.2",
          WT_RELEASE_HELD: mode === "clear" ? "false" : "true",
        },
      );
      const calls = loggedCalls(sb);
      expect(
        calls.some((line) => line.includes("cli.mjs release-held " + sb.boxDir + " 1.2.3")),
      ).toBe(mode !== "repair");
      if (mode === "repair" || mode === "clear") {
        expect(result.status, result.stderr).toBe(0);
        expect(calls.some((line) => line.includes(" --release 1.2.3 --from 1.2.2 "))).toBe(
          mode === "clear",
        );
      } else {
        expect(result.status).not.toBe(0);
        expect(mode === "automatic" ? result.stdout : result.stderr).toContain(
          mode === "automatic" ? "release-unavailable" : "Waitron Cloud has paused this release.",
        );
        expect(
          calls.some(
            (line) =>
              line.includes("cli.mjs apply") ||
              (line.startsWith("install ") && line.includes("waitron.sh")),
          ),
        ).toBe(false);
      }
    },
  );
  it.each([
    ["automatic", "null"],
    ["automatic", ""],
    ["manual", "null"],
  ])("without Cloud's answer only a person's install goes on (%s, %j)", (mode, held) => {
    const sb = sandbox({ systemd: true });
    installedBox(sb);
    const args = mode === "automatic" ? ["install-offered-upgrade"] : ["install", "v1.2.3"];
    const env = { WT_INSTALLED_RELEASE_REF: "v1.2.2", WT_RELEASE_HELD: held };
    const result = run(sb, args, { ...signedRelease(sb), ...env });
    const asked = `cli.mjs release-held ${sb.boxDir} 1.2.3${mode === "manual" ? "" : " 1.2.2"}`;
    const calls = loggedCalls(sb);
    expect(calls.some((line) => line.endsWith(asked))).toBe(true);
    expect(result.status, result.stderr).toBe(mode === "manual" ? 0 : 75);
    expect(result.stdout.includes('"release-check-unavailable"')).toBe(mode !== "manual");
    expect(calls.some((line) => /^install .*waitron\.sh/.test(line))).toBe(mode === "manual");
  });
  it.each(["offered", "older driver", "driver without settings", "newer installed release"])(
    "checks %s before Apply",
    (scenario) => {
      const sb = sandbox({ systemd: true });
      installedBox(sb);
      const release = signedRelease(sb);
      const driver = join(sb.root, "offered-driver.sh");
      const source = readFileSync(SCRIPT, "utf8");
      writeFileSync(
        driver,
        scenario === "older driver"
          ? source.replace(/^ {4}install-offered-upgrade\).*$/m, "")
          : source,
      );
      writeFileSync(sb.log, "");
      const result = run(sb, ["install-offered-upgrade"], {
        ...release,
        WT_INSTALLED_RELEASE_REF: "v1.2.2",
        WT_RELEASE_AFTER_OFFER: scenario === "newer installed release" ? "v1.2.4" : "",
        WT_SELF_SCRIPT: driver,
        WT_LEGACY_SETTINGS_DRIVER: scenario === "driver without settings" ? "1" : "0",
      });
      const calls = loggedCalls(sb);
      const check = calls.findIndex((call) => call.includes("cli.mjs check-offered-upgrade"));
      const sourceFetch = calls.findIndex((call) =>
        call.includes(`/${signedSource}/deploy/waitron.sh`),
      );
      expect(check).toBeGreaterThan(calls.indexOf("flock -n 9"));
      expect(calls.indexOf("flock -n 9")).toBeGreaterThanOrEqual(0);
      expect(sourceFetch).toBeGreaterThan(check);
      if (scenario !== "older driver") {
        const probe = calls.findIndex((call) => /\/cli\.mjs read-upgrade-settings /.test(call));
        expect(probe).toBeGreaterThan(sourceFetch);
        expect(calls[probe]).not.toContain("/box/upgrades/");
      }
      if (scenario === "older driver") {
        expect(result.status).toBe(1);
        expect(result.stderr).toContain("cannot apply an offered upgrade");
        expect(calls.some((call) => call.startsWith("bootstrap "))).toBe(false);
      } else if (scenario === "driver without settings") {
        expect(result.status).toBe(1);
        expect(result.stderr).toContain("cannot read the saved upgrade settings");
        expect(calls.some((call) => call.includes("cli.mjs apply-offered-upgrade"))).toBe(false);
        expect(calls.some((call) => call.startsWith("bootstrap "))).toBe(false);
      } else if (scenario === "newer installed release") {
        expect(result.status).toBe(1);
        expect(
          calls.findIndex((line) => line.endsWith("--check-version v1.2.3 v1.2.4")),
        ).toBeGreaterThan(calls.lastIndexOf("flock -n 9"));
        expect(calls.some((line) => line.includes("cli.mjs apply-offered-upgrade"))).toBe(false);
      } else {
        expect(result.status, result.stderr).toBe(0);
        expect(calls).toContainEqual(
          expect.stringContaining(`cli.mjs apply-offered-upgrade ${sb.boxDir} 1.2.2 1.2.3`),
        );
        expect(result.stdout).toBe('{"status":"upgraded"}\n');
      }
    },
  );

  it("lets only the timer's check go on without the group's offer", () => {
    const sb = sandbox({ systemd: true });
    installedBox(sb);
    const env = {
      ...signedRelease(sb),
      WT_OFFER_DOWN: "1",
      WT_INSTALLED_RELEASE_REF: "v1.2.2",
      WT_SELF_SCRIPT: SCRIPT,
    };
    const byHand = run(sb, ["check-upgrade-offer"], env);
    expect(byHand.status).toBe(75);
    expect(byHand.stdout).toBe('{"status":"deferred","reason":"offer-download-failed"}\n');
    const timer = run(sb, ["install-offered-upgrade"], env);
    expect(timer.status, timer.stderr).toBe(0);
    expect(timer.stdout).toBe('{"status":"none"}\n');
  });

  it("applies an offered upgrade past an empty attempt folder", () => {
    const sb = sandbox({ systemd: true });
    installedBox(sb);
    const release = signedRelease(sb);
    mkdirSync(`${sb.boxDir}.upgrades/interrupted`, { recursive: true });
    const result = run(sb, ["install-offered-upgrade"], {
      ...release,
      WT_SLOW_OFFER: "1",
      WT_INSTALLED_RELEASE_REF: "v1.2.2",
      WT_SELF_SCRIPT: SCRIPT,
    });
    expect(result.status, result.stderr).toBe(0);
    expect(loggedCalls(sb)).toContainEqual(
      expect.stringMatching(/apply-offered-upgrade .* --elapsed=[1-9]\d* bash /),
    );
    expect(loggedCalls(sb)).toContainEqual(
      expect.stringContaining(`cli.mjs apply-offered-upgrade ${sb.boxDir} 1.2.2 1.2.3`),
    );
    expect(result.stdout).toBe('{"status":"upgraded"}\n');
  });

  it.each([
    ["driver predates the upgrade timer", true, "/deploy/box/waitron-upgrade."],
    ["service names no recovery unit", false, "/deploy/box/waitron-upgrade-interrupted."],
  ])("installs a signed release whose %s", (_name, older, missing) => {
    const sb = sandbox({ systemd: true });
    installedBox(sb);
    const release = signedRelease(sb);
    const olderDriver = join(sb.root, "older-driver.sh");
    const source = readFileSync(SCRIPT, "utf8");
    writeFileSync(olderDriver, source.replace(/^ {4}check-upgrade-window\).*\n/m, ""));
    const service = join(sb.root, "older.service");
    writeFileSync(service, "[Service]\nExecStart=/bin/true\n");
    const result = run(sb, ["install", "v1.2.3"], {
      ...release,
      WT_INSTALLED_RELEASE_REF: "v1.2.2",
      WT_SELF_SCRIPT: older ? olderDriver : SCRIPT,
      WT_DRIVER_MISSING: missing,
      WT_UPGRADE_SERVICE: service,
    });
    expect(result.status, result.stderr).toBe(0);
    expect(loggedCalls(sb).includes("systemctl enable --now waitron-upgrade.timer")).toBe(!older);
    expect(loggedCalls(sb).some((line) => /cli\.mjs apply /.test(line))).toBe(true);
  });

  it.each(["committed", "restored"])(
    "accepts the rotated key and uses the refreshed verifier after a %s upgrade",
    (outcome) => {
      const sb = sandbox({ systemd: true });
      installedBox(sb);
      const release = signedRelease(sb);
      const next = releaseKey();
      writeFileSync(join(release.WT_RELEASE_TRUST_SOURCE, "current.pem"), next.publicKey);
      const verifier = join(release.WT_RELEASE_TRUST_SOURCE, "verify-release.mjs");
      writeFileSync(
        verifier,
        `console.error('refreshed release verifier');\n${readFileSync(verifier, "utf8")}`,
      );
      const installed = run(sb, ["install", "v1.2.3"], {
        ...release,
        WT_INSTALLED_RELEASE_REF: "v1.2.2",
        WT_UPGRADE_HELD: outcome === "restored" ? "true" : "0",
      });
      if (outcome === "restored") {
        expect(installed.status, installed.stderr).toBe(1);
        expect(installed.stderr).toContain("upgrade pending");
        const restored = run(sb, ["restore"]);
        expect(restored.status, restored.stderr).toBe(0);
      } else {
        expect(installed.status, installed.stderr).toBe(0);
      }
      writeSignedRelease(release.WT_RELEASE_ASSET, "1.2.4", next);
      const upgraded = run(sb, ["install", "v1.2.4"], {
        ...release,
        WT_INSTALLED_RELEASE_REF: outcome === "restored" ? "v1.2.2" : "v1.2.3",
      });
      expect(upgraded.status, upgraded.stderr).toBe(0);
      expect(upgraded.stderr).toContain("refreshed release verifier");
    },
    3 * RUN_TIMEOUT_MS + 5_000,
  );

  it.each(["present", "missing", "dangling"])(
    "refuses a retired signing key on reset when the trust link is %s",
    (linkState) => {
      const sb = sandbox({ systemd: true });
      installedBox(sb);
      const release = signedRelease(sb);
      writeFileSync(join(release.WT_RELEASE_TRUST_SOURCE, "current.pem"), releaseKey().publicKey);
      const installed = run(sb, ["install", "v1.2.3"], {
        ...release,
        WT_INSTALLED_RELEASE_REF: "v1.2.2",
      });
      expect(installed.status, installed.stderr).toBe(0);
      const trust = join(sb.root, "host/release-trust");
      if (linkState !== "present") rmSync(trust);
      if (linkState === "dangling") symlinkSync(".release-trust.missing", trust);
      writeSignedRelease(release.WT_RELEASE_ASSET, "1.2.4", releaseKeys[0]);
      writeFileSync(sb.log, "");
      const reset = run(sb, ["--reset", "--yes", "install", "v1.2.4"], release);
      expect(reset.status, reset.stderr).toBe(1);
      expect(reset.stderr).toContain(
        linkState === "present"
          ? "Invalid release signature"
          : "release verification is unavailable",
      );
      expect(existsSync(join(sb.root, "host/.release-trust.seed"))).toBe(false);
      expect(loggedCalls(sb).some((call) => /^docker |\/deploy\//.test(call))).toBe(false);
    },
    2 * RUN_TIMEOUT_MS + 5_000,
  );

  it(
    "reloads release trust through a checked main upgrade when the trust link is dangling",
    () => {
      const sb = sandbox({ systemd: true });
      installedBox(sb);
      const release = signedRelease(sb);
      const trust = join(sb.root, "host/release-trust");
      rmSync(trust);
      symlinkSync(".release-trust.missing", trust);
      const repaired = run(sb, ["install", "main"], {
        ...release,
        WT_REGISTRY_REVISION: signedSource,
      });
      expect(repaired.status, repaired.stderr).toBe(0);
      const installed = run(sb, ["install", "v1.2.3"], {
        ...release,
        WT_INSTALLED_RELEASE_REF: "main",
      });
      expect(installed.status, installed.stderr).toBe(0);
    },
    2 * RUN_TIMEOUT_MS + 5_000,
  );

  it("rechecks the signature after taking the lock if another install rotated trust", () => {
    const sb = sandbox({ systemd: true });
    installedBox(sb);
    const release = signedRelease(sb);
    const host = join(sb.root, "host");
    const replacement = join(host, ".release-trust.rotated");
    cpSync(join(host, "release-trust"), replacement, { recursive: true, dereference: true });
    writeFileSync(join(replacement, "spare.pem"), releaseKey().publicKey);
    const result = run(sb, ["install", "v1.2.3"], {
      ...release,
      WT_INSTALLED_RELEASE_REF: "v1.2.2",
      WT_TRUST_AT_LOCK: replacement,
    });
    expect(result.status, result.stderr).toBe(1);
    expect(result.stderr).toContain("release trust changed while preparing v1.2.3");
    expect(loggedCalls(sb).some((call) => /^(install |host:.* apply )/.test(call))).toBe(false);
  });

  it.each([
    "missing keys",
    "invalid keys",
    "no signing key",
    "different image order",
    "different tunnel digest",
  ])(
    "leaves installed trust and the driver in place after an incoming trust failure (%s)",
    (problem) => {
      const sb = sandbox({ systemd: true });
      installedBox(sb);
      const release = signedRelease(sb);
      const spare = join(release.WT_RELEASE_TRUST_SOURCE, "spare.pem");
      if (problem === "missing keys") rmSync(spare);
      if (problem === "invalid keys") writeFileSync(spare, "not a public key");
      if (problem === "no signing key") writeFileSync(spare, releaseKey().publicKey);
      const verifier = join(release.WT_RELEASE_TRUST_SOURCE, "verify-release.mjs");
      const original = readFileSync(verifier, "utf8");
      if (problem === "different image order") {
        writeFileSync(
          verifier,
          `const log = console.log; console.log = (line) => {
            const [sha, app, agent, tunnel] = line.split(" ");
            log([sha, agent, app, tunnel].join(" "));
          };\n${original}`,
        );
      }
      if (problem === "different tunnel digest") {
        writeFileSync(
          verifier,
          `const log = console.log; console.log = (line) => {
            const [sha, app, agent] = line.split(" ");
            log([sha, app, agent, "sha256:" + "e".repeat(64)].join(" "));
          };\n${original}`,
        );
      }
      const result = run(sb, ["install", "v1.2.3"], {
        ...release,
        WT_INSTALLED_RELEASE_REF: "v1.2.2",
      });
      expect(result.status, result.stderr).toBe(1);
      expect(result.stderr).toContain(
        problem === "different tunnel digest"
          ? "the new release trust could not verify v1.2.3 with the same image inventory"
          : "release trust",
      );
      expect(loggedCalls(sb).some((call) => /^(install |host:.* apply )/.test(call))).toBe(false);
      writeFileSync(spare, releaseKeys[1].publicKey);
      writeFileSync(verifier, original);
      const retried = run(sb, ["install", "v1.2.3"], {
        ...release,
        WT_INSTALLED_RELEASE_REF: "v1.2.2",
      });
      expect(retried.status, retried.stderr).toBe(0);
    },
    2 * RUN_TIMEOUT_MS + 5_000,
  );

  it.each([
    ["missing", 'line.split(" ").slice(0, -1).join(" ")'],
    ["extra", 'line + " sha256:" + "c".repeat(64)'],
  ])(
    "refuses a verifier result with a %s image digest before fetching source files",
    (_, output) => {
      const sb = sandbox();
      const release = signedRelease(sb);
      const verifier = join(sb.root, "host/release-trust/verify-release.mjs");
      writeFileSync(
        verifier,
        `const log = console.log; console.log = (line) => log(${output});\n${readFileSync(verifier, "utf8")}`,
      );
      const result = run(sb, ["install", "v1.2.3"], {
        ...release,
        WT_STATE_VOLUME_ABSENT: "1",
      });
      expect(result.status, result.stderr).toBe(1);
      expect(result.stderr).toContain("unexpected signed image inventory");
      expect(loggedCalls(sb).some((call) => /\/deploy\/|\/scripts\/box\//.test(call))).toBe(false);
    },
  );

  it.each(["1.2.3", `1.2.${"1".repeat(46)}`])(
    "uses the signed %s digests in the environment file and during Compose pull and startup",
    (version) => {
      const sb = sandbox();
      const release = signedRelease(sb, { version });
      const r = run(sb, ["install", `v${version}`], {
        ...release,
        WT_STATE_VOLUME_ABSENT: "1",
        WAITRON_IMAGE: "override:app",
        WAITRON_PRINT_AGENT_IMAGE: "override:agent",
        WAITRON_TUNNEL_IMAGE: "override:tunnel",
      });
      expect(r.status, r.stderr).toBe(0);
      const env = readFileSync(join(sb.boxDir, ".env"), "utf8").split("\n");
      expect(env).toContain(`WAITRON_IMAGE=${signedApp}`);
      expect(env).toContain(`WAITRON_PRINT_AGENT_IMAGE=${signedAgent}`);
      expect(env).toContain(`WAITRON_TUNNEL_IMAGE=${signedTunnel}`);
      expect(composeCalls(sb)).toContainEqual(expect.stringMatching(/^pull\b/));
      for (const phase of ["pull", "up"]) {
        expect(readFileSync(`${sb.log}.${phase}-images`, "utf8")).toBe(
          `${signedApp}\n${signedAgent}\n${signedTunnel}\n`,
        );
      }
      const calls = readFileSync(sb.log, "utf8");
      expect(calls).toContain(`/${signedSource}/deploy/compose.yml`);
      expect(calls).not.toContain(`/v${version}/deploy/waitron.sh`);
      expect(calls).not.toContain("docker build");
      expect(calls).not.toContain("api.github.com");
    },
  );

  it("names the release and suggests checking it was published when the pull fails", () => {
    const sb = sandbox({ pullFail: true });
    const r = run(sb, ["install", "v1.2.3"], {
      ...signedRelease(sb),
      WT_STATE_VOLUME_ABSENT: "1",
    });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("v1.2.3");
    expect(r.stderr).toContain("published");
    expect(composeCalls(sb).filter((call) => call.split(/\s+/).includes("up"))).toEqual([]);
  });

  it.each([
    [false, ["install", "v1.2.3"]],
    [true, ["install", "v1.2.3"]],
    [true, ["--reset", "install", "v1.2.3"]],
  ])(
    "rejects an untrusted file before downloads or reset (installed %s, %j)",
    (installed, args) => {
      const sb = sandbox({ systemd: installed });
      if (installed) installedBox(sb);
      const r = run(sb, args, signedRelease(sb, { key: releaseKey() }));
      expect(r.status).toBe(1);
      expect(r.stderr).toContain("Invalid release signature");
      expect(r.stderr).toContain("the current release verifier and keys");
      expect(r.stderr).not.toContain("needs confirmation");
      expect(loggedCalls(sb)).toEqual([
        "mktemp ",
        expect.stringMatching(
          /^curl .*--max-time 60 --max-filesize 16384 .*\/v1\.2\.3\/waitron-release\.json/,
        ),
        expect.stringMatching(/^host:.*\/release-trust\/verify-release\.mjs v1\.2\.3$/),
        expect.stringMatching(/^rm -f -- .*\/tmp\./),
      ]);
    },
  );

  it("requires the retained script for numbered installs", () => {
    const sb = sandbox();
    const release = signedRelease(sb);
    sb.entry = sb.script;
    writeFileSync(sb.log, "");
    const r = run(sb, ["install", "v1.2.3"], release);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(join(sb.root, "host/waitron.sh"));
    expect(loggedCalls(sb)).toEqual([""]);
  });

  it("explains how to load release trust when the retained verifier is missing", () => {
    const sb = sandbox();
    const release = signedRelease(sb);
    rmSync(join(sb.root, "host/release-trust/verify-release.mjs"));
    writeFileSync(sb.log, "");
    const r = run(sb, ["install", "v1.2.3"], release);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(
      "use a published main image with the verifier and both release keys",
    );
    expect(loggedCalls(sb)).toEqual([""]);
  });

  it.each(["main", "v1.2.3"])(
    "explains how to reinstall an early test box before changing its driver (%s)",
    (ref) => {
      const sb = sandbox({ systemd: true });
      installedBox(sb);
      const release = signedRelease(sb);
      const host = join(sb.root, "host");
      const trust = join(host, "release-trust");
      rmSync(trust);
      cpSync(join(host, ".release-trust.seed"), trust, { recursive: true });
      writeFileSync(sb.log, "");
      const result = run(sb, ["install", ref], { ...release, WT_REGISTRY_REVISION: signedSource });
      expect(result.status, result.stderr).toBe(1);
      expect(result.stderr).toContain("reinstall the test box with the current recipe");
      expect(loggedCalls(sb).some((call) => /^(install |host:.* apply )/.test(call))).toBe(false);
    },
  );

  it("checks a release on a provisioned development box and passes the signed digests into its upgrade", () => {
    const sb = sandbox({ systemd: true });
    installedBox(sb);
    const args = { ...signedRelease(sb), WT_RUN_CANDIDATE: "1" };
    const r = run(sb, ["install", "v1.2.3"], { ...args, WT_INSTALLED_RELEASE_REF: "main" });
    expect(r.status, r.stderr).toBe(0);
    const calls = loggedCalls(sb);
    const manifest = calls.findIndex((call) => call.includes("/v1.2.3/waitron-release.json"));
    const metadata = calls.findIndex((call) =>
      call.includes(`api.github.com/repos/clintongormley/waitron/commits/${signedSource}`),
    );
    expect(manifest).toBeGreaterThanOrEqual(0);
    expect(metadata).toBeGreaterThan(manifest);
    expect(calls).toContainEqual(
      expect.stringContaining(`/${signedSource}/scripts/box/upgrades/bootstrap.sh`),
    );
    const beforeInstall = calls.slice(
      0,
      calls.findIndex((call) => call.startsWith("install ")),
    );
    const versionCheck = beforeInstall.findLastIndex(
      (call) =>
        call.includes("--check-version") || call.includes('"org.opencontainers.image.ref.name"'),
    );
    expect(versionCheck).toBeGreaterThan(calls.indexOf("flock -n 9"));
    expect(calls).toContainEqual(
      expect.stringContaining(
        ` __candidate v1.2.3 ${signedSource}:1792062000 ${sb.boxDir} ${appDigest} ${agentDigest} ${tunnelDigest}`,
      ),
    );
    expect(calls.filter((call) => call.startsWith("docker pull "))).toEqual([
      `docker pull ${signedApp}`,
      `docker pull ${signedAgent}`,
      `docker pull ${signedTunnel}`,
    ]);
    expect(JSON.parse(readFileSync(`${sb.log}.candidate`, "utf8")).images).toEqual({
      app: "sha256:candidate-app",
      "print-agent": "sha256:candidate-agent",
      tunnel: "sha256:candidate-tunnel",
    });
    expect(readFileSync(join(sb.boxDir, ".env"), "utf8")).toMatch(
      /^WAITRON_IMAGE=waitron:pinned$/m,
    );
    expect(calls.some((call) => /\/v1\.2\.3\/deploy\//.test(call))).toBe(false);
  });

  it.each([
    ["stopped", { WT_STOPPED_APP: "1" }, "sha256:running-app"],
    ["removed", { WT_NO_CONTAINERS: "1", WAITRON_IMAGE: "override:app" }, "waitron:configured"],
  ])("refuses a lower release when the app container is %s", (_, state, image) => {
    const sb = sandbox({ systemd: true });
    installedBox(sb);
    const release = signedRelease(sb, { version: "1.9.3" });
    const r = run(sb, ["install", "v1.9.3"], {
      ...release,
      ...state,
      WT_INSTALLED_RELEASE_REF: "v1.10.3",
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("older than installed release v1.10.3");
    const calls = loggedCalls(sb);
    expect(calls).toContainEqual(expect.stringMatching(`^docker image inspect .*${image}.*$`));
    expect(calls.some((call) => /\b(apply|pull)\b/.test(call))).toBe(false);
    expect(calls.some((call) => /^(install|bootstrap) /.test(call))).toBe(false);
  });

  it.each([
    ["v1.2.2", 0],
    ["v1.2.3", 1],
  ])("checks the signed release candidate against installed %s", (installed, status) => {
    const sb = sandbox({ systemd: true });
    installedBox(sb);
    const release = signedRelease(sb, { version: "1.2.3-rc.1", prerelease: true });
    const result = run(sb, ["install", "v1.2.3-rc.1"], {
      ...release,
      WT_RUN_CANDIDATE: "1",
      WT_INSTALLED_RELEASE_REF: installed,
    });
    expect(result.status, result.stderr).toBe(status);
    const calls = loggedCalls(sb);
    expect(calls).toContainEqual(expect.stringContaining("/v1.2.3-rc.1/waitron-release.json"));
    if (status === 0) {
      expect(calls).toContainEqual(
        expect.stringContaining(` __candidate v1.2.3-rc.1 ${signedSource}`),
      );
    } else {
      expect(result.stderr).toContain("v1.2.3-rc.1 is older than installed release v1.2.3");
      expect(calls.some((call) => /\b(apply|pull)\b/.test(call))).toBe(false);
    }
  });

  it("refuses release metadata for a commit other than the signed commit", () => {
    const sb = sandbox({ systemd: true });
    installedBox(sb);
    const r = run(sb, ["install", "v1.2.3"], {
      ...signedRelease(sb),
      WT_REF_SHA: "0123456789abcdef0123456789abcdef01234567",
      WT_INSTALLED_RELEASE_REF: "main",
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("source metadata did not match signed release");
    expect(loggedCalls(sb).some((call) => /\/deploy\/|\/scripts\/box\//.test(call))).toBe(false);
  });

  it("refuses an unreadable installed version on a box with venue data", () => {
    const sb = sandbox({ systemd: true });
    installedBox(sb);
    const r = run(sb, ["install", "v1.2.3"], signedRelease(sb));
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("could not read the installed app version");
    expect(loggedCalls(sb).some((call) => /\b(apply|pull)\b/.test(call))).toBe(false);
  });

  it("keeps the venue untouched when its volume remains but its Compose file is missing", () => {
    const sb = sandbox({ systemd: true });
    const r = run(sb, ["install", "v1.2.3"], signedRelease(sb));
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("the state volume exists but compose.yml is missing");
    expect(existsSync(join(sb.boxDir, "compose.yml"))).toBe(false);
    expect(loggedCalls(sb).some((call) => /\/deploy\/|^compose (pull|up)\b/.test(call))).toBe(
      false,
    );
  });

  it("accepts an older signed release when resetting a development box", () => {
    const sb = sandbox({ tradingEnv: "preproduction" });
    installedBox(sb);
    const args = { ...signedRelease(sb), WT_INSTALLED_RELEASE_REF: "v2.0.0" };
    const r = run(sb, ["--reset", "--yes", "install", "v1.2.3"], args);
    expect(r.status, r.stderr).toBe(0);
    const calls = loggedCalls(sb);
    const pull = calls.indexOf("compose pull");
    const wipe = calls.findIndex((call) =>
      /^compose run .*--entrypoint sh app -c find .* -exec rm -rf/.test(call),
    );
    expect(pull).toBeGreaterThanOrEqual(0);
    const archive = calls.findIndex((call) =>
      call.includes("--entrypoint sh app -c set -e; umask 077; root="),
    );
    expect(archive).toBeGreaterThan(pull);
    expect(wipe).toBeGreaterThan(archive);
    expect(calls.findIndex((call) => call.startsWith("compose up "))).toBeGreaterThan(wipe);
    expect(readFileSync(`${sb.log}.up-images`, "utf8")).toBe(
      `${signedApp}\n${signedAgent}\n${signedTunnel}\n`,
    );
  });

  it(
    "seeds release trust on a checked main upgrade using the downloaded installer",
    () => {
      const sb = sandbox({ systemd: true });
      installedBox(sb);
      const release = signedRelease(sb, { retain: false });
      const host = join(sb.root, "host");
      mkdirSync(host);
      writeFileSync(join(host, "waitron.sh"), "# old installer without release trust\n");
      const upgraded = run(sb, ["install", "main"], {
        ...release,
        WT_REGISTRY_REVISION: signedSource,
      });
      expect(upgraded.status, upgraded.stderr).toBe(0);
      expect(upgraded.stderr).toContain("loaded the release verifier and both public keys");
      expect(readFileSync(join(host, "release-trust/current.pem"), "utf8")).toBe(
        releaseKeys[0].publicKey,
      );
      expect(readFileSync(join(host, "release-trust/spare.pem"), "utf8")).toBe(
        releaseKeys[1].publicKey,
      );
      expect(readFileSync(join(sb.boxDir, ".env"), "utf8")).toMatch(
        /^WAITRON_IMAGE=waitron:pinned$/m,
      );
      sb.entry = join(host, "waitron.sh");
      const installed = run(sb, ["install", "v1.2.3"], {
        ...release,
        WT_INSTALLED_RELEASE_REF: "main",
      });
      expect(installed.status, installed.stderr).toBe(0);
      expect(loggedCalls(sb).some((call) => call.startsWith("docker volume rm "))).toBe(false);
    },
    2 * RUN_TIMEOUT_MS + 5_000,
  );

  it("keeps the installed trust when main cannot supply both keys", () => {
    const sb = sandbox({ systemd: true });
    installedBox(sb);
    const release = signedRelease(sb);
    writeFileSync(join(release.WT_RELEASE_TRUST_SOURCE, "current.pem"), releaseKey().publicKey);
    rmSync(join(release.WT_RELEASE_TRUST_SOURCE, "spare.pem"));
    const result = run(sb, ["install", "main"], { ...release, WT_REGISTRY_REVISION: signedSource });
    expect(result.status, result.stderr).toBe(0);
    expect(result.stderr).toContain("could not load release trust files");
    const trust = join(sb.root, "host/release-trust");
    expect(readFileSync(join(trust, "current.pem"), "utf8")).toBe(releaseKeys[0].publicKey);
    expect(readFileSync(join(trust, "spare.pem"), "utf8")).toBe(releaseKeys[1].publicKey);
    expect(loggedCalls(sb)).toContainEqual(
      expect.stringContaining("/deploy/box/release-keys/spare.pem"),
    );
  });

  it.each(["v1.2", "feat/x", "v01.2.3", "v1.2.3-rc1", `v1.2.${"1".repeat(47)}`])(
    "builds %s from source, as any ref that is not a release",
    (ref) => {
      const sb = sandbox();
      const r = run(sb, ["install", ref]);
      expect(r.status, r.stderr).toBe(0);
      const calls = readFileSync(sb.log, "utf8");
      expect(calls.split("\n").filter((line) => line.startsWith("docker build "))).toHaveLength(3);
      expect(calls).toContain("api.github.com");
      expect(readFileSync(join(sb.boxDir, ".env"), "utf8")).not.toContain("ghcr.io");
    },
  );

  it("clears the saved tunnel image on a fresh install of a source with an optional companion", () => {
    const sb = sandbox();
    writeFileSync(join(sb.boxDir, ".env"), "WAITRON_TUNNEL_IMAGE=waitron-tunnel:newer\n");
    const r = run(sb, ["install", "my-branch"], { WT_LEGACY_TUNNEL: "optional" });
    expect(r.status, r.stderr).toBe(0);
    expect(readFileSync(join(sb.boxDir, ".env"), "utf8")).not.toContain("WAITRON_TUNNEL_IMAGE");
    expect(loggedCalls(sb).filter((line) => line.startsWith("docker build "))).toHaveLength(2);
  });

  it("install main still pulls compose.yml's own images and records no image override", () => {
    const sb = sandbox();
    writeFileSync(
      join(sb.boxDir, ".env"),
      "WAITRON_IMAGE=old:app\nWAITRON_PRINT_AGENT_IMAGE=old:agent\nWAITRON_TUNNEL_IMAGE=old:tunnel\n",
    );
    const r = run(sb, ["install", "main"]);
    expect(r.status, r.stderr).toBe(0);
    expect(composeCalls(sb)).toContainEqual(expect.stringMatching(/^pull\b/));
    expect(readFileSync(sb.log, "utf8")).not.toContain("docker build");
    expect(readFileSync(join(sb.boxDir, ".env"), "utf8")).toBe("COMPOSE_PROFILES=practice-inbox\n");
  });
});

describe("waitron.sh install keeps the box's own copy of waitron.sh current", () => {
  const calls = (sb) => readFileSync(sb.log, "utf8").trimEnd().split("\n");
  const selfUrl = (ref) =>
    `https://raw.githubusercontent.com/clintongormley/waitron/${ref}/deploy/waitron.sh`;
  const selfFetches = (sb, ref) =>
    calls(sb).filter((c) => c.startsWith("curl ") && c.split(" ").includes(selfUrl(ref)));
  const starts = (sb) => calls(sb).filter((c) => c.startsWith("waitron.sh-start "));
  const ups = (sb) => composeCalls(sb).filter((c) => /^up -d /.test(c));
  const tempFiles = (sb) => readdirSync(sb.scriptDir).filter((n) => n.startsWith(".waitron.sh."));

  it("replaces its copy with the ref's newer script, by a rename, and runs install again from it once, with the same arguments", () => {
    const sb = sandbox({ refScript: "marked" });
    const inodeBefore = statSync(sb.script).ino;
    const r = run(sb, ["install", "my-branch", "a second argument"]);
    expect(r.status).toBe(0);
    expect(readFileSync(sb.script, "utf8")).toBe(readFileSync(sb.env.WT_SELF_SCRIPT, "utf8"));
    // A new file moved into place, not the running file written over: bash is still reading it.
    expect(statSync(sb.script).ino).not.toBe(inodeBefore);
    const rerun = "waitron.sh-start <install><my-branch><a second argument>";
    const log = calls(sb);
    const fetched = log.findIndex((c) => c.startsWith("curl ") && c.includes(selfUrl("my-branch")));
    const reran = log.indexOf(rerun);
    const firstDocker = log.findIndex((c) => c.startsWith("docker "));
    expect(fetched).toBeGreaterThanOrEqual(0);
    expect(reran).toBeGreaterThan(fetched);
    // The old copy made no docker call before handing over.
    expect(firstDocker).toBeGreaterThan(reran);
    expect(starts(sb)).toEqual([rerun]);
    // The new copy does not fetch itself again.
    expect(selfFetches(sb, "my-branch")).toHaveLength(1);
    expect(ups(sb)).toHaveLength(1);
    expect(r.stdout).toContain("updated");
    expect(tempFiles(sb)).toEqual([]);
  });

  it("carries on with the running copy, and does not run install again, when the ref's script is the same", () => {
    const sb = sandbox({ runningScript: "marked", refScript: "marked" });
    const before = readFileSync(sb.script, "utf8");
    const inodeBefore = statSync(sb.script).ino;
    const r = run(sb, ["install"]);
    expect(r.status).toBe(0);
    expect(selfFetches(sb, "main")).toHaveLength(1);
    expect(starts(sb)).toEqual(["waitron.sh-start <install>"]);
    expect(readFileSync(sb.script, "utf8")).toBe(before);
    expect(statSync(sb.script).ino).toBe(inodeBefore);
    expect(r.stdout).not.toContain("updated");
    expect(ups(sb)).toHaveLength(1);
    expect(tempFiles(sb)).toEqual([]);
  });

  it("carries on with the running copy, and says so, when the ref's script cannot be fetched", () => {
    const sb = sandbox({ selfFetchFail: true });
    const before = readFileSync(sb.script, "utf8");
    const r = run(sb, ["install", "my-branch"]);
    expect(r.status).toBe(0);
    expect(selfFetches(sb, "my-branch")).toHaveLength(1);
    expect(r.stderr).toContain("could not fetch waitron.sh from my-branch");
    expect(readFileSync(sb.script, "utf8")).toBe(before);
    expect(ups(sb)).toHaveLength(1);
    expect(tempFiles(sb)).toEqual([]);
  });

  it("does not fetch itself when it is already the re-run", () => {
    const sb = sandbox({ refScript: "marked" });
    const before = readFileSync(sb.script, "utf8");
    const r = run(sb, ["install"], { WAITRON_SH_REFRESHED: "1" });
    expect(r.status).toBe(0);
    expect(selfFetches(sb, "main")).toEqual([]);
    expect(readFileSync(sb.script, "utf8")).toBe(before);
  });

  it.each([
    ["a repository made by git init", "repository"],
    ["a worktree, whose .git is a file", "worktree"],
  ])(
    "leaves its copy alone, and says so, when it runs from a folder below %s",
    (_, scriptInCheckout) => {
      const sb = sandbox({ scriptInCheckout, refScript: "marked" });
      const before = readFileSync(sb.script, "utf8");
      const r = run(sb, ["install"]);
      expect(r.status).toBe(0);
      expect(selfFetches(sb, "main")).toEqual([]);
      expect(r.stderr).toContain(
        `waitron.sh: running from a git checkout, so not replacing ${sb.script} with main's waitron.sh`,
      );
      expect(readFileSync(sb.script, "utf8")).toBe(before);
      expect(starts(sb)).toEqual([]);
      expect(ups(sb)).toHaveLength(1);
      expect(tempFiles(sb)).toEqual([]);
    },
  );

  // Its owner and group are kept too when run as root; a suite not running as root cannot show that.
  it("gives the new copy the old copy's mode", () => {
    const sb = sandbox({ refScript: "marked" });
    chmodSync(sb.script, 0o640);
    const r = run(sb, ["install"]);
    expect(r.status).toBe(0);
    expect(readFileSync(sb.script, "utf8")).toBe(readFileSync(sb.env.WT_SELF_SCRIPT, "utf8"));
    expect(statSync(sb.script).mode & 0o7777).toBe(0o640);
    expect(starts(sb)).toEqual(["waitron.sh-start <install>"]);
  });

  it("updates the file a symlink points at, and leaves the symlink a symlink", () => {
    const sb = sandbox({ viaSymlink: true, refScript: "marked" });
    const r = run(sb, ["install"]);
    expect(r.status).toBe(0);
    expect(lstatSync(sb.entry).isSymbolicLink()).toBe(true);
    expect(readlinkSync(sb.entry)).toBe(sb.script);
    expect(readFileSync(sb.script, "utf8")).toBe(readFileSync(sb.env.WT_SELF_SCRIPT, "utf8"));
    expect(starts(sb)).toEqual(["waitron.sh-start <install>"]);
    expect(ups(sb)).toHaveLength(1);
    expect(tempFiles(sb)).toEqual([]);
  });

  it("carries on with the running copy, and says so, when it cannot create a temp file beside it", () => {
    const sb = sandbox({ refScript: "marked", mktempFail: ".waitron.sh." });
    const before = readFileSync(sb.script, "utf8");
    const r = run(sb, ["install"]);
    expect(r.status).toBe(0);
    expect(r.stderr).toContain(`could not create a temp file beside ${sb.script}`);
    expect(readFileSync(sb.script, "utf8")).toBe(before);
    expect(starts(sb)).toEqual([]);
    expect(ups(sb)).toHaveLength(1);
  });

  it("carries on with the running copy, and says so, when the rename over it fails", () => {
    const sb = sandbox({ refScript: "marked", selfReplaceFail: true });
    const before = readFileSync(sb.script, "utf8");
    const r = run(sb, ["install"]);
    expect(r.status).toBe(0);
    expect(r.stderr).toContain(`could not replace ${sb.script} with main's waitron.sh`);
    expect(readFileSync(sb.script, "utf8")).toBe(before);
    expect(starts(sb)).toEqual([]);
    expect(ups(sb)).toHaveLength(1);
    expect(tempFiles(sb)).toEqual([]);
  });

  it("carries on with the running copy, and says so, when the comparison itself fails", () => {
    const sb = sandbox({ runningScript: "marked", refScript: "marked", cmpFail: true });
    const inodeBefore = statSync(sb.script).ino;
    const r = run(sb, ["install"]);
    expect(r.status).toBe(0);
    expect(r.stderr).toContain(`could not compare ${sb.script} with main's waitron.sh`);
    expect(statSync(sb.script).ino).toBe(inodeBefore);
    expect(starts(sb)).toEqual(["waitron.sh-start <install>"]);
    expect(ups(sb)).toHaveLength(1);
    expect(tempFiles(sb)).toEqual([]);
  });

  it("carries on with the running copy, and says so, when it cannot copy itself to a temp file", () => {
    const sb = sandbox({ refScript: "marked", cpFail: ".waitron.sh." });
    const before = readFileSync(sb.script, "utf8");
    const r = run(sb, ["install"]);
    expect(r.status).toBe(0);
    expect(r.stderr).toContain(`could not copy ${sb.script} to a temp file beside it`);
    expect(selfFetches(sb, "main")).toEqual([]);
    expect(readFileSync(sb.script, "utf8")).toBe(before);
    expect(starts(sb)).toEqual([]);
    expect(ups(sb)).toHaveLength(1);
    expect(tempFiles(sb)).toEqual([]);
  });
});

describe("waitron.sh install and the print agent's AppArmor profile", () => {
  const calls = (sb) => readFileSync(sb.log, "utf8").trimEnd().split("\n");
  const PROFILE = "/etc/apparmor.d/waitron-print-agent";

  it("fetches the installed ref's profile, loads it, and names it in .env before starting", () => {
    const sb = sandbox({ apparmor: true });
    const r = run(sb, ["install", "my-branch"]);
    expect(r.status).toBe(0);
    const log = calls(sb);
    const profileUrl =
      "https://raw.githubusercontent.com/clintongormley/waitron/my-branch/deploy/apparmor/waitron-print-agent";
    const fetched = log.findIndex(
      (c) => c.startsWith("curl ") && c.split(" ").some((arg) => arg === profileUrl),
    );
    const installed = log.findIndex(
      (c) => c.startsWith("install -m 0644 ") && c.endsWith(` ${PROFILE}`),
    );
    const loaded = log.indexOf(`apparmor_parser -r ${PROFILE}`);
    const up = log.findIndex((c) => c.startsWith("docker compose") && / up -d /.test(`${c} `));
    expect(fetched).toBeGreaterThanOrEqual(0);
    expect(installed).toBeGreaterThan(fetched);
    expect(loaded).toBeGreaterThan(installed);
    expect(up).toBeGreaterThan(loaded);
    expect(readFileSync(join(sb.boxDir, ".env"), "utf8")).toMatch(
      /^WAITRON_PRINT_AGENT_APPARMOR=waitron-print-agent$/m,
    );
  });

  it("falls back to Docker's default profile, and says so, when the profile will not load", () => {
    const sb = sandbox({ apparmor: true, apparmorParseFail: true });
    writeFileSync(join(sb.boxDir, ".env"), "WAITRON_PRINT_AGENT_APPARMOR=waitron-print-agent\n");
    const r = run(sb, ["install"]);
    expect(r.status).toBe(0);
    expect(r.stderr).toContain("could not load the print agent's AppArmor profile");
    expect(r.stderr).toContain("Docker's default profile");
    expect(readFileSync(join(sb.boxDir, ".env"), "utf8")).not.toContain(
      "WAITRON_PRINT_AGENT_APPARMOR",
    );
    expect(composeCalls(sb)).toContainEqual(expect.stringMatching(/^up -d --remove-orphans\b/));
  });

  it("names no profile, and loads none, on a host without AppArmor", () => {
    const sb = sandbox();
    writeFileSync(join(sb.boxDir, ".env"), "WAITRON_PRINT_AGENT_APPARMOR=waitron-print-agent\n");
    const r = run(sb, ["install"]);
    expect(r.status).toBe(0);
    const log = calls(sb);
    expect(
      log.filter((c) => c.startsWith("apparmor_parser") || c.includes("deploy/apparmor/")),
    ).toEqual([]);
    expect(readFileSync(join(sb.boxDir, ".env"), "utf8")).not.toContain(
      "WAITRON_PRINT_AGENT_APPARMOR",
    );
  });
});

describe("waitron.sh install and a host without BlueZ", () => {
  const apts = (sb) => loggedCalls(sb).filter((c) => c.startsWith("apt-get "));
  const warning =
    "waitron.sh: carrying on without Bluetooth: could not install BlueZ, the Linux Bluetooth service, so Bluetooth printers will not be found until it is installed";

  it("installs BlueZ and starts Bluetooth before switching off autopair", () => {
    const sb = sandbox();
    const r = run(sb, ["install"], { WT_BLUEZ_MISSING: "1" });
    expect(r.status, r.stderr).toBe(0);
    const log = loggedCalls(sb);
    const updated = log.findIndex((c) => /^apt-get .* update$/.test(c));
    const installed = log.findIndex((c) =>
      /^apt-get .* install -y --no-install-recommends bluez$/.test(c),
    );
    const enabled = log.indexOf("systemctl enable --now bluetooth");
    const autopair = log.indexOf("systemctl show -p FragmentPath --value bluetooth.service");
    expect(updated).toBeGreaterThanOrEqual(0);
    expect(installed).toBeGreaterThan(updated);
    expect(enabled).toBeGreaterThan(installed);
    expect(autopair).toBeGreaterThan(enabled);
    expect(r.stderr).not.toContain(warning);
  });

  it("installs BlueZ on an upgrade of an installed box", () => {
    const sb = sandbox({ systemd: true });
    installedBox(sb);
    const r = run(sb, ["install", "my-branch"], {
      WT_BLUEZ_MISSING: "1",
      WAITRON_SH_REFRESHED: "1",
    });
    expect(r.status, r.stderr).toBe(0);
    const log = loggedCalls(sb);
    const installed = log.findIndex((c) =>
      /^apt-get .* install -y --no-install-recommends bluez$/.test(c),
    );
    const enabled = log.indexOf("systemctl enable --now bluetooth");
    const autopair = log.indexOf("systemctl show -p FragmentPath --value bluetooth.service");
    expect(installed).toBeGreaterThanOrEqual(0);
    expect(enabled).toBeGreaterThan(installed);
    expect(autopair).toBeGreaterThan(enabled);
  });

  it("leaves apt alone when BlueZ is already installed", () => {
    const sb = sandbox();
    const r = run(sb, ["install"]);
    expect(r.status, r.stderr).toBe(0);
    expect(apts(sb)).toEqual([]);
    expect(loggedCalls(sb)).not.toContain("systemctl enable --now bluetooth");
  });

  it("warns once and carries on with the install when apt cannot install BlueZ", () => {
    const sb = sandbox();
    const r = run(sb, ["install"], { WT_BLUEZ_MISSING: "1", WT_APT_FAIL: "3" });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr.split("\n").filter((l) => l.startsWith(warning))).toHaveLength(1);
    expect(apts(sb).filter((c) => / install .*bluez$/.test(c))).toEqual([]);
    expect(loggedCalls(sb)).not.toContain("systemctl enable --now bluetooth");
    expect(composeCalls(sb)).toContainEqual(expect.stringMatching(/^up -d --remove-orphans\b/));
  });

  it("warns once and carries on when apt's update works but installing BlueZ fails", () => {
    const sb = sandbox();
    const r = run(sb, ["install"], { WT_BLUEZ_MISSING: "1", WT_APT_INSTALL_FAIL: "bluez" });
    expect(r.status, r.stderr).toBe(0);
    expect(apts(sb).filter((c) => / update$/.test(c))).toHaveLength(1);
    expect(
      apts(sb).filter((c) => / install -y --no-install-recommends bluez$/.test(c)),
    ).toHaveLength(3);
    expect(r.stderr.split("\n").filter((l) => l.startsWith(warning))).toHaveLength(1);
    expect(loggedCalls(sb)).not.toContain("systemctl enable --now bluetooth");
    expect(composeCalls(sb)).toContainEqual(expect.stringMatching(/^up -d --remove-orphans\b/));
  });
});

describe("waitron.sh install and a host without qrencode", () => {
  const apts = (sb) => loggedCalls(sb).filter((c) => c.startsWith("apt-get "));
  const installQrencode = /^apt-get .* install -y --no-install-recommends qrencode$/;
  const warning = "waitron.sh: carrying on without the QR code: could not install qrencode";

  function hostWithoutQrencode(options) {
    const sb = sandbox(options);
    const hide = join(sb.root, "hide-qrencode.sh");
    writeFileSync(hide, 'command() { [ "$*" != "-v qrencode" ] && builtin command "$@"; }\n');
    return { sb, env: { BASH_ENV: hide, WT_STATE_VOLUME_ABSENT: "1" } };
  }

  it("upgrades a started box to a release without asking apt for qrencode", () => {
    const { sb, env } = hostWithoutQrencode({ systemd: true });
    installedBox(sb);
    const r = run(sb, ["install", "v1.2.3"], {
      ...signedRelease(sb),
      ...env,
      WT_STATE_VOLUME_ABSENT: "",
      WT_INSTALLED_RELEASE_REF: "v1.2.2",
    });
    expect(r.status, r.stderr).toBe(0);
    expect(loggedCalls(sb)).toContainEqual(expect.stringContaining(" __candidate v1.2.3 "));
    expect(apts(sb)).toEqual([]);
    expect(r.stdout).toContain("http://waitron.local/setup/trust");
  });

  it("refreshes apt's lists before installing qrencode on a first install", () => {
    const { sb, env } = hostWithoutQrencode();
    const r = run(sb, ["install"], env);
    expect(r.status, r.stderr).toBe(0);
    expect(apts(sb)).toEqual([
      expect.stringMatching(/^apt-get .* update$/),
      expect.stringMatching(installQrencode),
    ]);
    expect(r.stderr).not.toContain(warning);
  });

  it("leaves apt alone on a first install of a two-system box", () => {
    const { sb, env } = hostWithoutQrencode();
    writeFileSync(join(sb.root, "etc/waitron-system"), "2026-12-20\n");
    const r = run(sb, ["install"], env);
    expect(r.status, r.stderr).toBe(0);
    expect(apts(sb)).toEqual([]);
  });

  it.each([
    ["update", { WT_APT_FAIL: "3" }, 0],
    ["install", { WT_APT_INSTALL_FAIL: "qrencode" }, 3],
  ])("warns once and carries on with a first install when apt's %s fails", (_step, fail, tries) => {
    const { sb, env } = hostWithoutQrencode();
    const r = run(sb, ["install"], { ...env, ...fail });
    expect(r.status, r.stderr).toBe(0);
    expect(apts(sb).filter((c) => installQrencode.test(c))).toHaveLength(tries);
    expect(r.stderr.split("\n").filter((l) => l.startsWith(warning))).toHaveLength(1);
    expect(r.stdout).toContain("http://waitron.local/setup/trust");
    expect(composeCalls(sb)).toContainEqual(expect.stringMatching(/^up -d --remove-orphans\b/));
  });
});

describe("waitron.sh installs Debian Realtek firmware", () => {
  const candidate =
    "firmware-realtek:\n  Installed: (none)\n  Candidate: 20250410-2\n  Version table:\n     20250410-2 500";
  const installFirmware = /^apt-get .* install -y --no-install-recommends firmware-realtek$/;

  function firmwareHost(id = "debian") {
    const sb = sandbox({ systemd: true });
    writeFileSync(join(sb.root, "etc/os-release"), `ID=${id}\nID_LIKE=debian\n`);
    return sb;
  }

  it.each(["fresh install", "checked upgrade"])("installs missing firmware on a %s", (mode) => {
    const sb = firmwareHost();
    if (mode === "checked upgrade") installedBox(sb);
    const r = run(sb, ["install", "my-branch"], {
      WT_REALTEK_FIRMWARE_MISSING: "1",
      WT_FIRMWARE_POLICY: candidate,
      WAITRON_SH_REFRESHED: "1",
    });
    expect(r.status, r.stderr).toBe(0);
    const calls = loggedCalls(sb).filter((call) => /^(apt-get|apt-cache) /.test(call));
    expect(calls).toEqual([
      expect.stringMatching(/^apt-get .* update$/),
      "apt-cache policy firmware-realtek",
      expect.stringMatching(installFirmware),
    ]);
  });

  it.each([
    { id: "debian", missing: "0" },
    { id: "ubuntu", missing: "1" },
  ])("skips apt on $id with firmware missing = $missing", ({ id, missing }) => {
    const sb = firmwareHost(id);
    const r = run(sb, ["install"], {
      WT_REALTEK_FIRMWARE_MISSING: missing,
      WT_FIRMWARE_POLICY: candidate,
    });
    expect(r.status, r.stderr).toBe(0);
    expect(loggedCalls(sb).filter((call) => /^(apt-get|apt-cache) /.test(call))).toEqual([]);
  });

  it.each([
    { cause: "no package in the index", policy: "", updates: "0", installFail: "", attempts: 0 },
    {
      cause: "no candidate",
      policy: "firmware-realtek:\n  Installed: (none)\n  Candidate: (none)\n  Version table:",
      updates: "0",
      installFail: "",
      attempts: 0,
    },
    { cause: "update failure", policy: candidate, updates: "3", installFail: "", attempts: 0 },
    {
      cause: "install failure",
      policy: candidate,
      updates: "0",
      installFail: "firmware-realtek",
      attempts: 3,
    },
  ])("warns and starts Waitron after $cause", ({ policy, updates, installFail, attempts }) => {
    const sb = firmwareHost();
    const r = run(sb, ["install"], {
      WT_REALTEK_FIRMWARE_MISSING: "1",
      WT_FIRMWARE_POLICY: policy,
      WT_APT_FAIL: updates,
      WT_APT_INSTALL_FAIL: installFail,
    });
    expect(r.status, r.stderr).toBe(0);
    expect(
      r.stderr
        .split("\n")
        .filter((line) =>
          /could not install firmware-realtek.*network.*non-free-firmware/.test(line),
        ),
    ).toHaveLength(1);
    expect(r.stderr).toContain("run 'sudo apt update' and 'sudo apt install firmware-realtek'");
    expect(loggedCalls(sb).filter((call) => installFirmware.test(call))).toHaveLength(attempts);
    expect(composeCalls(sb)).toContainEqual(expect.stringMatching(/^up -d --remove-orphans\b/));
  });
});

describe("waitron.sh install and bluetoothd's autopair plugin", () => {
  const calls = (sb) => readFileSync(sb.log, "utf8").trimEnd().split("\n");
  // The drop-in's last two lines: an empty ExecStart= clears the unit's own, then the replacement.
  const dropInFor = (execStart) => `ExecStart=\nExecStart=${execStart} --noplugin=autopair\n`;

  it("re-sets ExecStart to the host's own bluetoothd with autopair off, then reloads and restarts Bluetooth", () => {
    const sb = sandbox({ bluetoothExecStart: "/usr/lib/bluetooth/bluetoothd" });
    const r = run(sb, ["install"]);
    expect(r.status).toBe(0);
    const dropIn = readFileSync(sb.dropIn, "utf8");
    expect(dropIn).toMatch(/^\[Service\]$/m);
    expect(dropIn.endsWith(dropInFor("/usr/lib/bluetooth/bluetoothd"))).toBe(true);
    const log = calls(sb);
    const installed = log.findIndex(
      (c) => c.startsWith("install -m 0644 ") && c.endsWith(sb.dropIn),
    );
    const reloaded = log.indexOf("systemctl daemon-reload");
    const restarted = log.indexOf("systemctl restart bluetooth");
    const up = log.findIndex((c) => c.startsWith("docker compose") && / up -d /.test(`${c} `));
    expect(installed).toBeGreaterThanOrEqual(0);
    expect(reloaded).toBeGreaterThan(installed);
    expect(restarted).toBeGreaterThan(reloaded);
    expect(up).toBeGreaterThan(restarted);
    expect(r.stdout).toContain("autopair");
  });

  it("keeps the arguments the host's unit already passes", () => {
    const sb = sandbox({ bluetoothExecStart: "/usr/libexec/bluetooth/bluetoothd -E" });
    expect(run(sb, ["install"]).status).toBe(0);
    expect(
      readFileSync(sb.dropIn, "utf8").endsWith(dropInFor("/usr/libexec/bluetooth/bluetoothd -E")),
    ).toBe(true);
  });

  it("does not restart Bluetooth when the drop-in it would write is already there", () => {
    const first = sandbox({ bluetoothExecStart: "/usr/libexec/bluetooth/bluetoothd" });
    expect(run(first, ["install"]).status).toBe(0);
    const sb = sandbox({ bluetoothExecStart: "/usr/libexec/bluetooth/bluetoothd" });
    mkdirSync(dirname(sb.dropIn), { recursive: true });
    writeFileSync(sb.dropIn, readFileSync(first.dropIn, "utf8"));
    const r = run(sb, ["install"]);
    expect(r.status).toBe(0);
    const log = calls(sb);
    expect(log.filter((c) => c.endsWith(sb.dropIn))).toEqual([]);
    expect(log).not.toContain("systemctl daemon-reload");
    expect(log).not.toContain("systemctl restart bluetooth");
  });

  it("rewrites a drop-in whose content differs, and restarts Bluetooth", () => {
    const sb = sandbox({ bluetoothExecStart: "/usr/libexec/bluetooth/bluetoothd" });
    mkdirSync(dirname(sb.dropIn), { recursive: true });
    writeFileSync(
      sb.dropIn,
      "[Service]\nExecStart=\nExecStart=/usr/sbin/bluetoothd --noplugin=autopair\n",
    );
    expect(run(sb, ["install"]).status).toBe(0);
    expect(
      readFileSync(sb.dropIn, "utf8").endsWith(dropInFor("/usr/libexec/bluetooth/bluetoothd")),
    ).toBe(true);
    expect(calls(sb)).toContain("systemctl restart bluetooth");
  });

  it("says so in one line, and changes nothing, on a host with no bluetooth.service", () => {
    const sb = sandbox();
    const r = run(sb, ["install"]);
    expect(r.status).toBe(0);
    expect(r.stdout.split("\n").filter((l) => l.includes("bluetooth.service"))).toHaveLength(1);
    expect(existsSync(sb.dropIn)).toBe(false);
    const log = calls(sb);
    expect(log).not.toContain("systemctl daemon-reload");
    expect(log).not.toContain("systemctl restart bluetooth");
  });

  it("leaves a unit that already chooses its plugins alone, and says so", () => {
    const sb = sandbox({ bluetoothExecStart: "/usr/libexec/bluetooth/bluetoothd --noplugin=sap" });
    const r = run(sb, ["install"]);
    expect(r.status).toBe(0);
    expect(r.stderr).toContain("--noplugin=sap");
    expect(existsSync(sb.dropIn)).toBe(false);
    expect(calls(sb)).not.toContain("systemctl restart bluetooth");
    expect(composeCalls(sb)).toContainEqual(expect.stringMatching(/^up -d --remove-orphans\b/));
  });

  // The stand-in systemctl lists drop-ins by name, so "override.conf" (what `systemctl edit` writes)
  // comes before ours and "zz-override.conf" after it.
  const beside = (sb, name) => join(dirname(sb.dropIn), name);
  const writeOurs = (sb) => {
    const ours = "[Service]\nExecStart=\nExecStart=/usr/sbin/bluetoothd --noplugin=autopair\n";
    mkdirSync(dirname(sb.dropIn), { recursive: true });
    writeFileSync(sb.dropIn, ours);
    return ours;
  };

  it("leaves Bluetooth alone, and names the file, when another drop-in sets ExecStart", () => {
    const sb = sandbox({
      bluetoothExecStart: "/usr/libexec/bluetooth/bluetoothd",
      bluetoothDropIns: {
        "override.conf":
          "[Service]\nExecStart=\nExecStart=/usr/libexec/bluetooth/bluetoothd --experimental\n",
      },
    });
    const other = beside(sb, "override.conf");
    const r = run(sb, ["install"]);
    expect(r.status).toBe(0);
    expect(r.stderr).toContain(
      `could not switch off bluetoothd's autopair plugin — ${other} also sets bluetooth.service's ExecStart; left as it is`,
    );
    expect(existsSync(sb.dropIn)).toBe(false);
    const log = calls(sb);
    expect(log.filter((c) => c.endsWith(sb.dropIn))).toEqual([]);
    expect(log).not.toContain("systemctl daemon-reload");
    expect(log).not.toContain("systemctl restart bluetooth");
    expect(composeCalls(sb)).toContainEqual(expect.stringMatching(/^up -d --remove-orphans\b/));
  });

  // The same message whichever of the two files comes first in the listing.
  const leftAsItIs = (sb, other, sets, depends) =>
    `waitron.sh: left Bluetooth as it is — ${other} ${sets}, and ${sb.dropIn} from an earlier install is still there, so which command bluetoothd runs ${depends} on both files ('systemctl cat bluetooth' shows them); to keep only ${other}'s command, delete ${sb.dropIn}, then run 'systemctl daemon-reload' and 'systemctl restart bluetooth'`;
  const override = "[Service]\nExecStart=\nExecStart=/usr/sbin/bluetoothd -E\n";

  for (const name of ["override.conf", "zz-override.conf"]) {
    it(`keeps a drop-in an earlier install wrote, and says both files decide the command, when ${name} also sets ExecStart`, () => {
      const sb = sandbox({
        bluetoothExecStart: "/usr/libexec/bluetooth/bluetoothd",
        bluetoothDropIns: { [name]: override },
      });
      const ours = writeOurs(sb);
      const other = beside(sb, name);
      const r = run(sb, ["install"]);
      expect(r.status).toBe(0);
      expect(r.stderr).toContain(
        `${leftAsItIs(sb, other, "also sets bluetooth.service's ExecStart", "depends")}\n`,
      );
      expect(r.stderr).not.toContain("could not switch off");
      expect(readFileSync(sb.dropIn, "utf8")).toBe(ours);
      const log = calls(sb);
      expect(log.filter((c) => c.endsWith(sb.dropIn))).toEqual([]);
      expect(log).not.toContain("systemctl daemon-reload");
      expect(log).not.toContain("systemctl restart bluetooth");
    });
  }

  // Root reads a file whatever its mode, so the case cannot make an unreadable one there.
  it.skipIf(process.getuid?.() === 0)(
    "keeps a drop-in an earlier install wrote, and says both files may decide the command, when another drop-in cannot be read",
    () => {
      const sb = sandbox({
        bluetoothExecStart: "/usr/libexec/bluetooth/bluetoothd",
        bluetoothDropIns: { "override.conf": override },
      });
      const ours = writeOurs(sb);
      const other = beside(sb, "override.conf");
      chmodSync(other, 0o000);
      const r = run(sb, ["install"]);
      expect(r.status).toBe(0);
      expect(r.stderr).toContain(
        `${leftAsItIs(sb, other, "could not be read and may set bluetooth.service's ExecStart", "may depend")}\n`,
      );
      expect(readFileSync(sb.dropIn, "utf8")).toBe(ours);
      const log = calls(sb);
      expect(log.filter((c) => c.endsWith(sb.dropIn))).toEqual([]);
      expect(log).not.toContain("systemctl daemon-reload");
      expect(log).not.toContain("systemctl restart bluetooth");
    },
  );

  // Root reads a file whatever its mode, so the case cannot make an unreadable one there.
  it.skipIf(process.getuid?.() === 0)(
    "leaves Bluetooth alone when it cannot read another drop-in, and says so",
    () => {
      const sb = sandbox({
        bluetoothExecStart: "/usr/libexec/bluetooth/bluetoothd",
        bluetoothDropIns: { "secret.conf": "[Service]\nExecStart=\nExecStart=/bin/true\n" },
      });
      const other = beside(sb, "secret.conf");
      chmodSync(other, 0o000);
      const r = run(sb, ["install"]);
      expect(r.status).toBe(0);
      expect(r.stderr).toContain(`could not read ${other}`);
      expect(existsSync(sb.dropIn)).toBe(false);
      expect(calls(sb)).not.toContain("systemctl restart bluetooth");
    },
  );

  it("writes its drop-in when the other drop-ins set no ExecStart, and ignores its own", () => {
    const sb = sandbox({
      bluetoothExecStart: "/usr/libexec/bluetooth/bluetoothd",
      bluetoothDropIns: { "limits.conf": "[Service]\nLimitNOFILE=4096\n" },
    });
    writeOurs(sb);
    const r = run(sb, ["install"]);
    expect(r.status).toBe(0);
    expect(r.stderr).not.toContain("autopair");
    expect(
      readFileSync(sb.dropIn, "utf8").endsWith(dropInFor("/usr/libexec/bluetooth/bluetoothd")),
    ).toBe(true);
    const log = calls(sb);
    expect(log).toContain("systemctl daemon-reload");
    expect(log).toContain("systemctl restart bluetooth");
  });

  it("carries on with the install when Bluetooth will not restart, and says so", () => {
    const sb = sandbox({
      bluetoothExecStart: "/usr/libexec/bluetooth/bluetoothd",
      bluetoothRestartFail: true,
    });
    const r = run(sb, ["install"]);
    expect(r.status).toBe(0);
    expect(r.stderr).toContain("could not switch off bluetoothd's autopair plugin");
    // The restart without the drop-in failed too, so Bluetooth may be down: say so, and how to recover.
    expect(r.stderr).toContain("Bluetooth may be stopped");
    expect(r.stderr).toContain("systemctl restart bluetooth");
    expect(composeCalls(sb)).toContainEqual(expect.stringMatching(/^up -d --remove-orphans\b/));
  });

  it("removes a drop-in Bluetooth would not restart with, so the next install tries again", () => {
    const failed = sandbox({
      bluetoothExecStart: "/usr/libexec/bluetooth/bluetoothd",
      bluetoothRestartFail: "first",
    });
    const r = run(failed, ["install"]);
    expect(r.status).toBe(0);
    expect(existsSync(failed.dropIn)).toBe(false);
    // After the failed restart: remove the drop-in, reload, restart again — in that order.
    const log = calls(failed);
    const failedRestart = log.indexOf("systemctl restart bluetooth");
    const removed = log.indexOf(`rm -f ${failed.dropIn}`);
    const reloaded = log.lastIndexOf("systemctl daemon-reload");
    const restarted = log.lastIndexOf("systemctl restart bluetooth");
    expect(removed).toBeGreaterThan(failedRestart);
    expect(reloaded).toBeGreaterThan(removed);
    expect(restarted).toBeGreaterThan(reloaded);
    // That second restart worked, so there is no warning that Bluetooth may be down.
    expect(r.stderr).not.toContain("Bluetooth may be stopped");

    const retried = sandbox({ bluetoothExecStart: "/usr/libexec/bluetooth/bluetoothd" });
    writeFileSync(retried.log, "");
    // The same directory the failed run left: nothing there, so this install writes and restarts.
    retried.env.WAITRON_TEST_HOST_ROOT = failed.root;
    retried.env.WT_SANDBOX = failed.root;
    expect(run(retried, ["install"]).status).toBe(0);
    expect(existsSync(failed.dropIn)).toBe(true);
    expect(calls(retried)).toContain("systemctl restart bluetooth");
  });

  it("carries on with the install when it cannot make a temporary file, and says so", () => {
    const sb = sandbox({
      bluetoothExecStart: "/usr/libexec/bluetooth/bluetoothd",
      mktempFail: "waitron-noautopair",
    });
    const r = run(sb, ["install"]);
    expect(r.status).toBe(0);
    expect(r.stderr).toContain("could not switch off bluetoothd's autopair plugin");
    expect(existsSync(sb.dropIn)).toBe(false);
    expect(composeCalls(sb)).toContainEqual(expect.stringMatching(/^up -d --remove-orphans\b/));
  });
});

describe("waitron.sh install and the host's time synchronisation", () => {
  const calls = (sb) => readFileSync(sb.log, "utf8").trimEnd().split("\n");

  it("asks the system to keep its clock in step, and says so", () => {
    const sb = sandbox();
    const r = run(sb, ["install"]);
    expect(r.status).toBe(0);
    const log = calls(sb);
    const asked = log.indexOf("timedatectl set-ntp true");
    expect(asked).toBeGreaterThanOrEqual(0);
    expect(r.stdout).toContain("asked the system to keep its clock in step with internet time");
    const up = log.findIndex((c) => /^docker compose .*\bup -d\b/.test(c));
    expect(up).toBeGreaterThan(asked);
  });

  it("carries on, and says what that means, when the system cannot switch it on", () => {
    const sb = sandbox({ timedatectlFail: true });
    const r = run(sb, ["install"]);
    expect(r.status).toBe(0);
    expect(r.stderr).toContain("could not switch on the system's time synchronisation");
    expect(r.stderr).toContain("Unless another time service runs on this machine");
    expect(composeCalls(sb)).toContainEqual(expect.stringMatching(/^up -d\b/));
  });

  const timesyncdRestarts = (sb) =>
    calls(sb).filter((c) => c === "systemctl try-restart systemd-timesyncd");

  it("keeps the hardware clock in UTC before switching synchronisation on, and says so", () => {
    const sb = sandbox();
    const r = run(sb, ["install"]);
    expect(r.status).toBe(0);
    const log = calls(sb);
    const asked = log.indexOf("timedatectl set-local-rtc 0");
    expect(asked).toBeGreaterThanOrEqual(0);
    expect(log.indexOf("timedatectl set-ntp true")).toBeGreaterThan(asked);
    expect(r.stdout).toContain(
      "configured the system to keep the hardware clock in UTC, so the kernel copies the time into it while the system clock is synchronised",
    );
    const up = log.findIndex((c) => /^docker compose .*\bup -d\b/.test(c));
    expect(up).toBeGreaterThan(asked);
    // Already in UTC: the time service that is running read that when it started.
    expect(timesyncdRestarts(sb)).toEqual([]);
  });

  it("restarts a running systemd-timesyncd after switching a hardware clock kept in local time to UTC", () => {
    const sb = sandbox({ localRtc: "yes" });
    const r = run(sb, ["install"]);
    expect(r.status).toBe(0);
    const log = calls(sb);
    const switched = log.indexOf("timedatectl set-local-rtc 0");
    const restarted = log.indexOf("systemctl try-restart systemd-timesyncd");
    const read = log.indexOf("timedatectl show -p LocalRTC --value");
    expect(read).toBeGreaterThanOrEqual(0);
    expect(read).toBeLessThan(switched);
    expect(restarted).toBeGreaterThan(switched);
    expect(timesyncdRestarts(sb)).toHaveLength(1);
    expect(r.stderr).not.toContain("systemd-timesyncd");
  });

  it("leaves systemd-timesyncd alone, and says nothing of it, on a system that has none", () => {
    const sb = sandbox({ localRtc: "yes", timesyncdMissing: true });
    const r = run(sb, ["install"]);
    expect(r.status).toBe(0);
    expect(timesyncdRestarts(sb)).toEqual([]);
    expect(r.stderr).not.toContain("systemd-timesyncd");
    expect(r.stdout).toContain("configured the system to keep the hardware clock in UTC");
  });

  it("carries on, and says what that means, when systemd-timesyncd cannot be restarted", () => {
    const sb = sandbox({ localRtc: "yes", timesyncdRestartFail: true });
    const r = run(sb, ["install"]);
    expect(r.status).toBe(0);
    expect(r.stderr).toContain("could not restart systemd-timesyncd");
    expect(r.stderr).toContain("run 'systemctl restart systemd-timesyncd' as root");
    expect(r.stdout).toContain("asked the system to keep its clock in step with internet time");
    expect(composeCalls(sb)).toContainEqual(expect.stringMatching(/^up -d\b/));
  });

  it("carries on, and says what that means, when the hardware clock cannot be set to UTC", () => {
    const sb = sandbox({ localRtcFail: true, localRtc: "yes" });
    const r = run(sb, ["install"]);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("asked the system to keep its clock in step with internet time");
    expect(r.stderr).toContain("could not set the hardware clock to keep UTC");
    expect(r.stderr).toContain("run 'timedatectl set-local-rtc 0' as root");
    expect(timesyncdRestarts(sb)).toEqual([]);
    expect(composeCalls(sb)).toContainEqual(expect.stringMatching(/^up -d\b/));
  });

  it("leaves time synchronisation alone on reset", () => {
    const sb = sandbox();
    installedBox(sb);
    expect(run(sb, ["reset", "--yes"]).status).toBe(0);
    expect(calls(sb).filter((c) => c.startsWith("timedatectl"))).toEqual([]);
  });

  it("refuses a production reset install before touching the clock", () => {
    const sb = sandbox({ tradingEnv: "WAITRON_ENV=production" });
    installedBox(sb);
    const r = run(sb, ["--reset", "--yes", "install", "my-branch"]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/PRODUCTION/);
    expect(calls(sb).filter((c) => c.startsWith("timedatectl"))).toEqual([]);
  });
});

describe("waitron.sh install and the box's host service", () => {
  const calls = (sb) => readFileSync(sb.log, "utf8").trimEnd().split("\n");
  const env = (sb) => readFileSync(join(sb.boxDir, ".env"), "utf8");
  const raw = (ref, file) =>
    `https://raw.githubusercontent.com/clintongormley/waitron/${ref}/deploy/box/${file}`;
  const FILES = ["waitron-box.sh", "waitron-box.socket", "waitron-box@.service"];
  const touchesService = (log) =>
    log.filter(
      (c) =>
        c.startsWith("getent ") ||
        c.startsWith("groupadd ") ||
        c.includes("waitron-box") ||
        c.includes("/deploy/box/"),
    );
  const declined = (sb, r) => {
    expect(r.status).toBe(0);
    const log = calls(sb);
    expect(log.filter((c) => c.startsWith("groupadd "))).toEqual([]);
    expect(log.filter((c) => c.startsWith("install ") && c.includes("waitron-box"))).toEqual([]);
    expect(log).not.toContain("systemctl enable --now waitron-box.socket");
    expect(env(sb)).not.toContain("WAITRON_BOX_SOCKET_DIR");
    expect(r.stderr.split("\n").filter((l) => l.includes("clock service"))).toHaveLength(1);
    expect(r.stderr).toContain("cannot set this machine's clock");
    expect(composeCalls(sb)).toContainEqual(expect.stringMatching(/^up -d\b/));
  };

  it("creates the group, installs the ref's three files, starts the socket, and names it in .env before starting", () => {
    const sb = sandbox({ systemd: true });
    const r = run(sb, ["install", "my-branch"]);
    expect(r.status).toBe(0);
    const log = calls(sb);
    const fetched = FILES.map((f) =>
      log.findIndex((c) => c.startsWith("curl ") && c.split(" ").includes(raw("my-branch", f))),
    );
    const grouped = log.indexOf("groupadd --system --gid 10001 waitron-box");
    const installed = [
      ["0755", join(sb.root, "usr/local/lib/waitron", "waitron-box.sh")],
      ["0644", join(sb.root, "etc/systemd/system", "waitron-box.socket")],
      ["0644", join(sb.root, "etc/systemd/system", "waitron-box@.service")],
    ].map(([mode, dest]) =>
      log.findIndex(
        (c) => c.startsWith(`install -m ${mode} -o root -g root `) && c.endsWith(` ${dest}`),
      ),
    );
    const reloaded = log.lastIndexOf("systemctl daemon-reload");
    const enabled = log.indexOf("systemctl enable --now waitron-box.socket");
    const up = log.findIndex((c) => /^docker compose .*\bup -d\b/.test(c));
    for (const i of [...fetched, grouped, ...installed]) expect(i).toBeGreaterThanOrEqual(0);
    expect(Math.min(...installed)).toBeGreaterThan(Math.max(...fetched, grouped));
    expect(reloaded).toBeGreaterThan(Math.max(...installed));
    expect(enabled).toBeGreaterThan(reloaded);
    expect(up).toBeGreaterThan(enabled);
    expect(statSync(join(sb.root, "usr/local/lib/waitron", "waitron-box.sh")).mode & 0o777).toBe(
      0o755,
    );
    expect(statSync(join(sb.root, "etc/systemd/system", "waitron-box.socket")).mode & 0o777).toBe(
      0o644,
    );
    expect(statSync(join(sb.root, "etc/systemd/system", "waitron-box@.service")).mode & 0o777).toBe(
      0o644,
    );
    expect(env(sb)).toMatch(/^WAITRON_BOX_SOCKET_DIR=\/run\/waitron-box$/m);
    expect(r.stdout).toContain("installed the box's clock service");
    expect(r.stdout).toContain("Shut down this box can switch off this machine");
  });

  it("uses a waitron-box group that already has number 10001", () => {
    const sb = sandbox({ systemd: true, groups: "waitron-box:x:10001:" });
    expect(run(sb, ["install"]).status).toBe(0);
    const log = calls(sb);
    expect(log.filter((c) => c.startsWith("groupadd "))).toEqual([]);
    expect(log).toContain("systemctl enable --now waitron-box.socket");
    expect(env(sb)).toMatch(/^WAITRON_BOX_SOCKET_DIR=\/run\/waitron-box$/m);
  });

  it("installs no service when the waitron-box group has another number", () => {
    const sb = sandbox({ systemd: true, groups: "waitron-box:x:10002:" });
    writeFileSync(join(sb.boxDir, ".env"), "WAITRON_BOX_SOCKET_DIR=/run/waitron-box\n");
    const r = run(sb, ["install"]);
    declined(sb, r);
    expect(r.stderr).toContain(
      "the group waitron-box already exists with number 10002, and the clock service needs 10001",
    );
  });

  it("installs no service, and shares no group, when number 10001 belongs to another group", () => {
    const sb = sandbox({ systemd: true, groups: "staff2:x:10001:" });
    writeFileSync(join(sb.boxDir, ".env"), "WAITRON_BOX_SOCKET_DIR=/run/waitron-box\n");
    const r = run(sb, ["install"]);
    declined(sb, r);
    expect(r.stderr).toContain("group number 10001 already belongs to staff2");
  });

  it("names no socket, and says what that means, when the socket will not start", () => {
    const sb = sandbox({ systemd: true, boxEnableFail: true });
    writeFileSync(join(sb.boxDir, ".env"), "WAITRON_BOX_SOCKET_DIR=/run/waitron-box\n");
    const r = run(sb, ["install"]);
    expect(r.status).toBe(0);
    expect(calls(sb)).toContain("systemctl enable --now waitron-box.socket");
    expect(env(sb)).not.toContain("WAITRON_BOX_SOCKET_DIR");
    expect(r.stderr).toContain("could not set up the box's clock service");
    expect(r.stderr).toContain("cannot set this machine's clock");
    expect(composeCalls(sb)).toContainEqual(expect.stringMatching(/^up -d\b/));
  });

  it("restarts a running socket whose file an update changed, and only then", () => {
    const changed = sandbox({ systemd: true });
    writeFileSync(
      join(changed.root, "etc/systemd/system", "waitron-box.socket"),
      "[Socket]\nold\n",
    );
    expect(run(changed, ["install"]).status).toBe(0);
    const log = calls(changed);
    expect(log.indexOf("systemctl restart waitron-box.socket")).toBeGreaterThan(
      log.indexOf("systemctl enable --now waitron-box.socket"),
    );
    const same = sandbox({ systemd: true });
    // The curl stand-in serves every box file as this one line.
    writeFileSync(join(same.root, "etc/systemd/system", "waitron-box.socket"), "stub\n");
    expect(run(same, ["install"]).status).toBe(0);
    expect(calls(same)).toContain("systemctl enable --now waitron-box.socket");
    expect(calls(same)).not.toContain("systemctl restart waitron-box.socket");
    const first = sandbox({ systemd: true });
    expect(run(first, ["install"]).status).toBe(0);
    expect(calls(first)).not.toContain("systemctl restart waitron-box.socket");
  });

  describe("the USB drive module", () => {
    const MODULES =
      /^BOX_STORAGE_MODULES="([^"]+)"$/m.exec(readFileSync(SCRIPT, "utf8"))?.[1]?.split(" ") ?? [];
    const DRIVES = "WAITRON_BOX_DRIVES_MOUNT=/run/waitron-drives:/run/waitron-drives:ro,rslave";
    const OTHERS = ["name-tag-host", "network-host", "network-manager", "network-change"];
    const OTHERS_TOO = ["disk-start", "disk-recovery-key", "preboot", "disk-state"];
    const CANNOT = "Waitron cannot see USB drives plugged into this machine";
    // A node where systemd's service PATH looks, as on a host with Debian's nodejs package.
    const withServiceNode = (sb, dir = "usr/bin") => {
      mkdirSync(join(sb.root, dir), { recursive: true });
      symlinkSync(process.execPath, join(sb.root, dir, "node"));
      return sb;
    };
    const storage = (sb) => join(sb.root, "host/box/storage");
    const sets = (sb) =>
      readdirSync(join(sb.root, "host/box"))
        .filter((name) => name === "storage" || name.startsWith(".storage"))
        .sort();
    // A later install on the running box is a checked upgrade, which fetches by the resolved commit.
    const SECOND = "2".repeat(40);
    const THIRD = "3".repeat(40);
    const source = (ref, module) =>
      `source:https://raw.githubusercontent.com/clintongormley/waitron/${ref}/scripts/box/${module}\n`;

    it.each([
      ["a first install", false],
      ["a checked upgrade", true],
    ])(
      "%s copies storage-host.mjs and its imports into a folder of their own, and names the drives once the socket started",
      (_, upgrade) => {
        expect(MODULES).toContain("storage-host.mjs");
        const sb = sandbox({ systemd: true });
        if (upgrade) installedBox(sb);
        else withServiceNode(sb);
        const r = run(sb, ["install", "my-branch"], upgrade ? { WAITRON_SH_REFRESHED: "1" } : {});
        expect(r.status, r.stderr).toBe(0);
        const log = calls(sb);
        const box = join(sb.root, "host/box");
        const enabled = log.indexOf("systemctl enable --now waitron-box.socket");
        expect(enabled).toBeGreaterThanOrEqual(0);
        expect(lstatSync(storage(sb)).isSymbolicLink()).toBe(true);
        const live = join(box, readlinkSync(storage(sb)));
        expect(live).toMatch(/\/box\/\.storage\.[^/]+$/);
        for (const module of MODULES) {
          const dest = join(live, module);
          expect(readFileSync(dest, "utf8")).toMatch(
            new RegExp(
              `^source:https://raw\\.githubusercontent\\.com/clintongormley/waitron/[^/]+/scripts/box/${module}\\n$`,
            ),
          );
          expect(statSync(dest).mode & 0o777).toBe(0o644);
          const at = log.findIndex(
            (c) => c.startsWith("install -m 0644 -o root -g root ") && c.endsWith(` ${dest}`),
          );
          expect(at, module).toBeGreaterThan(enabled);
        }
        expect(statSync(live).mode & 0o777).toBe(0o755);
        for (const other of [...OTHERS, ...OTHERS_TOO]) {
          expect(existsSync(join(box, `${other}.mjs`)), other).toBe(false);
          expect(existsSync(join(live, `${other}.mjs`)), other).toBe(false);
          expect(
            log.some((c) => c.startsWith("curl ") && c.includes(`/scripts/box/${other}.mjs`)),
          ).toBe(false);
        }
        for (const module of MODULES) {
          expect(
            log.some(
              (c) =>
                c.startsWith("install -m 0644 -o root -g root ") &&
                c.endsWith(` ${join(box, module)}`),
            ),
            module,
          ).toBe(false);
        }
        expect(env(sb).split("\n")).toContain(DRIVES);
        expect(r.stdout).toContain("Waitron can see USB drives plugged into this machine");
        expect(r.stdout).toContain("installed the box's USB drive module");
      },
    );

    it.each(["usr/local/bin", "usr/bin", "usr/sbin", "usr/local/sbin"])(
      "names the drives when the only node is in %s, where systemd looks",
      (dir) => {
        const sb = withServiceNode(sandbox({ systemd: true }), dir);
        expect(run(sb, ["install"]).status).toBe(0);
        expect(env(sb).split("\n")).toContain(DRIVES);
      },
    );

    it("names no drives, copies nothing and says what brings them when no node is there for the module", () => {
      const sb = sandbox({ systemd: true });
      writeFileSync(join(sb.boxDir, ".env"), `${DRIVES}\n`);
      mkdirSync(join(sb.root, "bin"), { recursive: true });
      symlinkSync(process.execPath, join(sb.root, "bin/node"));
      const r = run(sb, ["install"]);
      expect(r.status).toBe(0);
      expect(env(sb)).toMatch(/^WAITRON_BOX_SOCKET_DIR=\/run\/waitron-box$/m);
      expect(env(sb)).not.toContain("WAITRON_BOX_DRIVES_MOUNT");
      expect(existsSync(storage(sb))).toBe(false);
      expect(r.stderr).toContain(CANNOT);
      expect(r.stderr).toContain("checked upgrade");
      expect(r.stdout).not.toContain("Waitron can see USB drives");
    });

    it("a failure on the last module leaves the previous set whole and names no drives", () => {
      const sb = withServiceNode(sandbox({ systemd: true }));
      expect(run(sb, ["install", "first-ref"]).status).toBe(0);
      const before = readlinkSync(storage(sb));
      const last = MODULES.at(-1);
      const r = run(sb, ["install", "second-ref"], {
        WT_INSTALL_FAIL: `/${last}`,
        WT_REF_SHA: SECOND,
      });
      expect(r.status, r.stderr).toBe(0);
      expect(readlinkSync(storage(sb))).toBe(before);
      for (const module of MODULES) {
        expect(readFileSync(join(storage(sb), module), "utf8")).toBe(source("first-ref", module));
      }
      expect(sets(sb)).toEqual([before, "storage"].sort());
      expect(env(sb)).not.toContain("WAITRON_BOX_DRIVES_MOUNT");
      expect(r.stderr).toContain(CANNOT);
    });

    it("a later install switches to the whole new set and removes the set replaced before it", () => {
      const sb = withServiceNode(sandbox({ systemd: true }));
      expect(run(sb, ["install", "first-ref"]).status).toBe(0);
      const first = readlinkSync(storage(sb));
      expect(run(sb, ["install", "second-ref"], { WT_REF_SHA: SECOND }).status).toBe(0);
      const second = readlinkSync(storage(sb));
      expect(second).not.toBe(first);
      for (const module of MODULES) {
        expect(readFileSync(join(storage(sb), module), "utf8")).toBe(source(SECOND, module));
      }
      expect(sets(sb)).toEqual([first, second, "storage"].sort());
      expect(run(sb, ["install", "third-ref"], { WT_REF_SHA: THIRD }).status).toBe(0);
      expect(sets(sb)).toEqual([second, readlinkSync(storage(sb)), "storage"].sort());
      expect(env(sb).split("\n")).toContain(DRIVES);
    });

    it("names no drives when the socket will not start", () => {
      const sb = withServiceNode(sandbox({ systemd: true, boxEnableFail: true }));
      writeFileSync(join(sb.boxDir, ".env"), `${DRIVES}\n`);
      expect(run(sb, ["install"]).status).toBe(0);
      expect(env(sb)).not.toContain("WAITRON_BOX_DRIVES_MOUNT");
      expect(existsSync(storage(sb))).toBe(false);
    });

    it("names no drives on a host without systemd", () => {
      const sb = withServiceNode(sandbox());
      writeFileSync(join(sb.boxDir, ".env"), `${DRIVES}\n`);
      expect(run(sb, ["install"]).status).toBe(0);
      expect(env(sb)).not.toContain("WAITRON_BOX_DRIVES_MOUNT");
    });

    it("keeps the clock service but names no drives, and says so, when a module cannot be fetched", () => {
      const sb = withServiceNode(sandbox({ systemd: true }));
      writeFileSync(join(sb.boxDir, ".env"), `${DRIVES}\n`);
      const r = run(sb, ["install"], { WT_DRIVER_MISSING: "/scripts/box/wifi-record.mjs" });
      expect(r.status).toBe(0);
      expect(env(sb)).toMatch(/^WAITRON_BOX_SOCKET_DIR=\/run\/waitron-box$/m);
      expect(env(sb)).not.toContain("WAITRON_BOX_DRIVES_MOUNT");
      expect(existsSync(storage(sb))).toBe(false);
      expect(r.stderr).toContain(CANNOT);
    });
  });

  it("installs nothing, and names no socket, on a host without systemd", () => {
    const sb = sandbox();
    writeFileSync(join(sb.boxDir, ".env"), "WAITRON_BOX_SOCKET_DIR=/run/waitron-box\n");
    const r = run(sb, ["install"]);
    expect(r.status).toBe(0);
    expect(touchesService(calls(sb))).toEqual([]);
    expect(env(sb)).not.toContain("WAITRON_BOX_SOCKET_DIR");
    expect(r.stdout).toContain("no systemd on this host");
  });

  it("leaves the service and its group alone on reset", () => {
    const sb = sandbox({ systemd: true });
    installedBox(sb);
    expect(run(sb, ["reset", "--yes"]).status).toBe(0);
    expect(touchesService(calls(sb))).toEqual([]);
  });

  it("refuses a production reset install before touching the service", () => {
    const sb = sandbox({ systemd: true, tradingEnv: "WAITRON_ENV=production" });
    installedBox(sb);
    const r = run(sb, ["--reset", "--yes", "install", "my-branch"]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/PRODUCTION/);
    expect(touchesService(calls(sb))).toEqual([]);
  });
});

describe("waitron.sh install deletes the images the box ran before", () => {
  const removals = (sb) => loggedCalls(sb).filter((c) => c.startsWith("docker image rm"));

  it("on the classic store, deletes the old images once the new box is healthy, and says so", () => {
    const sb = sandbox({ oldImages: true });
    const r = run(sb, ["install"]);
    expect(r.status, r.stderr).toBe(0);
    const calls = loggedCalls(sb);
    const lastProbe = calls.findLastIndex((c) => c.startsWith("compose ps --format"));
    expect(lastProbe).toBeGreaterThanOrEqual(0);
    expect(calls.indexOf("docker image rm sha256:old-app")).toBeGreaterThan(lastProbe);
    expect(calls.indexOf("docker image rm sha256:old-agent")).toBeGreaterThan(lastProbe);
    expect(calls.indexOf("docker image rm sha256:old-tunnel")).toBeGreaterThan(lastProbe);
    expect(r.stdout).toContain("deleted the image this box ran before the upgrade (old-app)");
  });

  it("keeps the old images when the new box does not come up healthy", () => {
    const sb = sandbox({ oldImages: true, dockerPs: "unhealthy" });
    const r = run(sb, ["install"], { WAITRON_TEST_HEALTH_TRIES: "1" });
    expect(r.status).not.toBe(0);
    expect(removals(sb)).toEqual([]);
  });

  it("deletes nothing when the box runs the same images as before", () => {
    const sb = sandbox();
    const r = run(sb, ["install"]);
    expect(r.status, r.stderr).toBe(0);
    expect(removals(sb)).toEqual([]);
  });

  it("deletes nothing on a first install", () => {
    const sb = sandbox();
    const r = run(sb, ["install"], { WT_NO_CONTAINERS: "before" });
    expect(r.status, r.stderr).toBe(0);
    expect(removals(sb)).toEqual([]);
  });

  it("on the containerd store, where the old images are already gone, deletes nothing and says nothing", () => {
    const sb = sandbox({ oldImages: true, imageStore: "containerd" });
    const r = run(sb, ["install"]);
    expect(r.status, r.stderr).toBe(0);
    expect(removals(sb)).toEqual([]);
    expect(loggedCalls(sb).filter((c) => c.includes("prune"))).toEqual([]);
    expect(r.stdout).not.toContain("deleted the image");
    expect(r.stderr).not.toMatch(/image/i);
  });

  it("carries on, and says so, when an old image cannot be deleted", () => {
    const sb = sandbox({ oldImages: true, rmiFail: true });
    const r = run(sb, ["install"]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).toContain(
      "could not delete the image this box ran before the upgrade, sha256:old-app",
    );
    expect(r.stdout).toContain("https://waitron.local/setup/trust");
  });

  it("records the old images before --reset install takes the box down", () => {
    const sb = sandbox({ oldImages: true });
    installedBox(sb);
    const r = run(sb, ["--reset", "--yes", "install"]);
    expect(r.status, r.stderr).toBe(0);
    const calls = loggedCalls(sb);
    const up = calls.findIndex((c) => /^compose up -d\b/.test(c));
    expect(up).toBeGreaterThanOrEqual(0);
    expect(calls.indexOf("docker image rm sha256:old-app")).toBeGreaterThan(up);
    expect(calls.indexOf("docker image rm sha256:old-agent")).toBeGreaterThan(up);
  });

  it("reset deletes no image", () => {
    const sb = sandbox({ oldImages: true });
    installedBox(sb);
    const r = run(sb, ["reset", "--yes"]);
    expect(r.status, r.stderr).toBe(0);
    expect(removals(sb)).toEqual([]);
  });
});

describe("waitron.sh health check", () => {
  // "unhealthy" contains "healthy": the whole health value must match, not a substring.
  it("does not report an unhealthy container as ready", () => {
    const sb = sandbox({ dockerPs: "unhealthy" });
    const r = run(sb, ["install"], { WAITRON_TEST_HEALTH_TRIES: "1" });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/did not come up healthy/);
  });
  // Both cases below leave WAITRON_TEST_HEALTH_TRIES alone, so they run the try count the script
  // ships, and both assert the probe COUNT — the status and the message alone are satisfied by a
  // child that never retries at all.
  const SHIPPED_TRIES = readFileSync(SCRIPT, "utf8").match(/WAITRON_TEST_HEALTH_TRIES:-(\d+)/)[1];
  const probes = (sb) => readFileSync(`${sb.log}.probes`, "utf8").trim();

  it("retries while the container has no health verdict yet, then succeeds", () => {
    const sb = sandbox({ dockerPsPending: 1 });
    const r = run(sb, ["install"]);
    expect(r.status).toBe(0);
    expect(probes(sb)).toBe("2");
    expect(r.stdout).toContain("https://waitron.local/email");
  });

  // This is the case that holds the spawn bound: delete `WAITRON_TEST_HEALTH_DELAY` from `run()` and
  // the child retries for ~175s, so `spawnSync` kills it. The case above does NOT prove that.
  it("gives up with the unhealthy message after the shipped number of tries", () => {
    const sb = sandbox({ dockerPs: "starting" });
    const r = run(sb, ["install"]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/did not come up healthy/);
    expect(probes(sb)).toBe(SHIPPED_TRIES);
  });
});

describe("waitron.sh install preserves .env on a failed write", () => {
  // An emptied .env loses the image the box is pinned to, after which a bare `docker compose up -d`
  // moves the box onto the published `:main` with no error anywhere.
  it("leaves .env unchanged (the pinned image kept) when the atomic rename fails", () => {
    const sb = sandbox({ envWriteFail: true });
    writeFileSync(join(sb.boxDir, ".env"), "WAITRON_IMAGE=waitron:previous\n");
    // A branch install rewrites .env (env_set WAITRON_IMAGE); the rename fails.
    const r = run(sb, ["install", "my-branch"]);
    expect(r.status).not.toBe(0);
    const env = readFileSync(join(sb.boxDir, ".env"), "utf8");
    expect(env).toContain("WAITRON_IMAGE=waitron:previous");
    expect(env.length).toBeGreaterThan(0);
  });
});

describe("waitron.sh database_ahead advice", () => {
  // The try pin keeps these cases to one probe, so a failure here reads as the advice being wrong.
  it("tells a non-production box to reset", () => {
    const sb = sandbox({ dockerPs: "starting", aheadLogs: true });
    const r = run(sb, ["install"], { WAITRON_TEST_HEALTH_TRIES: "1" });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("in one step: 'waitron.sh --reset install [ref]'");
  });

  it("never tells a production box to reset", () => {
    const sb = sandbox({
      dockerPs: "starting",
      aheadLogs: true,
      tradingEnv: "WAITRON_ENV=production",
    });
    const r = run(sb, ["install"], { WAITRON_TEST_HEALTH_TRIES: "1" });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/install the version that wrote the database/i);
    expect(r.stderr).not.toMatch(/waitron\.sh (--reset|reset)\b/);
  });
});

function installedBox(sb) {
  writeFileSync(join(sb.boxDir, "compose.yml"), "name: waitron\n");
  writeFileSync(join(sb.boxDir, ".env"), "WAITRON_IMAGE=waitron:pinned\n");
}

describe("waitron.sh reset", () => {
  it.each([
    ["reset", "--yes"],
    ["--reset", "--yes", "install", "my-branch"],
  ])("stops the optional tunnel profile before resetting: %j", (...args) => {
    const sb = sandbox();
    installedBox(sb);
    const r = run(sb, args);
    expect(r.status).toBe(0);
    expect(readFileSync(sb.log + ".profiles", "utf8").trim()).toBe("staff-tunnel,practice-inbox");
  });
  it.each([
    ["reset", "--yes"],
    ["reset", "--all", "--yes"],
    ["--reset", "--yes", "install", "my-branch"],
    ["--reset", "--all", "--yes", "install", "my-branch"],
  ])("removes the old tunnel connections and upgrade permission on reset: %j", (...args) => {
    const sb = sandbox();
    installedBox(sb);
    const permission = sb.boxDir + ".upgrade-permission.json";
    writeFileSync(permission, JSON.stringify({ version: "1.2.3" }));
    const r = run(sb, args);
    expect(existsSync(permission)).toBe(false);
    expect(r.status).toBe(0);
    const calls = readFileSync(sb.log, "utf8");
    expect(calls).toMatch(/docker volume rm .*waitron_tunnel_control\b/);
    expect(calls).toMatch(/docker volume rm .*waitron_tunnel_keys\b/);
  });
  it("refuses when the box was never installed", () => {
    const sb = sandbox();
    const r = run(sb, ["reset", "--yes"]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/no box at/);
  });

  it("stops, naming install, when the folder holds compose.yml and Docker has no state volume", () => {
    const sb = sandbox();
    installedBox(sb);
    const r = run(sb, ["reset", "--yes"], { WT_STATE_VOLUME_ABSENT: "1" });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain(
      `waitron.sh: ${sb.boxDir} has a compose.yml but Docker has no waitron_state volume, so nothing was reset — run 'waitron.sh install'`,
    );
    expect(composeCalls(sb).filter((call) => /^(run|down|up)\b/.test(call))).toEqual([]);
    expect(loggedCalls(sb).filter((call) => call.startsWith("docker volume rm "))).toEqual([]);
  });

  it("still reads the box's mode when Docker cannot list its volumes", () => {
    const sb = sandbox({ readError: true });
    installedBox(sb);
    const r = run(sb, ["reset", "--yes"], { WT_VOLUME_LIST_FAIL: "1" });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("refusing to reset: this box is PRODUCTION");
    expect(composeCalls(sb)).toContainEqual(expect.stringMatching(/^run\b.*trading\.env/));
  });

  // `fetch_box_files` overwrites the installed compose.yml from the ref on EVERY install, so a box
  // upgrading past a change that retires a service meets a running container the new file no longer
  // declares, which a bare `up -d` or `down` leaves running. It is asked for on every lifecycle call
  // rather than once, so the NEXT retired service needs no new code.
  it("asks compose to remove orphans on every up and down it runs", () => {
    const sb = sandbox();
    installedBox(sb);
    const r = run(sb, ["reset", "--yes"]);
    expect(r.status).toBe(0);
    const lifecycle = composeCalls(sb).filter((call) => /^(up|down)\b/.test(call));
    // A reset takes the box down once and brings it up once; this also keeps the loop below from
    // checking nothing.
    expect(lifecycle.map((call) => call.split(" ")[0])).toEqual(["down", "up"]);
    for (const call of lifecycle) expect(call).toContain("--remove-orphans");
  });

  // Every throwaway container this script runs against the state volume runs the APP image, whose
  // ENTRYPOINT is `node /app/node-entry.js` (deploy/Dockerfile) — so an invocation that does not
  // override it has its arguments APPENDED to that entrypoint instead of reading the volume. A failed
  // trading.env read makes `is_production` fail CLOSED, so a demo box would refuse every reset as
  // production.
  it("overrides the image entrypoint on every container it runs against the state volume", () => {
    const sb = sandbox({ tradingEnv: "__ABSENT__" });
    installedBox(sb);
    const r = run(sb, ["reset", "--yes"]);
    expect(r.status).toBe(0);
    // `docker compose run`, not a bare `docker run`: compose resolves the image from the box's own
    // .env, so the helper is whichever image the box is actually running.
    const reads = composeCalls(sb).filter((call) => /trading\.env|-name tls/.test(call));
    // Both reads, or the filter has gone blind and the loop below would check nothing.
    expect(reads).toHaveLength(2);
    for (const read of reads) expect(read).toMatch(/^run\b.*--entrypoint /);
  });

  it("removes the transient volumes, empties state except tls and the confirmation records, keeps .env", () => {
    const sb = sandbox();
    installedBox(sb);
    const r = run(sb, ["reset", "--yes"]);
    expect(r.status).toBe(0);
    const calls = readFileSync(sb.log, "utf8");
    expect(calls.indexOf("module-records handover problem-reports")).toBeGreaterThan(0);
    expect(calls.indexOf("module-records handover problem-reports")).toBeLessThan(
      calls.indexOf("docker volume rm"),
    );
    for (const v of ["logs", "backups", "mailpit", "print_agent"]) {
      expect(calls).toMatch(new RegExp(`docker volume rm .*waitron_${v}\\b`));
    }
    expect(calls).not.toMatch(/docker volume rm .*waitron_state\b/);
    expect(calls).not.toMatch(/docker volume rm .*waitron_media\b/);
    // The retired cluster's volume is deliberately left on disk, not removed: no
    // backwards-compatibility code before production (CLAUDE.md §3), and a stranded volume costs
    // disk and nothing else.
    expect(calls).not.toMatch(/docker volume rm .*waitron_db\b/);
    const compose = composeCalls(sb);
    expect(compose).toContainEqual(
      expect.stringMatching(
        /^run\b.*--entrypoint sh app -c find "\$\{WAITRON_STATE_DIR:\?\}" .*! -name tls/,
      ),
    );
    expect(readFileSync(join(sb.boxDir, ".env"), "utf8")).toContain("WAITRON_IMAGE=waitron:pinned");
    expect(compose).toContainEqual(expect.stringMatching(/^up -d\b/));
  });

  // Weaker than its name: under the stubbed docker it can only match the command's text. The next
  // case runs the command itself.
  it("a plain reset's state clean-up spares the choice records and the set-aside folder", () => {
    const sb = sandbox();
    installedBox(sb);
    const r = run(sb, ["reset", "--yes"]);
    expect(r.status).toBe(0);
    expect(composeCalls(sb)).toContainEqual(
      expect.stringMatching(
        /^run\b.*-c find "\$\{WAITRON_STATE_DIR:\?\}" .*! -name tls ! -name records /,
      ),
    );
  });

  function resetCommands() {
    const script = readFileSync(SCRIPT, "utf8");
    const archive = script.match(
      /-c '(set -e; umask 077; root=[^']*module-records handover problem-reports;[^']*cp -R [^']*)'/,
    );
    const wipe = script.match(/-c '(find "\$\{WAITRON_STATE_DIR:\?\}"[^']*)'/);
    expect(archive).not.toBeNull();
    expect(wipe).not.toBeNull();
    expect(archive.index).toBeLessThan(wipe.index);
    return archive[1] + "\n" + wipe[1];
  }

  it("the reset's state clean-up keeps tls/ and records/ and removes the rest", () => {
    const command = resetCommands();
    const state = mkdtempSync(join(tmpdir(), "waitron-sh-state-"));
    dirs.push(state);
    mkdirSync(join(state, "tls"));
    writeFileSync(join(state, "tls", "ca.pem"), "ca");
    writeFileSync(join(state, "first-setup-start-again.json"), "{}");
    mkdirSync(join(state, "first-setup-start-again-confirmations"));
    writeFileSync(join(state, "first-setup-start-again-confirmations", "one.json"), "{}");
    mkdirSync(join(state, "records/choices"), { recursive: true });
    writeFileSync(join(state, "records/choices/one.json"), "{}");
    mkdirSync(join(state, "records/set-aside/x"), { recursive: true });
    mkdirSync(join(state, "first-setup-start-again-choices"));
    writeFileSync(join(state, "first-setup-start-again-choices/old.json"), "{}");
    mkdirSync(join(state, "flows/setup"), { recursive: true });
    writeFileSync(join(state, "flows/setup/record.json"), "{}");
    writeFileSync(join(state, "trading.env"), "WAITRON_ENV=preproduction\n");
    writeFileSync(join(state, ".leftover"), "x");
    const r = spawnSync("sh", ["-c", command], {
      encoding: "utf8",
      env: { PATH: process.env.PATH, WAITRON_STATE_DIR: state },
      timeout: 10_000,
    });
    expect(r.status).toBe(0);
    expect(readdirSync(state).sort()).toEqual(["records", "tls"]);
    expect(readdirSync(join(state, "records/choices"))).toEqual(["one.json"]);
    expect(readdirSync(join(state, "tls"))).toEqual(["ca.pem"]);
  });

  it("the reset's state clean-up keeps the Start again choices and the set-aside folder, and removes the guess counter", () => {
    const command = resetCommands();
    const state = mkdtempSync(join(tmpdir(), "waitron-sh-state-"));
    dirs.push(state);
    mkdirSync(join(state, "tls"));
    writeFileSync(join(state, "tls", "ca.pem"), "ca");
    mkdirSync(join(state, "records/choices"), { recursive: true });
    writeFileSync(join(state, "records/choices", "choice.json"), "{}");
    mkdirSync(join(state, "records/set-aside"));
    writeFileSync(join(state, "records/set-aside", "venue.db"), "db");
    mkdirSync(join(state, "flows/setup"), { recursive: true });
    writeFileSync(join(state, "flows/setup/start-again-guesses.json"), "{}");
    mkdirSync(join(state, "flows/setup"), { recursive: true });
    writeFileSync(join(state, "flows/setup/record.json"), "{}");
    const r = spawnSync("sh", ["-c", command], {
      encoding: "utf8",
      env: { PATH: process.env.PATH, WAITRON_STATE_DIR: state },
      timeout: 10_000,
    });
    expect(r.status).toBe(0);
    expect(readdirSync(state).sort()).toEqual(["records", "tls"]);
    expect(readdirSync(join(state, "records/choices"))).toEqual(["choice.json"]);
    expect(readdirSync(join(state, "records/set-aside"))).toEqual(["venue.db"]);
    expect(readdirSync(join(state, "tls"))).toEqual(["ca.pem"]);
  });

  /** A state folder whose tls/ holds `tlsFiles`, beside the box's key ring. */
  function stateWith(tlsFiles) {
    const state = mkdtempSync(join(tmpdir(), "waitron-sh-state-"));
    dirs.push(state);
    mkdirSync(join(state, "tls"));
    for (const name of tlsFiles) writeFileSync(join(state, "tls", name), name);
    writeFileSync(join(state, "secrets.env"), "WAITRON_CREDENTIALS_KEY=x\n");
    return state;
  }

  /**
   * Runs the reset's state clean-up over `state`. With `blocked`, a stand-in `rm` removes every
   * path it is handed but the one ending in `/<blocked>`, then fails, as a power cut part-way would.
   */
  function cleanUp(state, blocked, binDir) {
    const command = resetCommands();
    let path = binDir ? binDir + delimiter + process.env.PATH : process.env.PATH;
    if (blocked !== undefined) {
      const realRm = spawnSync("sh", ["-c", "command -v rm"], { encoding: "utf8" }).stdout.trim();
      const bin = mkdtempSync(join(tmpdir(), "waitron-sh-rm-"));
      dirs.push(bin);
      writeFileSync(
        join(bin, "rm"),
        [
          "#!/bin/sh",
          "flags=; met=0",
          'for a in "$@"; do case "$a" in -*) flags="$flags $a" ;; esac; done',
          'for a in "$@"; do',
          '  case "$a" in -*) continue ;; */"$BLOCKED") met=1; continue ;; esac',
          `  ${realRm} $flags "$a" || exit 1`,
          "done",
          '[ "$met" -eq 0 ]',
          "",
        ].join("\n"),
      );
      chmodSync(join(bin, "rm"), 0o755);
      path = `${bin}${delimiter}${path}`;
    }
    return spawnSync("sh", ["-c", command], {
      encoding: "utf8",
      env: { PATH: path, WAITRON_STATE_DIR: state, BLOCKED: blocked ?? "" },
      timeout: 10_000,
    }).status;
  }

  it("a failed archive stops reset before volume removal", () => {
    const sb = sandbox();
    installedBox(sb);
    const result = run(sb, ["reset", "--yes"], { WT_ARCHIVE_FAIL: "1" });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(
      "this box was not reset: the information it has to keep could not be saved. Waitron is stopped on this box.",
    );
    const calls = readFileSync(sb.log, "utf8");
    expect(calls).toContain("module-records handover problem-reports");
    expect(calls).not.toMatch(/docker volume rm|! -name tls/);
  });

  it("archives local history before deleting state and continues after a cut between folders", () => {
    const state = stateWith([]);
    const names = ["module-records", "handover", "problem-reports"];
    for (const name of names) {
      mkdirSync(join(state, name));
      writeFileSync(join(state, name, "one"), name);
    }
    const bin = mkdtempSync(join(tmpdir(), "waitron-cut-"));
    dirs.push(bin);
    writeFileSync(
      join(bin, "cp"),
      '#!/bin/sh\ncase "$2" in */handover) exit 1;; esac\nexec /bin/cp "$@"\n',
      { mode: 0o755 },
    );
    writeFileSync(join(state, "spare-space"), "room");
    expect(cleanUp(state, undefined, bin)).not.toBe(0);
    expect(readdirSync(join(state, "records/set-aside"))).toEqual([]);
    expect(existsSync(join(state, "spare-space"))).toBe(false);
    expect(existsSync(join(state, "module-records"))).toBe(true);
    expect(existsSync(join(state, "secrets.env"))).toBe(true);
    expect(cleanUp(state)).toBe(0);
    expect(readdirSync(state)).toEqual(["records"]);
    const base = join(state, "records/set-aside");
    const saved = readdirSync(base).map((stem) => join(base, stem, "state"));
    for (const name of names) {
      const files = saved.map((folder) => join(folder, name, "one")).filter(existsSync);
      expect(files).toHaveLength(1);
      for (const file of files) expect(readFileSync(file, "utf8")).toBe(name);
    }
  });

  it("a broken problem reports folder does not prevent reset", () => {
    const state = stateWith([]);
    writeFileSync(join(state, "problem-reports"), "broken");
    expect(cleanUp(state)).toBe(0);
    expect(existsSync(join(state, "secrets.env"))).toBe(false);
  });

  function resetStateWith(tlsFiles) {
    const state = stateWith(tlsFiles);
    expect(cleanUp(state)).toBe(0);
    return state;
  }

  it("the reset of a box that joined another removes tls/", () => {
    const state = resetStateWith([
      "ca.crt",
      "ca.key",
      "server.pem",
      "server.pem.tmp",
      "install.json",
      "joined.json",
    ]);
    expect(readdirSync(state)).toEqual([]);
  });

  it("a reset of a box that joined, cut short in tls/, keeps its joined record, so the next reset removes tls/", () => {
    const state = stateWith(["ca.crt", "ca.key", "server.pem", "joined.json"]);
    expect(cleanUp(state, "server.pem")).not.toBe(0);
    expect(readdirSync(join(state, "tls")).sort()).toEqual(["joined.json", "server.pem"]);

    expect(cleanUp(state)).toBe(0);
    expect(readdirSync(state)).toEqual([]);
  });

  it("an empty tls/ with no joined record, as an earlier reset or one cut short leaves it, is removed by the next reset", () => {
    const state = resetStateWith([]);
    expect(readdirSync(state)).toEqual([]);
  });

  it("a reset of a box with no tls/ succeeds and makes none", () => {
    const state = mkdtempSync(join(tmpdir(), "waitron-sh-state-"));
    dirs.push(state);
    writeFileSync(join(state, "secrets.env"), "WAITRON_CREDENTIALS_KEY=x\n");
    expect(cleanUp(state)).toBe(0);
    expect(readdirSync(state)).toEqual([]);
  });

  /** A state folder whose tls/ is a link to a folder elsewhere holding `tlsFiles`. */
  function linkedStateWith(tlsFiles) {
    const state = mkdtempSync(join(tmpdir(), "waitron-sh-state-"));
    const target = mkdtempSync(join(tmpdir(), "waitron-sh-tls-"));
    dirs.push(state, target);
    for (const name of tlsFiles) writeFileSync(join(target, name), name);
    symlinkSync(target, join(state, "tls"));
    writeFileSync(join(state, "secrets.env"), "WAITRON_CREDENTIALS_KEY=x\n");
    return { state, target };
  }

  it("a reset keeps a linked tls/ whose folder is empty", () => {
    const { state, target } = linkedStateWith([]);
    expect(cleanUp(state)).toBe(0);
    expect(readdirSync(state)).toEqual(["tls"]);
    expect(readlinkSync(join(state, "tls"))).toBe(target);
    expect(readdirSync(target)).toEqual([]);
  });

  it("the reset of a box that joined another keeps a linked tls/ and empties its folder", () => {
    const { state, target } = linkedStateWith(["ca.crt", "ca.key", "server.pem", "joined.json"]);
    expect(cleanUp(state)).toBe(0);
    expect(readdirSync(state)).toEqual(["tls"]);
    expect(readlinkSync(join(state, "tls"))).toBe(target);
    expect(readdirSync(target)).toEqual([]);
  });

  it.skipIf(process.getuid?.() === 0)(
    "a tls/ folder the reset cannot remove fails the reset",
    () => {
      const state = mkdtempSync(join(tmpdir(), "waitron-sh-state-"));
      dirs.push(state);
      mkdirSync(join(state, "tls"));
      writeFileSync(join(state, "tls", "joined.json"), "{}");
      chmodSync(state, 0o500);
      try {
        expect(cleanUp(state)).not.toBe(0);
      } finally {
        chmodSync(state, 0o700);
      }
      expect(readdirSync(join(state, "tls"))).toEqual([]);
    },
  );

  it("the reset of a box that never joined keeps its authority and leaf", () => {
    const state = resetStateWith(["ca.crt", "ca.key", "server.pem"]);
    expect(readdirSync(state)).toEqual(["tls"]);
    expect(readdirSync(join(state, "tls")).sort()).toEqual(["ca.crt", "ca.key", "server.pem"]);
    expect(readFileSync(join(state, "tls", "ca.key"), "utf8")).toBe("ca.key");
  });

  it("stops, naming --yes, when nobody can confirm and --yes was not given", () => {
    const sb = sandbox();
    installedBox(sb);
    const r = run(sb, ["reset"]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain(
      "reset needs confirmation — re-run with --yes for a non-interactive box",
    );
    expect(readFileSync(sb.log, "utf8")).not.toMatch(/docker volume rm/);
  });

  it("--all also removes the state volume", () => {
    const sb = sandbox();
    installedBox(sb);
    const r = run(sb, ["reset", "--all", "--yes"]);
    expect(r.status).toBe(0);
    expect(readFileSync(sb.log, "utf8")).toMatch(/docker volume rm .*waitron_state\b/);
  });

  it("refuses on a production box (trading.env signal) and removes no volume", () => {
    const sb = sandbox({ tradingEnv: "WAITRON_ENV=production" });
    installedBox(sb);
    const r = run(sb, ["reset", "--yes"]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/PRODUCTION/);
    expect(r.stderr).toContain("re-run with --force-production.");
    expect(readFileSync(sb.log, "utf8")).not.toMatch(/docker volume rm/);
  });

  // Refusal must also fire on the stamp signal alone (trading.env empty). The refusal alone does not
  // prove the stamp was READ — an unreadable stamp also refuses, by failing closed — so the case pins
  // the read itself: the stub answers only a command naming a venue.db, and the log has to show that
  // command.
  it("refuses on a production box (stamp signal) and removes no volume", () => {
    const sb = sandbox({ tradingEnv: "", dbStamp: "production" });
    installedBox(sb);
    const r = run(sb, ["reset", "--yes"]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/PRODUCTION/);
    expect(composeCalls(sb)).toContainEqual(expect.stringMatching(/^run\b.*venue\.db/));
    expect(readFileSync(sb.log, "utf8")).not.toMatch(/docker volume rm/);
  });

  it("--force-production --yes proceeds on a production box", () => {
    const sb = sandbox({ tradingEnv: "WAITRON_ENV=production" });
    installedBox(sb);
    const r = run(sb, ["reset", "--force-production", "--yes"]);
    expect(r.status).toBe(0);
    expect(readFileSync(sb.log, "utf8")).toMatch(/docker volume rm .*waitron_logs\b/);
  });

  // When neither signal can be read (both error), the environment cannot be established. An
  // irreversible wipe must fail CLOSED — treat it as production and refuse — rather than assume
  // "unreadable means empty".
  it("refuses when production status cannot be established (both reads error), removing no volume", () => {
    const sb = sandbox({ readError: true });
    installedBox(sb);
    const r = run(sb, ["reset", "--yes"]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/PRODUCTION/);
    expect(readFileSync(sb.log, "utf8")).not.toMatch(/docker volume rm/);
  });

  // A genuinely unprovisioned box (trading.env ABSENT, stamp empty) is a successful read of "nothing
  // there", NOT an error — the demo/reset workflow must still proceed.
  it("proceeds on an unprovisioned box (trading.env absent, empty stamp)", () => {
    const sb = sandbox({ tradingEnv: "__ABSENT__", dbStamp: "" });
    installedBox(sb);
    const r = run(sb, ["reset", "--yes"]);
    expect(r.status).toBe(0);
    expect(readFileSync(sb.log, "utf8")).toMatch(/docker volume rm .*waitron_logs\b/);
  });

  // A failed removal must abort the reset BEFORE it reaches the volumes further down the loop or
  // empties state — otherwise a box whose wipe half-failed is restarted against surviving data with
  // its settings already gone. The volume made to fail is the one the loop reaches FIRST (`logs`),
  // and both negatives below name something strictly LATER than it: `backups` is the second entry
  // and the state-emptying find runs after the whole loop. Fail a later entry instead and the case
  // would prove nothing about aborting.
  it("aborts when a volume removal fails, before touching backups or state", () => {
    const sb = sandbox({ rmFail: "logs" });
    installedBox(sb);
    const r = run(sb, ["reset", "--yes"]);
    expect(r.status).not.toBe(0);
    const calls = readFileSync(sb.log, "utf8");
    expect(calls).toMatch(/docker volume rm .*waitron_logs\b/);
    expect(calls).not.toMatch(/docker volume rm .*waitron_backups\b/);
    expect(calls).not.toMatch(/! -name tls/);
  });
});

describe("waitron.sh --reset install", () => {
  const builds = (sb) => loggedCalls(sb).filter((c) => c.startsWith("docker build "));
  const removals = (sb) => loggedCalls(sb).filter((c) => c.startsWith("docker volume rm "));

  it("does not skip the production check or the take-down when its state volume carries an overridden project name", () => {
    const sb = sandbox();
    installedBox(sb);
    const r = run(sb, ["--reset", "--yes", "install", "my-branch"], {
      COMPOSE_PROJECT_NAME: "waitron-dev",
      WT_STATE_VOLUME: "waitron-dev_state",
    });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).not.toContain("nothing is wiped");
    expect(composeCalls(sb)).toContainEqual(expect.stringMatching(/^run\b.*trading\.env/));
    expect(composeCalls(sb).filter((call) => /^down\b/.test(call))).toHaveLength(1);
  });

  it("builds the new images, then wipes the box once, then starts it once on them", () => {
    const sb = sandbox();
    installedBox(sb);
    const r = run(sb, ["--reset", "--yes", "install", "my-branch"]);
    expect(r.status).toBe(0);
    const log = loggedCalls(sb);
    const lastBuild = log.findLastIndex((c) => c.startsWith("docker build "));
    const down = log.findIndex((c) => c.startsWith("compose down "));
    const firstRm = log.findIndex((c) => c.startsWith("docker volume rm "));
    const emptyState = log.findIndex((c) => c.includes("! -name tls"));
    const up = log.findIndex((c) => c.startsWith("compose up -d "));
    const mailpitCheck = log.indexOf("docker image inspect axllent/mailpit:v1.31.2");
    expect(lastBuild).toBeGreaterThanOrEqual(0);
    expect(mailpitCheck).toBeGreaterThan(lastBuild);
    expect(down).toBeGreaterThan(mailpitCheck);
    expect(firstRm).toBeGreaterThan(down);
    expect(emptyState).toBeGreaterThan(firstRm);
    expect(up).toBeGreaterThan(emptyState);
    const lifecycle = log.filter((c) => /^compose (up|down)\b/.test(c));
    expect(lifecycle.map((c) => c.split(" ")[1])).toEqual(["down", "up"]);
    const removed = removals(sb);
    for (const v of ["logs", "backups", "mailpit", "print_agent"]) {
      expect(removed).toContainEqual(expect.stringMatching(new RegExp(`waitron_${v}\\b`)));
    }
    expect(removed).not.toContainEqual(expect.stringMatching(/waitron_state\b/));
    const env = readFileSync(join(sb.boxDir, ".env"), "utf8");
    expect(env).toMatch(/^WAITRON_IMAGE=waitron:my-branch$/m);
    expect(r.stdout).toContain("https://waitron.local/setup/trust");
  });

  it("--reset install keeps the choice records and the set-aside folder too", () => {
    const sb = sandbox();
    installedBox(sb);
    const r = run(sb, ["--reset", "--yes", "install", "my-branch"]);
    expect(r.status).toBe(0);
    expect(loggedCalls(sb)).toContainEqual(
      expect.stringMatching(
        /^compose run\b.*-c find "\$\{WAITRON_STATE_DIR:\?\}" .*! -name tls ! -name records /,
      ),
    );
  });

  it("pulls a supporting image the box lacks before taking the box down", () => {
    const sb = sandbox({ imageMissing: "mailpit" });
    installedBox(sb);
    const r = run(sb, ["--reset", "--yes", "install", "my-branch"]);
    expect(r.status).toBe(0);
    const log = loggedCalls(sb);
    const pull = log.indexOf("docker pull axllent/mailpit:v1.31.2");
    expect(pull).toBeGreaterThanOrEqual(0);
    expect(log.findIndex((c) => c.startsWith("compose down "))).toBeGreaterThan(pull);
  });

  it("stops before taking the box down when a supporting image it lacks cannot be pulled", () => {
    const sb = sandbox({ imageMissing: "mailpit", imagePullFail: "mailpit" });
    installedBox(sb);
    const r = run(sb, ["--reset", "--yes", "install", "my-branch"]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain(
      "could not pull axllent/mailpit:v1.31.2, which the box needs — nothing was taken down or wiped, but the box's compose.yml and .env are already set for my-branch;",
    );
    expect(loggedCalls(sb)).not.toContainEqual(expect.stringMatching(/^compose (down|up)\b/));
    expect(removals(sb)).toEqual([]);
    expect(readFileSync(join(sb.boxDir, "compose.yml"), "utf8")).not.toBe("name: waitron\n");
    expect(readFileSync(join(sb.boxDir, ".env"), "utf8")).toMatch(
      /^WAITRON_IMAGE=waitron:my-branch$/m,
    );
  });

  it("leaves supporting-image checks to the checked transaction for a plain install", () => {
    const sb = sandbox({ imageMissing: "mailpit", imagePullFail: "mailpit", systemd: true });
    installedBox(sb);
    const r = run(sb, ["install", "my-branch"]);
    expect(r.status).toBe(0);
    expect(loggedCalls(sb)).not.toContainEqual(
      expect.stringMatching(/^docker (image inspect (?!.*sha256:running-)|pull )/),
    );
  });

  it("--all also removes the state volume", () => {
    const sb = sandbox();
    installedBox(sb);
    const r = run(sb, ["--reset", "--all", "--yes", "install"]);
    expect(r.status).toBe(0);
    expect(removals(sb)).toContainEqual(expect.stringMatching(/waitron_state\b/));
  });

  // The production read runs the box's CURRENT image against its current compose.yml, so it has to
  // come before install fetches the box's files from the ref and builds or pulls its images — and a
  // refusal after a long build would waste it. The script's own update from the ref comes earlier.
  it("refuses on a production box before fetching the box's files or building, and wipes nothing", () => {
    const sb = sandbox({ tradingEnv: "WAITRON_ENV=production" });
    installedBox(sb);
    const r = run(sb, ["--reset", "--yes", "install", "my-branch"]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/PRODUCTION/);
    expect(r.stderr).toContain(
      "If you are sure this box is not production, re-run with --force-production before install.",
    );
    expect(builds(sb)).toEqual([]);
    expect(removals(sb)).toEqual([]);
    expect(readFileSync(join(sb.boxDir, "compose.yml"), "utf8")).toBe("name: waitron\n");
    expect(readFileSync(join(sb.boxDir, ".env"), "utf8")).toBe("WAITRON_IMAGE=waitron:pinned\n");
  });

  it("--force-production --yes proceeds on a production box", () => {
    const sb = sandbox({ tradingEnv: "WAITRON_ENV=production" });
    installedBox(sb);
    const r = run(sb, ["--reset", "--force-production", "--yes", "install"]);
    expect(r.status).toBe(0);
    expect(removals(sb)).toContainEqual(expect.stringMatching(/waitron_logs\b/));
  });

  it("stops before building when nobody can confirm and --yes was not given", () => {
    const sb = sandbox();
    installedBox(sb);
    const r = run(sb, ["--reset", "install", "my-branch"]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain(
      "--reset install needs confirmation — re-run with --yes before install for a non-interactive box",
    );
    expect(builds(sb)).toEqual([]);
    expect(removals(sb)).toEqual([]);
  });

  it("installs without wiping, and says so, when there is no box to reset", () => {
    const sb = sandbox();
    const r = run(sb, ["--reset", "--yes", "install"]);
    expect(r.status).toBe(0);
    expect(r.stderr).toContain("nothing to reset");
    expect(removals(sb)).toEqual([]);
    expect(loggedCalls(sb)).not.toContainEqual(expect.stringContaining("! -name tls"));
    expect(loggedCalls(sb).filter((c) => c.startsWith("compose up -d "))).toHaveLength(1);
  });

  it("keeps --reset and its options when it runs again from the ref's newer copy, and wipes once", () => {
    const sb = sandbox({ refScript: "marked" });
    installedBox(sb);
    const r = run(sb, ["--reset", "--yes", "install", "my-branch"]);
    expect(r.status).toBe(0);
    expect(loggedCalls(sb).filter((c) => c.startsWith("waitron.sh-start "))).toEqual([
      "waitron.sh-start <--reset><--yes><install><my-branch>",
    ]);
    expect(removals(sb).filter((c) => /waitron_logs\b/.test(c))).toHaveLength(1);
  });

  it("stops, keeping the box's own copy and wiping nothing, when the ref's script predates --reset", () => {
    const sb = sandbox({ refScript: "pre-reset" });
    installedBox(sb);
    const before = readFileSync(sb.script, "utf8");
    const r = run(sb, ["--reset", "--yes", "install", "old-branch"]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain(
      "old-branch's waitron.sh predates --reset install, so nothing was changed: run 'waitron.sh reset', then 'waitron.sh install old-branch'",
    );
    expect(readFileSync(sb.script, "utf8")).toBe(before);
    expect(loggedCalls(sb).filter((c) => c.startsWith("waitron.sh-start "))).toEqual([]);
    expect(loggedCalls(sb)).not.toContainEqual(
      expect.stringMatching(/^(docker (build|pull)|compose down) /),
    );
    expect(removals(sb)).toEqual([]);
    expect(readdirSync(sb.scriptDir).filter((n) => n.startsWith(".waitron.sh."))).toEqual([]);
  });

  it("keeps its checked installer when the requested ref carries an older script", () => {
    const sb = sandbox({
      refScript: "pre-reset",
      systemd: true,
      tradingEnv: "WAITRON_ENV=production",
    });
    installedBox(sb);
    const profiles = "COMPOSE_PROFILES=practice-inbox\n";
    writeFileSync(join(sb.boxDir, ".env"), profiles);
    const before = readFileSync(sb.script, "utf8");
    const r = run(sb, ["install", "old-branch"]);
    expect(r.status).toBe(0);
    expect(readFileSync(sb.script, "utf8")).toBe(before);
    expect(readFileSync(join(sb.boxDir, ".env"), "utf8")).toContain(profiles);
    expect(readFileSync(sb.log, "utf8")).not.toContain("rm -sf mailpit");
    expect(readFileSync(sb.log, "utf8")).not.toContain("trading.env");
    expect(loggedCalls(sb).filter((c) => c.startsWith("waitron.sh-start "))).toEqual([]);
    expect(readFileSync(sb.log, "utf8")).toContain(
      `cli.mjs apply ${sb.boxDir} bash ${join(sb.root, "host/waitron.sh")} __candidate old-branch`,
    );
  });

  it.each([
    [
      ["--yes", "install"],
      "--yes goes with --reset: 'waitron.sh --reset --yes install [ref]', or 'waitron.sh reset --yes'",
    ],
    [
      ["--all", "reset"],
      "--all goes with --reset: 'waitron.sh --reset --all install [ref]', or 'waitron.sh reset --all'",
    ],
    [["--reset", "reset"], "--reset goes only with install: 'waitron.sh --reset install [ref]'"],
    [["--reset"], "--reset goes only with install: 'waitron.sh --reset install [ref]'"],
    [["--reset", "--bogus", "install"], "unknown option '--bogus'"],
  ])("refuses %j before touching the box", (args, message) => {
    const sb = sandbox();
    installedBox(sb);
    const r = run(sb, args);
    expect(r.status).toBe(2);
    expect(r.stderr).toContain(message);
    expect(existsSync(sb.log) ? readFileSync(sb.log, "utf8") : "").not.toMatch(/^docker /m);
  });
});

// The trading.env read is a shell one-liner that SHIPS inside deploy/waitron.sh and runs in the app
// image, beside the state volume. No case above can see what it does — the docker stub answers any
// *trading.env* `compose run` with $WT_TRADING_ENV and never executes the one-liner's text — so
// these extract the shipped text and RUN it under a real `sh` against real directories. The three
// states are the three `is_production` distinguishes: a value, a clean "nothing there", and a read
// that failed.
describe("the trading.env reader inside waitron.sh", () => {
  const READER = (() => {
    const m = /-c '([^']*trading\.env[^']*)'/.exec(readFileSync(SCRIPT, "utf8"));
    if (!m)
      throw new Error("deploy/waitron.sh no longer reads trading.env from a single-quoted -c");
    return m[1];
  })();

  function stateDir() {
    const d = mkdtempSync(join(tmpdir(), "waitron-state-"));
    dirs.push(d);
    return d;
  }

  const readTradingEnv = (state) =>
    spawnSync("sh", ["-c", READER], {
      encoding: "utf8",
      env: { ...process.env, WAITRON_STATE_DIR: state },
    });

  it("prints the file a provisioned box carries", () => {
    const state = stateDir();
    writeFileSync(join(state, "trading.env"), "WAITRON_ENV=production\n");
    const r = readTradingEnv(state);
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/^WAITRON_ENV=production$/m);
  });

  it("prints the sentinel and succeeds when the box has no trading.env", () => {
    const r = readTradingEnv(stateDir());
    expect(r.status).toBe(0);
    expect(r.stdout.trim()).toBe("__ABSENT__");
  });

  // A trading.env that EXISTS but cannot be read is a read that failed, and is_production fails
  // closed only if it sees a non-zero exit: answering __ABSENT__ here would report an unprovisioned
  // box and let a production box be wiped without --force-production. The unreadable file is a
  // DIRECTORY rather than a mode-000 file because mode bits do not stop root, so on a root CI runner
  // a mode-000 case would pass while proving nothing; `cat` fails on a directory for every user.
  it("fails, and does not claim absence, when trading.env exists but cannot be read", () => {
    const state = stateDir();
    mkdirSync(join(state, "trading.env"));
    const r = readTradingEnv(state);
    expect(r.status).not.toBe(0);
    expect(r.stdout).not.toMatch(/__ABSENT__/);
  });

  // The same distinction one level UP: `[ -e "$d/trading.env" ]` answers "no such file" for a
  // directory it cannot look inside, so a state volume the container cannot traverse read as an
  // unprovisioned box and the irreversible reset proceeded. The state directory here is MISSING
  // rather than mode 000 because mode bits do not stop root, so on a root CI runner a mode-000 case
  // is green whether the code is fixed or broken. A genuinely fresh box is a different state and
  // stays resettable: deploy/Dockerfile pre-creates the mount path and chowns it to the container's
  // user, so its state volume comes up readable and traversable.
  it("fails, and does not claim absence, when the state directory cannot be read", () => {
    const r = readTradingEnv(join(stateDir(), "never-created"));
    expect(r.status).not.toBe(0);
    expect(r.stdout).not.toMatch(/__ABSENT__/);
  });
});

// The stamp reader is JavaScript that SHIPS inside deploy/waitron.sh and runs in the app image,
// which is where node:sqlite and the state volume both are. No case above can see whether it reads a
// real file correctly — the docker stub answers in its place — so these extract the shipped text and
// RUN it against databases built here. The three states are the three `is_production` distinguishes:
// a value, a clean "nothing there", and a read that failed.
describe("the venue stamp reader inside waitron.sh", () => {
  const READER = (() => {
    const m = /VENUE_STAMP_JS='([\s\S]*?)'\n/.exec(readFileSync(SCRIPT, "utf8"));
    if (!m) throw new Error("deploy/waitron.sh no longer assigns VENUE_STAMP_JS in single quotes");
    return m[1];
  })();

  // A venue directory as the product leaves it: `venue.db` with a `deployment` table, carrying the
  // stamp row only when the box has been stamped. Built with node:sqlite rather than with the
  // product's own opener, because the reader must work against the FILE, not against our schema.
  function venueDir({ migrated = true, stamp = "" } = {}) {
    const state = mkdtempSync(join(tmpdir(), "waitron-state-"));
    dirs.push(state);
    const dir = join(state, VENUE_DIR_NAME);
    mkdirSync(dir);
    const db = new DatabaseSync(join(dir, VENUE_FILE));
    if (migrated) {
      db.exec("create table deployment (id integer primary key, environment text not null)");
      if (stamp) db.prepare("insert into deployment values (1, ?)").run(stamp);
    }
    db.close();
    return state;
  }

  const readStamp = (env) =>
    spawnSync(process.execPath, ["-e", READER], {
      encoding: "utf8",
      env: { ...process.env, WAITRON_VENUE_DIR: "", WAITRON_STATE_DIR: "", ...env },
    });

  it("prints the environment a stamped box carries", () => {
    const r = readStamp({ WAITRON_STATE_DIR: venueDir({ stamp: "production" }) });
    expect(r.status).toBe(0);
    expect(r.stdout.trim()).toBe("production");
  });

  it("finds the venue directory under the state directory the image sets", () => {
    const state = mkdtempSync(join(tmpdir(), "waitron-state-"));
    dirs.push(state);
    mkdirSync(join(state, VENUE_DIR_NAME));
    const db = new DatabaseSync(join(state, VENUE_DIR_NAME, VENUE_FILE));
    db.exec("create table deployment (id integer primary key, environment text not null)");
    db.prepare("insert into deployment values (1, ?)").run("production");
    db.close();
    const r = readStamp({ WAITRON_STATE_DIR: state });
    expect(r.status).toBe(0);
    expect(r.stdout.trim()).toBe("production");
  });

  it("reads the fixed venue under state even when a development override names another venue", () => {
    const state = mkdtempSync(join(tmpdir(), "waitron-state-"));
    dirs.push(state);
    mkdirSync(join(state, VENUE_DIR_NAME));
    const db = new DatabaseSync(join(state, VENUE_DIR_NAME, VENUE_FILE));
    db.exec("create table deployment (id integer primary key, environment text not null)");
    db.prepare("insert into deployment values (1, ?)").run("production");
    db.close();
    const r = readStamp({
      WAITRON_STATE_DIR: state,
      WAITRON_VENUE_DIR: join(venueDir({ stamp: "preproduction" }), VENUE_DIR_NAME),
    });
    expect(r.status).toBe(0);
    expect(r.stdout.trim()).toBe("production");
  });

  // "Nothing there", both shapes of it: a box that has never booted has no venue file at all, and a
  // box that booted but was never provisioned has the table and no row. Both are reads that
  // SUCCEEDED and found nothing, so reset stays open on them.
  it("succeeds with no output when the box has no venue database yet", () => {
    const r = readStamp({ WAITRON_STATE_DIR: mkdtempSync(join(tmpdir(), "waitron-venue-")) });
    expect(r.status).toBe(0);
    expect(r.stdout.trim()).toBe("");
  });

  it("succeeds with no output when the box is migrated but not stamped", () => {
    const r = readStamp({ WAITRON_STATE_DIR: venueDir() });
    expect(r.status).toBe(0);
    expect(r.stdout.trim()).toBe("");
  });

  // A third shape of "nothing there", and the one an operator actually meets: `openVenueStore`
  // CREATES `venue.db` on any open, and `apps/server/src/boot.ts` opens the venue directory for its
  // stamp probe before it applies migrations — so every box that got as far as booting and then
  // failed sits with the file present and the `deployment` table absent. That box has no records to
  // protect and must stay resettable with no extra flag.
  it("succeeds with no output when the venue file exists but was never migrated", () => {
    const r = readStamp({ WAITRON_STATE_DIR: venueDir({ migrated: false }) });
    expect(r.status).toBe(0);
    expect(r.stdout.trim()).toBe("");
  });

  // The third state, and the only one that still fails closed: bytes at venue.db that are not a
  // SQLite database at all, so nothing about this box can be established. is_production treats a
  // non-zero exit as "cannot establish" and refuses the reset, which is only safe if the reader
  // really does exit non-zero here rather than printing an empty line.
  it("fails when the venue file is not a database", () => {
    const dir = mkdtempSync(join(tmpdir(), "waitron-venue-"));
    dirs.push(dir);
    mkdirSync(join(dir, VENUE_DIR_NAME));
    writeFileSync(join(dir, VENUE_DIR_NAME, VENUE_FILE), "these bytes are not a SQLite database");
    const r = readStamp({ WAITRON_STATE_DIR: dir });
    expect(r.status).not.toBe(0);
    expect(r.stdout.trim()).toBe("");
  });

  it("fails when the state directory is unset", () => {
    const r = readStamp({});
    expect(r.status).not.toBe(0);
  });
});

// These take `apt_get` and the two helpers it calls out of the shipped script and run them under the
// suite's stubs.
describe("the apt_get wrapper inside waitron.sh", () => {
  const SHIPPED = readFileSync(SCRIPT, "utf8");
  const fn = (name) => {
    const m =
      new RegExp(`^${name}\\(\\) \\{.*\\}$`, "m").exec(SHIPPED) ??
      new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?\\n\\}$`, "m").exec(SHIPPED);
    if (!m) throw new Error(`deploy/waitron.sh no longer defines ${name}()`);
    return m[0];
  };
  const PROGRAM = `set -euo pipefail\n${fn("die")}\n${fn("as_root")}\n${fn("apt_get")}\napt_get "$@"\n`;
  const BASH = spawnSync("bash", ["-c", "command -v bash"], { encoding: "utf8" }).stdout.trim();
  const EMPTY_BIN = mkdtempSync(join(tmpdir(), "waitron-sh-empty-bin-"));
  afterAll(() => rmSync(EMPTY_BIN, { recursive: true, force: true }));

  function aptGet(
    args,
    { fail = 0, stdout = "", path = `${STUB_BIN}${delimiter}${process.env.PATH}` } = {},
  ) {
    const root = mkdtempSync(join(tmpdir(), "waitron-sh-apt-"));
    dirs.push(root);
    const log = join(root, "calls.log");
    writeFileSync(log, "");
    const result = spawnSync(BASH, ["-c", PROGRAM, "apt_get", ...args], {
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: path,
        WT_LOG: log,
        WT_APT_FAIL: String(fail),
        WT_APT_STDOUT: stdout,
      },
      timeout: RUN_TIMEOUT_MS,
    });
    if (result.error) throw result.error;
    const calls = readFileSync(log, "utf8").trimEnd().split("\n");
    return {
      ...result,
      limits: calls.filter((c) => /^g?timeout /.test(c)),
      apts: calls.filter((c) => c.startsWith("apt-get ")),
      aptStdin: existsSync(`${log}.apt-stdin`)
        ? readFileSync(`${log}.apt-stdin`, "utf8").trim()
        : "",
    };
  }

  const OPTIONS =
    "-o Acquire::Retries=3 -o Acquire::http::Timeout=30 -o Acquire::https::Timeout=30";

  it("runs a healthy call once, under a 300 s limit, with apt's retry and read-timeout options", () => {
    const r = aptGet(["update"]);
    expect(r.status).toBe(0);
    expect(r.limits).toHaveLength(1);
    expect(r.limits[0]).toMatch(
      new RegExp(`^g?timeout 300 env DEBIAN_FRONTEND=noninteractive apt-get ${OPTIONS} update$`),
    );
    expect(r.apts).toEqual([`apt-get ${OPTIONS} update`]);
  });

  it("sends what apt-get prints to standard error, leaving standard output empty", () => {
    const line = "Hit:1 http://deb.debian.org/debian trixie InRelease";
    const r = aptGet(["update"], { stdout: line });
    expect(r.status).toBe(0);
    expect(r.stdout).toBe("");
    expect(r.stderr).toContain(line);
  });

  it("gives an install 1800 s per attempt, because a slow link can take longer than 300 s", () => {
    const r = aptGet(["install", "-y", "docker-ce"]);
    expect(r.status).toBe(0);
    expect(r.limits).toHaveLength(1);
    expect(r.limits[0]).toMatch(/^g?timeout 1800 env DEBIAN_FRONTEND=noninteractive apt-get /);
  });

  // Receipt: docs/developers/ci-and-gates.md, "Every apt wait is bounded".
  it("gives apt-get /dev/null as its input", () => {
    const r = aptGet(["install", "-y", "firmware-realtek"]);
    expect(r.status).toBe(0);
    expect(r.aptStdin).toBe("null");
  });

  it("tries a call that fails twice a third time, says so twice, and succeeds", () => {
    const r = aptGet(["install", "-y", "qrencode"], { fail: 2 });
    expect(r.status).toBe(0);
    expect(r.apts).toHaveLength(3);
    expect(r.stderr).toContain(
      "waitron.sh: attempt 1 of 3 failed or stalled: apt-get install -y qrencode",
    );
    expect(r.stderr).toContain(
      "waitron.sh: attempt 2 of 3 failed or stalled: apt-get install -y qrencode",
    );
    expect(r.stderr).not.toContain("attempt 3 of 3");
  });

  it("stops after three failed attempts, naming the arguments, and makes no fourth", () => {
    const r = aptGet(["install", "-y", "qrencode"], { fail: 4 });
    expect(r.status).not.toBe(0);
    expect(r.apts).toHaveLength(3);
    expect(r.stderr).toContain(
      "waitron.sh: apt-get install -y qrencode failed or stalled on all three attempts",
    );
  });

  it("stops before running apt, and says what it needs, when no timeout command is on PATH", () => {
    const probe = spawnSync(BASH, ["-c", "command -v gtimeout || command -v timeout"], {
      encoding: "utf8",
      env: { ...process.env, PATH: EMPTY_BIN },
      timeout: RUN_TIMEOUT_MS,
    });
    expect(probe.status, "the empty PATH must really hide both timeout commands").not.toBe(0);
    const r = aptGet(["update"], { path: EMPTY_BIN });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("waitron.sh: need timeout (GNU coreutils) to bound apt-get");
    expect(r.apts).toEqual([]);
  });
});

describe("waitron.sh when a run does not finish", () => {
  it("names the command, the signal and the recorded calls", () => {
    // 2s, not longer: `spawnSync` signals only `bash`, so the stub's `sleep` is reparented and
    // outlives the run.
    const sb = sandbox({ hang: "2" });
    let caught;
    try {
      // Start after self refresh; this case records a timeout while Docker is hanging.
      run(sb, ["install"], { WAITRON_SH_REFRESHED: "1" }, { timeoutMs: 700 });
    } catch (error) {
      caught = error;
    }
    expect(
      caught,
      "a run killed by its own timeout must not be left to a status assertion",
    ).toBeDefined();
    expect(caught.message).toMatch(/did not finish within 700ms/);
    expect(caught.message).toMatch(/ETIMEDOUT/);
    expect(caught.message).toMatch(/SIGTERM/);
    // The call log is the thing that says WHICH command hung.
    expect(caught.message).toMatch(/docker/);
  });
});

it.each([
  ["reset", "--yes"],
  ["--reset", "--yes", "install", "my-branch"],
])("runs the upgrade recovery service before %j takes the managed box's lock", (...args) => {
  const sb = sandbox({ systemd: true });
  installedBox(sb);
  writeFileSync(join(sb.root, "etc/systemd/system/waitron-app.service"), "installed gate");
  const result = run(sb, args, { WT_RECOVERY_UNIT: "1" });
  expect(result.stderr).not.toContain("A dependency job for docker.service failed");
  expect(result.status).toBe(0);
  const calls = loggedCalls(sb);
  const recovery = calls.indexOf("systemctl start waitron-upgrade-recovery.service");
  expect(recovery).toBeGreaterThanOrEqual(0);
  expect(recovery).toBeLessThan(calls.indexOf("flock -n 9"));
});

describe("waitron.sh --reset install and reset, with a real host lock", () => {
  const managedBox = (scripts) => {
    const sb = sandbox({ systemd: true, ...scripts });
    installedBox(sb);
    writeFileSync(join(sb.root, "etc/systemd/system/waitron-app.service"), "installed gate");
    return sb;
  };
  const args = ["--reset", "--yes", "install", "my-branch"];

  it.each([
    ["takes the lock again and carries on when it replaces waitron.sh", "repo", "marked"],
    [
      "carries on when the copy it replaces hands on its locked descriptor",
      "passes-lock",
      "marked",
    ],
    [
      "carries on when the ref's copy does not close a descriptor handed on",
      "repo",
      "marked-keeps-lock",
    ],
  ])("%s", (_name, runningScript, refScript) => {
    const sb = managedBox({ runningScript, refScript });
    expect(readFileSync(sb.script, "utf8")).not.toBe(readFileSync(sb.env.WT_SELF_SCRIPT, "utf8"));
    const result = run(sb, args, { WT_REAL_FLOCK: "1" });
    expect(result.stderr).not.toContain("another host operation");
    expect(result.status).toBe(0);
    const calls = loggedCalls(sb);
    expect(calls.filter((line) => line.startsWith("waitron.sh-start "))).toEqual([
      "waitron.sh-start <--reset><--yes><install><my-branch>",
    ]);
    expect(calls.filter((line) => line === "flock -n 9")).toHaveLength(2);
  });

  const lockCases = [
    [args, true],
    [["check-upgrade-window"], true],
    [args, false],
    [["reset", "--yes"], false],
  ];
  it.each(lockCases)("refuses %j while the lock is held (app unit: %s)", async (command, unit) => {
    const sb = unit ? managedBox() : sandbox({ systemd: true });
    if (!unit) {
      installedBox(sb);
      mkdirSync(`${sb.boxDir}.upgrades/preparing`, { recursive: true });
    }
    const checkingWindow = command[0] === "check-upgrade-window";
    if (checkingWindow) {
      const runtime = join(sb.root, "host/node/bin");
      mkdirSync(runtime, { recursive: true });
      copyFileSync(HOST_NODE_STUB, join(runtime, "node"));
      expect(run(sb, command, { WT_REAL_FLOCK: "1" }).status).toBe(0);
    }
    const holder = spawn(
      "perl",
      [
        "-MFcntl=:flock",
        "-e",
        'open(my $fh, ">", $ARGV[0]) or die; flock($fh, LOCK_EX) or die; print "held\\n"; STDOUT->flush; sleep 60',
        `${sb.boxDir}.upgrade.lock`,
      ],
      { stdio: ["ignore", "pipe", "inherit"] },
    );
    const exited = new Promise((resolve) => holder.once("close", resolve));
    let timer;
    try {
      await new Promise((resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error("the lock holder did not hold the lock in 5s")),
          5000,
        );
        holder.stdout.once("data", resolve);
        holder.once("error", reject);
        exited.then(() => reject(new Error("the lock holder exited before holding the lock")));
      });
      const result = run(sb, command, { WT_REAL_FLOCK: "1" });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain("another host operation is running");
      expect(composeCalls(sb).some((line) => line.startsWith("down"))).toBe(false);
      if (checkingWindow)
        expect(loggedCalls(sb).filter((line) => line.startsWith("host:"))).toHaveLength(1);
    } finally {
      clearTimeout(timer);
      holder.kill("SIGKILL");
      await exited;
    }
  });
});

it.each([
  ["reset", "--yes"],
  ["--reset", "--yes", "install", "my-branch"],
])("names the host lock when %j cannot open it", (...args) => {
  const sb = sandbox();
  installedBox(sb);
  mkdirSync(`${sb.boxDir}.upgrade.lock`);
  writeFileSync(sb.log, "");
  const result = run(sb, args, { WAITRON_SH_REFRESHED: "1" });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(
    `cannot open ${sb.boxDir}.upgrade.lock — run as root, or set WAITRON_DIR to a writable path`,
  );
  expect(composeCalls(sb).some((line) => line.startsWith("down"))).toBe(false);
});

it.each([
  ["reset", "--yes"],
  ["--reset", "--yes", "install"],
])("refuses %j while another host operation owns the managed box", (...args) => {
  const sb = sandbox({ systemd: true });
  installedBox(sb);
  writeFileSync(join(sb.root, "etc/systemd/system/waitron-app.service"), "installed gate");
  const result = run(sb, args, { WT_UPGRADE_BUSY: "1" });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("another host operation");
  expect(composeCalls(sb).some((line) => line.startsWith("down"))).toBe(false);
});

it.each([
  ["reset", "--yes"],
  ["--reset", "--yes", "install"],
])(
  "names the busy lock, not the recovery service, when %j finds the service not run and the lock held",
  (...args) => {
    const sb = sandbox({ systemd: true });
    installedBox(sb);
    writeFileSync(join(sb.root, "etc/systemd/system/waitron-app.service"), "installed gate");
    const result = run(sb, args, { WT_RECOVERY_UNIT: "1", WT_UPGRADE_BUSY: "1" });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("another host operation is running");
    expect(result.stderr).not.toContain("upgrade recovery service");
    expect(composeCalls(sb).some((line) => line.startsWith("down"))).toBe(false);
  },
);

it.each([
  ["reset", "--yes"],
  ["--reset", "--yes", "install", "my-branch"],
])("names the recovery service when it fails to start for %j while the lock is free", (...args) => {
  const sb = sandbox({ systemd: true });
  installedBox(sb);
  writeFileSync(join(sb.root, "etc/systemd/system/waitron-app.service"), "installed gate");
  const result = run(sb, args, { WT_RECOVERY_FAIL: "1" });
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(
    "the upgrade recovery service did not start, so nothing was refreshed or reset — run 'systemctl status waitron-upgrade-recovery.service' to see why",
  );
  expect(result.stderr).not.toContain("another host operation is running");
  expect(composeCalls(sb).some((line) => line.startsWith("down"))).toBe(false);
});

describe("the installed practice inbox", () => {
  it.each([
    ["preproduction", { tradingEnv: "WAITRON_ENV=preproduction" }, true],
    ["production", { tradingEnv: "WAITRON_ENV=production" }, false],
    ["unreadable mode", { readError: true }, false],
    ["an unprovisioned box", {}, true],
  ])("selects the inbox for %s before starting services", (_name, options, wanted) => {
    const sb = sandbox(options);
    writeFileSync(join(sb.boxDir, ".env"), wanted ? "" : "COMPOSE_PROFILES=practice-inbox\n");
    const r = run(sb, ["install"]);
    expect(r.status, r.stderr).toBe(0);
    const env = readFileSync(join(sb.boxDir, ".env"), "utf8");
    expect(env.includes("COMPOSE_PROFILES=practice-inbox")).toBe(wanted);
    const calls = readFileSync(sb.log, "utf8");
    expect(calls.includes("rm -sf mailpit")).toBe(!wanted);
    if (!wanted) expect(calls.indexOf("rm -sf mailpit")).toBeLessThan(calls.indexOf("compose up"));
    expect(readFileSync(`${sb.log}.up-profiles`, "utf8").trim()).toBe(
      wanted ? "practice-inbox" : "",
    );
  });

  it.each([
    ["preproduction", "staff-tunnel,practice-inbox"],
    ["production", "staff-tunnel"],
  ])("keeps an operator's other profile on %s", (mode, expected) => {
    const sb = sandbox({ tradingEnv: `WAITRON_ENV=${mode}` });
    writeFileSync(join(sb.boxDir, ".env"), "COMPOSE_PROFILES=staff-tunnel\n");
    const r = run(sb, ["install"]);
    expect(r.status, r.stderr).toBe(0);
    expect(readFileSync(join(sb.boxDir, ".env"), "utf8")).toContain(
      `COMPOSE_PROFILES=${expected}\n`,
    );
  });

  it("pulls Mailpit before the wipe", () => {
    const sb = sandbox({ imageMissing: "axllent/mailpit", imagePullFail: "axllent/mailpit" });
    installedBox(sb);
    const r = run(sb, ["--reset", "--yes", "install"]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("nothing was taken down or wiped");
    expect(readFileSync(sb.log, "utf8")).not.toContain("compose down");
  });

  it("reset turns the inbox on", () => {
    const sb = sandbox();
    installedBox(sb);
    const r = run(sb, ["reset", "--yes"]);
    expect(r.status, r.stderr).toBe(0);
    expect(readFileSync(join(sb.boxDir, ".env"), "utf8")).toContain(
      "COMPOSE_PROFILES=practice-inbox\n",
    );
    expect(readFileSync(`${sb.log}.profiles`, "utf8")).toContain("staff-tunnel,practice-inbox");
  });
});

it("selects the requested image before reading retained state on a first install", () => {
  const sb = sandbox();
  const r = run(sb, ["install"]);
  expect(r.status, r.stderr).toBe(0);
  const calls = readFileSync(sb.log, "utf8").split("\n");
  const pull = calls.findIndex((line) => line.includes(" pull"));
  const read = calls.findIndex((line) => line.includes("trading.env"));
  expect(pull).toBeGreaterThan(-1);
  expect(read).toBeGreaterThan(pull);
});

it("a fresh install needs no production image read when no state volume exists", () => {
  const sb = sandbox({ readError: true });
  const r = run(sb, ["install"], { WT_STATE_VOLUME_ABSENT: "1" });
  expect(r.status, r.stderr).toBe(0);
  expect(readFileSync(join(sb.boxDir, ".env"), "utf8")).toContain(
    "COMPOSE_PROFILES=practice-inbox",
  );
  expect(readFileSync(sb.log, "utf8")).not.toContain("trading.env");
  expect(readFileSync(`${sb.log}.pull-profiles`, "utf8").trim()).toBe("practice-inbox");
});

it("a failed state-volume listing does not classify an install as fresh", () => {
  const sb = sandbox({ readError: true });
  const r = run(sb, ["install"], { WT_VOLUME_LIST_FAIL: "1" });
  expect(r.status, r.stderr).toBe(0);
  expect(existsSync(join(sb.boxDir, ".env"))).toBe(false);
  expect(readFileSync(sb.log, "utf8")).toContain("trading.env");
});

it.each([
  ['"staff-tunnel"', "staff-tunnel", "preproduction", "staff-tunnel,practice-inbox"],
  ["staff-tunnel, practice-inbox", "staff-tunnel, practice-inbox", "production", "staff-tunnel"],
  ["practice-inbox # inbox", "practice-inbox", "production", ""],
])("keeps Compose's decoded profile value for %s", (raw, decoded, mode, expected) => {
  const sb = sandbox({ tradingEnv: `WAITRON_ENV=${mode}` });
  writeFileSync(join(sb.boxDir, ".env"), `COMPOSE_PROFILES=${raw}\n`);
  const r = run(sb, ["install"], { WT_COMPOSE_ENV_PROFILES: decoded });
  expect(r.status, r.stderr).toBe(0);
  const saved = readFileSync(join(sb.boxDir, ".env"), "utf8");
  expect(saved).toBe(expected ? `COMPOSE_PROFILES=${expected}\n` : "");
});

describe("waitron.sh check-upgrade-offer", () => {
  const cmd = ["check-upgrade-offer"];
  function installOfferRuntime(sb, check = "", whileDownloading = "") {
    const host = join(sb.root, "host");
    mkdirSync(join(host, "node/bin"), { recursive: true });
    writeFileSync(
      join(host, "node/bin/node"),
      `#!/bin/bash
if [ "$2" = download-upgrade-offer ]; then
  ${whileDownloading}
  printf 'signed fixture'
  exit 0
fi
test "$(cat "$6")" = 'signed fixture' || exit 90
printf 'host:%s\n' "$*" >> "$WT_LOG"
${check}
`,
      { mode: 0o700 },
    );
    return host;
  }

  it.each([
    [
      "numbered prerelease",
      "v1.2.3-rc.1",
      "1.2.3-rc.1",
      '{"status":"offered","version":"1.2.3"}',
      0,
    ],
    ["retained deferral", "v1.2.2", "1.2.2", '{"status":"deferred","reason":"fixture"}', 75],
    ["missing CLI output", "v1.2.2", "1.2.2", "", 1],
  ])(
    "passes the installed version to the retained CLI for %s",
    (_name, ref, version, output, status) => {
      const sb = sandbox();
      const check = output ? `printf '%s\n' '${output}'` : "";
      const host = installOfferRuntime(sb, `${check}\nexit ${status}`);
      const result = run(sb, cmd, { WT_INSTALLED_RELEASE_REF: ref });
      expect(result.status).toBe(status);
      expect(result.stdout).toBe(
        (output || '{"status":"deferred","reason":"offer-check-unavailable"}') + "\n",
      );
      expect(loggedCalls(sb)).toContainEqual(
        expect.stringContaining(
          `host:${host}/box/upgrades/cli.mjs check-upgrade-offer ${sb.boxDir} ${version} ${host}/release-trust `,
        ),
      );
    },
  );

  it("lets boot recovery take the host lock while the offer is downloading", () => {
    const sb = sandbox();
    installOfferRuntime(
      sb,
      `printf '{"status":"none"}\n'`,
      `/bin/bash "$WT_BOOT_RECOVERY" offline >/dev/null 2>&1
  printf '%s' "$?" > "$WT_LOG.boot"`,
    );
    const result = run(sb, cmd, {
      WT_INSTALLED_RELEASE_REF: "v1.2.3",
      WT_BOOT_RECOVERY: join(HERE, "../deploy/box/upgrade-restart.sh"),
      WT_REAL_FLOCK: "1",
      TMPDIR: sb.root,
    });
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('{"status":"none"}\n');
    expect(readFileSync(`${sb.log}.boot`, "utf8")).toBe("0");
    expect(readdirSync(sb.root).filter((name) => name.startsWith("waitron-offer."))).toEqual([]);
  });

  it("defers as lock unavailable when the lock file cannot be opened", () => {
    const sb = sandbox();
    installOfferRuntime(sb);
    mkdirSync(`${sb.boxDir}.upgrade.lock`);
    const result = run(sb, cmd, { WT_INSTALLED_RELEASE_REF: "v1.2.3" });
    expect(result.status).toBe(75);
    expect(result.stdout).toBe('{"status":"deferred","reason":"upgrade-lock-unavailable"}\n');
    expect(loggedCalls(sb)).not.toContain("flock -n 9");
  });

  it("asks the retained CLI past an empty attempt folder", () => {
    const sb = sandbox();
    const host = installOfferRuntime(sb, `printf '{"status":"offered","version":"1.2.3"}\n'`);
    mkdirSync(`${sb.boxDir}.upgrades/interrupted`, { recursive: true });
    const result = run(sb, cmd, { WT_INSTALLED_RELEASE_REF: "v1.2.2" });
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toBe('{"status":"offered","version":"1.2.3"}\n');
    expect(loggedCalls(sb)).toContainEqual(
      expect.stringContaining(
        `host:${host}/box/upgrades/cli.mjs check-upgrade-offer ${sb.boxDir} `,
      ),
    );
  });

  it.each([
    ["upgrade-busy", true, false, "v1.2.3"],
    ["upgrade-pending", false, true, "v1.2.3"],
    ["installed-version-unavailable", false, false, "main"],
  ])("defers for %s", (reason, busy, pending, ref) => {
    const sb = sandbox();
    installOfferRuntime(sb);
    if (pending) {
      mkdirSync(`${sb.boxDir}.upgrades/interrupted`, { recursive: true });
      writeFileSync(
        `${sb.boxDir}.upgrades/interrupted/attempt.json`,
        '{"phase":"awaiting-choice"}',
      );
    }
    const result = run(sb, cmd, {
      WT_INSTALLED_RELEASE_REF: ref,
      WT_UPGRADE_BUSY: busy ? "1" : "",
    });
    expect(result.status).toBe(75);
    expect(result.stdout).toBe(JSON.stringify({ status: "deferred", reason }) + "\n");
    expect(loggedCalls(sb)).toContain("flock -n 9");
    if (busy || pending)
      expect(loggedCalls(sb).some((call) => call.startsWith("docker "))).toBe(false);
  });
});
