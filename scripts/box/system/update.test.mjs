import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { URL, fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readState, writeState } from "./state.mjs";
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
    script: fileURLToPath(new URL("./copy.sh", import.meta.url)),
  };
  write("calls", "");
  write("opt/waitron/.env", "");
  write("etc/waitron-system", "2026-12-01\n");
  write("etc/waitron-dev-root", "disk\n");
  const system = "run/waitron-system-copy/@rootfs-a";
  write(`${system}/etc/fstab`, "UUID=disk / btrfs defaults,subvol=@rootfs-a 0 0\nUUID=e /boot\n");
  write(`${system}/etc/waitron-system`, "2026-12-01\n");
  write(`${system}/etc/version`, "old\n");
  write(`${system}/usr/lib/modules/6.12.9/kernel/x`, "");
  for (const folder of ["boot", "usr/sbin", "etc/apt"])
    mkdirSync(join(root, system, folder), { recursive: true });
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
  expect(read("run/waitron-system-copy/@rootfs-a/etc/version")).toBe("old\n");
  expect(read("boot/a/vmlinuz")).toBe("running kernel\n");
}

describe("a copy that is made", () => {
  it("is ready with its own date, start files and chip key, and the running system is unchanged", async () => {
    write(`${COPY}/left-over`, "");
    write("boot/b/left-over", "");
    const { error, state, changeKey } = await prepare();
    expect(error).toBeNull();
    expect(state).toMatchObject({
      state: "ready",
      step: null,
      date: "2026-12-25",
      system: "b",
      reason: null,
      passed: null,
    });
    expect(changeKey.mock.calls).toEqual([[{ registers }]]);
    expect(read(`${COPY}/etc/fstab`)).toBe(
      "UUID=disk / btrfs defaults,subvol=@rootfs-b 0 0\nUUID=e /boot\n",
    );
    expect(read(`${COPY}/etc/waitron-system`)).toBe("2026-12-25\n");
    expect(read(`${COPY}/etc/version`)).toBe("new\n");
    expect(existsSync(join(root, COPY, "usr/sbin/policy-rc.d"))).toBe(false);
    expect(existsSync(join(root, COPY, "left-over"))).toBe(false);
    expect(existsSync(join(root, "boot/b/left-over"))).toBe(false);
    expect(read("run/waitron-system-copy/@rootfs-a/etc/waitron-system")).toBe("2026-12-01\n");
    expect(read("run/waitron-system-copy/@rootfs-a/etc/version")).toBe("old\n");
    expect(read("boot/a/start.cfg")).toBe(startCfg());
  });

  it("system b makes its copy as system a", async () => {
    write("run/waitron-system-copy/@rootfs-b/etc/fstab", "UUID=disk / x subvol=@rootfs-b 0 0\n");
    write("run/waitron-system-copy/@rootfs-b/usr/lib/modules/6.12.9/kernel/x", "");
    for (const folder of ["boot", "usr/sbin", "etc/apt"])
      mkdirSync(join(root, COPY, folder), { recursive: true });
    write("boot/b/vmlinuz", "kernel of b\n");
    write("boot/b/start.cfg", startCfg());
    const { error, state } = await prepare({
      knobs: { RUNNING: "/@rootfs-b" },
      otherRegisters: async () => ({ system: "a", registers }),
    });
    expect(error).toBeNull();
    expect(state).toMatchObject({ state: "ready", system: "a" });
    expect(read("boot/a/vmlinuz")).toBe("kernel of b\n");
    expect(read("run/waitron-system-copy/@rootfs-a/etc/fstab")).toContain("subvol=@rootfs-a ");
  });

  it("the copy's package sources name the end of the date and rank the ordinary servers below it", async () => {
    await prepare();
    const apt = `${COPY}/etc/apt/waitron-system`;
    expect(read(`${apt}/sources/2-dated.sources`).split("\n\n")).toEqual(
      [
        ["debian", "trixie trixie-updates"],
        ["debian-security", "trixie-security"],
      ].map(([archive, suites]) =>
        expect.stringMatching(
          new RegExp(
            `^Types: deb\nURIs: https://snapshot\\.debian\\.org/archive/${archive}/20261225T235959Z\nSuites: ${suites}\nComponents: main\nSigned-By: /\\S+\nCheck-Valid-Until: no\n?$`,
          ),
        ),
      ),
    );
    expect(read(`${apt}/sources/1-ordinary.sources`).match(/^URIs: .*$/gm)).toEqual([
      "URIs: https://deb.debian.org/debian",
      "URIs: https://deb.debian.org/debian-security",
    ]);
    expect(read(`${apt}/preferences`)).toBe(
      'Package: *\nPin: origin "deb.debian.org"\nPin-Priority: -1\n',
    );
  });

  it("a new version of a changed settings file asks nothing", async () => {
    // The stand-in fails without the option that keeps the box's file, or when it can be answered.
    const { error, calls } = await prepare();
    expect(error).toBeNull();
    expect(calls).toMatch(/^apt-get .*--force-confold.* dist-upgrade$/m);
  });

  it("installs without internet and lets no package build a start-up image", async () => {
    const { calls } = await prepare();
    const apt = calls.split("\n").filter((line) => line.startsWith("apt-get"));
    expect(
      apt.map((line) => /^apt-get (net=\w+ INITRD=\w+) .* (\S+)$/.exec(line)?.slice(1)),
    ).toEqual([
      ["net=on INITRD=No", "update"],
      ["net=on INITRD=No", "dist-upgrade"],
      ["net=off INITRD=No", "dist-upgrade"],
      ["net=off INITRD=No", "autoremove"],
      ["net=off INITRD=No", "distclean"],
    ]);
  });

  it("an update without a new kernel uses the running system's", async () => {
    const { calls } = await prepare();
    expect(calls).toContain("--no-hostonly /boot/initrd.img-6.12.9 6.12.9\n");
    expect(read("boot/b/vmlinuz")).toBe("running kernel\n");
    expect(read("boot/b/initrd.img")).toBe("image 6.12.9\n");
  });

  it("the start-up image is built for the copy's kernel, not the running one", async () => {
    await prepare({ knobs: { NEW_KERNEL: "6.12.10" } });
    expect(read("boot/b/vmlinuz")).toBe("kernel 6.12.10\n");
    expect(read("boot/b/initrd.img")).toBe("image 6.12.10\n");
  });

  it("empties the boot part's journal after the start files are there", async () => {
    const { calls } = await prepare();
    const boot = join(root, "boot");
    expect(calls).toMatch(
      new RegExp(`dracut .*\nsync \nfsfreeze -f ${boot}\nfsfreeze -u ${boot}\n$`),
    );
  });
});

