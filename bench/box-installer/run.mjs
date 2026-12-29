import { spawn, execFileSync } from "node:child_process";
import { createConnection } from "node:net";
import process from "node:process";
import console from "node:console";
import { Buffer } from "node:buffer";
import { URL } from "node:url";
import { setTimeout, clearTimeout } from "node:timers";
import { createHash, X509Certificate } from "node:crypto";
import { appendFileSync, createReadStream } from "node:fs";
import { mkdir, readFile, writeFile, copyFile, truncate, open, rm, stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { createRequire } from "node:module";
import { DISK_NOT_LOCKED, runDiskCommand } from "../../scripts/box/disk-start.mjs";
import { findNameTag, decodeNameTag } from "../../scripts/box/name-tag.mjs";
import {
  diskRecoveryKeyPassphrase,
  parseDiskRecoveryKey,
} from "../../scripts/box/disk-recovery-key.mjs";
import { parseRigArgs } from "../../scripts/box/rig-contract.mjs";
import {
  recipeFailures,
  installedFailures,
  chipKeysSealed,
  rigLine,
  installSucceeded,
  bootstrapSucceeded,
  dockerStarted,
  bootHasOrderingCycle,
  bootMeasurement,
} from "../../scripts/box/recipe-setup.mjs";

import {
  usbDriveFailures,
  usbFileBytes,
  usbGuestScript,
} from "../../scripts/box/usb-drive-rig.mjs";
import { stayedUpCheck } from "./upgrade.mjs";
import {
  rehearseSystemUpdate,
  systemUpdateCases,
  systemUpdateSettings,
  takeBase,
} from "./system-update.mjs";

const argv = process.argv.slice(2);
// parseRigArgs does not know these cases, so it checks the other arguments under a name it knows.
const systemCase = systemUpdateCases.find((name) => name === argv[argv.indexOf("--case") + 1]);
const rigArgs = parseRigArgs(argv.map((arg) => (arg === systemCase ? "installed-setup" : arg)));
const caseName = systemCase ?? rigArgs.caseName;
const { runDir } = rigArgs;
const system = systemCase && systemUpdateSettings(systemCase);
const notLockedCase = caseName === "installed-not-locked";
const upgradeCase =
  system?.making || ["upgrade-manual", "upgrade-power-cut", "upgrade-goes-back"].includes(caseName);
if (upgradeCase && !process.env.B3_UPGRADE_STATE) throw new Error("B3_UPGRADE_STATE must be set");
const release = process.env.B3_UPGRADE_RELEASE;
if (caseName === "upgrade-goes-back" && !release) throw new Error("B3_UPGRADE_RELEASE must be set");
const bucket = process.env.B3_UPGRADE_BUCKET === "1";
if (bucket && caseName !== "upgrade-goes-back")
  throw new Error("B3_UPGRADE_BUCKET is for upgrade-goes-back only");
// An emulated PC is slower than a real box, so the rehearsal lifts these limits inside it.
// Each entry ends with how many lines of the file hold the limit.
const liftedLimits = [
  ["/opt/waitron-host/box/network-manager.mjs", "budget = 3000", "budget = 12000", 1],
  ["/opt/waitron-host/box/network-host.mjs", "budget: 12000", "budget: 50000", 1],
  ["/opt/waitron-host/box/network-change.mjs", "budget: 12000", "budget: 50000", 2],
  [
    "/usr/local/lib/waitron/waitron-box.sh",
    "14000 - (arrived - began)",
    "55000 - (arrived - began)",
    1,
  ],
];
// The second start finds them already lifted.
const liftLimits = liftedLimits
  .map(
    ([file, from, to, count]) =>
      `{ sed -i "s/${from}/${to}/" ${file} && [ "$(grep -c "${to}" ${file})" = ${count} ]; } || { echo "B3_LIMIT_MISSING:${file} ${from}"; exit 1; }`,
  )
  .join("; ");
const started = Date.now();
if (
  caseName === "preboot-local" ||
  caseName === "installed-setup" ||
  notLockedCase ||
  caseName === "installed-refusals" ||
  caseName === "installed-usb-drive" ||
  caseName === "existing-stick" ||
  caseName === "installer-memory" ||
  systemCase ||
  upgradeCase
) {
  await installedRun();
  process.exit(0);
}
if (caseName !== "recipe-setup") throw new Error("Only recipe-setup is implemented here");
const imageArgument = process.env.B3_RECIPE_IMAGE;
if (imageArgument === undefined || imageArgument === "")
  throw new Error("B3_RECIPE_IMAGE must be set");
await mkdir(runDir, { mode: 0o700 });
const image = resolve(imageArgument);
const output = dirname(image);
const populate = process.env.B3_POPULATE === "1";
const uuid = (await readFile(join(output, "uuid"), "utf8")).trim();
const hash = async () => {
  const digest = createHash("sha256");
  for await (const bytes of createReadStream(image)) digest.update(bytes);
  return digest.digest("hex");
};
const hashBefore = populate ? undefined : await hash();
const preload = `set -euxo pipefail
mkdir -p /inputs
mount -o ro /dev/vdb /inputs
for archive in /inputs/*.tar; do docker load -i "$archive"; done
cd /opt/waitron
docker compose config --images | while read -r tag; do
 docker image inspect "$tag" --format '{{.Id}} {{.Architecture}}'
done
docker compose config --format json | jq '.services | with_entries(.value = .value.image)' > /tmp/tags.json
jq -r 'to_entries[] | [.key,.value] | @tsv' /tmp/tags.json | while read -r name tag; do
 docker save -o /tmp/check.tar "$tag"
 config=$(tar -xOf /tmp/check.tar manifest.json | jq -r '.[0].Config')
 digest=$(tar -xOf /tmp/check.tar "$config" | sha256sum | cut -d' ' -f1)
 expected=$(awk -v name="$name" '$1 == name {print $2}' /inputs/expected-configs.tsv)
 test "$digest" = "$expected"
 rm /tmp/check.tar
done
for name in app print-agent tunnel mailpit; do
 tag=$(jq -r --arg name "$name" '.[$name]' /tmp/tags.json)
 id=$(docker image inspect "$tag" --format '{{.Id}}')
 jq -cn --arg name "$name" --arg id "$id" '{name:$name,id:$id}'
done | jq -sc 'map({key:.name,value:.id})|from_entries' > /opt/waitron/loaded-images.json
echo B3_LOADED:$(cat /opt/waitron/loaded-images.json)
systemctl stop docker.service docker.socket containerd.service
truncate -s 0 /etc/machine-id
echo B3_PRELOAD_OK
systemctl poweroff
`;
const smoke = `set -euxo pipefail
cd /opt/waitron
docker compose up -d --pull never
for attempt in $(seq 1 90); do
 if code=$(curl -kfsS -w "%{http_code}" -o /tmp/status.json https://127.0.0.1/setup-api/status) && [ "$code" = 200 ]; then break; fi
 sleep 1
done
test "$code" = 200
test -s /tmp/status.json
echo B3_HTTP_STATUS:$code
echo B3_STATUS:$(cat /tmp/status.json)
echo B3_UUID:$(findmnt -n -o UUID /)
echo B3_SERVICES:$(docker inspect $(docker compose ps -q) | jq -c 'map({key:.Config.Labels["com.docker.compose.service"],value:.State.Status})|from_entries')
for name in app print-agent tunnel mailpit; do
 tag=$(docker compose config --format json | jq -r --arg name "$name" '.services[$name].image')
 id=$(docker image inspect "$tag" --format '{{.Id}}')
 jq -cn --arg name "$name" --arg id "$id" '{name:$name,id:$id}'
done | jq -sc 'map({key:.name,value:.id})|from_entries' >/tmp/images.json
echo B3_IMAGES:$(cat /tmp/images.json)
echo B3_DOCKER_LOGS
docker compose logs --no-color --tail 100
echo B3_SETUP_READY
sleep infinity
`;
const script = Buffer.from(populate ? preload : smoke).toString("base64");
const unit = (await readFile(new URL("./setup-smoke.service", import.meta.url), "utf8")).replace(
  "@PAYLOAD@",
  script,
);
const credential = Buffer.from(unit).toString("base64");
const args = [
  "-machine",
  "q35,accel=tcg",
  "-cpu",
  "max",
  "-m",
  "4096",
  "-smp",
  "2",
  "-nographic",
  "-no-reboot",
  "-monitor",
  "none",
  "-kernel",
  join(output, "kernel"),
  "-initrd",
  join(output, "initrd"),
  "-drive",
  `file=${image},format=raw,if=virtio${populate ? "" : ",snapshot=on"}`,
  "-append",
  `root=UUID=${uuid} rootfstype=ext4 rw console=ttyS0 systemd.unit=setup-smoke.service rd.shell=0 rd.emergency=reboot`,
  "-smbios",
  `type=11,value=io.systemd.credential.binary:systemd.extra-unit.setup-smoke.service=${credential}`,
];
for (const name of ["waitron-disk-start", "waitron-disk-ready"]) {
  const bypass = Buffer.from(
    "[Unit]\nDefaultDependencies=no\n\n[Service]\nType=oneshot\nExecStart=/usr/bin/true\nRemainAfterExit=yes\n",
  ).toString("base64");
  args.push(
    "-smbios",
    `type=11,value=io.systemd.credential.binary:systemd.extra-unit.${name}.service=${bypass}`,
  );
}
if (populate)
  args.push(
    "-nic",
    "none",
    "-drive",
    `file=${join(output, "inputs.img")},format=raw,if=virtio,readonly=on`,
  );
else args.push("-nic", "user,restrict=on,hostfwd=tcp:127.0.0.1:443-:443");
const child = spawn("qemu-system-x86_64", args, { stdio: ["ignore", "pipe", "pipe"] });
await writeFile(join(runDir, "pid.json"), JSON.stringify({ pid: child.pid, image, populate }));
let serial = "";
let error;
const marker = populate ? "B3_PRELOAD_OK" : "B3_SETUP_READY";
const hasMarker = () => serial.split(/\r?\n/).some((line) => line.trim() === marker);
const stopped = new Promise((resolveExit) =>
  child.on("exit", (code, signal) => resolveExit({ code, signal })),
);
const ready = new Promise((resolveReady, reject) => {
  for (const stream of [child.stdout, child.stderr])
    stream.on("data", (chunk) => {
      serial += chunk.toString();
      appendFileSync(join(runDir, "serial.log"), chunk);
      if (bootHasOrderingCycle(serial)) {
        error = new Error("recipe boot has an ordering cycle");
        reject(error);
      }
      if (hasMarker()) resolveReady();
    });
  child.on("error", reject);
  child.on("exit", (code, signal) => {
    if (!hasMarker())
      reject(
        error ?? new Error(`guest exited before ${marker}: ${code}/${signal}; see serial.log`),
      );
  });
});
const timer = setTimeout(() => {
  error = new Error("guest deadline");
  child.kill("SIGTERM");
}, 3600000);
try {
  await ready;
  if (populate) {
    const result = await stopped;
    if (result.code !== 0) throw new Error(`preload exit ${result.code}/${result.signal}`);
    const images = JSON.parse(serial.match(/\nB3_LOADED:([^\r\n]+)/)[1]);
    await writeFile(
      join(output, "inventory.json"),
      JSON.stringify({ uuid, images, sha256: await hash() }, null, 2),
    );
  } else {
    const require = createRequire(new URL("../../apps/setup/package.json", import.meta.url));
    const { chromium } = require("playwright");
    const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
    try {
      const context = await browser.newContext({ ignoreHTTPSErrors: true });
      const ca = await context.request.get("https://127.0.0.1/ca.crt");
      if (ca.status() !== 200) throw new Error(`CA HTTP ${ca.status()}`);
      await writeFile(
        join(runDir, "ca-fingerprint.txt"),
        new X509Certificate(await ca.text()).fingerprint256,
      );
      const page = await context.newPage();
      page.on("pageerror", (failure) => console.error("pageerror", failure));
      page.on("requestfailed", (request) =>
        console.error("requestfailed", request.url(), request.failure()),
      );
      await page.goto("https://127.0.0.1/setup", { waitUntil: "domcontentloaded" });
      try {
        await page.locator("setup-connection-screen [data-test=continue] button").click();
        await page.locator("setup-mode-screen").waitFor();
      } finally {
        await page.screenshot({ path: join(runDir, "setup.png") });
        await writeFile(join(runDir, "page.html"), await page.content());
        await writeFile(join(runDir, "page-url.txt"), page.url());
      }
      const choices = await page
        .locator("setup-mode-screen wt-choice-row")
        .evaluateAll((rows) => rows.map((row) => row.getAttribute("data-test")));
      await writeFile(join(runDir, "choices.json"), JSON.stringify(choices));
      if (JSON.stringify(choices) !== '["choose-prepare","choose-live","choose-existing"]')
        throw new Error(`Unexpected USB setup choices: ${JSON.stringify(choices)}`);
      await page.getByText("Prepare your restaurant", { exact: true }).click();
      await page.locator("setup-admin-screen").waitFor();
      await page.screenshot({ path: join(runDir, "prepare.png") });
    } finally {
      await browser.close();
    }
    const status = JSON.parse(serial.match(/\nB3_STATUS:([^\r\n]+)/)[1]);
    const actualUuid = serial.match(/\nB3_UUID:([^\r\n]+)/)[1].trim();
    child.kill("SIGTERM");
    await stopped;
    const images = JSON.parse(serial.match(/\nB3_IMAGES:([^\r\n]+)/)[1]);
    const services = JSON.parse(serial.match(/\nB3_SERVICES:([^\r\n]+)/)[1]);
    const observed = {
      uuid: actualUuid,
      status,
      hashBefore,
      hashAfter: await hash(),
      images,
      services,
    };
    await writeFile(join(runDir, "observed.json"), JSON.stringify(observed, null, 2));
    const failures = recipeFailures(
      JSON.parse(await readFile(join(output, "inventory.json"), "utf8")),
      observed,
    );
    if (failures.length) throw new Error(failures.join(", "));
  }
  if (error) throw error;
} finally {
  clearTimeout(timer);
  child.kill("SIGTERM");
  const force = setTimeout(() => child.kill("SIGKILL"), 3000);
  await stopped;
  clearTimeout(force);
  await writeFile(join(runDir, "serial.log"), serial);
  await writeFile(
    join(runDir, "timing.json"),
    JSON.stringify({ started, elapsedMs: Date.now() - started }),
  );
}

async function installedRun() {
  const argument = process.env.B3_INSTALLER_IMAGE;
  if (!argument) throw new Error("B3_INSTALLER_IMAGE must be set");
  await mkdir(runDir, { mode: 0o700 });
  const tpmRoot = join(process.env.XDG_RUNTIME_DIR || "/run", `waitron-b3-tpm-${process.pid}`);
  await mkdir(tpmRoot, { mode: 0o700 });
  const tpmSocket = join(tpmRoot, "control.sock");
  let tpm;
  const stopTpm = () => {
    if (tpm && tpm.exitCode === null && tpm.signalCode === null) tpm.kill("SIGTERM");
  };
  async function startTpm(replace = false) {
    stopTpm();
    if (tpm && tpm.exitCode === null && tpm.signalCode === null)
      await new Promise((done) => tpm.once("exit", done));
    const state = replace ? join(tpmRoot, "replacement") : tpmRoot;
    if (replace) await mkdir(state, { mode: 0o700 });
    tpm = spawn(
      "swtpm",
      [
        "socket",
        "--tpm2",
        "--tpmstate",
        `dir=${state}`,
        "--ctrl",
        `type=unixio,path=${tpmSocket}`,
        "--flags",
        "not-need-init,startup-clear",
      ],
      { stdio: ["ignore", "ignore", "pipe"] },
    );
    tpm.stderr.on("data", (bytes) => appendFileSync(join(runDir, "tpm.log"), bytes));
    await new Promise((done, reject) => {
      tpm.once("error", reject);
      tpm.once("exit", (code) => reject(new Error(`TPM exited ${code}`)));
      const until = Date.now() + 10000;
      const check = async () => {
        try {
          await stat(tpmSocket);
          done();
        } catch {
          if (Date.now() > until) reject(new Error("TPM socket deadline"));
          else setTimeout(check, 20);
        }
      };
      void check();
    });
    return tpmSocket;
  }
  process.once("exit", stopTpm);
  try {
    await installedDiskRun(resolve(argument), tpmRoot, startTpm);
  } finally {
    stopTpm();
    process.removeListener("exit", stopTpm);
    if (systemCase) await rm(tpmRoot, { recursive: true, force: true });
  }
}

function readyDisk(serial) {
  return serial
    .split(/\r?\n/)
    .map((line) => rigLine(`${line}\n`, "B3_DISK_START:"))
    .filter((text) => text !== undefined)
    .map((text) => JSON.parse(text))
    .find((record) => record.action === "ready");
}

async function installedDiskRun(stick, tpmRoot, startTpm) {
  const output = dirname(stick);
  const diskHash = async (path) => {
    const digest = createHash("sha256");
    for await (const bytes of createReadStream(path)) digest.update(bytes);
    return digest.digest("hex");
  };
  const common = [
    "-machine",
    "q35,smm=on,accel=tcg",
    "-global",
    "driver=cfi.pflash01,property=secure,value=on",
    "-cpu",
    "max",
    "-m",
    "4096",
    "-smp",
    system?.cpus ?? "2",
    "-nographic",
    "-no-reboot",
    "-smbios",
    "type=1,product=Waitron-B3-dev",
  ];
  if (caseName === "installer-memory") {
    const { rehearseMemory } = await import("./installer-memory.mjs");
    return rehearseMemory({ stick, runDir, common, startTpm });
  }
  common.push("-monitor", "none");
  const target = join(runDir, "target.img");
  const vars = join(runDir, "persistent-vars.fd");
  if (systemCase && !system.making) takeBase(system, { target, vars, tpmRoot });
  else {
    await writeFile(target, "");
    // An updated copy needs 6 GB free beside everything the box holds.
    await truncate(target, (systemCase ? 20 : 12) * 1024 ** 3);
    await copyFile("/usr/share/OVMF/OVMF_VARS_4M.ms.fd", vars);
  }
  async function retainedKeyProof(target, proof, root, diskUuid) {
    const mounted = join(root, "read-proof");
    const unlocked = join(root, "unlocked");
    await mkdir(mounted);
    await mkdir(unlocked);
    const layout = JSON.parse(
      execFileSync("sfdisk", ["--json", target], { encoding: "utf8" }),
    ).partitiontable;
    const partition = layout.partitions[2];
    const loop = execFileSync(
      "losetup",
      [
        "--find",
        "--show",
        "--read-only",
        "--offset",
        String(partition.start * layout.sectorsize),
        "--sizelimit",
        String(partition.size * layout.sectorsize),
        target,
      ],
      { encoding: "utf8" },
    ).trim();
    const mapping = `waitron-b3-proof-${process.pid}`;
    let proofMounted = false,
      opened = false,
      dataMounted = false;
    try {
      execFileSync("mount", ["-o", "ro,loop", proof, mounted]);
      proofMounted = true;
      const path = `${diskUuid}.json`;
      const text = await readFile(join(mounted, path), "utf8");
      const record = JSON.parse(text);
      if (record.diskUuid !== diskUuid || !/^[0-9a-f]{64}$/.test(record.key))
        throw new Error("retained record identity");
      const empty = await runDiskCommand(
        "cryptsetup",
        ["open", "--test-passphrase", "--key-file", "/proc/self/fd/3", loop],
        new Uint8Array(),
      );
      if (empty.status !== 2)
        throw new Error(`independent empty-password refusal: ${empty.status}`);
      const secret = diskRecoveryKeyPassphrase(Buffer.from(record.key, "hex"));
      const result = await runDiskCommand(
        "cryptsetup",
        ["open", "--readonly", "--key-file", "/proc/self/fd/3", loop, mapping],
        secret,
      );
      if (result.status !== 0) throw new Error(`independent retained-key unlock: ${result.status}`);
      opened = true;
      execFileSync("mount", ["-o", "ro,subvol=@host-state", `/dev/mapper/${mapping}`, unlocked]);
      dataMounted = true;
      if ((await readFile(join(unlocked, "disk-recovery", path), "utf8")) !== text)
        throw new Error("unlocked retained record differs");
      await writeFile(
        join(runDir, "retained-key-proof.json"),
        JSON.stringify({ diskUuid, emptyRefused: true, unlocked: true, recordMatches: true }),
      );
    } finally {
      if (dataMounted) execFileSync("umount", [unlocked]);
      if (opened) execFileSync("cryptsetup", ["close", mapping]);
      if (proofMounted) execFileSync("umount", [mounted]);
      execFileSync("losetup", ["-d", loop]);
    }
  }
  async function headerProof(label) {
    const before = await diskHash(target);
    const layout = JSON.parse(
      execFileSync("sfdisk", ["--json", target], { encoding: "utf8" }),
    ).partitiontable;
    const part = layout.partitions[2];
    const loop = execFileSync(
      "losetup",
      [
        "--find",
        "--show",
        "--read-only",
        "--offset",
        String(part.start * layout.sectorsize),
        "--sizelimit",
        String(part.size * layout.sectorsize),
        target,
      ],
      { encoding: "utf8" },
    ).trim();
    let metadata;
    try {
      metadata = JSON.parse(
        execFileSync("cryptsetup", ["--disable-locks", "luksDump", "--dump-json-metadata", loop], {
          encoding: "utf8",
        }),
      );
    } finally {
      execFileSync("losetup", ["-d", loop]);
    }
    const after = await diskHash(target);
    if (before !== after) throw new Error("header proof changed target");
    const bytes = findNameTag(Buffer.from(JSON.stringify(metadata)));
    const result = {
      tag: bytes === null ? null : decodeNameTag(bytes),
      keyslots: metadata.keyslots,
      otherTokens: Object.fromEntries(
        Object.entries(metadata.tokens).filter(([, token]) => token.type !== "waitron-name-tag"),
      ),
      before,
      after,
    };
    await writeFile(join(runDir, `${label}-header.json`), JSON.stringify(result, null, 2));
    return result;
  }
  const proof = join(tpmRoot, "proof.img");
  await writeFile(proof, "", { mode: 0o600 });
  await truncate(proof, (release ? 512 : 32) * 1024 ** 2);
  execFileSync("mkfs.ext4", ["-q", "-F", proof]);
  if (upgradeCase) {
    execFileSync("debugfs", [
      "-w",
      "-R",
      `write ${process.env.B3_UPGRADE_STATE} source-state.tar`,
      proof,
    ]);
    execFileSync("debugfs", [
      "-w",
      "-R",
      `write ${process.env.B3_UPGRADE_STATE}.json fixture-env.json`,
      proof,
    ]);
    if (release) execFileSync("debugfs", ["-w", "-R", `write ${release} a950-release.tar`, proof]);
  }
  let usbDrive;
  const measuredFiles =
    "/boot/a/vmlinuz /boot/a/initrd.img /boot/a/start.cfg " +
    ["BOOTX64.EFI", "grubx64.efi", "mmx64.efi", "grub.cfg"]
      .map((file) => `/boot/efi/EFI/BOOT/${file}`)
      .join(" ");
  const pcrRead = "echo B3_PCRS:$(tpm2_pcrread sha256:5,7,8,9,15 | base64 -w0)";
  const bootRead = bootMeasurement(measuredFiles);
  const serialOutput = "\n[Service]\nTTYPath=/dev/ttyS0\n";
  async function boot(name, source, marker, deadline, returnHash, upgrade) {
    const returning = returnHash !== undefined;
    const chipless = name === "no-tpm";
    const chipArgs =
      notLockedCase || chipless
        ? []
        : [
            "-chardev",
            `socket,id=chrtpm,path=${await startTpm(name === "keyboard")}`,
            "-tpmdev",
            "emulator,id=tpm0,chardev=chrtpm",
            "-device",
            "tpm-crb,tpmdev=tpm0",
          ];
    const checking = caseName === "installed-refusals";
    const bootVars = checking ? join(runDir, name + "-vars.fd") : vars;
    if (checking) {
      const template = name === "secure-boot-off" ? "OVMF_VARS_4M.fd" : "OVMF_VARS_4M.ms.fd";
      await copyFile(join("/usr/share/OVMF", template), bootVars);
    }
    const phaseStarted = Date.now();
    const monitor = join(runDir, `${name}-monitor.sock`);
    const args = [
      ...common.filter((arg) => !returning || arg !== "-no-reboot"),
      ...chipArgs,
      "-monitor",
      `unix:${monitor},server=on,wait=off`,
      "-drive",
      "if=pflash,format=raw,readonly=on,file=/usr/share/OVMF/OVMF_CODE_4M.secboot.fd",
      "-drive",
      `if=pflash,format=raw,file=${bootVars}`,
    ];
    const qmpPath = join(runDir, `${name}-qmp.sock`);
    if (returning) args.push("-qmp", `unix:${qmpPath},server=on,wait=off`);
    if (source)
      args.push(
        "-drive",
        `file=${stick},format=raw,if=none,id=stick,readonly=on`,
        "-device",
        "qemu-xhci,id=usb",
        "-device",
        "usb-storage,bus=usb.0,drive=stick,serial=waitron-dev-stick,bootindex=1",
      );
    else if (caseName === "installed-usb-drive") args.push("-device", "qemu-xhci,id=usb");
    args.push(
      "-drive",
      `file=${target},format=raw,if=none,id=target`,
      "-device",
      `virtio-blk-pci,drive=target,serial=waitron-dev-target,bootindex=${source ? 2 : 1}`,
      "-nic",
      source && !returning
        ? "none"
        : `user,restrict=${upgradeCase || systemCase ? "off" : "on"},hostfwd=tcp:127.0.0.1:443-:443`,
    );
    const unitName = source ? "waitron-dev-install" : "waitron-disk-start";
    let observedUnit = await readFile(
      new URL(`../../deploy/box/${unitName}.service`, import.meta.url),
      "utf8",
    );
    if (name === "healthy") {
      observedUnit += `${serialOutput}ExecStart=\nExecStart=/usr/bin/node /opt/waitron-host/box/installer-hardware.mjs\n`;
    } else {
      const observer = chipless ? "" : `${pcrRead}; `;
      observedUnit += `${serialOutput}ExecStartPre=/bin/sh -ec '${observer}${source ? "stty -F /dev/ttyS0 115200" : bootRead}'\n`;
    }
    if (name === "enrol") {
      // The public groupedMaster fixture in disk-start.test.mjs, for this virtual disk only.
      const parsed = parseDiskRecoveryKey(
        "rdflcfut-rvdkftbg-unechrdh-rulfbgbu-vfgefjrn-blijtfjd-etfvccjl-lcvgukvj",
      );
      if (!parsed.ok) throw new Error("Invalid rehearsal key");
      const key = Buffer.from(parsed.key).toString("hex");
      const enrol = `import { changeDiskMasterSlot } from "/opt/waitron-host/box/disk-start.mjs";
        import { execFileSync } from "node:child_process";
        import { tagCommand } from "/opt/waitron-host/box/name-tag-host.mjs";
        await changeDiskMasterSlot({boxId:"00000000-0000-4000-8000-000000000001",
          masterKeyId:"0000000000000001",diskKey:"${key}",retire:false,currentMasterKeyId:null},
          {run:tagCommand({remainingMs:()=>60000})});
        execFileSync("sync"); console.log("B3_ENROLLED:yes");`;
      observedUnit += `ExecStartPost=/bin/sh -ec 'echo ${Buffer.from(enrol).toString("base64")} | base64 -d | node --input-type=module'\n`;
    }
    if (source && notLockedCase) observedUnit += "Environment=WAITRON_DISK_NOT_LOCKED=yes\n";
    args.push(
      "-smbios",
      `type=11,value=io.systemd.credential.binary:systemd.extra-unit.${unitName}.service=${Buffer.from(observedUnit).toString("base64")}`,
    );
    if (returning) {
      const diskUnit = await readFile(
        new URL("../../deploy/box/waitron-disk-start.service", import.meta.url),
        "utf8",
      );
      args.push(
        "-smbios",
        `type=11,value=io.systemd.credential.binary:systemd.extra-unit.waitron-disk-start.service=${Buffer.from(diskUnit + `${serialOutput}ExecStartPre=/bin/sh -ec '${pcrRead}; ${bootRead}; echo B3_RETURN_FIRMWARE:$(efibootmgr -v | base64 -w0); echo B3_RETURN_ROOT:$(findmnt -n -o UUID /)'\n`).toString("base64")}`,
      );
    }
    if (upgrade) {
      const { upgradeUnit } = await import("./upgrade.mjs");
      args.push("-drive", `file=${proof},format=raw,if=virtio`);
      args.push(
        "-smbios",
        `type=11,value=io.systemd.credential.binary:systemd.extra-unit.waitron-dev.service=${Buffer.from(upgradeUnit(upgrade.payload, upgrade.seconds)).toString("base64")}`,
      );
      if (upgrade.stage)
        args.push(
          "-smbios",
          `type=11,value=io.systemd.credential.binary:systemd.extra-unit.waitron-app.service=${Buffer.from("[Service]\nType=oneshot\nExecStart=/usr/bin/true\nRemainAfterExit=yes\n").toString("base64")}`,
        );
    } else if (!source || returning) {
      if (!returning) args.push("-drive", `file=${proof},format=raw,if=virtio`);
      const unit = await readFile(
        new URL("../../deploy/box/waitron-dev.service", import.meta.url),
        "utf8",
      );
      const noRecoveryKey =
        'test -z "$(ls -A /var/lib/waitron-host/disk-recovery 2>/dev/null)"; echo B3_NO_RECOVERY_KEY:yes';
      const copy =
        "mkdir -m 0700 /run/b3-key-proof; mount /dev/vdb /run/b3-key-proof; cp /var/lib/waitron-host/disk-recovery/*.json /run/b3-key-proof/; sync; umount /run/b3-key-proof";
      const clock = `const fs=require("node:fs"),net=require("node:net"); const p="/run/waitron-box/box.sock"; const s=fs.statSync(p); if(s.uid!==0||s.gid!==10001||(s.mode&511)!==432)throw Error("socket permissions"); const c=net.connect(p); let text=""; c.setTimeout(30000,()=>{c.destroy();process.exitCode=1});c.on("connect",()=>c.write("clock.status\\n"));c.on("data",b=>text+=b);c.on("end",()=>{if(JSON.parse(text).ok!==true)throw Error(text);console.log("B3_CLOCK:"+text.trim())});c.on("error",e=>{throw e})`;
      const deny = `const net=require("node:net");const c=net.connect("/run/waitron-box/box.sock");c.setTimeout(30000,()=>{c.destroy();process.exitCode=1});c.on("connect",()=>{c.destroy();process.exitCode=1});c.on("error",e=>{if(e.code!=="EACCES")throw e;console.log("B3_SOCKET_DENIED:EACCES")})`;
      const probe = (code, denied = false) =>
        `printf %%s ${Buffer.from(code).toString("base64")} | base64 -d | ${denied ? "setpriv --reuid=65534 --regid=65534 --clear-groups " : ""}node`;
      const network = `const net=require("node:net"),os=require("node:os");const c=net.connect("/run/waitron-box/box.sock");let text="";c.setTimeout(60000,()=>{c.destroy();process.exitCode=1});c.on("connect",()=>c.write('network.read {"actor":{"source":"server"}}\\n'));c.on("data",b=>text+=b);c.on("end",()=>console.log("B3_NETWORK:"+JSON.stringify({reply:JSON.parse(text),interfaces:os.networkInterfaces()})));c.on("error",e=>{throw e});`;
      const networkProbe = `printf %%s ${Buffer.from(network).toString("base64")} | base64 -d | setpriv --reuid=10001 --regid=10001 --clear-groups node`;
      const networkOperations = `const net=require("node:net");const ask=line=>new Promise((resolve,reject)=>{const c=net.connect("/run/waitron-box/box.sock");let text="";c.setTimeout(60000,()=>{c.destroy();reject(Error("host deadline"))});c.on("connect",()=>c.write(line+"\\n"));c.on("data",b=>text+=b);c.on("end",()=>resolve(JSON.parse(text)));c.on("error",reject)});(async()=>{const actor={source:"person",person:"rehearsal-owner"};const scan=await ask("network.scan "+JSON.stringify({actor}));const join=await ask("network.join "+JSON.stringify({ssidHex:"41",keyMgmt:"wpa-psk",psk:"rehearsal-password",hidden:false,actor}));const forget=await ask("network.forget "+JSON.stringify({ssidHex:"42",actor}));console.log("B3_NETWORK_OPS:"+JSON.stringify({scan,join,forget}))})().catch(e=>{console.error(e);process.exitCode=1});`;
      const reconcile = `
const fs=require("node:fs"),cp=require("node:child_process"),net=require("node:net");
const profile="/etc/NetworkManager/system-connections/b3-rehearsal.nmconnection",copy="/boot/waitron-recovery/wifi.json";
const measured=()=>cp.execFileSync("sh",["-ec",'sha256sum ${measuredFiles}'],{encoding:"utf8"});
const before=measured(),startupCopy=${name === "again" ? 'JSON.parse(fs.readFileSync(copy)).psk==="startup-password"' : "true"};
const load=password=>{fs.writeFileSync(profile,"[connection]\\nid=B3 rehearsal\\nuuid=22222222-2222-4222-8222-222222222222\\ntype=wifi\\nautoconnect=true\\ninterface-name=wlan-missing\\n[wifi]\\nmode=infrastructure\\nssid=65;\\n[wifi-security]\\nkey-mgmt=wpa-psk\\npsk="+password+"\\n[ipv4]\\nmethod=auto\\n",{mode:384});cp.execFileSync("nmcli",["connection","load",profile]);};
const readStatus=()=>new Promise((resolve,reject)=>{
  const c=net.connect("/run/waitron-box/box.sock");let text="";
  c.setTimeout(60000,()=>{c.destroy();reject(Error("live status deadline"))});
  c.on("connect",()=>c.write('network.read {"actor":{"source":"server"}}\\n'));
  c.on("data",b=>text+=b);c.on("end",()=>resolve(JSON.parse(text)));c.on("error",reject);
});
const observe=async(label,check)=>{
  const began=Date.now();
  do {
    const value=fs.existsSync(copy)?JSON.parse(fs.readFileSync(copy)):null;
    const status=await readStatus();
    if(status.ok===true&&check(value,status))return Date.now()-began;
    await new Promise(resolve=>setTimeout(resolve,100));
  } while(Date.now()-began<180000);
  throw Error("live network copy deadline: "+label);
};
(async()=>{
if(${name === "first"}){
  cp.execFileSync("systemctl",["is-enabled","--quiet","waitron-network-monitor.service"]);
  cp.execFileSync("systemctl",["is-active","--quiet","waitron-network-monitor.service"]);
}
cp.execFileSync("systemctl",["stop","waitron-network-monitor.service"]);
if(fs.existsSync(profile))cp.execFileSync("nmcli",["connection","delete","uuid","22222222-2222-4222-8222-222222222222"]);
cp.execFileSync("systemctl",["enable","--now","waitron-network-monitor.service"]);
const observerStarted=Number(cp.execFileSync("systemctl",["show","--property=ActiveEnterTimestampMonotonic","--value","waitron-network-monitor.service"],{encoding:"utf8"}));
const startupMs=await observe("startup pass",(value,status)=>{
  const lines=cp.execFileSync("systemctl",["show","waitron-network-change.service","--property=ActiveState","--property=ExecMainStartTimestampMonotonic","--property=ExecMainExitTimestampMonotonic"],{encoding:"utf8"});
  const worker=Object.fromEntries(lines.trim().split("\\n").map(line=>line.split("=")));
  return value===null&&status.bootCopy.state==="absent"&&worker.ActiveState==="inactive"&&Number(worker.ExecMainStartTimestampMonotonic)>=observerStarted+1000000&&Number(worker.ExecMainExitTimestampMonotonic)>=Number(worker.ExecMainStartTimestampMonotonic);
});
load("live-first-password");
const createdMs=await observe("create",(value,status)=>value?.psk==="live-first-password"&&status.wifi.savedSsidHex==="41"&&status.bootCopy.state==="current");
cp.execFileSync("nmcli",["connection","modify","uuid","22222222-2222-4222-8222-222222222222","wifi-sec.psk","live-second-password"]);
const changedMs=await observe("change",(value,status)=>value?.psk==="live-second-password"&&status.wifi.savedSsidHex==="41"&&status.bootCopy.state==="current");
cp.execFileSync("nmcli",["connection","delete","uuid","22222222-2222-4222-8222-222222222222"]);
const deletedMs=await observe("delete",(value,status)=>value===null&&status.wifi.savedSsidHex===null&&status.bootCopy.state==="absent");
console.log("B3_NETWORK_MONITOR:"+JSON.stringify({created:true,changed:true,deleted:true,startupMs,createdMs,changedMs,deletedMs}));
cp.execFileSync("systemctl",["stop","waitron-network-monitor.service"]);
load("rehearsal-password");cp.execFileSync("systemctl",["restart","waitron-network-change.service"]);
const saved=JSON.parse(fs.readFileSync(copy)),savedCopy=saved.ssidHex==="41"&&saved.psk==="rehearsal-password";
const reply=await new Promise((resolve,reject)=>{const c=net.connect("/run/waitron-box/box.sock");let text="";c.setTimeout(60000,()=>{c.destroy();reject(Error("forget deadline"))});c.on("connect",()=>c.write('network.forget {"ssidHex":"41","actor":{"source":"person","person":"rehearsal-owner"}}\\n'));c.on("data",b=>text+=b);c.on("end",()=>resolve(JSON.parse(text)));c.on("error",reject)});
if(reply.ok!==true)throw Error("saved forget refused");cp.execFileSync("systemctl",["start","waitron-network-change.service"]);
const state=JSON.parse(fs.readFileSync("/var/lib/waitron-host/network.json"));
const forgotten=!fs.existsSync(copy)&&!fs.existsSync(profile)&&state.change.kind==="forget"&&state.change.state==="applied"&&state.bootCopy.state==="absent";
cp.execFileSync("setpriv",["--reuid=10001","--regid=10001","--clear-groups","node","-e",${JSON.stringify(networkOperations)}],{stdio:"inherit"});
cp.execFileSync("systemctl",["disable","--now","waitron-network-monitor.service"]);
cp.execFileSync("systemctl",["start","waitron-network-change.service"]);
load("startup-password");
console.log("B3_NETWORK_RECONCILE:"+JSON.stringify({savedCopy,forgotten,startupCopy,measuredUnchanged:before===measured()}));
})().catch(e=>{console.error(e);process.exitCode=1});`;
      const reconcileProbe = probe(reconcile);
      const checks =
        name === "drive"
          ? `; ${probe(usbGuestScript(usbDrive.fileName))}`
          : `; ${liftLimits}; ${networkProbe}; ${reconcileProbe}` +
            (caseName === "existing-stick"
              ? `; ${probe(clock)}; ${probe(deny, true)}${name === "again" ? `; ${probe(stayedUpCheck)}` : ""}`
              : "");
      const returned =
        "curl -kfsS --max-time 60 https://127.0.0.1/health >/run/b3-health.json; echo B3_RETURN_HEALTH:$(cat /run/b3-health.json); echo B3_RETURN_READY";
      args.push(
        "-smbios",
        `type=11,value=io.systemd.credential.binary:systemd.extra-unit.waitron-dev.service=${Buffer.from(unit + `${serialOutput}ExecStartPost=/bin/sh -ec '${returning ? returned : `${notLockedCase ? noRecoveryKey : copy}${checks}`}'\n`).toString("base64")}`,
      );
    }
    await writeFile(join(runDir, `${name}-args.json`), JSON.stringify(args));
    const child = spawn("qemu-system-x86_64", args, {
      stdio: [returning ? "pipe" : "ignore", "pipe", "pipe"],
    });
    await writeFile(join(runDir, `${name}-pid.json`), JSON.stringify({ pid: child.pid }));
    let serial = "";
    let failure;
    let qmp;
    let resetOffset;
    let returnEvidence;
    let typedAt;
    const stopped = new Promise((done) =>
      child.once("exit", (code, signal) => {
        console.error(name, "exit", { code, signal });
        done({ code, signal });
      }),
    );
    const stop = async () => {
      qmp?.destroy();
      clearTimeout(deadlineKill);
      await writeFile(
        join(runDir, `${name}-timing.json`),
        JSON.stringify({ started: phaseStarted, elapsedMs: Date.now() - phaseStarted }),
      );
      console.error(name, "stop", { code: child.exitCode, signal: child.signalCode });
      if (child.exitCode !== null || child.signalCode !== null) return;
      await new Promise((done) => {
        const socket = createConnection(monitor);
        socket.resume();
        socket.setTimeout(1000, () => socket.destroy());
        socket.on("error", (error) => console.error(name, "monitor", error.code));
        socket.on("connect", () => {
          console.error(name, "powerdown");
          socket.end("system_powerdown\n");
        });
        socket.on("close", () => {
          console.error(name, "monitor closed");
          done();
        });
      });
      const polite = setTimeout(() => child.kill("SIGTERM"), 20000);
      const force = setTimeout(() => child.kill("SIGKILL"), 23000);
      console.error(name, "waiting for exit");
      await stopped;
      console.error(name, "stopped");
      clearTimeout(polite);
      clearTimeout(force);
    };
    let deadlineKill;
    const timer = setTimeout(() => {
      failure = new Error(`${name} deadline`);
      child.kill("SIGTERM");
      deadlineKill = setTimeout(() => child.kill("SIGKILL"), 3000);
    }, deadline);
    try {
      await new Promise((done, reject) => {
        if (returning) {
          let id = 0;
          const pending = new Map();
          const execute = (command) =>
            new Promise((resolveCommand, rejectCommand) => {
              pending.set(++id, { resolveCommand, rejectCommand });
              qmp.write(`${JSON.stringify({ execute: command, id })}\n`);
            });
          let resetSeen = false;
          const connect = async () => {
            while (true) {
              try {
                await stat(qmpPath);
                break;
              } catch {
                if (failure || child.exitCode !== null) return;
                await new Promise((next) => setTimeout(next, 20));
              }
            }
            qmp = createConnection(qmpPath);
            qmp.on("error", reject);
            let buffer = "";
            qmp.on("data", (bytes) => {
              buffer += bytes.toString();
              let end;
              while ((end = buffer.indexOf("\n")) >= 0) {
                const event = JSON.parse(buffer.slice(0, end));
                buffer = buffer.slice(end + 1);
                appendFileSync(join(runDir, `${name}-qmp.log`), `${JSON.stringify(event)}\n`);
                if (event.QMP) void execute("qmp_capabilities").catch(reject);
                else if (event.id) {
                  const command = pending.get(event.id);
                  pending.delete(event.id);
                  if (event.error) command?.rejectCommand(new Error(JSON.stringify(event.error)));
                  else command?.resolveCommand(event.return);
                } else if (event.event === "SHUTDOWN")
                  reject(new Error("return shut down instead of resetting"));
                else if (event.event === "RESET" && rigLine(serial, "B3_RETURN:")) {
                  if (resetSeen) {
                    reject(new Error("second return reset"));
                    continue;
                  }
                  resetSeen = true;
                  resetOffset = serial.length;
                  void (async () => {
                    if (event.data?.reason !== "guest-reset")
                      throw new Error("return reset was not guest-requested");
                    await execute("stop");
                    const status = await execute("query-status");
                    if (status.status !== "paused") throw new Error("return did not pause");
                    const after = await diskHash(target);
                    if (returnHash !== after)
                      throw new Error("USB return changed target before installed boot");
                    returnEvidence = {
                      before: returnHash,
                      after,
                      reset: event,
                      idleMs: Date.now() - typedAt,
                    };
                    if (!typedAt || returnEvidence.idleMs < 120000)
                      throw new Error("return did not wait for keyboard idle");
                    await execute("cont");
                  })().catch(reject);
                }
              }
            });
          };
          void connect().catch(reject);
        }
        for (const stream of [child.stdout, child.stderr])
          stream.on("data", (bytes) => {
            serial += bytes.toString();
            appendFileSync(join(runDir, `${name}-serial.log`), bytes);
            if (bootHasOrderingCycle(serial)) reject(new Error(`${name} has an ordering cycle`));
            if (name === "bootstrap" && dockerStarted(serial))
              reject(new Error("bootstrap started Docker before the key was ready"));
            if (
              returning &&
              !typedAt &&
              rigLine(serial, "Starting the installed box in 15 seconds.")
            ) {
              typedAt = Date.now();
              child.stdin.write("pause");
            }
            if (returning && serial.split("This box already has Waitron (").length > 2)
              reject(new Error("returned to the USB installer again"));
            if (rigLine(serial, marker) !== undefined) done();
          });
        child.once("error", reject);
        child.once("exit", (code, signal) => {
          if (upgrade?.exits && code === 0 && !failure) done();
          reject(failure ?? new Error(`${name} exited ${code}/${signal} before ${marker}`));
        });
      });
      return {
        monitor,
        get serial() {
          return serial;
        },
        get returnedSerial() {
          return serial.slice(resetOffset);
        },
        get returnEvidence() {
          return returnEvidence;
        },
        cut: async () => {
          clearTimeout(timer);
          child.kill("SIGKILL");
          await stopped;
        },
        finish: async () => {
          const result = await stopped;
          clearTimeout(timer);
          clearTimeout(deadlineKill);
          await writeFile(
            join(runDir, `${name}-timing.json`),
            JSON.stringify({ started: phaseStarted, elapsedMs: Date.now() - phaseStarted }),
          );
          if (failure) throw failure;
          if (result.code !== 0) throw new Error(`${name} exit ${result.code}/${result.signal}`);
        },
        stop: async () => {
          clearTimeout(timer);
          await stop();
        },
      };
    } catch (error) {
      clearTimeout(timer);
      await stop();
      throw error;
    }
  }
  const rehearseSystem = () =>
    rehearseSystemUpdate({
      caseName,
      settings: system,
      runDir,
      paths: { target, vars, tpmRoot, proof },
      boot,
      header: headerProof,
    });
  if (systemCase && !system.making) await rehearseSystem();
  else if (caseName === "installed-refusals") {
    async function unchanged(name, marker, expected) {
      const before = await diskHash(target);
      let failure;
      try {
        // Both blank refusals scan the entire target, as the install does.
        const scansDisk = name === "no-tpm" || name === "secure-boot-off";
        const guest = await boot(name, true, marker, scansDisk ? 4500000 : 1500000);
        await guest.stop();
        if (rigLine(guest.serial, marker)?.trim() !== expected)
          throw new Error(`${name}: expected ${marker}${expected}`);
      } catch (error) {
        failure = error;
      }
      const after = await diskHash(target);
      await writeFile(
        join(runDir, name === "refused" ? "refusal.json" : name + ".json"),
        JSON.stringify({ before, after }),
      );
      if (before !== after) throw new Error(`${name}: target changed`);
      if (failure) throw failure;
    }
    await unchanged("healthy", "ready", "");
    await unchanged("no-tpm", "install.refused:", "no-tpm");
    await unchanged("secure-boot-off", "install.refused:", "secure-boot-off");
    const handle = await open(target, "r+");
    try {
      await handle.write("occupied");
    } finally {
      await handle.close();
    }
    await unchanged("refused", "install.refused:", "occupied");
  } else {
    const install = await boot("install", true, "B3_INSTALL_OK:", 4500000);
    const installedUuid = rigLine(install.serial, "B3_INSTALL_OK:").trim();
    await install.finish();
    if (!installSucceeded(install.serial))
      throw new Error("install service did not report success");
    let bootstrap;
    if (!notLockedCase) {
      bootstrap = await boot("bootstrap", false, "B3_DISK_START:", 1500000);
      await bootstrap.finish();
      if (!bootstrapSucceeded(bootstrap.serial))
        throw new Error("bootstrap did not restart without Docker");
    }
    if (caseName === "preboot-local") {
      const enrol = await boot("enrol", false, "B3_ENROLLED:", 1500000);
      await enrol.stop();
      const keyboard = await boot("keyboard", false, 'B3_DISK_START:{"action":"ready"', 1500000);
      try {
        const disk = readyDisk(keyboard.serial);
        if (disk?.openedBy !== "master" || disk.emptyPassword !== false)
          throw new Error("The keyboard did not open the installed disk");
        if (/222a5at7|kqgtvbzm/i.test(keyboard.serial.replaceAll(" ", "")))
          throw new Error("Test key on serial");
        await writeFile(join(runDir, "keyboard.json"), JSON.stringify(disk));
      } finally {
        await keyboard.stop();
      }
      return;
    }
    if (caseName === "installed-usb-drive") {
      const { makeUsbDrive, hotplug } = await import("./usb-drive.mjs");
      usbDrive = await makeUsbDrive(runDir, usbFileBytes(process.env.B3_USB_FILE_BYTES));
      const guest = await boot("drive", false, "B3_USB_WAITING", 12000000);
      try {
        await writeFile(
          join(runDir, "drive-monitor.log"),
          await hotplug(guest.monitor, usbDrive.image),
        );
        const until = Date.now() + 1_800_000;
        while (!rigLine(guest.serial, "B3_USB_RESULT:")) {
          const failed = rigLine(guest.serial, "B3_USB_FAILED:");
          if (failed !== undefined) throw new Error(`usb drive probe failed: ${failed}`);
          if (Date.now() >= until) throw new Error("usb drive probe did not finish");
          await new Promise((done) => setTimeout(done, 1000));
        }
        const result = JSON.parse(rigLine(guest.serial, "B3_USB_RESULT:"));
        const failures = usbDriveFailures(result, usbDrive.sha256);
        const { fileName, bytes, sha256 } = usbDrive;
        await writeFile(
          join(runDir, "usb-drive.json"),
          JSON.stringify({ fileName, bytes, sha256, guest: result, failures }, null, 2),
        );
        if (failures.length) throw new Error(failures.join(", "));
      } finally {
        await guest.stop();
      }
      await writeFile(
        join(runDir, "timing.json"),
        JSON.stringify({ started, elapsedMs: Date.now() - started }),
      );
      return;
    }
    if (upgradeCase) {
      const { upgradeStage, upgradePayload } = await import("./upgrade.mjs");
      const stage = await boot("upgrade-stage", false, "A950_STAGED", 6300000, undefined, {
        stage: true,
        payload: upgradeStage({
          offered: caseName === "upgrade-goes-back" || system?.making,
          bucket,
        }),
      });
      await stage.finish();
      if (systemCase) return rehearseSystem();
      const modes = {
        "upgrade-manual": [
          ["manual", "A950_MANUAL_OK"],
          ["reopened", "A950_REOPENED_OK"],
        ],
        "upgrade-power-cut": [
          ["copy", "A950_CUT"],
          ["held", "A950_HELD_OK"],
          ["restore", "A950_CUT"],
          ["restored", "A950_RESTORED_OK"],
        ],
        "upgrade-goes-back": [
          ["goes-back", "A950_WENT_BACK_OK"],
          // With a bucket the offered version never answers healthy, so it cannot open again.
          ...(bucket
            ? []
            : [
                ["cut-opening", "A950_CUT"],
                ["opened-again", "A950_OPENED_AGAIN_OK"],
              ]),
        ],
      }[caseName];
      for (const [mode, marker] of modes) {
        const guest = await boot(`upgrade-${mode}`, false, marker, 6300000, undefined, {
          payload: upgradePayload(mode, { bucket }),
        });
        if (marker === "A950_CUT") await guest.cut();
        else await guest.stop();
      }
      await writeFile(
        join(runDir, "upgrade-result.json"),
        JSON.stringify({ caseName, modes: modes.map(([mode]) => mode), ok: true }),
      );
      return;
    }
    const require = createRequire(new URL("../../apps/setup/package.json", import.meta.url));
    const { chromium, request } = require("playwright");
    async function inspect(name) {
      const guest = await boot(
        name,
        false,
        "B3_INSTALLED:",
        caseName === "existing-stick" && name === "again" ? 6000000 : 3000000,
      );
      try {
        const observed = JSON.parse(rigLine(guest.serial, "B3_INSTALLED:"));
        const networkUntil = Date.now() + 1_500_000;
        while (
          !rigLine(guest.serial, "B3_NETWORK:") ||
          !rigLine(guest.serial, "B3_NETWORK_OPS:") ||
          !rigLine(guest.serial, "B3_NETWORK_RECONCILE:") ||
          !rigLine(guest.serial, "B3_NETWORK_MONITOR:")
        ) {
          const missing = rigLine(guest.serial, "B3_LIMIT_MISSING:");
          if (missing !== undefined) throw new Error(`limit not found to lift: ${missing}`);
          if (Date.now() >= networkUntil) throw new Error("network probe did not finish");
          await new Promise((done) => setTimeout(done, 100));
        }
        const network = JSON.parse(rigLine(guest.serial, "B3_NETWORK:"));
        observed.network = network.reply;
        observed.networkInterfaces = network.interfaces;
        observed.networkOperations = JSON.parse(rigLine(guest.serial, "B3_NETWORK_OPS:"));
        observed.networkReconcile = JSON.parse(rigLine(guest.serial, "B3_NETWORK_RECONCILE:"));
        observed.networkMonitor = JSON.parse(rigLine(guest.serial, "B3_NETWORK_MONITOR:"));
        if (caseName === "existing-stick") {
          const until = Date.now() + 120_000;
          while (
            !rigLine(guest.serial, "B3_CLOCK:") ||
            !guest.serial.includes("B3_SOCKET_DENIED:EACCES")
          ) {
            if (Date.now() >= until) throw new Error("clock/socket probe did not finish");
            await new Promise((done) => setTimeout(done, 100));
          }
        }
        const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
        try {
          const context = await browser.newContext({ ignoreHTTPSErrors: true });
          const ca = await context.request.get("https://127.0.0.1/ca.crt");
          if (ca.status() !== 200) throw new Error(`CA HTTP ${ca.status()}`);
          observed.ca = new X509Certificate(await ca.text()).fingerprint256;
          const page = await context.newPage();
          page.on("pageerror", (error) => console.error(error));
          await page.goto("https://127.0.0.1/setup", { waitUntil: "domcontentloaded" });
          await page.locator("setup-connection-screen [data-test=continue] button").click();
          await page.locator("setup-mode-screen").waitFor();
          const choices = await page
            .locator("setup-mode-screen wt-choice-row")
            .evaluateAll((rows) => rows.map((row) => row.getAttribute("data-test")));
          if (JSON.stringify(choices) !== '["choose-prepare","choose-live","choose-existing"]')
            throw new Error(`Unexpected setup choices: ${JSON.stringify(choices)}`);
          await page.screenshot({ path: join(runDir, `${name}-setup.png`) });
          await page.getByText("Prepare your restaurant", { exact: true }).click();
          await page.locator("setup-admin-screen").waitFor();
          await page.screenshot({ path: join(runDir, `${name}-prepare.png`) });
          if (caseName === "existing-stick" && name === "again") {
            const prepared = await context.request.post("https://127.0.0.1/setup-api/provision", {
              timeout: 600_000,
              data: {
                mode: "prepare",
                venue: {
                  country: "ES",
                  taxId: "50000000R",
                  legalName: "Harbour Restaurant Ltd",
                  name: "Harbour dining room",
                  taxpayerDomicile: "Mayor 1, 28013 Madrid, Madrid",
                  fiscalTerritory: "ES-common",
                  invoiceLocales: ["es-ES"],
                  addressLine1: "Mayor 1",
                  addressLine2: null,
                  postalCode: "28013",
                  city: "Madrid",
                  province: "Madrid",
                  timeZone: "Europe/Madrid",
                  dayCutover: "05:00",
                  seriesCode: "A",
                  fullSeriesCode: "FF",
                  correctiveSeriesCode: "R",
                  admin: {
                    firstNames: "Alex",
                    lastNames: "Example",
                    displayName: "Alex",
                    email: "alex@example.test",
                    password: "SYNTHETIC-owner-password",
                    pin: "4826",
                  },
                },
                email: {
                  server: "127.0.0.1",
                  port: 1025,
                  encryption: "starttls",
                  from: "venue@example.test",
                },
              },
            });
            if (prepared.status() !== 200)
              throw new Error(`Prepare HTTP ${prepared.status()}: ${await prepared.text()}`);
            const until = Date.now() + 600000;
            while (true) {
              const health = await context.request
                .get("https://127.0.0.1/health")
                .catch(() => null);
              const body = health === null ? null : await health.json().catch(() => null);
              const tag = body?.jobs?.["box.name_tag"];
              if (tag?.state === "waiting" && tag.lastOkAt && tag.consecutiveFailures === 0) {
                observed.tagJob = tag;
                break;
              }
              if (Date.now() >= until)
                throw new Error(`tag writer deadline: ${JSON.stringify(body)}`);
              await new Promise((done) => setTimeout(done, 200));
            }
            const clearedBy = Date.now() + 900000;
            while (!rigLine(guest.serial, "B3_STAYED_UP:")) {
              if (Date.now() >= clearedBy)
                throw new Error("guest did not report its cleared startup counter");
              await new Promise((done) => setTimeout(done, 100));
            }
            observed.stayedUp = JSON.parse(rigLine(guest.serial, "B3_STAYED_UP:"));
          }
          await writeFile(join(runDir, `${name}-observed.json`), JSON.stringify(observed, null, 2));
        } finally {
          await browser.close();
        }
        observed.pcrs = Buffer.from(rigLine(guest.serial, "B3_PCRS:"), "base64").toString();
        observed.measured = rigLine(guest.serial, "B3_MEASURED:");
        return observed;
      } finally {
        await guest.stop();
      }
    }
    const notLockedHeader = async (label) => {
      const { tag, keyslots, otherTokens } = await headerProof(label);
      if (
        tag !== null ||
        Object.keys(keyslots).length !== 1 ||
        JSON.stringify(Object.values(otherTokens)) !== JSON.stringify([DISK_NOT_LOCKED])
      )
        throw new Error(`${label}: the header is not one key slot and the "not locked" mark`);
      return JSON.stringify({ keyslots, otherTokens });
    };
    const installedHeader = notLockedCase ? await notLockedHeader("after-install") : null;
    const first = await inspect("first");
    const beforeTag = caseName === "existing-stick" ? await headerProof("before-prepare") : null;
    const again = await inspect("again");
    if (caseName === "existing-stick") {
      const afterTag = await headerProof("after-prepare");
      if (
        JSON.stringify(afterTag.tag) !==
        JSON.stringify({ name: "Harbour Restaurant Ltd", live: false })
      )
        throw new Error("real writer tag mismatch");
      const preserves = (before, after) =>
        Object.entries(before).every(
          ([key, value]) => JSON.stringify(after[key]) === JSON.stringify(value),
        );
      const addedSlots = Object.keys(afterTag.keyslots).filter(
        (slot) => !Object.hasOwn(beforeTag.keyslots, slot),
      );
      const addedTokens = Object.keys(afterTag.otherTokens).filter(
        (token) => !Object.hasOwn(beforeTag.otherTokens, token),
      );
      const master = afterTag.otherTokens[addedTokens[0]];
      if (
        !preserves(beforeTag.keyslots, afterTag.keyslots) ||
        !preserves(beforeTag.otherTokens, afterTag.otherTokens) ||
        addedSlots.length !== 1 ||
        addedTokens.length !== 1 ||
        master?.type !== "waitron-master-key" ||
        JSON.stringify(master.keyslots) !== JSON.stringify(addedSlots)
      )
        throw new Error(
          "Prepare did not add just one bound master slot and preserve the original slots",
        );
      for (const name of ["first", "again"]) {
        const serial = await readFile(join(runDir, `${name}-serial.log`), "utf8");
        if (!rigLine(serial, "B3_CLOCK:") || !serial.includes("B3_SOCKET_DENIED:EACCES"))
          throw new Error("clock/socket binding not qualified");
      }
      const before = await diskHash(target);
      const guest = await boot("existing-stick", true, "B3_RETURN_READY", 3000000, before);
      try {
        const selected = JSON.parse(rigLine(guest.serial, "B3_RETURN:"));
        const serial = guest.returnedSerial;
        const firmware = Buffer.from(rigLine(serial, "B3_RETURN_FIRMWARE:"), "base64").toString();
        const current = /^BootCurrent:\s*([0-9a-f]{4})\s*$/im.exec(firmware)?.[1];
        const order = /^BootOrder:\s*([0-9a-f,]+)\s*$/im.exec(firmware)?.[1];
        const exact = new RegExp(
          `^Boot${selected.entry}\\*[^\\r\\n]*HD\\(1,GPT,${selected.esp},[^)]*\\)/File\\(\\\\EFI\\\\BOOT\\\\BOOTX64\\.EFI\\)\\s*$`,
          "im",
        );
        if (
          current !== selected.entry ||
          order !== selected.bootOrder ||
          /^BootNext:/m.test(firmware) ||
          !exact.test(firmware)
        )
          throw new Error("returned firmware entry, ESP, loader or BootOrder mismatch");
        const disk = readyDisk(serial);
        if (
          disk?.action !== "ready" ||
          disk.openedBy !== "chip" ||
          disk.emptyPassword !== false ||
          !chipKeysSealed(disk)
        )
          throw new Error("unchanged chip seal did not open returned disk");
        if (
          rigLine(serial, "B3_RETURN_ROOT:") !== installedUuid ||
          rigLine(serial, "B3_MEASURED:") !== again.measured
        )
          throw new Error("returned root identity or boot bytes mismatch");
        const pcrs = Buffer.from(rigLine(serial, "B3_PCRS:"), "base64").toString();
        if (
          !/15\s*:\s*0x8878B15A7D6A3A4F464E8F9F42591DBC0CF4BEDEA0EC309003D2B2EE53655EF8/i.test(pcrs)
        )
          throw new Error("returned PCR15 was not extended exactly once");
        if (!guest.returnEvidence) throw new Error("missing reset/hash evidence");
        // Kernel diagnostics can interleave with serial output; HTTPS keeps the response framed.
        const healthContext = await request.newContext({ ignoreHTTPSErrors: true });
        let health;
        try {
          const response = await healthContext.get("https://127.0.0.1/health", { timeout: 10000 });
          if (response.status() !== 200)
            throw new Error(`returned health HTTP ${response.status()}`);
          health = await response.json();
          if (health.ok !== true) throw new Error("returned health is not ready");
        } finally {
          await healthContext.dispose();
        }
        await writeFile(
          join(runDir, "existing-stick.json"),
          JSON.stringify(
            {
              tag: afterTag.tag,
              writer: again.tagJob,
              ...guest.returnEvidence,
              selected,
              firmware,
              disk,
              pcrs,
              health,
            },
            null,
            2,
          ),
        );
      } finally {
        await guest.stop();
      }
      const returnedHeader = await headerProof("after-return");
      if (
        JSON.stringify(returnedHeader.keyslots) !== JSON.stringify(afterTag.keyslots) ||
        JSON.stringify(returnedHeader.otherTokens) !== JSON.stringify(afterTag.otherTokens)
      )
        throw new Error("return changed unlock material");
    }
    if (notLockedCase) {
      if ((await notLockedHeader("after-starts")) !== installedHeader)
        throw new Error("starting changed the header");
      for (const name of ["first", "again"]) {
        const serial = await readFile(join(runDir, `${name}-serial.log`), "utf8");
        if (serial.includes('"action":"restart"')) throw new Error(`${name} asked for a restart`);
        if (rigLine(serial, "B3_NO_RECOVERY_KEY:") !== "yes")
          throw new Error(`${name} did not show that the disk keeps no recovery key`);
      }
      if (!/^[a-f0-9]{64}$/.test(first.measured) || first.measured !== again.measured)
        throw new Error("measured boot bytes changed between starts");
    } else await checkChipStarts(install, bootstrap, first, again);
    const failures = installedFailures(
      JSON.parse(await readFile(join(output, "inventory.json"), "utf8")),
      installedUuid,
      first,
      again,
      { notLocked: notLockedCase },
    );
    if (failures.length) throw new Error(failures.join(", "));
  }
  async function checkChipStarts(install, bootstrap, first, again) {
    const sourcePcr = Buffer.from(rigLine(install.serial, "B3_PCRS:"), "base64").toString();
    const bootstrapPcr = Buffer.from(rigLine(bootstrap.serial, "B3_PCRS:"), "base64").toString();
    const pcr = (text, index) =>
      new RegExp(`\\b${index}\\s*:\\s*0x([0-9a-fA-F]{64})`).exec(text)?.[1].toLowerCase();
    for (const index of [8, 9]) {
      const before = pcr(sourcePcr, index);
      const after = pcr(bootstrapPcr, index);
      if (!before || !after || /^0+$/.test(before) || /^0+$/.test(after) || before === after)
        throw new Error(`PCR${index} did not distinguish stick from installed disk`);
    }
    for (const text of [bootstrapPcr, first.pcrs, again.pcrs])
      if (pcr(text, 15) !== "8878b15a7d6a3a4f464e8f9f42591dbc0cf4bedea0ec309003d2b2ee53655ef8")
        throw new Error("PCR15 was not extended exactly once");
    const measured = rigLine(bootstrap.serial, "B3_MEASURED:");
    if (
      !/^[a-f0-9]{64}$/.test(measured) ||
      measured !== first.measured ||
      measured !== again.measured
    )
      throw new Error("measured boot bytes changed after enrollment");
    await retainedKeyProof(target, proof, tpmRoot, first.luksUuid);
  }
  await writeFile(
    join(runDir, "timing.json"),
    JSON.stringify({ started, elapsedMs: Date.now() - started }),
  );
}
