import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { URL, fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readState, writeState } from "./state.mjs";
import { systemState } from "./state.test-support.mjs";
import { prepareCopy, runStep } from "./update.mjs";

vi.setConfig({ testTimeout: 20_000 });

const scratch = mkdtempSync(join(tmpdir(), "waitron-system-update-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));
const bin = join(scratch, "bin");
mkdirSync(bin);
// A real lock on the open file `$1`: macOS has no flock command.
const lock = `perl -MFcntl=:flock -e 'open(my $f, ">&=", $ARGV[0]) or die; exit !flock($f, LOCK_EX|LOCK_NB)'`;
for (const [name, body] of Object.entries({
  flock: `${lock} "$2"`,
  findmnt: `echo "\${RUNNING:-/@rootfs-a}"`,
  mountpoint: "exit 0",
  btrfs: `case "$1 $2" in
 "subvolume snapshot") cp -R "$3" "$4"; [ "\${FAIL:-}" != copy ] ;;
 "subvolume delete") rm -rf "$4" ;;
 *) exit 99 ;; esac`,
  timeout: 'shift 3; exec "$@"',
  // The wall itself needs Linux; these stand-ins only say what ran inside it.
  unshare: `export NET=on
while [ "$1" != wall ]; do [ "$1" != --net ] || NET=off; shift; done
export COPY="$2"; shift 2; exec "$@"`,
  "apt-get": `echo "apt-get net=$NET INITRD=$INITRD $*" >> "$CALLS"
case "$*" in
 *" update") [ "\${FAIL:-}" != internet ] || exit 100 ;;
 *--download-only*) [ "\${FAIL:-}" != packages ] || exit 100 ;;
 *dist-upgrade*)
  [[ "$*" == *--force-confold* && "$DEBIAN_FRONTEND" = noninteractive ]] || exit 98
  if read -r _; then exit 97; fi
  echo new > "$COPY/etc/version"
  [ "\${FAIL:-}" != install ] || { echo "Errors were encountered while processing: broken" >&2; exit 100; }
  if [ -n "\${NEW_KERNEL:-}" ]; then
   mkdir -p "$COPY/usr/lib/modules/$NEW_KERNEL/kernel"
   echo "kernel $NEW_KERNEL" > "$COPY/boot/vmlinuz-$NEW_KERNEL"
  fi ;;
esac`,
  dpkg: 'printf "%s" "${AUDIT:-}"',
  dracut: `echo "dracut net=$NET $*" >> "$CALLS"
[ "\${FAIL:-}" != dracut ] || exit 1
echo "image $4" > "$COPY$3"`,
  sync: 'echo "sync $*" >> "$CALLS"',
  fsfreeze: 'echo "fsfreeze $*" >> "$CALLS"',
}))
  writeFileSync(join(bin, name), `#!/bin/bash\n${body}\n`, { mode: 0o700 });

const LINUX = "linux /$start/vmlinuz root=UUID=disk rootflags=subvol=@rootfs-$start panic=30";
const startCfg = (options = "") =>
  `${LINUX}${options}\nif initrd /$start/initrd.img; then boot; fi\n`;

let root, paths, calls;
const write = (path, text) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};
const read = (path) => readFileSync(join(root, path), "utf8");
const RUNNING = "run/waitron-system-copy/@rootfs-a";
const COPY = "run/waitron-system-copy/@rootfs-b";

beforeEach(() => {
  root = mkdtempSync(join(scratch, "box-"));
  calls = join(root, "calls");
  paths = {
    root,
    state: join(root, "opt/waitron.system-update.json"),
    lock: join(root, "opt/waitron.upgrade.lock"),
    upgrades: join(root, "opt/waitron.upgrades"),
    systemDate: join(root, "etc/waitron-system"),
    boot: join(root, "boot"),
    cmdline: join(root, "cmdline"),
    run: join(root, "run"),
    request: join(root, "run/date"),
    script: fileURLToPath(new URL("./copy.sh", import.meta.url)),
  };
  write("calls", "");
  write("opt/waitron/.env", "");
  write("etc/waitron-system", "2026-12-01\n");
  write("etc/waitron-dev-root", "disk\n");
  write(`${RUNNING}/etc/fstab`, "UUID=disk / btrfs defaults,subvol=@rootfs-a 0 0\nUUID=e /boot\n");
  write(`${RUNNING}/etc/waitron-system`, "2026-12-01\n");
  write(`${RUNNING}/etc/version`, "old\n");
  write(`${RUNNING}/usr/lib/modules/6.12.9/kernel/x`, "");
  for (const folder of ["boot", "usr/sbin", "etc/apt"])
    mkdirSync(join(root, RUNNING, folder), { recursive: true });
  write("boot/a/vmlinuz", "running kernel\n");
  write("boot/a/initrd.img", "running image\n");
  write("boot/a/start.cfg", startCfg());
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const registers = { 8: "8".repeat(64), 9: "9".repeat(64) };
async function prepare({ date = "2026-12-25", knobs = {}, ...deps } = {}) {
  const changeKey = vi.fn(async () => {});
  const options = {
    date,
    paths,
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, CALLS: calls, ...knobs },
    disk: async () => ({ openedBy: "chip", notLocked: false }),
    otherRegisters: async () => ({ system: "b", registers }),
    changeKey,
    statfs: async () => ({ bavail: 7_000_000, bsize: 1_000 }),
    output: "ignore",
    ...deps,
  };
  const error = await prepareCopy(options).then(
    () => null,
    (failure) => failure,
  );
  return { error, changeKey, state: await readState(paths), calls: readFileSync(calls, "utf8") };
}

/** Nothing of the copy is left, and the running system is as it was. */
function expectOnlyTheRunningSystem() {
  expect(existsSync(join(root, COPY))).toBe(false);
  expect(existsSync(join(root, "boot/b"))).toBe(false);
  expect(read(`${RUNNING}/etc/version`)).toBe("old\n");
  expect(read("boot/a/vmlinuz")).toBe("running kernel\n");
}

describe("a copy that is made", () => {
  it("is ready with its own date, start files and chip key, and the running system is unchanged", async () => {
    write(`${COPY}/left-over`, "");
    write("boot/b/left-over", "");
    const { error, state, changeKey } = await prepare();
    expect(error).toBeNull();
    expect(state).toEqual(systemState({ at: state.at }));
    expect(changeKey.mock.calls).toEqual([[{ registers }]]);
    expect(read(`${COPY}/etc/fstab`)).toBe(
      "UUID=disk / btrfs defaults,subvol=@rootfs-b 0 0\nUUID=e /boot\n",
    );
    expect(read(`${COPY}/etc/waitron-system`)).toBe("2026-12-25\n");
    expect(read(`${COPY}/etc/version`)).toBe("new\n");
    for (const path of [`${COPY}/usr/sbin/policy-rc.d`, `${COPY}/left-over`, "boot/b/left-over"])
      expect(existsSync(join(root, path)), path).toBe(false);
    expect(read(`${RUNNING}/etc/waitron-system`)).toBe("2026-12-01\n");
    expect(read(`${RUNNING}/etc/version`)).toBe("old\n");
    expect(read("boot/a/start.cfg")).toBe(startCfg());
  });

  it("system b makes its copy as system a", async () => {
    for (const [a, b] of [
      [RUNNING, COPY],
      ["boot/a", "boot/b"],
    ])
      cpSync(join(root, a), join(root, b), { recursive: true });
    write(`${COPY}/etc/fstab`, "UUID=disk / x subvol=@rootfs-b 0 0\n");
    write("boot/b/vmlinuz", "kernel of b\n");
    const { state } = await prepare({
      knobs: { RUNNING: "/@rootfs-b" },
      otherRegisters: async () => ({ system: "a", registers }),
    });
    expect(state).toMatchObject({ state: "ready", system: "a" });
    expect(read("boot/a/vmlinuz")).toBe("kernel of b\n");
    expect(read(`${RUNNING}/etc/fstab`)).toContain("subvol=@rootfs-a ");
  });

  it("the copy's package sources name the end of the date and rank the ordinary servers below it", async () => {
    await prepare();
    const apt = `${COPY}/etc/apt/waitron-system`;
    const dated = (archive, suites) =>
      expect.stringMatching(
        new RegExp(
          `^Types: deb\nURIs: https://snapshot\\.debian\\.org/archive/${archive}/20261225T235959Z\nSuites: ${suites}\nComponents: main\nSigned-By: /\\S+\nCheck-Valid-Until: no\n?$`,
        ),
      );
    expect(read(`${apt}/sources/2-dated.sources`).split("\n\n")).toEqual([
      dated("debian", "trixie trixie-updates"),
      dated("debian-security", "trixie-security"),
    ]);
    expect(read(`${apt}/sources/1-ordinary.sources`).match(/^URIs: .*$/gm)).toEqual([
      "URIs: https://deb.debian.org/debian",
      "URIs: https://deb.debian.org/debian-security",
    ]);
    expect(read(`${apt}/preferences`)).toBe(
      'Package: *\nPin: origin "deb.debian.org"\nPin-Priority: -1\n',
    );
  });

  // The stand-in for apt-get fails if a changed settings file could ask something.
  it("installs without internet, lets no package build a start-up image, and empties the boot part's journal last", async () => {
    const { calls } = await prepare();
    const apt = calls.matchAll(/^apt-get net=(\w+) INITRD=No .* (\S+)$/gm);
    expect([...apt].map(([, network, verb]) => `${network} ${verb}`)).toEqual([
      "on update",
      "on dist-upgrade",
      "off dist-upgrade",
      "off autoremove",
      "off distclean",
    ]);
    const boot = join(root, "boot");
    expect(calls).toMatch(
      new RegExp(`dracut .*\nsync \nfsfreeze -f ${boot}\nfsfreeze -u ${boot}\n$`),
    );
  });

  it.each([
    ["an update without a new kernel uses the running system's", {}, "running kernel", "6.12.9"],
    [
      "the start-up image is built for the copy's kernel, not the running one",
      { NEW_KERNEL: "6.12.10" },
      "kernel 6.12.10",
      "6.12.10",
    ],
  ])("%s", async (_, knobs, kernel, version) => {
    const { calls } = await prepare({ knobs });
    expect(calls).toContain(`--no-hostonly /boot/initrd.img-${version} ${version}\n`);
    expect(read("boot/b/vmlinuz")).toBe(`${kernel}\n`);
    expect(read("boot/b/initrd.img")).toBe(`image ${version}\n`);
  });
});

describe("the copy's start.cfg", () => {
  it.each(["", " rd.waitron.not-locked"])(
    "the copy's start.cfg keeps rd.waitron.not-locked on a disk that is not locked (%j)",
    async (options) => {
      write("boot/a/start.cfg", startCfg(options));
      const disk = async () => ({ openedBy: "bootstrap", notLocked: true });
      const { state, changeKey } = await prepare({ disk });
      expect(state.state).toBe("ready");
      expect(read("boot/b/start.cfg")).toBe(startCfg(" rd.waitron.not-locked"));
      expect(changeKey).not.toHaveBeenCalled();
    },
  );

  it.each([" quiet", " rd.waitron.not-locked=1 quiet rd.waitron.not-locked"])(
    "the copy's start.cfg on a locked disk never holds rd.waitron.not-locked, even when the running system's file holds it (%j)",
    async (options) => {
      write("boot/a/start.cfg", startCfg(options));
      await prepare();
      expect(read("boot/b/start.cfg")).toBe(startCfg(" quiet"));
    },
  );
});

describe("a step that fails leaves the running system and deletes the copy", () => {
  const no = () => Promise.reject(new Error("no"));
  it.each([
    ["the copy", { knobs: { FAIL: "copy" } }, "copy", "copy"],
    ["no internet", { knobs: { FAIL: "internet" } }, "fetch", "download"],
    ["packages that do not arrive", { knobs: { FAIL: "packages" } }, "fetch", "download"],
    ["a package that fails", { knobs: { FAIL: "install" } }, "install", "install"],
    ["a package left half installed", { knobs: { AUDIT: "broken" } }, "install", "install"],
    ["the start-up image", { knobs: { FAIL: "dracut" } }, "install", "start_files"],
    ["a start that cannot be worked out", { otherRegisters: no }, "key", "key"],
    [
      "a sum for this system",
      { otherRegisters: async () => ({ system: "a", registers }) },
      "key",
      "key",
    ],
    ["a key that cannot be changed", { changeKey: no }, "key", "key"],
  ])("%s", async (_, options, step, reason) => {
    const { error, state, changeKey } = await prepare(options);
    expect(error).toMatchObject({ code: "system_update.failed", reason });
    expect(state).toMatchObject({ state: "failed", step, reason });
    expect(changeKey).not.toHaveBeenCalled();
    expectOnlyTheRunningSystem();
  });
});

describe("refuses before it makes a copy", () => {
  async function refuses(reason, options) {
    const { error, calls, state } = await prepare(options);
    expect(error).toMatchObject({ code: "system_update.failed", reason });
    expect(calls).toBe("");
    expectOnlyTheRunningSystem();
    return state;
  }
  const opened = (openedBy) => ({ disk: async () => ({ openedBy, notLocked: false }) });

  it.each([
    [
      "without enough free space",
      "space",
      { statfs: async () => ({ bavail: 5_999_999, bsize: 1_000 }) },
    ],
    ["the system's own date", "date", { date: "2026-12-01" }],
    ["a date older than the system's", "date", { date: "2026-11-30" }],
    ["when the master key opened the disk", "chip", opened("master")],
    ["when a locked disk opened without its chip", "chip", opened("bootstrap")],
    ["when nothing says what opened the disk", "chip", opened(null)],
    ["a disk that its own check refuses", "disk", { disk: () => Promise.reject(new Error("no")) }],
  ])("refuses %s", async (_, reason, options) => {
    expect(await refuses(reason, options)).toMatchObject({ state: "failed", step: null, reason });
  });

  it("refuses while a Waitron upgrade waits, and not for the folder a finished one leaves", async () => {
    write("opt/waitron.upgrades/attempt/attempt.json.tmp", "");
    for (const file of ["attempt/attempt.json", "loose-file"]) {
      write(`opt/waitron.upgrades/${file}`, "");
      expect(await refuses("upgrade_pending")).toMatchObject({ reason: "upgrade_pending" });
      rmSync(join(paths.upgrades, file));
    }
    expect((await prepare()).state.state).toBe("ready");
  });

  it("leaves the record of an open trial as it is", async () => {
    const trial = systemState({ state: "trial", passed: ["chip"] });
    await writeState(paths, trial);
    expect(await refuses("trial_open")).toEqual(trial);
  });

  it.each([
    ["a day that does not exist", "date", { date: "2026-02-30" }],
    ["a box without two systems", "systems", { knobs: { RUNNING: "/" } }],
  ])("refuses %s, and records nothing", async (_, reason, options) => {
    expect(await refuses(reason, options)).toBeNull();
  });
});

describe("the service's restart step", () => {
  const ready = systemState();
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` };
  const command = async () => ({ status: 0, stdout: "/dev/mapper/data[/@rootfs-a]\n" });
  const restart = (box) => runStep("restart", { paths, env, command, ...box });
  beforeEach(async () => {
    write("run/date", `${ready.date}\n`);
    write("cmdline", "quiet rd.waitron.system=a\n");
    await writeState(paths, ready);
  });

  it("restarts into the copy of the asked date, and holds the upgrade lock until then", async () => {
    let meanwhile, second;
    const checks = async () => {
      second = await restart().catch((error) => error);
      meanwhile = await prepare();
      return ["docker"];
    };
    await restart({ checks });
    expect(second).toMatchObject({ reason: "busy" });
    expect(meanwhile.error).toMatchObject({ reason: "busy" });
    expect(meanwhile.state).toMatchObject({ state: "failed", step: null, reason: "busy" });
    expect(meanwhile.calls).toBe("");
    expect(await readState(paths)).toMatchObject({ state: "trial", passed: ["docker"] });
    write("run/date", "2026-12-26\n");
    await writeState(paths, ready);
    await expect(restart()).rejects.toMatchObject({ reason: "not-ready" });
  });

  it("refuses while a Waitron upgrade waits, and a step the service does not have", async () => {
    write("opt/waitron.upgrades/attempt/attempt.json", "");
    await expect(restart()).rejects.toMatchObject({ reason: "upgrade-waiting" });
    await expect(runStep("settle", { paths })).rejects.toMatchObject({ reason: "arguments" });
    expect(await readState(paths)).toEqual(ready);
  });
});

describe("the box's image", () => {
  const deploy = (path) =>
    readFileSync(new URL(`../../../deploy/box/${path}`, import.meta.url), "utf8");

  it("holds apt and its own date from the day before, and its service has mounts of its own", () => {
    const build = deploy("build.sh");
    expect(deploy("mkosi.conf")).toMatch(/^ +apt$/m);
    // Read before the packages are fetched, so a build that passes midnight claims no later day.
    const date = build.indexOf('\nsystem_date="$(date -u -d yesterday +%F)"\n');
    expect(date).toBeGreaterThan(-1);
    expect(date).toBeLessThan(build.indexOf(" mkosi --directory"));
    expect(build).toContain(`\nprintf '%s\\n' "$system_date" > "$root/etc/waitron-system"\n`);

    // What copy.sh and the restart step mount must end with the service.
    expect(deploy("waitron-system-update@.service")).toMatch(/^PrivateMounts=yes$/m);
  });
});
