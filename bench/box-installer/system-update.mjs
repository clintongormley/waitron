import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import console from "node:console";
import { STATE_PATH, isDay } from "../../scripts/box/system/state.mjs";
import { app, applyOffered, compare, openHours, opened, run, start, traced } from "./upgrade.mjs";

const BASE = "system-update-base";
export const systemUpdateCases = [
  BASE,
  "system-update-accept",
  "system-update-stopped",
  "system-update-power-cut",
  "system-update-broken-copy",
  "system-update-old-system",
  "system-update-record",
];

const wholeNumber = (name, fallback, highest) => {
  const value = Number(process.env[name] || fallback);
  if (!Number.isInteger(value) || value < 1 || value > highest)
    throw new Error(`${name} must be a whole number from 1 to ${highest}`);
  return value;
};

export function systemUpdateSettings(caseName) {
  const making = caseName === BASE;
  const { B3_SYSTEM_BASE: base, B3_SYSTEM_FROM, B3_SYSTEM_DATE } = process.env;
  if (making && !process.env.B3_UPGRADE_RELEASE) throw new Error("B3_UPGRADE_RELEASE must be set");
  if (!making && !base) throw new Error("B3_SYSTEM_BASE must be set");
  const date = making ? B3_SYSTEM_FROM : B3_SYSTEM_DATE;
  if (!isDay(date))
    throw new Error(`${making ? "B3_SYSTEM_FROM" : "B3_SYSTEM_DATE"} must be a day, YYYY-MM-DD`);
  const made = making
    ? { from: date, slower: wholeNumber("B3_SYSTEM_SLOWER", 1, 10) }
    : JSON.parse(readFileSync(join(base, "base.json"), "utf8"));
  if (!making && date <= made.from) throw new Error(`B3_SYSTEM_DATE must be after ${made.from}`);
  return { ...made, making, base, date, cpus: String(wholeNumber("B3_SYSTEM_CPUS", 4, 4)) };
}

const copyFile = (from, to) =>
  execFileSync("cp", ["--sparse=always", "--reflink=auto", from, to], { stdio: "inherit" });

/** Puts the installed disk, the firmware's settings and the chip where this run's PC looks for them. */
export function takeBase({ base }, { target, vars, tpmRoot }) {
  copyFile(join(base, "target.img"), target);
  copyFile(join(base, "persistent-vars.fd"), vars);
  for (const file of readdirSync(join(base, "tpm")))
    copyFile(join(base, "tpm", file), join(tpmRoot, file));
}

const PREPARE = "waitron-system-update@prepare.service";
const RESTART = "waitron-system-update@restart.service";
const TRIAL = "waitron-system-trial.service";
const done = "\necho A2412_DONE\nsync\nsystemctl poweroff\n";
const head = `${traced}
at() { jq -e "$1" ${STATE_PATH}; }
system() { sed -n 's/.*rd\\.waitron\\.system=\\([ab]\\).*/\\1/p' /proc/cmdline; }
slots() { cryptsetup luksDump --dump-json-metadata /dev/vda3 | jq '.keyslots | length'; }
keep() { mount /dev/vdb /mnt; cp -r -- "$@" /mnt/; umount /mnt; }
ended() {
 [ "$1" != 0 ] || return 0
 echo A2412_FAILED
 cat ${STATE_PATH}
 journalctl -b -o short-precise --no-pager -u 'waitron-system-*' | tail -n 100
}
trap 'ended $?' EXIT
`;
const copyParts = `mkdir -p /run/a2412-copy
mount -o subvol=@rootfs-b "$(findmnt -nro SOURCE / | sed 's/\\[.*//')" /run/a2412-copy
`;
const emptyJournal = "sync\nfsfreeze -f /boot\nfsfreeze -u /boot\n";
const wrongKey = run(
  `import {changeOtherChipKey} from "/opt/waitron-host/box/system-update/disk-start.mjs"; await changeOtherChipKey({registers:{8:"11".repeat(32),9:"22".repeat(32)}});`,
);
const rightKey = run(
  `import {changeOtherChipKey} from "/opt/waitron-host/box/system-update/disk-start.mjs"; import {otherSystemRegisters} from "/opt/waitron-host/box/system-update/system/start-record.mjs"; const {registers}=await otherSystemRegisters(); await changeOtherChipKey({registers});`,
);
const chooseOld = run(
  `import {writeUsual} from "/usr/local/lib/waitron/box/system/notes.mjs"; await writeUsual({boot:"/boot"},"a");`,
);

