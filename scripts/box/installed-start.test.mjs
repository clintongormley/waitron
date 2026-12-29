import { afterAll, describe, expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DISK_NOT_LOCKED } from "./disk-start.mjs";
import { grubNote } from "./system/state.test-support.mjs";

vi.setConfig({ testTimeout: 15_000 });

const scratch = mkdtempSync(join(tmpdir(), "b3-installed-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));
const stub = join(scratch, "command");
writeFileSync(
  stub,
  `#!/bin/bash
name="\${0##*/}"
case "$name" in
 cat) case "$*" in
  "") /bin/cat ;;
  */product_name) echo "\${DMI:-Waitron-B3-dev}" ;;
  */waitron-dev-root) echo installed-root ;;
  */waitron-dev-luks) echo installed-luks ;;
  */waitron-status.json|*/waitron-images.json) /bin/cat "$@" ;;
  *) echo machine-a ;; esac ;;
 findmnt)
  if [[ "$*" == *SOURCE* ]]; then echo '/dev/mapper/luks-installed-luks[/@rootfs-a]'
  elif [[ "$*" == *FSROOT* ]]; then printf '/@rootfs-a\n/@opt\n/@images\n/@volumes\n/@logs\n/@host-state\n'
  else echo "\${ROOT_UUID:-wrong-root}"; fi ;;
 readlink) [ "$*" = "-f /run/systemd/volatile-root" ] || exit 99; if [ -e "$PROBED" ] && [ -n "$FINAL_ROOT" ]; then echo "$FINAL_ROOT"
  else echo "\${SOURCE_ROOT:-/dev/vda2}"; fi ;;
 lsblk)
  if [ "$*" = "--json --tree -o PATH,TYPE,TRAN,SERIAL,LABEL" ]; then
   if [ -e "$PROBED" ]; then
    echo "\${FINAL_DISKS:-$DISKS}"; exit "\${FINAL_QUERY_EXIT:-0}"
   fi
   echo "$DISKS"
  elif [[ "$*" == *MOUNTPOINTS* ]]; then
   if [ -e "$PROBED" ]; then echo "\${FINAL_MOUNTED:-}"; exit "\${MOUNT_EXIT:-0}"; fi
   echo "\${MOUNTED:-}"
  elif [[ "$*" == *PKNAME* ]]; then
   if [ "\${!#}" = /dev/vda3 ]; then
    if [[ "$*" == *-d* ]]; then echo vda; else printf 'vda\nvda3\n'; fi
   else [[ "\${!#}" == "\${SOURCE_ROOT:-/dev/vda2}" ]] || exit 99; echo "\${SOURCE_PARENT:-vda}"; fi
  else exit 99; fi ;;
 ls)
  if [ -e "$PROBED" ]; then echo "\${FINAL_HOLDERS:-}"; exit "\${HOLDER_EXIT:-0}"; fi
  echo "\${HOLDERS:-}" ;;
 blockdev)
  read -r count < "$SIZE_CALLS"
  printf '%s\n' "$((count + 1))" > "$SIZE_CALLS"
  if [ "$count" = 0 ]; then echo "\${DISK_SIZE:-12884901888}"; else echo "\${FINAL_SIZE:-12884901888}"; fi ;;
 sleep) : ;;
 curl)
  echo "curl $*" >> "$WRITES"
  if [[ "$*" == */health ]]; then exit 0; fi
  code="\${SETUP_HTTP:-404}"
  if [ "$code" = 200 ]; then
   for ((i=1; i<=$#; i++)); do
    if [ "\${!i}" = -o ]; then ((i+=1)); printf '%s' "$API_STATUS" > "\${!i}"; fi
   done
  fi
  if [[ "$*" == *http_code* ]]; then printf '%s' "$code"; fi
  if [[ "$1" == *f* && "$code" != 200 ]]; then exit 22; fi ;;
 cmp)
  [ "$*" = "-n 12884901888 /dev/vdb /dev/zero" ] || [ "$*" = "-n 12884901888 /dev/vda /dev/zero" ] || exit 99
  exit "\${OCCUPIED:-0}" ;;
 systemd-cryptsetup) echo chip >> "$WRITES"; exit "\${CHIP_EXIT:-0}" ;;
 tpm2_pcrextend) echo "extend:$(/bin/cat "$B3_OPEN_MARKER")" >> "$WRITES"; exit "\${EXTEND_EXIT:-0}" ;;
 reboot) echo reboot >> "$WRITES" ;;
 systemctl) echo "systemctl $*" >> "$WRITES"; exit "\${APP_START_EXIT:-0}" ;;
 apparmor_parser) echo apparmor >> "$WRITES"; exit "\${APPARMOR_EXIT:-0}" ;;
 node)
  if [ "$1" = /opt/waitron-host/box/installer-hardware.mjs ]; then
   : > "$PROBED"
   echo "\${HARDWARE-ready}"; exit "\${PROBE_EXIT:-0}"
  fi
  if [ "$1" = /opt/waitron-host/box/installer-return.mjs ]; then
   [ "\${NOTICE:-}" != "" ] || { echo install.refused:occupied >&2; exit 1; }
   printf '%s\n' "$NOTICE"; exit "\${RETURN_EXIT:-0}"
  fi
  [ "$1" = /opt/waitron-host/box/disk-start.mjs ] || exit 99
  [ "\${DISK_CHECK_EXIT:-0}" = 0 ] || exit 1
  echo '{"action":"ready","diskUuid":"installed-luks","openedBy":"chip","emptyPassword":false,"keySlots":2,"tpmSlots":1,"tpmPcrs":[[5,7,8,9,15]]}' ;;
 docker)
  echo "docker $* profile=$WAITRON_PRINT_AGENT_APPARMOR" >> "$WRITES"
  [ "\${DOCKER_EXIT:-43}" = 0 ] || exit "\${DOCKER_EXIT:-43}"
  case "$*" in
   'compose config --format json') echo '{"services":{"app":{"image":"app"},"print-agent":{"image":"agent"},"mailpit":{"image":"mailpit"},"tunnel":{"image":"tunnel"}}}' ;;
   'image inspect '*) echo "sha256:$3" ;;
   'compose ps -q') echo containers ;;
   'inspect '*) echo '[{"Config":{"Labels":{"com.docker.compose.service":"app"}},"State":{"Status":"running"}},{"Config":{"Labels":{"com.docker.compose.service":"print-agent"}},"State":{"Status":"running"}},{"Config":{"Labels":{"com.docker.compose.service":"mailpit"}},"State":{"Status":"running"}},{"Config":{"Labels":{"com.docker.compose.service":"tunnel"}},"State":{"Status":"running"}}]' ;;
  esac ;;
 sfdisk)
  if [ "$1" = --json ]; then
   [ "$2" = /dev/vda ] || { printf 'sfdisk parent: <%s>\n' "$2" >&2; exit 17; }
   printf '%s\n' "$PARTITION_JSON"; exit 0
  fi
  echo "$*" >> "$WRITES"
  if [ "\${PARTITION_EXIT:-42}" = 0 ]; then /bin/cat > "$LAYOUT_FILE"; fi
  exit "\${PARTITION_EXIT:-42}" ;;
 mktemp) /usr/bin/mktemp -d "$B3_TMP/install.XXXXXX" ;;
 mkfs.vfat|mkfs.ext4|udevadm|umount) : ;;
 cryptsetup)
  if [ "$1" = status ]; then
   [ "$2" = /dev/mapper/luks-installed-luks ] || exit 4
   echo '  device: /dev/vda3'; exit "\${CRYPT_STATUS:-0}"
  fi
  if [ "$1" = luksUUID ]; then echo "\${LUKS_UUID:-installed-luks}"; exit 0; fi
  if [ "$1" = luksDump ] && [ -n "\${HEADER:-}" ]; then printf '%s\n' "$HEADER"; exit 0; fi
  if [ "$1" = luksDump ]; then printf 'Version: 2\nSubsystem: waitron-box-1\n'; exit 0; fi
  echo "cryptsetup $*" >> "$WRITES"
  if [ "$1 $2" = 'token import' ]; then /bin/cat >> "$WRITES"; exit "\${MARK_EXIT:-0}"; fi
  for ((i=1; i<=$#; i++)); do
   if [ "\${!i}" = --key-file ]; then ((i+=1)); [ -f "\${!i}" ] && [ ! -s "\${!i}" ] || exit 95; fi
  done
  if [ "$1" = open ]; then exit "\${OPEN_EXIT:-0}"; fi
  if [[ "$*" == *luksFormat* ]]; then exit "\${FORMAT_EXIT:-0}"; fi ;;
 mkfs.btrfs) echo "btrfs $*" >> "$WRITES"; exit "\${BTRFS_EXIT:-44}" ;;
 btrfs) : ;;
 mount)
  echo "mount $*" >> "$WRITES"
  if [[ "$*" == "-o ro /dev/vda3 "* ]]; then /bin/cp -R "$PAYLOAD/." "\${!#}/"; fi ;;
 cp)
  echo "cp $*" >> "$WRITES"
  if [[ "$*" == '-a --sparse=always '* ]]; then shift 2; /bin/cp -R "$@"; else /bin/cp "$@"; fi ;;
 tar) : ;;
 blkid) echo "uuid-of-\${!#}" ;;
 grub-editenv) if [ "$2" = create ]; then echo '# GRUB Environment Block' > "$1"; else printf '%s\n' "$3" >> "$1"; fi ;;
 sync) : ;;
 *) echo "unexpected $name $*" >&2; exit 99 ;;
esac
`,
  { mode: 0o700 },
);
for (const name of [
  "cat",
  "findmnt",
  "readlink",
  "sleep",
  "curl",
  "lsblk",
  "blockdev",
  "cmp",
  "sfdisk",
  "apparmor_parser",
  "systemctl",
  "docker",
  "node",
  "systemd-cryptsetup",
  "tpm2_pcrextend",
  "reboot",
  "ls",
  "mktemp",
  "mkfs.vfat",
  "mkfs.ext4",
  "udevadm",
  "umount",
  "cryptsetup",
  "mkfs.btrfs",
  "btrfs",
  "mount",
  "cp",
  "tar",
  "blkid",
  "grub-editenv",
  "sync",
])
  symlinkSync(stub, join(scratch, name));
const disk = (path = "/dev/vdb", serial = "waitron-dev-target") => ({
  path,
  type: "disk",
  serial,
  size: 12884901888,
});
const bootPartition = { path: "/dev/vda1", type: "part" };
const rootPartition = { path: "/dev/vda2", type: "part" };
const payloadPartition = { path: "/dev/vda3", type: "part", label: "WAITRON_PAYLOAD" };
const source = {
  ...disk("/dev/vda", "waitron-dev-stick"),
  tran: "usb",
  children: [bootPartition, rootPartition, payloadPartition],
};
const inventory = (...blockdevices) => JSON.stringify({ blockdevices });
function writer(env = {}, args = []) {
  const writes = join(scratch, "writes");
  writeFileSync(writes, "");
  const sizeCalls = join(scratch, "size-calls");
  writeFileSync(sizeCalls, "0\n");
  const result = spawnSync("bash", [resolve("deploy/box/install-dev.sh"), ...args], {
    env: {
      ...process.env,
      PATH: `${scratch}:${process.env.PATH}`,
      WRITES: writes,
      SIZE_CALLS: sizeCalls,
      PROBED: join(mkdtempSync(join(scratch, "scan-")), "done"),
      B3_TMP: scratch,
      LAYOUT_FILE: join(scratch, "layout"),
      DISKS: JSON.stringify({ blockdevices: [source, disk()] }),
      ...env,
    },
    encoding: "utf8",
    timeout: 5000,
  });
  return { ...result, writes: readFileSync(writes, "utf8") };
}

describe("development disk writer", () => {
  it.each([
    ["arguments", {}, ["/dev/vda"]],
    ["machine", { DMI: "ordinary laptop" }],
    ["disk-count", { DISKS: JSON.stringify({ blockdevices: [source, disk(), disk("/dev/vdc")] }) }],
    [
      "serial",
      { DISKS: JSON.stringify({ blockdevices: [source, disk("/dev/vdb", "personal-disk")] }) },
    ],
    ["disk-count", { DISKS: JSON.stringify({ blockdevices: [source] }) }],
    ["occupied", { OCCUPIED: "1" }],
    ["compare", { OCCUPIED: "2", NOTICE: "Must not run return" }],
    ["mounted", { FINAL_MOUNTED: "/personal" }],
    ["holders", { FINAL_HOLDERS: "dm-0" }],
    ["mounted", { MOUNT_EXIT: "1" }],
    ["holders", { HOLDER_EXIT: "1" }],
    ["inventory", { FINAL_QUERY_EXIT: "1" }],
    ["device", { DISKS: JSON.stringify({ blockdevices: [source, disk("/dev/sdb")] }) }],
    ["size", { DISK_SIZE: "12884901887", FINAL_SIZE: "12884901887" }],
    ["size", { FINAL_SIZE: "12884901889" }],
    ["serial", { FINAL_DISKS: inventory(source, disk("/dev/vdb", "replacement-disk")) }],
    ["source", { FINAL_ROOT: "/dev/vda1" }],
    ["source", { FINAL_DISKS: inventory({ ...source, path: "/dev/vdd" }, disk()) }],
    ["source", { FINAL_DISKS: inventory({ ...source, serial: "replacement" }, disk()) }],
    ["mounted", { MOUNTED: "/personal" }],
    ["no-tpm", { HARDWARE: "no-tpm" }],
    ["secure-boot-off", { HARDWARE: "secure-boot-off" }],
    ["no-tpm", { HARDWARE: "no-tpm", WAITRON_DISK_NOT_LOCKED: "YES" }],
    ["hardware", { PROBE_EXIT: "1", HARDWARE: "no-tpm", WAITRON_DISK_NOT_LOCKED: "yes" }],
    ["hardware", { HARDWARE: "ready later", WAITRON_DISK_NOT_LOCKED: "yes" }],
    ["hardware", { PROBE_EXIT: "127", HARDWARE: "" }],
    ["hardware", { PROBE_EXIT: "1" }],
    ["hardware", { HARDWARE: "" }],
    ["hardware", { HARDWARE: "ready later" }],
    ["holders", { HOLDERS: "dm-0" }],
  ])("refuses %s before any partition write", (reason, env, args = []) => {
    const result = writer(env, args);
    expect(result.stderr).toContain(`install.refused:${reason}`);
    expect(result.status).toBe(1);
    expect(result.writes).toBe("");
  });
  it.each(["no-tpm", "secure-boot-off"])(
    "honours the explicit not-locked choice for %s",
    (HARDWARE) => {
      const result = writer({ HARDWARE, WAITRON_DISK_NOT_LOCKED: "yes" });
      expect(result.status).toBe(42);
      expect(result.writes).toBe("/dev/vdb\n");
    },
  );
  it.each([
    ["no boot partition", "source", [source, disk()], { SOURCE_ROOT: "/dev/missing" }],
    ["wrong serial", "source", [{ ...source, serial: "other" }, disk()]],
    ["non-USB", "source", [{ ...source, tran: "sata" }, disk()]],
    ["optical", "source", [{ ...source, type: "rom" }, disk()]],
    ["loop", "source", [{ ...source, type: "loop" }, disk()]],
    ["ambiguous root", "source", [source, { ...disk(), children: [rootPartition] }]],
    [
      "missing payload",
      "payload",
      [{ ...source, children: [bootPartition, rootPartition] }, disk()],
    ],
    [
      "foreign payload",
      "payload",
      [
        { ...source, children: [bootPartition, rootPartition] },
        { ...disk(), children: [{ ...payloadPartition, path: "/dev/vdb1" }] },
      ],
    ],
    [
      "duplicate label",
      "payload",
      [source, disk(), { ...payloadPartition, type: "loop", path: "/dev/loop0" }],
    ],
    [
      "root labelled as payload",
      "payload",
      [
        { ...source, children: [bootPartition, { ...rootPartition, label: "WAITRON_PAYLOAD" }] },
        disk(),
      ],
    ],
    ["extra zram", "disk-count", [source, disk(), disk("/dev/zram0")]],
    [
      "changed payload",
      "payload",
      [source, disk()],
      {
        FINAL_DISKS: inventory(
          {
            ...source,
            children: [bootPartition, rootPartition, { ...payloadPartition, path: "/dev/vda4" }],
          },
          disk(),
        ),
      },
    ],
    [
      "changed target",
      "device",
      [source, disk()],
      { FINAL_DISKS: inventory(source, disk("/dev/vdc")) },
    ],
  ])("rejects %s without writing", (_, reason, devices, env) => {
    const result = writer({ DISKS: inventory(...devices), ...env });
    expect(result.writes).toBe("");
    expect(result.stderr).toContain(`install.refused:${reason}`);
    expect(result.status).toBe(1);
  });
  it("returns to an occupied Waitron target without falling through to the disk writer", () => {
    const result = writer({
      OCCUPIED: "1",
      HARDWARE: "secure-boot-off",
      NOTICE: "This box already has Waitron (Harbour Restaurant Ltd).",
    });
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe("This box already has Waitron (Harbour Restaurant Ltd).");
    expect(result.stderr).toBe("");
    expect(result.writes).toBe("");
  });
  it("ends unsuccessfully without writing when firmware return fails", () => {
    const result = writer({
      OCCUPIED: "1",
      NOTICE: "Cannot start the installed box.",
      RETURN_EXIT: "19",
    });
    expect(result.status).toBe(19);
    expect(result.writes).toBe("");
  });
  it("excludes the USB source while admitting the virtio target", () => {
    const result = writer({
      SOURCE_ROOT: "/dev/sda2",
      SOURCE_PARENT: "sda",
      DISKS: JSON.stringify({
        blockdevices: [
          disk("/dev/vda"),
          { path: "/dev/sr0", type: "rom" },
          {
            ...source,
            path: "/dev/sda",
            children: [
              { ...bootPartition, path: "/dev/sda1" },
              { ...rootPartition, path: "/dev/sda2" },
              { ...payloadPartition, path: "/dev/sda3" },
            ],
          },
        ],
      }),
    });
    expect(result.status).toBe(42);
    expect(result.writes).toBe("/dev/vda\n");
  });
  it("admits only the blank named QEMU target to the first partition write", () => {
    const result = writer();
    expect(result.status).toBe(42);
    expect(result.writes).toBe("/dev/vdb\n");
  });
  it("formats LUKS2 before btrfs and closes the opened mapper on a later failure", () => {
    const result = writer({ PARTITION_EXIT: "0" });
    expect(result.status).toBe(44);
    expect(result.writes).toMatch(
      /cryptsetup .*--type luks2 .*--key-file \S+ luksFormat \/dev\/vdb3/,
    );
    expect(result.writes).toMatch(/cryptsetup open --key-file \S+ \/dev\/vdb3 waitron-dev-root/);
    expect(result.writes).toContain("btrfs -q -f /dev/mapper/waitron-dev-root\n");
    expect(result.writes).toContain("cryptsetup close waitron-dev-root\n");
    expect(readFileSync(join(scratch, "layout"), "utf8")).toContain(
      'type=a8aaea61-baef-47f4-9cff-c4c967ee12c7, name="waitron-box"',
    );
    expect(result.writes).toContain("--subsystem waitron-box-1");
  });
  it("marks the disk as not locked after the format and before opening it", () => {
    const { writes } = writer({ PARTITION_EXIT: "0", WAITRON_DISK_NOT_LOCKED: "yes" });
    const lines = writes.split("\n");
    const mark = lines.indexOf("cryptsetup token import --json-file - /dev/vdb3");
    expect(lines[mark - 1]).toMatch(/luksFormat \/dev\/vdb3$/);
    expect(JSON.parse(lines[mark + 1])).toEqual(DISK_NOT_LOCKED);
    expect(lines[mark + 2]).toMatch(/^cryptsetup open /);
  });
  it.each([undefined, "", "no", "YES", "1", "true", "yes "])(
    "writes no mark when WAITRON_DISK_NOT_LOCKED is %j",
    (value) => {
      const { writes } = writer({ PARTITION_EXIT: "0", WAITRON_DISK_NOT_LOCKED: value });
      expect(writes).toMatch(/luksFormat/);
      expect(writes).not.toContain("token");
    },
  );
  it("does not open the disk or format btrfs when the mark cannot be written", () => {
    const env = { PARTITION_EXIT: "0", WAITRON_DISK_NOT_LOCKED: "yes", MARK_EXIT: "46" };
    const result = writer(env);
    expect(result.status).toBe(46);
    expect(result.writes).not.toMatch(/cryptsetup open|btrfs/);
  });
  it("does not format btrfs when LUKS creation fails", () => {
    const result = writer({ PARTITION_EXIT: "0", FORMAT_EXIT: "45" });
    expect(result.status).toBe(45);
    expect(result.writes).not.toContain("btrfs");
    expect(result.writes).not.toContain("cryptsetup close");
  });
});

describe("the installed layout", () => {
  function install(env = {}) {
    const folder = mkdtempSync(join(scratch, "layout-"));
    const payload = join(folder, "payload");
    const files = {
      "boot/vmlinuz-6.12": "kernel",
      "boot/initrd.img-6.12": "start-up image",
      "usr/lib/modules/6.12/modules.dep": "",
      "usr/local/lib/waitron/efi/BOOTX64.EFI": "shim",
      "usr/local/lib/waitron/efi/grubx64.efi": "signed grub",
      "usr/local/lib/waitron/efi/mmx64.efi": "key manager",
      "etc/hostname": "box",
      "opt/waitron/.env": "",
    };
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(payload, path, ".."), { recursive: true });
      writeFileSync(join(payload, path), text);
    }
    const result = writer({
      PARTITION_EXIT: "0",
      BTRFS_EXIT: "0",
      PAYLOAD: payload,
      B3_TMP: folder,
      ...env,
    });
    expect(result.status, result.stderr).toBe(0);
    expect(result.writes).toContain("mount -o ro /dev/vda3 ");
    const work = join(
      folder,
      readdirSync(folder).find((name) => name.startsWith("install.")),
    );
    return { ...result, root: join(work, "root") };
  }
  /**
   * Run the written menu as shell text, with GRUB's commands stood in for. `commands` holds each one
   * as GRUB measures it into the disk key's registers: after its variables are filled in.
   */
  function run(boot, env = {}) {
    const result = spawnSync(
      "/bin/bash",
      [
        "-c",
        `ran() { printf '%s\n' "$*" >&3; }
set() { ran set "$@"; eval "$1"; }
unset() { ran unset "$@"; builtin unset "$@"; }
test() { ran test "$@"; builtin test "$@"; }
[() { ran [ "$@"; builtin [ "$@"; }
search() { ran search "$@"; echo "search $*"; }
note() { [[ -f "$BOOT$1" && "$(/usr/bin/head -n 1 "$BOOT$1")" == "# GRUB Environment Block" ]]; }
load_env() {
  ran load_env "$@"
  note "$3" || return 1
  while IFS= read -r line; do
    if [[ "$line" == "$4="* ]]; then printf -v "$4" '%s' "\${line#*=}"; fi
  done < "$BOOT$3"
}
save_env() {
  ran save_env "$@"
  note "$2" && [[ "$REFUSES_WRITES" != 1 ]] || return 1
  printf '%s\n' '# GRUB Environment Block' \${!3+"$3=\${!3}"} > "$BOOT$2"
  echo "saved:\${!3:-blank}"
}
linux() { ran linux "$@"; echo "linux $*"; loaded=no; if [[ -f "$BOOT$1" ]]; then loaded=yes; fi; }
initrd() { ran initrd "$@"; echo "initrd $*"; [[ -f "$BOOT$1" ]]; }
boot() { ran boot; echo boot; if [[ "$loaded" == yes ]]; then exit 0; fi; }
reboot() { ran reboot; echo reboot; exit 0; }
source() { ran source "$@"; if [[ -f "$BOOT$1" ]]; then . "$BOOT$1"; fi; }
. "$BOOT/efi/EFI/BOOT/grub.cfg"`,
      ],
      {
        env: { BOOT: boot, PATH: "", ...env },
        encoding: "utf8",
        timeout: 5000,
        stdio: ["ignore", "pipe", "pipe", "pipe"],
      },
    );
    expect(result.error).toBeUndefined();
    expect(result.stderr).toBe("");
    const lines = (text) => text.trim().split("\n");
    return { steps: lines(result.stdout), commands: lines(result.output[3]) };
  }
  const start = (boot, env) => run(boot, env).steps;
  const refusesWrites = { REFUSES_WRITES: "1" };
  /** An installed boot part holding both systems, with the given notes. */
  function twoSystems(notes = {}) {
    const boot = join(install().root, "boot");
    cpSync(join(boot, "a"), join(boot, "b"), { recursive: true });
    for (const [name, text] of Object.entries(notes)) {
      const file = join(boot, `${name}.env`);
      if (text === undefined) rmSync(file);
      else writeFileSync(file, text);
    }
    return boot;
  }
  const note = (line) => `# GRUB Environment Block\n${line}\n`;

  it("the installer writes a menu that blanks the start-once note before it starts a system, and restarts when the kernel does not load", () => {
    const { root } = install();
    const boot = join(root, "boot");
    expect(readdirSync(boot).sort()).toEqual(["a", "efi", "once.env", "usual.env"]);
    expect(readFileSync(join(boot, "a/vmlinuz"), "utf8")).toBe("kernel");
    expect(readFileSync(join(boot, "a/initrd.img"), "utf8")).toBe("start-up image");
    const efi = join(boot, "efi/EFI/BOOT");
    expect(readdirSync(efi).sort()).toEqual([
      "BOOTX64.EFI",
      "grub.cfg",
      "grubx64.efi",
      "mmx64.efi",
    ]);
    const steps = (system, panic = 30) => [
      "search --no-floppy --fs-uuid --set=root uuid-of-/dev/vdb2",
      "saved:blank",
      `linux /${system}/vmlinuz root=UUID=uuid-of-/dev/mapper/waitron-dev-root rootfstype=btrfs rootflags=subvol=@rootfs-${system} rw console=ttyS0,115200 console=tty1 quiet rd.shell=0 rd.emergency=reboot rd.luks=0 rd.waitron.luks.uuid=installed-luks rd.waitron.boot.uuid=uuid-of-/dev/vdb2 panic=${panic} rd.waitron.system=${system}`,
      `initrd /${system}/initrd.img`,
      "boot",
    ];
    expect(start(boot)).toEqual(steps("a"));
    const options = readFileSync(join(boot, "a/start.cfg"), "utf8");
    cpSync(join(boot, "a"), join(boot, "b"), { recursive: true });
    writeFileSync(join(boot, "b/start.cfg"), options.replace("panic=30", "panic=31"));
    writeFileSync(join(boot, "once.env"), note("once=b"));
    expect(start(boot)).toEqual(steps("b", 31));
    expect(start(boot)).toEqual(steps("a"));
    rmSync(join(boot, "b/vmlinuz"));
    writeFileSync(join(boot, "once.env"), note("once=b"));
    expect(start(boot)).toEqual([...steps("b", 31), "reboot"]);
    expect(start(boot)).toEqual(steps("a"));
  });

  it("a disk that is not locked starts with the option as the last one on its kernel command line", () => {
    const plain = join(install().root, "boot");
    const boot = join(install({ WAITRON_DISK_NOT_LOCKED: "yes" }).root, "boot");
    const [linux, ...rest] = readFileSync(join(plain, "a/start.cfg"), "utf8").split("\n");
    expect(readFileSync(join(boot, "a/start.cfg"), "utf8").split("\n")).toEqual([
      `${linux} rd.waitron.not-locked`,
      ...rest,
    ]);
    expect(readdirSync(join(boot, "a")).sort()).toEqual(["initrd.img", "start.cfg", "vmlinuz"]);
    const steps = start(plain);
    expect(steps[2]).toMatch(/^linux /);
    steps[2] += " rd.waitron.not-locked";
    expect(start(boot)).toEqual(steps);
  });

  it.each(["", "no", "YES", "1", "true", "yes "])(
    "writes the usual kernel command line when WAITRON_DISK_NOT_LOCKED is %j",
    (value) => {
      const [plain, other] = [{}, { WAITRON_DISK_NOT_LOCKED: value }].map((env) =>
        readFileSync(join(install(env).root, "boot/a/start.cfg"), "utf8"),
      );
      expect(plain).not.toContain("not-locked");
      expect(other).toBe(plain);
    },
  );

  it.each([
    ["missing", undefined],
    ["damaged", "damaged"],
    ["empty", note("usual=")],
  ])("the menu starts the first system as usual when the usual note is %s", (_, usual) => {
    const { steps, commands } = run(twoSystems({ usual }));
    expect(steps.slice(-2)).toEqual(["initrd /a/initrd.img", "boot"]);
    expect(commands).toEqual(run(twoSystems()).commands);
  });

  it("the menu starts the first system when the usual note names an unknown one", () => {
    const steps = start(twoSystems({ usual: note("usual=c") }));
    expect(steps.slice(-2)).toEqual(["initrd /a/initrd.img", "boot"]);
  });

  it.each([
    ["missing", undefined],
    ["damaged", "damaged"],
    ["empty", note("once=")],
  ])("the menu starts the usual system as usual when the start-once note is %s", (_, once) => {
    const usual = note("usual=b");
    const { steps, commands } = run(twoSystems({ usual, once }));
    expect(steps.slice(-2)).toEqual(["initrd /b/initrd.img", "boot"]);
    expect(commands).toEqual(run(twoSystems({ usual })).commands);
  });

  it("the menu returns to the usual system after a start-once note that names an unknown one", () => {
    const boot = twoSystems({ once: note("once=c") });
    expect(start(boot).at(-1)).toBe("reboot");
    expect(start(boot).slice(-2)).toEqual(["initrd /a/initrd.img", "boot"]);
  });

  it("the menu starts the usual system, not the trial, while the start-once note cannot be blanked", () => {
    const boot = twoSystems({ once: note("once=b") });
    for (let count = 0; count < 2; count++)
      expect(start(boot, refusesWrites).slice(-2)).toEqual(["initrd /a/initrd.img", "boot"]);
  });

  it.each([
    ["a", "vmlinuz"],
    ["b", "vmlinuz"],
    ["a", "initrd.img"],
    ["b", "initrd.img"],
    ["a", "start.cfg"],
  ])("the menu starts the other system when usual system %s has no %s", (system, file) => {
    const boot = twoSystems({ usual: note(`usual=${system}`) });
    rmSync(join(boot, system, file));
    const other = system === "a" ? "b" : "a";
    expect(start(boot).slice(-2)).toEqual([`initrd /${other}/initrd.img`, "boot"]);
  });

  it("the menu returns to the usual system after a trial without its start-up image", () => {
    const boot = twoSystems({ once: note("once=b") });
    rmSync(join(boot, "b/initrd.img"));
    expect(start(boot).slice(-2)).toEqual(["initrd /b/initrd.img", "reboot"]);
    expect(start(boot).slice(-2)).toEqual(["initrd /a/initrd.img", "boot"]);
  });

  it("the menu restarts the box when neither system has a kernel", () => {
    const boot = twoSystems();
    for (const system of ["a", "b"]) rmSync(join(boot, system, "vmlinuz"));
    expect(start(boot).at(-1)).toBe("reboot");
  });

  it("the menu runs the same commands however a system comes to start, so its disk key fits", () => {
    const usual = Object.fromEntries(
      ["a", "b"].map((system) => [
        system,
        run(twoSystems({ usual: note(`usual=${system}`) })).commands,
      ]),
    );
    expect(usual.a).toContain("source /a/start.cfg");
    expect(usual.b).toContain("source /b/start.cfg");
    for (const [system, other] of ["ab", "ba"]) {
      const notes = { usual: note(`usual=${other}`), once: note(`once=${system}`) };
      expect(run(twoSystems(notes)).commands).toEqual(usual[system]);
      expect(run(twoSystems(notes), refusesWrites).commands).toEqual(usual[other]);
    }
  });

  it("the shared part is mounted before the disk key check", () => {
    const { root, writes } = install();
    const calls = writes.split("\n");
    const mounted = calls.findIndex((call) => /^mount -o subvol=@opt .*\/root\/opt$/.test(call));
    expect(mounted).toBeGreaterThan(-1);
    expect(mounted).toBeLessThan(calls.findIndex((call) => call.startsWith("cp -a --sparse")));
    const fstab = readFileSync(join(root, "etc/fstab"), "utf8");
    expect(fstab).toMatch(/^UUID=\S+ \/ btrfs defaults,subvol=@rootfs-a 0 0$/m);
    expect(fstab).toMatch(/^UUID=\S+ \/opt btrfs defaults,subvol=@opt 0 0$/m);
    for (const unit of ["waitron-disk-start", "waitron-disk-ready"]) {
      const text = readFileSync(resolve(`deploy/box/${unit}.service`), "utf8");
      expect(text).toContain("/opt/waitron-host/box/disk-start.mjs");
      expect(/^RequiresMountsFor=(.*)$/m.exec(text)?.[1].split(" ")).toContain("/opt");
    }
  });
});

