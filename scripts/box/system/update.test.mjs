import { spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { URL } from "node:url";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readNotes } from "./notes.mjs";
import { readState, writeState } from "./state.mjs";
import { grubNote, recorded, systemState } from "./state.test-support.mjs";
import { runStep } from "./update.mjs";

vi.setConfig({ testTimeout: 20_000 });

const unlessRoot = it.skipIf(process.getuid() === 0);
const scratch = mkdtempSync(join(tmpdir(), "waitron-system-update-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));
const bin = join(scratch, "bin");
mkdirSync(bin);
// A real lock on the open file `$1`: macOS has no flock command.
const lock = `perl -MFcntl=:flock -e 'open(my $f, ">&=", $ARGV[0]) or die; exit !flock($f, LOCK_EX|LOCK_NB)'`;
for (const [name, body] of Object.entries({
  flock: `${lock} "$2"`,
  mountpoint: "exit 0",
  btrfs: `case "$1 $2" in
 "subvolume snapshot") cp -R "$3" "$4"; [ "\${FAIL:-}" != copy ] ;;
 "subvolume delete") [ "\${FAIL:-}" != remove ] && rm -rf "$4" ;;
 *) exit 99 ;; esac`,
  timeout: 'shift 3; exec "$@"',
  // The wall itself needs Linux; these stand-ins only say what ran inside it.
  unshare: `export NET=on
while [ "$1" != wall ]; do [ "$1" != --net ] || NET=off; shift; done
export COPY="$2"; shift 2; exec "$@"`,
  "apt-get": `echo "apt-get net=$NET INITRD=$INITRD $*" >> "$CALLS"
case "$*" in
 *" update") [ "\${FAIL:-}" != internet ] || exit 100 ;;
 *" install "*docker-ce=*) [ "$NET $FAIL" != "on docker" ] || { echo "E: Version was not found" >&2; exit 100; } ;;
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
  sync: 'echo "sync $*" >> "$CALLS"; [ "${FAIL:-}" != sync ]',
  // What the box would find after the restart.
  systemctl: 'cp "$BOOT/once.env" "$BOOT/trial" "$CALLS-at-restart/"; [ "${FAIL:-}" != systemctl ]',
  // With FAIL, the first attempt to unfreeze fails.
  fsfreeze: `echo "fsfreeze $*" >> "$CALLS"
[ "\${FAIL:-}" != fsfreeze ] || [ "$1" = -f ] || [ "$(grep -c "fsfreeze -u" "$CALLS")" -gt 1 ]`,
}))
  writeFileSync(join(bin, name), `#!/bin/bash\n${body}\n`, { mode: 0o700 });

const DOCKER = readFileSync(new URL("./docker-packages.txt", import.meta.url), "utf8")
  .trimEnd()
  .replaceAll("\n", " ");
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
    request: join(root, "run/date"),
  };
  write("calls", "");
  write("cmdline", "quiet rd.waitron.system=a\n");
  vi.stubEnv("PATH", `${bin}:${process.env.PATH}`);
  vi.stubEnv("CALLS", calls);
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
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

const registers = { 8: "8".repeat(64), 9: "9".repeat(64) };
async function step(name, { date = "2026-12-25", knobs = {}, ...box }) {
  write("run/date", `${date}\n`);
  for (const [knob, value] of Object.entries(knobs)) vi.stubEnv(knob, value);
  const error = await runStep(name, { paths, ...box }).then(
    () => null,
    (failure) => failure,
  );
  return { error, state: await readState(paths), calls: readFileSync(calls, "utf8") };
}
async function prepare(options) {
  const changeKey = vi.fn(async () => {});
  const answer = await step("prepare", {
    disk: async () => ({ openedBy: "chip", notLocked: false }),
    otherRegisters: async () => ({ system: "b", registers }),
    changeKey,
    statfs: async () => ({ bavail: 7_000_000, bsize: 1_000 }),
    ...options,
  });
  return { changeKey, ...answer };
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
    expect(state).toEqual(recorded(systemState()));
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

  it("is tried by the scripts that prepared it, not by the running system's older ones", async () => {
    const box = "usr/local/lib/waitron/box";
    write(`${RUNNING}/${box}/system/services.mjs`, "old");
    write(`${RUNNING}/${box}/system/gone.mjs`, "old");
    await prepare();
    for (const file of ["system/services.mjs", "upgrades/transaction.mjs"])
      expect(read(`${COPY}/${box}/${file}`)).toBe(
        readFileSync(new URL(`../${file}`, import.meta.url), "utf8"),
      );
    expect(existsSync(join(root, COPY, box, "system/gone.mjs"))).toBe(false);
    expect(read(`${RUNNING}/${box}/system/services.mjs`)).toBe("old");
  });

  it("names the running system as the usual one before it removes the other", async () => {
    write("boot/usual.env", grubNote("usual=b\n"));
    write(`${COPY}/left-over`, "");
    await prepare({ knobs: { FAIL: "remove" } });
    expect(existsSync(join(root, COPY, "left-over"))).toBe(true);
    expect(read("boot/usual.env")).toBe(grubNote("usual=a\n"));
  });

  unlessRoot("removes nothing when it cannot name the usual system", async () => {
    write("boot/usual.env", "");
    chmodSync(join(root, "boot/usual.env"), 0o400);
    write("boot/b/vmlinuz", "usual kernel\n");
    const { state } = await prepare();
    expect(state).toMatchObject({ state: "failed", reason: "check" });
    expect(read("boot/b/vmlinuz")).toBe("usual kernel\n");
  });

  it("system b makes its copy as system a", async () => {
    for (const [a, b] of [
      [RUNNING, COPY],
      ["boot/a", "boot/b"],
    ])
      cpSync(join(root, a), join(root, b), { recursive: true });
    write(`${COPY}/etc/fstab`, "UUID=disk / x subvol=@rootfs-b 0 0\n");
    write("boot/b/vmlinuz", "kernel of b\n");
    write("cmdline", "quiet rd.waitron.system=b\n");
    const { state } = await prepare({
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
      'Package: *\nPin: origin "deb.debian.org"\nPin-Priority: -1\n\n' +
        'Package: *\nPin: origin "download.docker.com"\nPin-Priority: 1\n',
    );
    expect(read(`${apt}/sources/3-docker.sources`)).toBe(
      "Types: deb\nURIs: https://download.docker.com/linux/debian\nSuites: trixie\nComponents: stable\n" +
        "Signed-By: /usr/share/keyrings/docker.asc\n",
    );
  });

  // The stand-in for apt-get fails if a changed settings file could ask something.
  it("installs without internet, lets no package build a start-up image, and empties the boot part's journal last", async () => {
    const { calls } = await prepare();
    const apt = calls.matchAll(/^apt-get net=(\w+) INITRD=No .*--force-confold (.+)$/gm);
    expect([...apt].map(([, network, verb]) => `${network} ${verb}`)).toEqual([
      "on update",
      "on --download-only dist-upgrade",
      `on --download-only --no-install-recommends install ${DOCKER}`,
      "off --no-download dist-upgrade",
      `off --no-download --no-install-recommends install ${DOCKER}`,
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
  const no = () => Promise.reject(Object.assign(new Error("no"), { reason: "changed" }));
  it.each([
    ["the copy", { knobs: { FAIL: "copy" } }, "copy"],
    ["no internet", { knobs: { FAIL: "internet" } }, "fetch"],
    ["packages that do not arrive", { knobs: { FAIL: "packages" } }, "fetch"],
    ["a Docker version that its server no longer has", { knobs: { FAIL: "docker" } }, "fetch"],
    ["a package that fails", { knobs: { FAIL: "install" } }, "install"],
    ["a package left half installed", { knobs: { AUDIT: "broken" } }, "install"],
    ["the start-up image", { knobs: { FAIL: "dracut" } }, "install"],
    ["a start that cannot be worked out", { otherRegisters: no }, "key"],
    ["a sum for this system", { otherRegisters: async () => ({ system: "a", registers }) }, "key"],
    ["a key that cannot be changed", { changeKey: no }, "key"],
  ])("%s", async (_, options, step) => {
    const { error, state, changeKey, calls } = await prepare(options);
    expect(error).not.toBeNull();
    expect(state).toMatchObject({ state: "failed", step, reason: step });
    if (options.knobs?.FAIL === "internet")
      expect(calls.match(/^apt-get .* update$/gm)).toHaveLength(3);
    expect(changeKey).not.toHaveBeenCalled();
    expectOnlyTheRunningSystem();
  });
});

it.each([
  ["missing", undefined, "No such file"],
  ["empty", "\n", "does not name five packages"],
  ["blank", " \t\n\t \n", "does not name five packages"],
  ["cut short", DOCKER.split(" ", 1)[0], "does not name five packages"],
])("stops when the list of Docker versions is %s", (_, list, message) => {
  const system = join(root, "system");
  mkdirSync(system);
  cpSync(new URL("./copy.sh", import.meta.url), join(system, "copy.sh"));
  if (list !== undefined) writeFileSync(join(system, "docker-packages.txt"), list);
  cpSync(join(root, RUNNING), join(root, COPY), { recursive: true });
  for (const step of ["fetch", "install"]) {
    const { status, stderr } = spawnSync(
      "bash",
      [join(system, "copy.sh"), step, "a", "b", root, "2026-12-25"],
      { encoding: "utf8" },
    );
    expect(status, stderr).not.toBe(0);
    expect(stderr).toContain(message);
  }
});

it("unfreezes the boot part when the script stops while it is frozen", async () => {
  const { state, calls } = await prepare({ knobs: { FAIL: "fsfreeze" } });
  expect(state).toMatchObject({ state: "failed", reason: "install" });
  expect(calls.match(/^fsfreeze -\w/gm)).toEqual(["fsfreeze -f", "fsfreeze -u", "fsfreeze -u"]);
});

describe("refuses before it makes a copy", () => {
  async function refuses(reason, options) {
    const { error, calls, state } = await prepare(options);
    expect(error).toBeInstanceOf(Error);
    expect(state?.reason ?? error.reason).toBe(reason);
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
    ["a disk that its own check refuses", "check", { disk: () => Promise.reject(new Error("no")) }],
  ])("refuses %s", async (_, reason, options) => {
    expect(await refuses(reason, options)).toMatchObject({ state: "failed", step: null, reason });
  });

  it("refuses while a Waitron upgrade waits, and not for the folder a finished one leaves", async () => {
    write("opt/waitron.upgrades/attempt/attempt.json.tmp", "");
    write("opt/waitron.upgrades/attempt/attempt.json", "");
    await refuses("upgrade_pending");
    rmSync(join(paths.upgrades, "attempt/attempt.json"));
    expect((await prepare()).state.state).toBe("ready");
    rmSync(join(paths.upgrades, "attempt"), { recursive: true });
    const lone = join(paths.upgrades, "lone");
    const empty = join(root, RUNNING, "boot");
    for (const leave of [() => writeFileSync(lone, ""), () => symlinkSync(empty, lone)]) {
      leave();
      const { error } = await prepare();
      expect(error).toMatchObject({ code: "system_update.failed", reason: "upgrade_pending" });
      rmSync(lone);
    }
  });

  it("leaves the record of an open trial as it is", async () => {
    const trial = systemState({ state: "trial", passed: ["chip"] });
    await writeState(paths, trial);
    await refuses("trial_open");
    expect(await readState(paths)).toEqual(recorded(trial));
  });

  it.each(["b\n", "damaged"])(
    "refuses while the trial's mark is there (%j), whatever the record says",
    async (mark) => {
      write("boot/trial", mark);
      write("boot/usual.env", grubNote("usual=b\n"));
      await refuses("trial_open");
      expect(await readState(paths)).toBeNull();
      expect(read("boot/usual.env")).toBe(grubNote("usual=b\n"));
    },
  );

  it.each([
    ["a day that does not exist", "2026-02-30", "quiet rd.waitron.system=a"],
    ["a box without two systems", "2026-12-25", "quiet"],
  ])("refuses %s, and records nothing", async (_, date, cmdline) => {
    write("cmdline", cmdline);
    await refuses("arguments", { date });
    expect(await readState(paths)).toBeNull();
  });
});

describe("the restart step", () => {
  const ready = systemState();
  const serving = ["disk:chip", "container:app", "waitron"];
  const wifi = "etc/NetworkManager/system-connections";
  const note = (name) => readFileSync(join(root, "boot", name), "utf8");
  const restart = (options) =>
    step("restart", { checks: async () => serving, sleep: async () => {}, ...options });
  beforeEach(async () => {
    vi.stubEnv("BOOT", join(root, "boot"));
    mkdirSync(`${calls}-at-restart`);
    write("boot/usual.env", "damaged");
    write(`${wifi}/new.nmconnection`, "new");
    write(`${COPY}/${wifi}/forgotten.nmconnection`, "old");
    write(`${COPY}/var/lib/bluetooth/forgotten`, "old");
    await writeState(paths, ready);
  });
  const noTrial = async (state) => {
    expect(existsSync(join(root, "boot/trial"))).toBe(false);
    expect(await readState(paths)).toEqual(recorded(state));
  };

  it("repairs the notes, opens the trial and restarts, with today's Wi-Fi and Bluetooth settings in the copy", async () => {
    symlinkSync("once.env", join(root, "boot/once.env"));
    const { error, state } = await restart();
    expect(error).toBeNull();
    expect(note("usual.env")).toBe(grubNote("usual=a\n"));
    expect(read("calls-at-restart/once.env")).toBe(grubNote("once=b\n"));
    expect(read("calls-at-restart/trial")).toBe("b\n");
    expect(state).toEqual(recorded({ ...ready, state: "trial", passed: serving }));
    expect(readdirSync(join(root, COPY, wifi))).toEqual(["new.nmconnection"]);
    // This box never used Bluetooth.
    expect(existsSync(join(root, COPY, "var/lib/bluetooth"))).toBe(false);
  });

  it("waits until Waitron's app and its own answer pass, and records that last reading", async () => {
    const readings = [["waitron"], ["container:app"], [...serving, "clock"]];
    const { state } = await restart({ checks: async () => readings.shift() });
    expect(state).toMatchObject({ state: "trial", passed: [...serving, "clock"] });
  });

  it.each(["container:app", "waitron"])(
    "refuses to restart without %s, and says so in the record alone",
    async (missing) => {
      const checks = async () => serving.filter((name) => name !== missing);
      expect((await restart({ checks, waitMs: 20 })).error).toMatchObject({
        reason: "not_running",
      });
      expect(note("usual.env")).toBe("damaged");
      expect(readdirSync(join(root, COPY, wifi))).toEqual(["forgotten.nmconnection"]);
      await noTrial({ ...ready, state: "failed", reason: "not_running" });
    },
  );

  it.each(["sync", "systemctl"])(
    "a restart step that fails leaves no trial open: %s",
    async (FAIL) => {
      const { error } = await restart({ knobs: { FAIL } });
      expect(error).not.toBeNull();
      await noTrial({ ...ready, state: "failed", reason: "restart" });
      expect(note("once.env")).toBe(grubNote());
    },
  );

  unlessRoot("keeps the trial's mark while the start-once note cannot be blanked", async () => {
    const checks = async () => {
      write("boot/once.env", "");
      chmodSync(join(root, "boot/once.env"), 0o400);
      return serving;
    };
    expect((await restart({ checks })).error).not.toBeNull();
    expect(await readNotes(paths)).toMatchObject({ usual: "a", mark: "b" });
    expect(await readState(paths)).toMatchObject({ state: "trial" });
  });

  it.each([
    ["nothing is prepared", null],
    ["the copy is of another date", { date: "2026-11-25" }],
    ["a trial is open", { state: "trial" }],
    ["the copy is the running system", { system: "a" }],
    ["a Waitron upgrade waits", {}, "upgrade_pending"],
  ])(
    "refuses to restart while %s, and records it only of a copy that was ready",
    async (_, change, reason = "not_ready") => {
      if (change) await writeState(paths, { ...ready, ...change });
      else rmSync(paths.state);
      if (reason === "upgrade_pending") write("opt/waitron.upgrades/attempt/attempt.json", "");
      expect((await restart()).error).toMatchObject({ reason });
      expect(note("usual.env")).toBe("damaged");
      const kept = reason === "not_ready" ? {} : { state: "failed", reason };
      await noTrial(change && { ...ready, ...change, ...kept });
    },
  );

  it("records no reason when the protocol has no word for it", async () => {
    const checks = () => Promise.reject(Object.assign(new Error("no"), { reason: "changed" }));
    const { state } = await restart({ checks });
    expect(state).toEqual(recorded({ ...ready, state: "failed", reason: null }));
  });

  it("holds the upgrade lock until the restart", async () => {
    let second, meanwhile;
    const checks = async () => {
      second = await restart();
      await writeState(paths, { ...ready, state: "preparing" });
      meanwhile = await prepare();
      return serving;
    };
    await restart({ checks });
    const refused = recorded({ ...ready, state: "failed", reason: "busy" });
    expect([second.state, meanwhile.state]).toEqual([refused, refused]);
    expect(meanwhile.calls).toBe("");
    expect(await readState(paths)).toMatchObject({ state: "trial" });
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