describe("the copy's start.cfg", () => {
  const notLocked = { disk: async () => ({ openedBy: "bootstrap", notLocked: true }) };

  it("writes the copy's own start.cfg", async () => {
    write("boot/a/start.cfg", startCfg(" quiet"));
    await prepare();
    expect(read("boot/b/start.cfg")).toBe(startCfg(" quiet"));
  });

  it.each(["", " rd.waitron.not-locked"])(
    "the copy's start.cfg keeps rd.waitron.not-locked on a disk that is not locked (%j)",
    async (options) => {
      write("boot/a/start.cfg", startCfg(options));
      const { error, state, changeKey } = await prepare(notLocked);
      expect(error).toBeNull();
      expect(state.state).toBe("ready");
      expect(read("boot/b/start.cfg")).toBe(startCfg(" rd.waitron.not-locked"));
      expect(changeKey).not.toHaveBeenCalled();
    },
  );

  it.each([" rd.waitron.not-locked", " rd.waitron.not-locked=1 quiet rd.waitron.not-locked"])(
    "the copy's start.cfg on a locked disk never holds rd.waitron.not-locked, even when the running system's file holds it (%j)",
    async (options) => {
      write("boot/a/start.cfg", startCfg(options));
      await prepare();
      expect(read("boot/b/start.cfg")).toBe(startCfg(options.includes("quiet") ? " quiet" : ""));
    },
  );
});

describe("a step that fails", () => {
  it("a package that fails leaves the running system and deletes the copy", async () => {
    const { error, state, changeKey } = await prepare({ knobs: { FAIL: "install" } });
    expect(error).toMatchObject({ code: "system_update.failed", reason: "install" });
    expect(state).toMatchObject({ state: "failed", step: "install", reason: "install" });
    expect(changeKey).not.toHaveBeenCalled();
    expectOnlyTheRunningSystem();
  });

  it.each(["internet", "packages"])(
    "no internet is reported as a download failure (%s)",
    async (FAIL) => {
      const { state } = await prepare({ knobs: { FAIL } });
      expect(state).toMatchObject({ state: "failed", step: "fetch", reason: "download" });
      expectOnlyTheRunningSystem();
    },
  );

  it.each([
    ["the copy", { FAIL: "copy" }, "copy", "copy"],
    ["a package left half installed", { AUDIT: "broken" }, "install", "install"],
    ["the start-up image", { FAIL: "dracut" }, "install", "start_files"],
  ])("%s", async (_, knobs, step, reason) => {
    const { state } = await prepare({ knobs });
    expect(state).toMatchObject({ state: "failed", step, reason });
    expectOnlyTheRunningSystem();
  });

  it.each([
    ["the start cannot be worked out", { otherRegisters: () => Promise.reject(new Error("no")) }],
    ["the sum is for this system", { otherRegisters: async () => ({ system: "a", registers }) }],
    ["the key cannot be changed", { changeKey: () => Promise.reject(new Error("no")) }],
  ])("the disk key: %s", async (_, deps) => {
    const { state } = await prepare(deps);
    expect(state).toMatchObject({ state: "failed", step: "key", reason: "key" });
    expectOnlyTheRunningSystem();
  });
});