/** A slow emulated PC may need longer limits; each must be found in its file, or the run stops. */
const liftLimits = (slower) =>
  slower === 1
    ? ""
    : `lift() { sed -i "s/$2/$3/" "$1"; grep -qF -- "$4" "$1"; }
lib=/usr/local/lib/waitron/box/system host=/opt/waitron-host/box/system-update/system
lift $host/copy.sh '"$seconds" unshare' '"$((seconds * ${slower}))" unshare' '"$((seconds * ${slower}))"'
lift $lib/services.mjs '8 \\* 60_000' '${8 * slower} * 60_000' '= ${8 * slower} * 60_000'
lift /etc/systemd/system/${TRIAL} 'TimeoutStartSec=600' 'TimeoutStartSec=${600 * slower}' '=${600 * slower}'
for file in $lib/checks.mjs $host/checks.mjs; do
 lift "$file" 'timeoutMs: 20_000' 'timeoutMs: ${20_000 * slower}' 'timeoutMs: ${20_000 * slower}'
 lift "$file" '"--max-time", "15"' '"--max-time", "${15 * slower}"' '"${15 * slower}"'
done
`;

// Every five seconds: the time, the step, and the free bytes of the system part and the boot part.
// The state calls steps 4 and 5 both "install"; dracut runs only in step 5.
const watched = (prepare) => `(
 set +eux
 while sleep 5; do
  step=$(jq -r '.step // "none"' ${STATE_PATH} 2>/dev/null)
  if [ "$step" = install ]; then
   if [ -n "$built" ] || grep -qsx dracut /proc/[0-9]*/comm; then built=1 step=start-files; fi
  fi
  echo "$(date +%s) \${step:-none} $(df -B1 --output=avail / | tail -n 1) $(df -B1 --output=avail /boot | tail -n 1)"
 done
) >/opt/waitron/a2412-samples &
sampler=$!
dpkg-query -W >/opt/waitron/a2412-packages-a
df -B1 / /boot >/opt/waitron/a2412-free-before
${prepare}
kill "$sampler"
lsinitrd /boot/a/initrd.img </dev/null >/opt/waitron/a2412-start-image
for tool in head mkdir mount umount; do grep -E "usr/s?bin/$tool( |$)" /opt/waitron/a2412-start-image; done
keep /opt/waitron/a2412-samples /opt/waitron/a2412-packages-a /opt/waitron/a2412-free-before
`;

const record = (system) => `out=/run/a2412-record
mkdir -p "$out/registers-${system}" "$out/boot/a" "$out/boot/b" "$out/boot/efi/EFI/BOOT"
cat /sys/kernel/security/tpm0/binary_bios_measurements >"$out/record-${system}.bin"
for register in 8 9; do cat "/sys/class/tpm/tpm0/pcr-sha256/$register" >"$out/registers-${system}/$register"; done
for file in a/start.cfg b/start.cfg efi/EFI/BOOT/grub.cfg; do cp "/boot/$file" "$out/boot/$file"; done
(cd /boot && sha256sum a/vmlinuz a/initrd.img b/vmlinuz b/initrd.img) | jq -Rn '[inputs | split("  ") | {key:.[1], value:.[0]}] | from_entries' >"$out/file-hashes.json"
keep "$out/."
`;

function summary(samples) {
  const rows = samples
    .trim()
    .split("\n")
    .map((line) => line.trim().split(/\s+/));
  const seconds = {};
  for (const [index, [time, step]] of rows.entries())
    if (index > 0) seconds[step] = (seconds[step] ?? 0) + Number(time) - Number(rows[index - 1][0]);
  const used = (column) =>
    Number(rows[0][column]) - Math.min(...rows.map((row) => Number(row[column])));
  return { seconds, mostBytesUsed: used(2), mostBootBytesUsed: used(3) };
}