describe("installed startup", () => {
  const bashEnv = join(scratch, "bash-env");
  writeFileSync(bashEnv, `cd() { builtin cd "$B3_TEST_CWD"; }\n`);
  it.each([
    ["43", 43, "systemctl start waitron-app.service\n"],
    ["7", 7, "systemctl start waitron-app.service\n"],
  ])("starts through the application owner and stops on refusal (%s)", (startExit, code, calls) => {
    const writes = join(scratch, "startup-calls");
    writeFileSync(writes, "");
    const result = spawnSync("bash", [resolve("deploy/box/start-dev.sh")], {
      env: {
        ...process.env,
        PATH: `${scratch}:${process.env.PATH}`,
        ROOT_UUID: "installed-root",
        BASH_ENV: bashEnv,
        B3_TEST_CWD: scratch,
        WRITES: writes,
        APP_START_EXIT: startExit,
      },
      encoding: "utf8",
      timeout: 5000,
    });
    expect(result.status).toBe(code);
    expect(readFileSync(writes, "utf8")).toBe(calls);
  });
  it("holds an interrupted upgrade before AppArmor or Compose starts", () => {
    const box = mkdtempSync(join(scratch, "held-box-"));
    mkdirSync(`${box}.upgrades/interrupted`, { recursive: true });
    writeFileSync(`${box}.upgrades/interrupted/partial`, "retain for recovery");
    const writes = join(box, "calls");
    writeFileSync(writes, "");
    const result = spawnSync("bash", [resolve("deploy/box/start-dev.sh")], {
      env: {
        ...process.env,
        PATH: `${scratch}:${process.env.PATH}`,
        ROOT_UUID: "installed-root",
        BASH_ENV: bashEnv,
        B3_TEST_CWD: box,
        WRITES: writes,
        DOCKER_EXIT: "0",
      },
      encoding: "utf8",
      timeout: 5000,
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("start.refused:upgrade-pending");
    expect(readFileSync(writes, "utf8")).toBe("");
    expect(readFileSync(`${box}.upgrades/interrupted/partial`, "utf8")).toBe("retain for recovery");
  });
  it("starts an already set-up server without waiting for the absent setup route", () => {
    const writes = join(scratch, "set-up-start-calls");
    writeFileSync(writes, "");
    const result = spawnSync("bash", [resolve("deploy/box/start-dev.sh")], {
      env: {
        ...process.env,
        PATH: `${scratch}:${process.env.PATH}`,
        ROOT_UUID: "installed-root",
        BASH_ENV: bashEnv,
        B3_TEST_CWD: scratch,
        WRITES: writes,
        DOCKER_EXIT: "0",
      },
      encoding: "utf8",
      timeout: 5000,
    });
    expect(result.status).toBe(0);
    expect(result.stdout).not.toContain("B3_INSTALLED:");
    expect(readFileSync(writes, "utf8")).toContain("https://127.0.0.1/health");
  });
  it("does not call a setup server's HTTP 500 an already set-up server", () => {
    const writes = join(scratch, "failed-start-calls");
    writeFileSync(writes, "");
    const result = spawnSync("bash", [resolve("deploy/box/start-dev.sh")], {
      env: {
        ...process.env,
        PATH: `${scratch}:${process.env.PATH}`,
        ROOT_UUID: "installed-root",
        BASH_ENV: bashEnv,
        B3_TEST_CWD: scratch,
        WRITES: writes,
        DOCKER_EXIT: "0",
        SETUP_HTTP: "500",
      },
      encoding: "utf8",
      timeout: 5000,
    });
    expect(result.status).toBe(1);
    expect(result.stdout).not.toContain("B3_INSTALLED:");
  });
  it("refuses an unconfirmed disk key before Compose can start", () => {
    const writes = join(scratch, "disk-key-refusal-calls");
    writeFileSync(writes, "");
    const result = spawnSync("bash", [resolve("deploy/box/start-dev.sh")], {
      env: {
        ...process.env,
        PATH: `${scratch}:${process.env.PATH}`,
        ROOT_UUID: "installed-root",
        BASH_ENV: bashEnv,
        B3_TEST_CWD: scratch,
        WRITES: writes,
        DISK_CHECK_EXIT: "1",
      },
      encoding: "utf8",
      timeout: 5000,
    });
    expect(readFileSync(writes, "utf8")).toBe("");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("start.refused:disk-key");
  });
  it("refuses the wrong mounted root before Docker starts", () => {
    const result = spawnSync("bash", [resolve("deploy/box/start-dev.sh")], {
      env: { ...process.env, PATH: `${scratch}:${process.env.PATH}` },
      encoding: "utf8",
      timeout: 5000,
    });
    expect(result.stderr).toContain("start.refused:root-uuid");
    expect(result.status).toBe(1);
  });
  it.each([{ CRYPT_STATUS: "4" }, { LUKS_UUID: "another-disk" }])(
    "refuses an unencrypted or mismatched backing before starting services (%j)",
    (env) => {
      const writes = join(scratch, "wrong-backing-calls");
      writeFileSync(writes, "");
      const result = spawnSync("bash", [resolve("deploy/box/start-dev.sh")], {
        env: {
          ...process.env,
          PATH: `${scratch}:${process.env.PATH}`,
          ROOT_UUID: "installed-root",
          BASH_ENV: bashEnv,
          B3_TEST_CWD: scratch,
          WRITES: writes,
          ...env,
        },
        encoding: "utf8",
        timeout: 5000,
      });
      expect(result.stderr).toContain("start.refused:encrypted-root");
      expect(result.status).toBe(1);
      expect(readFileSync(writes, "utf8")).toBe("");
    },
  );
  it("reports the direct backing disk when the opened mapper is its child", () => {
    const script = join(scratch, "full-start.sh");
    writeFileSync(
      script,
      readFileSync(resolve("deploy/box/start-dev.sh"), "utf8").replaceAll(
        "/run/waitron-",
        `${scratch}/waitron-`,
      ),
    );
    const writes = join(scratch, "evidence-calls");
    writeFileSync(writes, "");
    const result = spawnSync("bash", [script], {
      env: {
        ...process.env,
        PATH: `${scratch}:${process.env.PATH}`,
        ROOT_UUID: "installed-root",
        BASH_ENV: bashEnv,
        B3_TEST_CWD: scratch,
        WRITES: writes,
        DOCKER_EXIT: "0",
        SETUP_HTTP: "200",
        API_STATUS: JSON.stringify({
          provisioned: false,
          environment: "preproduction",
          installationOrigin: "usb",
          needs: ["venue"],
        }),
        PARTITION_JSON: JSON.stringify({
          partitiontable: {
            sectorsize: 512,
            partitions: [
              { size: 1048576 },
              { size: 2097152 },
              { size: 22016000, type: "A8AAEA61-BAEF-47F4-9CFF-C4C967EE12C7", name: "waitron-box" },
            ],
          },
        }),
      },
      encoding: "utf8",
      timeout: 5000,
    });
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    const evidence = JSON.parse(result.stdout.trim().slice("B3_INSTALLED:".length));
    expect(evidence).toMatchObject({
      luksUuid: "installed-luks",
      luksVersion: "2",
      luksSubsystem: "waitron-box-1",
      dataPartition: { type: "A8AAEA61-BAEF-47F4-9CFF-C4C967EE12C7", name: "waitron-box" },
      partitionBytes: [536870912, 1073741824, 11272192000],
    });
  });
});

describe("the startup-image unlock", () => {
  function unlock({ boot, ...env }) {
    const folder = mkdtempSync(join(scratch, "unlock-"));
    mkdirSync(join(folder, "devices"));
    if (boot) {
      mkdirSync(join(folder, "devices", "test-boot"));
      for (const [name, text] of Object.entries(boot))
        if (text !== undefined) writeFileSync(join(folder, "devices", "test-boot", name), text);
    }
    writeFileSync(join(folder, "devices", "test-luks"), "");
    const marker = join(folder, "waitron-disk-opened");
    const script = join(folder, "unlock.sh");
    writeFileSync(
      script,
      readFileSync(resolve("deploy/box/dracut/95waitron/unlock.sh"), "utf8")
        .replaceAll("/run/waitron-", `${folder}/waitron-`)
        .replaceAll("/dev/tty1", `${folder}/console`)
        .replaceAll("/dev/disk/by-uuid/", `${folder}/devices/`),
    );
    const bashEnv = join(folder, "env");
    writeFileSync(join(folder, "console"), "");
    writeFileSync(
      bashEnv,
      `getarg() {
  case "$1" in
    rd.waitron.luks.uuid=) echo test-luks ;;
    rd.waitron.boot.uuid=) echo "\${BOOT_ID:-}" ;;
    rd.waitron.system=) echo "\${SYSTEM:-}" ;;
  esac
}
mount() {
  echo "mount $*" >> "$WRITES"
  [ -d "$5" ] && /bin/cp -R "$5/." "$6/"
}
umount() { echo "umount $*" >> "$WRITES"; /bin/rm -r "$1"; }
getargbool() { [ "$*" = "0 rd.waitron.not-locked" ] && [ "\${OPTION:-}" = yes ]; }
setsid() {
  [ "$1 $2 $3 $4" = "--ctty --wait sh -c" ] || return 1
  echo "console $7" >> "$WRITES"
}`,
    );
    const writes = join(folder, "writes");
    writeFileSync(writes, "");
    const result = spawnSync("bash", ["-ec", '. "$1"; . "$1"', "hook", script], {
      env: {
        ...process.env,
        PATH: `${scratch}:${process.env.PATH}`,
        BASH_ENV: bashEnv,
        WRITES: writes,
        B3_OPEN_MARKER: marker,
        ...env,
      },
      encoding: "utf8",
      timeout: 5000,
    });
    const calls = readFileSync(writes, "utf8").trim().split("\n");
    return { result, calls, marker, folder, trial: existsSync(join(folder, "waitron-trial")) };
  }

  it.each([
    { chipExit: 0, extendExit: 0, status: 0, markerText: "chip\n", fallback: 0, reboots: 0 },
    { chipExit: 1, extendExit: 0, status: 0, markerText: "bootstrap\n", fallback: 1, reboots: 0 },
    {
      chipExit: 1,
      extendExit: 0,
      openExit: 1,
      status: 0,
      markerText: "master\n",
      fallback: 1,
      reboots: 0,
    },
    { chipExit: 0, extendExit: 1, status: 1, markerText: "failed\n", fallback: 0, reboots: 1 },
  ])(
    "records the opening and stops after an extension failure (%j)",
    ({ chipExit, extendExit, openExit = 0, status, markerText, fallback, reboots }) => {
      const { result, calls, marker, folder } = unlock({
        OPEN_EXIT: String(openExit),
        CHIP_EXIT: String(chipExit),
        EXTEND_EXIT: String(extendExit),
      });
      expect(result.status).toBe(status);
      expect(calls.slice(0, 2)).toEqual(["chip", `extend:${chipExit === 0 ? "chip" : "failed"}`]);
      expect(calls.filter((line) => line.startsWith("extend:"))).toHaveLength(1);
      expect(calls.filter((line) => line.startsWith("cryptsetup open"))).toHaveLength(fallback);
      expect(calls.filter((line) => line === "reboot")).toHaveLength(reboots);
      expect(calls.filter((line) => line.startsWith("console "))).toEqual(
        openExit ? [`console ${folder}/devices/test-luks`] : [],
      );
      expect(readFileSync(marker, "utf8")).toBe(markerText);
    },
  );

  it.each([
    ["works", "0"],
    ["fails", "1"],
  ])(
    "with the option, never tries the chip key and opens the disk when the extension %s",
    (_name, extendExit) => {
      const { result, calls, marker } = unlock({ OPTION: "yes", EXTEND_EXIT: extendExit });
      expect(result.status, result.stderr).toBe(0);
      expect(calls).toEqual([
        "extend:failed",
        expect.stringMatching(
          /^cryptsetup open --type luks --key-file \S+ \S+\/test-luks waitron-data$/,
        ),
      ]);
      expect(readFileSync(marker, "utf8")).toBe("bootstrap\n");
    },
  );

  const marked = JSON.stringify({ keyslots: { 0: {} }, tokens: { 0: DISK_NOT_LOCKED } });
  it("without the option, tries the chip key of a disk marked as not locked", () => {
    const { result, calls, marker } = unlock({ HEADER: marked, CHIP_EXIT: "1" });
    expect(result.status).toBe(0);
    expect(calls).toEqual(["chip", "extend:failed", expect.stringMatching(/^cryptsetup open /)]);
    expect(readFileSync(marker, "utf8")).toBe("bootstrap\n");
  });
  it("without the option, restarts a disk marked as not locked when the extension fails", () => {
    const { result, calls, marker } = unlock({
      HEADER: marked,
      CHIP_EXIT: "1",
      EXTEND_EXIT: "1",
    });
    expect(result.status).toBe(1);
    expect(calls).toEqual(["chip", "extend:failed", "reboot"]);
    expect(readFileSync(marker, "utf8")).toBe("failed\n");
  });

  const onTrial = { "usual.env": grubNote("usual=a\n"), "once.env": grubNote(), trial: "b\n" };
  const started = { BOOT_ID: "test-boot", SYSTEM: "b", boot: onTrial };
  const refused = { CHIP_EXIT: "1", OPEN_EXIT: "1" };
  const asks = (calls) => calls.some((call) => call.startsWith("console "));

  it("a refused disk on a trial restarts and never asks for the master key", () => {
    const { result, calls, marker, trial } = unlock({ ...started, ...refused });
    expect(result.status).toBe(1);
    expect(asks(calls)).toBe(false);
    expect(calls.at(-1)).toBe("reboot");
    expect(readFileSync(marker, "utf8")).toBe("failed\n");
    expect(trial).toBe(true);
  });

  it.each([
    ["chip", {}],
    ["bootstrap", { CHIP_EXIT: "1" }],
    ["bootstrap", { OPTION: "yes" }],
  ])("marks a trial whose disk opens by %s, after the chip is closed (%j)", (opening, env) => {
    const { result, calls, marker, folder, trial } = unlock({ ...started, ...env });
    expect(result.status, result.stderr).toBe(0);
    expect(readFileSync(marker, "utf8")).toBe(`${opening}\n`);
    expect(trial).toBe(true);
    const reads = [
      `mount -t ext4 -o ro,nosuid,nodev,noexec ${folder}/devices/test-boot ${folder}/waitron-boot`,
      `umount ${folder}/waitron-boot`,
    ];
    const closed = calls.findIndex((call) => call.startsWith("extend:"));
    expect(calls.slice(closed + 1, closed + 3)).toEqual(reads);
  });

  it("never reads the boot part of a locked disk while the chip can still open it", () => {
    const { calls, trial } = unlock({ ...started, EXTEND_EXIT: "1" });
    expect(calls).toEqual(["chip", "extend:chip", "reboot"]);
    expect(trial).toBe(false);
  });

  it.each([
    [
      "a refused disk on the usual system still asks for the master key",
      { SYSTEM: "a", boot: onTrial },
    ],
    [
      "a system started because the usual one does not load is not a trial, so a refused disk asks for the master key",
      { boot: { ...onTrial, trial: undefined } },
    ],
    ["a mark that names the other system is not a trial", { boot: { ...onTrial, trial: "a\n" } }],
    ["a damaged mark is not a trial", { boot: { ...onTrial, trial: "b\nb\n" } }],
    ["a boot part that does not mount is not a trial", { boot: undefined }],
    ["a start without the boot part's id is not a trial", { BOOT_ID: "" }],
    ...[
      ["missing", undefined],
      ["damaged", "usual=a\n"],
      ["empty", grubNote("usual=\n")],
      ["naming an unknown system", grubNote("usual=c\n")],
      ["naming two systems", grubNote("usual=b\nusual=a\n")],
    ].map(([state, usual]) => [
      `a usual.env that is ${state} is not a trial, so a refused disk asks for the master key`,
      { boot: { ...onTrial, "usual.env": usual } },
    ]),
  ])("%s", (_, change) => {
    const { result, calls, marker, trial } = unlock({ ...started, ...refused, ...change });
    expect(result.status, result.stderr).toBe(0);
    expect(asks(calls)).toBe(true);
    expect(calls).not.toContain("reboot");
    expect(readFileSync(marker, "utf8")).toBe("master\n");
    expect(trial).toBe(false);
  });
});

it("the USB recipe's emitted environment selects every preloaded service", () => {
  const root = join(scratch, "recipe-env");
  const box = join(root, "opt/waitron");
  mkdirSync(box, { recursive: true });
  const write = readFileSync("deploy/box/build.sh", "utf8")
    .split("\n")
    .find((line) => line.startsWith("printf 'WAITRON_IMAGE="));
  expect(write).toBeDefined();
  const env = {
    ...process.env,
    root,
    app: "node:26-slim",
    agent: "node:26-slim",
    tunnel: "tunnel:preloaded",
  };
  delete env.COMPOSE_PROFILES;
  const emitted = spawnSync("bash", ["-c", write], { env, encoding: "utf8" });
  expect(emitted.status, emitted.stderr).toBe(0);
  const config = spawnSync(
    "docker",
    [
      "compose",
      "--env-file",
      join(box, ".env"),
      "-f",
      resolve("deploy/compose.yml"),
      "config",
      "--format",
      "json",
    ],
    { env, encoding: "utf8" },
  );
  expect(config.status, config.stderr).toBe(0);
  const { services } = JSON.parse(config.stdout);
  expect(Object.keys(services).sort()).toEqual(["app", "mailpit", "print-agent", "tunnel"]);
  expect(services.tunnel.image).toBe("tunnel:preloaded");
});