describe("refuses before it makes a copy", () => {
  async function refuses(reason, options) {
    const result = await prepare(options);
    expect(result.error).toMatchObject({ code: "system_update.failed", reason });
    expect(result.calls).toBe("");
    expectOnlyTheRunningSystem();
    return result.state;
  }
  const refused = (reason) => ({ state: "failed", step: null, reason });

  it("refuses without enough free space", async () => {
    const statfs = async () => ({ bavail: 5_999_999, bsize: 1_000 });
    expect(await refuses("space", { statfs })).toMatchObject(refused("space"));
  });

  it.each(["attempt/attempt.json", "loose-file"])(
    "refuses while a Waitron upgrade waits (%s)",
    async (file) => {
      write(`opt/waitron.upgrades/${file}`, "");
      expect(await refuses("upgrade_pending")).toMatchObject(refused("upgrade_pending"));
    },
  );

  it("an empty folder left by a finished upgrade refuses nothing", async () => {
    write("opt/waitron.upgrades/attempt/attempt.json.tmp", "");
    expect((await prepare()).state.state).toBe("ready");
  });

  it.each(["2026-12-01", "2026-11-30"])(
    "refuses a date not newer than the system's (%s)",
    async (date) => {
      expect(await refuses("date", { date })).toMatchObject({ ...refused("date"), date });
    },
  );

  it.each(["master", "bootstrap", null])(
    "refuses when the master key opened the disk (%s)",
    async (openedBy) => {
      const disk = async () => ({ openedBy, notLocked: false });
      expect(await refuses("chip", { disk })).toMatchObject(refused("chip"));
    },
  );

  it("refuses a disk that its own check refuses", async () => {
    const disk = () => Promise.reject(new Error("disk_start.refused"));
    expect(await refuses("disk", { disk })).toMatchObject(refused("disk"));
  });

  it("refuses while another host operation holds the lock", async () => {
    const holder = spawn(
      "perl",
      [
        "-MFcntl=:flock",
        "-e",
        '$|=1; open(my $f, ">>", $ARGV[0]); flock($f, LOCK_EX); print "held"; sleep 60',
        paths.lock,
      ],
      { stdio: ["ignore", "pipe", "inherit"] },
    );
    try {
      await once(holder.stdout, "data");
      expect(await refuses("busy")).toMatchObject(refused("busy"));
    } finally {
      holder.kill();
      await once(holder, "close");
    }
    expect((await prepare()).state.state).toBe("ready");
  });

  it("leaves the record of an open trial as it is", async () => {
    const trial = {
      schema: 1,
      state: "trial",
      step: null,
      date: "2026-12-20",
      system: "b",
      reason: null,
      passed: ["chip"],
      at: "2026-12-26T10:00:00.000Z",
    };
    await writeState(paths, trial);
    expect(await refuses("trial_open")).toEqual(trial);
  });

  it.each(["2026-02-30", "25-12-2026", ""])("refuses %j, which is no day", async (date) => {
    expect(await refuses("date", { date })).toBeNull();
  });

  it("refuses a box without two systems", async () => {
    expect(await refuses("systems", { knobs: { RUNNING: "/" } })).toBeNull();
  });
});

describe("the service's restart step", () => {
  const date = "2026-12-25";
  const ready = {
    schema: 1,
    state: "ready",
    step: null,
    date,
    system: "b",
    reason: null,
    passed: null,
    at: "2026-12-26T02:00:00.000Z",
  };
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` };
  const restart = (box) => runStep("restart", { paths, env, ...box });
  const command = async () => ({ status: 0, stdout: "/dev/mapper/data[/@rootfs-a]\n" });
  beforeEach(async () => {
    Object.assign(paths, { request: join(root, "run/date"), boot: join(root, "boot") });
    Object.assign(paths, { cmdline: join(root, "cmdline"), run: join(root, "run") });
    write("run/date", `${date}\n`);
    write("cmdline", "quiet rd.waitron.system=a\n");
    await writeState(paths, ready);
  });

  it("restarts into the copy of the asked date, and holds the upgrade lock until then", async () => {
    let locked;
    const checks = async () => {
      const again = (busy) => busy.reason;
      locked = await prepareCopy({ date, paths, env }).catch(again);
      return ["docker"];
    };
    await restart({ checks, command });
    expect(locked).toBe("busy");
    expect(await readState(paths)).toMatchObject({ state: "trial", passed: ["docker"] });
    write("run/date", "2026-12-26\n");
    await writeState(paths, ready);
    await expect(restart({ command })).rejects.toMatchObject({ reason: "not-ready" });
  });

  it("refuses while a Waitron upgrade waits, and a step the service does not have", async () => {
    write("opt/waitron.upgrades/attempt/attempt.json", "");
    await expect(restart({ command })).rejects.toMatchObject({ reason: "upgrade-waiting" });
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