/** Runs one case. `boot` starts the emulated PC; its `-no-reboot` ends every start at a restart. */
export async function rehearseSystemUpdate({ caseName, settings, runDir, paths, boot, header }) {
  const began = Date.now();
  const { target, vars, tpmRoot, proof } = paths;
  const { date, slower } = settings;
  const result = { caseName, date, slower, ok: false };
  const begin = (name, payload, { marker = "A2412_DONE", hours = 2, exits = false } = {}) =>
    boot(name, false, marker, hours * 3_600_000, undefined, {
      payload: head + payload,
      seconds: hours * 3600,
      exits,
    });
  const whole = async (...args) => (await begin(...args)).finish();

  const bootPart = () => {
    const layout = JSON.parse(execFileSync("sfdisk", ["--json", target], { encoding: "utf8" }));
    const { partitions, sectorsize } = layout.partitiontable;
    return `${target}?offset=${partitions[1].start * sectorsize}`;
  };
  // Read as GRUB does, without the journal and while the PC is off.
  const note = (name) =>
    execFileSync("debugfs", ["-R", `cat /${name}`, bootPart()], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  const expectNotes = (when, once) => {
    if (note("trial") !== "b\n" || /^once=b$/m.test(note("once.env")) !== once)
      throw new Error(`${when}: the start notes are not as expected`);
  };

  const ask = `echo ${date} >/run/waitron-system-date\n`;
  const prepare = `${ask}systemctl start ${PREPARE}\nat '.state=="ready"'\n`;
  // In a unit of its own, because the restart would end this one as failed and power the PC off.
  const leave = `${ask}${opened}
echo A2412_DONE
systemd-run --collect --no-block bash -c 'systemctl start ${RESTART} || { journalctl -b --no-pager -u ${RESTART} >/dev/ttyS0; systemctl poweroff; }'
`;
  const restarted = async (name, payload) => {
    await whole(name, `test "$(system)" = a\n${start}${payload}${leave}`, { hours: 6 });
    expectNotes(name, true);
  };
  const onTrial = `test "$(system)" = b
test -e /run/waitron-trial
at '.state=="trial"'
test "$(systemctl is-active ${TRIAL})" = activating
`;
  const accepted = `test "$(system)" = b
test -e /run/waitron-trial
until [ "$(systemctl is-active ${TRIAL})" = active ]; do sleep 2; done
at '.state=="updated"'
test "$(grub-editenv /boot/usual.env list)" = usual=b
test -z "$(grub-editenv /boot/once.env list)"
test ! -e /boot/trial
test "$(cat /etc/waitron-system)" = ${date}
${start}${compare}`;
  const back = (name, filter) =>
    whole(
      name,
      `test "$(system)" = a
test "$(cat /run/waitron-disk-opened)" = chip
${start}${compare}${opened}
test "$(grub-editenv /boot/usual.env list)" = usual=a
test -z "$(grub-editenv /boot/once.env list)"
test ! -e /boot/trial
at '${filter}'
cp ${STATE_PATH} /run/${name}.json
keep /run/${name}.json${done}`,
    );

  const cases = {
    async [BASE]() {
      await whole(
        "base",
        `echo ${date} >/etc/waitron-system\n${liftLimits(slower)}${start}${opened}${done}`,
      );
      mkdirSync(join(runDir, "tpm"));
      for (const file of readdirSync(tpmRoot).filter((name) => name.startsWith("tpm2-")))
        copyFile(join(tpmRoot, file), join(runDir, "tpm", file));
      writeFileSync(join(runDir, "base.json"), JSON.stringify({ from: date, slower }));
    },
    async "system-update-accept"() {
      await restarted("prepare", watched(prepare));
      await whole(
        "trial",
        `${accepted}
at '.passed | contains(["disk:chip","network","clock","docker","container:app","container:print-agent","waitron"])'
dpkg-query -W >/opt/waitron/a2412-packages-b
if cmp /opt/waitron/a2412-packages-a /opt/waitron/a2412-packages-b; then exit 1; fi
keep ${STATE_PATH} /opt/waitron/a2412-packages-b${done}`,
      );
    },
    async "system-update-stopped"() {
      await restarted("prepare", prepare);
      const guest = await begin(
        "trial",
        `${onTrial}echo A2412_TRIAL
while sleep 1; do docker ps -q --filter label=com.docker.compose.service=app | xargs -r docker kill || true; done
`,
        { marker: "A2412_TRIAL" },
      );
      const seen = Date.now();
      await guest.finish();
      result.trialSeconds = Math.round((Date.now() - seen) / 1000);
      if (result.trialSeconds > 600 * slower) throw new Error("the trial outlived its limit");
      expectNotes("trial", false);
      await back("returned", '.state=="failed" and (.reason=="container" or .reason=="waitron")');
    },
    async "system-update-power-cut"() {
      const cut = async (name, payload) =>
        (await begin(name, payload, { marker: "A2412_CUT", hours: 6 })).cut();
      const during = (condition) => `${start}${ask}before=$(slots)
systemctl start --no-block ${PREPARE}
sleep 2
set +x
until { ${condition}; } >/dev/null 2>&1; do
 [ "$(systemctl is-active ${PREPARE})" = activating ]
 sleep 0.1
done
echo A2412_CUT
sleep infinity
`;
      await cut(
        "cut-install",
        during(`at '.step=="install"' && grep -qsx dpkg-deb /proc/[0-9]*/comm`),
      );
      await back("after-install", '.state=="preparing" and .step=="install"');
      await cut(
        "cut-key",
        during(
          `at '.step=="key"' && for try in $(seq 1 600); do [ "$(slots)" = "$before" ] || break; done && [ "$(slots)" != "$before" ]`,
        ),
      );
      // Says which half of the key change the cut left.
      await header("cut-key");
      await back("after-key", '.state=="preparing" and .step=="key"');
      await restarted("prepare", prepare);
      await cut("cut-trial", `${onTrial}echo A2412_CUT\nsleep infinity\n`);
      await back("after-trial", '.state=="failed"');
    },
    async "system-update-broken-copy"() {
      await whole("prepare", `${start}${prepare}${done}`, { hours: 6 });
      const ready = join(runDir, "ready.img");
      copyFile(target, ready);
      const broken = {
        key: [`${wrongKey}\n`, ".reason==null"],
        mount: [
          `${copyParts}sed -i 's/subvol=@images /subvol=@missing /' /run/a2412-copy/etc/fstab
grep -q 'subvol=@missing ' /run/a2412-copy/etc/fstab
umount /run/a2412-copy\n`,
          ".reason!=null",
        ],
        kernel: [`rm /boot/b/vmlinuz\n${emptyJournal}`, ".reason==null"],
      };
      for (const [name, [damage, reason]] of Object.entries(broken)) {
        copyFile(ready, target);
        await restarted(`break-${name}`, damage);
        // A question for the master key, or a copy that starts after all, would wait here for ever.
        await whole(`trial-${name}`, "sleep infinity\n", { exits: true });
        expectNotes(`trial-${name}`, false);
        await back(`after-${name}`, `.state=="failed" and ${reason}`);
      }
    },
    async "system-update-old-system"() {
      await restarted("prepare", prepare);
      await whole(
        "upgrade",
        `${accepted}${openHours}${opened}
${applyOffered("0.0.2")}
jq -e '.status=="upgraded" and .toVersion=="0.0.2"' /opt/waitron.upgrade-result.json
${opened}${compare}
echo '# a2412: a newer file' >>/usr/local/lib/waitron/upgrade-restart.sh
${chooseOld}${done}`,
        { hours: 4 },
      );
      await whole(
        "old-system",
        `test "$(system)" = a
test ! -e /run/waitron-trial
test "$(cat /run/waitron-disk-opened)" = chip
test "$(cat /etc/waitron-system)" = ${settings.from}
if grep a2412 /usr/local/lib/waitron/upgrade-restart.sh; then exit 1; fi
${start}${opened}${compare}
test "$(docker inspect --format '{{index .Config.Labels "a950"}}' "${app}")" = next${done}`,
      );
    },
    async "system-update-record"() {
      await restarted(
        "record-a",
        `${prepare}sed -i '/^linux /s/ quiet / quiet nowatchdog /' /boot/b/start.cfg
grep -q ' nowatchdog ' /boot/b/start.cfg
${emptyJournal}${rightKey}
${record("a")}`,
      );
      await whole("record-b", `test "$(system)" = b\n${record("b")}${done}`);
    },
  };

  try {
    await cases[caseName]();
    result.ok = true;
  } finally {
    const evidence = join(runDir, "evidence");
    mkdirSync(evidence);
    // For the base this drive only brings in the state archive and the release.
    if (!settings.making)
      execFileSync("debugfs", ["-R", `rdump / ${evidence}`, proof], { stdio: "ignore" });
    if (result.ok && caseName === "system-update-accept")
      Object.assign(result, summary(readFileSync(join(evidence, "a2412-samples"), "utf8")));
    if (!settings.making || !result.ok)
      for (const file of [target, vars, join(runDir, "ready.img")]) rmSync(file, { force: true });
    result.minutes = Math.round((Date.now() - began) / 60_000);
    writeFileSync(join(runDir, "result.json"), JSON.stringify(result, null, 2));
    console.log(`${caseName}: ${result.ok ? "passed" : "FAILED"} after ${result.minutes} minutes`);
  }
}
