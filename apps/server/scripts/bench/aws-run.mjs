#!/usr/bin/env node
// Rents one Amazon machine, builds and measures a bench venue there inside node:26-slim, copies
// the result files back and deletes the machine. Guide: docs/developers/testing-guide.md,
// "Running it on Amazon".
import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

const run = promisify(execFile);
const REGION = "eu-north-1";
const INSTANCE_TYPE = "c7i.xlarge";
const VOLUME_GIB = 100;
// debian-13-amd64-20261130-2678, eu-north-1, from https://wiki.debian.org/Cloud/AmazonEC2Image/Trixie (read 2026-12-04).
const IMAGE_ID = "ami-061a86a8f26dcab46";
const IMAGE_OWNER = "136693071363";
const TAG = "waitron.bench";
const GROUP_NAME = "waitron-bench";
const REPOSITORY = "https://github.com/clintongormley/waitron.git";
const POLL_MS = 3 * 60 * 1000;

const USAGE = `Usage: node apps/server/scripts/bench/aws-run.mjs --profile <aws profile> --commit <40-character sha>
    --days <n> --bills-per-day <n> --seed <n> --max-hours <hours> --results <dir> [--measures <n>]
  Rents one ${INSTANCE_TYPE} in ${REGION}, runs \`pnpm bench build\` then \`pnpm bench measure\` (--measures
  times, default 1; with 2 or more it also compares the first two), copies the results into
  a new folder <dir>/<UTC start>-<first 10 characters of the commit>-<days>d/ and deletes the
  machine. The machine switches itself off, and so deletes itself, after --max-hours (0.25 to 24)
  whatever happens to this command.`;

function parse(argv) {
  if (argv.includes("--help")) {
    console.log(USAGE);
    process.exit(0);
  }
  const names = "--profile --commit --days --bills-per-day --seed --max-hours --results --measures";
  const found = new Map();
  for (let i = 0; i < argv.length; i += 2) {
    if (!names.split(" ").includes(argv[i]) || !argv[i + 1] || found.has(argv[i]))
      refuse(`unexpected, repeated or empty argument: ${argv[i]}`);
    found.set(argv[i], argv[i + 1]);
  }
  for (const name of names.split(" ").slice(0, -1))
    if (!found.has(name)) refuse(`${name} is required`);
  const whole = (name) => {
    const value = found.get(name);
    if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value)))
      refuse(`${name} must be a whole number above 0: ${value}`);
    return Number(value);
  };
  const commit = found.get("--commit");
  if (!/^[0-9a-f]{40}$/.test(commit)) refuse(`--commit must be a full 40-character sha: ${commit}`);
  const maxHours = Number(found.get("--max-hours"));
  if (!(maxHours >= 0.25 && maxHours <= 24))
    refuse(`--max-hours must be at least 0.25 and at most 24: ${found.get("--max-hours")}`);
  return {
    profile: found.get("--profile"),
    commit,
    days: whole("--days"),
    billsPerDay: whole("--bills-per-day"),
    seed: whole("--seed"),
    maxHours,
    results: resolve(found.get("--results")),
    measures: found.has("--measures") ? whole("--measures") : 1,
  };
}

function refuse(message) {
  console.error(`${message}\n\n${USAGE}`);
  process.exit(2);
}

const options = parse(process.argv.slice(2));
const runId = `${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}-${options.commit.slice(0, 10)}`;
const scratch = mkdtempSync("/tmp/wb.");
const key = join(scratch, "key");
const resultDir = join(options.results, `${runId}-${options.days}d`);
const record = { runId, commit: options.commit, region: REGION, instanceType: INSTANCE_TYPE };
Object.assign(record, { imageId: IMAGE_ID, start: new Date().toISOString() });
const state = {};

/** `words` is split on spaces; `values` are passed whole. */
async function aws(words, ...values) {
  const args = [...words.split(" "), ...values];
  const common = ["--profile", options.profile, "--region", REGION, "--output", "json"];
  try {
    const { stdout } = await run("aws", [...args, ...common], { maxBuffer: 64 * 1024 * 1024 });
    return stdout.trim() === "" ? {} : JSON.parse(stdout);
  } catch (error) {
    const why = (error.stderr || error.message).trim();
    throw new Error(`aws ${args.slice(0, 2).join(" ")} failed: ${why}`, { cause: error });
  }
}

const sshOptions = () => [
  ...["-i", key],
  ...["IdentitiesOnly=yes", "BatchMode=yes", "ConnectTimeout=20", "ServerAliveInterval=30"]
    .concat(["StrictHostKeyChecking=accept-new", `UserKnownHostsFile=${scratch}/known_hosts`])
    .concat(["ControlMaster=auto", `ControlPath=${scratch}/c`, "ControlPersist=yes"])
    .flatMap((option) => ["-o", option]),
];

async function ssh(command, input) {
  const attempt = () =>
    new Promise((done, fail) => {
      const child = execFile(
        "ssh",
        [...sshOptions(), `admin@${state.address}`, command],
        { maxBuffer: 16 * 1024 * 1024 },
        (error, stdout, stderr) => (error ? fail(Object.assign(error, { stderr })) : done(stdout)),
      );
      child.stdin.end(input ?? "");
    });
  try {
    return await attempt();
  } catch (error) {
    if (error.code !== 255)
      throw new Error(`remote command failed: ${error.stderr.trim()}`, { cause: error });
    // 255 is ssh's own failure: the caller's line may have a new address, so open the group to it once.
    await openPort();
    return attempt();
  }
}

async function callerAddress() {
  const signal = globalThis.AbortSignal.timeout(10000);
  const answer = await globalThis.fetch("https://checkip.amazonaws.com", { signal });
  const text = (await answer.text()).trim();
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(text))
    throw new Error(`checkip.amazonaws.com answered: ${text}`);
  return `${text}/32`;
}

const port22 = (cidr) =>
  JSON.stringify([{ IpProtocol: "tcp", FromPort: 22, ToPort: 22, IpRanges: [{ CidrIp: cidr }] }]);

const ingress = (verb, rules) =>
  aws(`ec2 ${verb}-security-group-ingress --group-id`, state.groupId, "--ip-permissions", rules);

async function openPort() {
  if (cleaning) throw new Error("stopping: SSH stays closed");
  const cidr = await callerAddress();
  if (cidr === state.cidr) return;
  await revokePort();
  await ingress("authorize", port22(cidr));
  state.cidr = cidr;
}

async function revokePort() {
  if (state.cidr === undefined) return;
  await ingress("revoke", port22(state.cidr));
  state.cidr = undefined;
}

const tags = (type) =>
  `ResourceType=${type},Tags=[{Key=${TAG},Value=${runId}},{Key=Name,Value=${GROUP_NAME}}]`;

/** Any bench machine but this run's own, in any state but terminated, stops this run. */
async function refuseOtherMachines(why) {
  const live = await aws(
    `ec2 describe-instances --filters Name=tag-key,Values=${TAG}`,
    "Name=instance-state-name,Values=pending,running,shutting-down,stopping,stopped",
  );
  const others = live.Reservations.flatMap((reservation) => reservation.Instances).filter(
    (instance) => instance.InstanceId !== state.instanceId,
  );
  for (const other of others)
    console.error(`bench machine already exists: ${other.InstanceId} ${other.State.Name}`);
  if (others.length > 0) throw new Error(why);
}

async function refuseSecondRunAndTidy() {
  await refuseOtherMachines("another bench run is under way; refusing a second");
  const keys = await aws(`ec2 describe-key-pairs --filters Name=tag-key,Values=${TAG}`);
  for (const pair of keys.KeyPairs) await aws("ec2 delete-key-pair --key-pair-id", pair.KeyPairId);
  const vpcs = await aws("ec2 describe-vpcs --filters Name=is-default,Values=true");
  if (vpcs.Vpcs.length === 0)
    throw new Error(
      `${REGION} has no default VPC: an administrator of the account creates one in the console (VPC → Your VPCs → Actions → Create default VPC)`,
    );
  const vpcId = vpcs.Vpcs[0].VpcId;
  const groups = await aws(
    `ec2 describe-security-groups --filters Name=group-name,Values=${GROUP_NAME}`,
    `Name=vpc-id,Values=${vpcId}`,
  );
  if (groups.SecurityGroups.length > 0) {
    const group = groups.SecurityGroups[0];
    state.groupId = group.GroupId;
    if (group.IpPermissions.length > 0)
      await ingress("revoke", JSON.stringify(group.IpPermissions));
  } else {
    const made = await aws(
      `ec2 create-security-group --group-name ${GROUP_NAME} --vpc-id`,
      vpcId,
      "--description",
      "Waitron bench runs: SSH from the caller only",
      "--tag-specifications",
      tags("security-group"),
    );
    state.groupId = made.GroupId;
  }
}

// Amazon refusals that mean no machine started. Any other failure, throttling and cut-off calls
// included, may follow a CLI retry of an attempt that did launch one, so cleanup looks for it.
const NOTHING_LAUNCHED =
  /An error occurred \((UnauthorizedOperation|MissingParameter|InsufficientInstanceCapacity|VcpuLimitExceeded|InstanceLimitExceeded|(InvalidParameter|InvalidAMIID|InvalidKeyPair|InvalidGroup|Unsupported)[\w.]*)\) when calling the RunInstances operation/;

async function rent() {
  state.keyName = `waitron-bench-${runId}`;
  await run("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-C", state.keyName, "-f", key]);
  await aws(
    `ec2 import-key-pair --key-name ${state.keyName} --public-key-material fileb://${key}.pub`,
    "--tag-specifications",
    tags("key-pair"),
  );
  await openPort();
  const image = (await aws(`ec2 describe-images --image-ids ${IMAGE_ID} --owners ${IMAGE_OWNER}`))
    .Images[0];
  if (image === undefined)
    throw new Error(`image ${IMAGE_ID} from owner ${IMAGE_OWNER} is not readable in ${REGION}`);
  const minutes = Math.round(options.maxHours * 60);
  writeFileSync(join(scratch, "user-data"), `#!/bin/sh\nshutdown -h +${minutes}\n`);
  if (cleaning) throw new Error("stopping: no machine launched");
  state.launching = state.inFlight = true;
  const launched = await aws(
    `ec2 run-instances --image-id ${IMAGE_ID} --instance-type ${INSTANCE_TYPE} --count 1`,
    ...["--key-name", state.keyName, "--security-group-ids", state.groupId],
    ...["--instance-initiated-shutdown-behavior", "terminate", "--block-device-mappings"],
    JSON.stringify([
      {
        DeviceName: image.RootDeviceName,
        Ebs: { VolumeSize: VOLUME_GIB, VolumeType: "gp3", DeleteOnTermination: true },
      },
    ]),
    "--tag-specifications",
    tags("instance"),
    tags("volume"),
    "--user-data",
    `file://${join(scratch, "user-data")}`,
  )
    .catch((error) => {
      if (NOTHING_LAUNCHED.test(error.message)) state.launching = false;
      throw error;
    })
    .finally(() => (state.inFlight = false));
  state.instanceId = launched.Instances[0].InstanceId;
  record.instanceId = state.instanceId;
  console.log(`rented ${state.instanceId}; waiting for its status checks`);
  await aws("ec2 wait instance-status-ok --instance-ids", state.instanceId);
  // After the wait, so that a machine another run launched at the same moment is listed by now.
  await refuseOtherMachines("another bench run started at the same moment; this one gives way");
  const described = await aws("ec2 describe-instances --instance-ids", state.instanceId);
  state.address = described.Reservations[0].Instances[0].PublicIpAddress;
  if (!state.address) throw new Error(`${state.instanceId} has no public address`);
  const scheduled = await ssh("cat /run/systemd/shutdown/scheduled 2>/dev/null || echo MISSING");
  // systemd's shutdown -h writes MODE=poweroff and USEC=<microseconds since 1970> here.
  const usec = /^USEC=(\d+)$/m.exec(scheduled)?.[1];
  if (usec === undefined || !/^MODE=poweroff$/m.test(scheduled))
    throw new Error(
      `${state.instanceId} has no power-off scheduled, so it would not delete itself: ${scheduled.trim()}`,
    );
  record.deadline = new Date(Number(usec) / 1000).toISOString();
  console.log(`connected to ${state.address}; it switches itself off at ${record.deadline}`);
}

const RETRY = 'retry() { for try in 1 2 3; do "$@" && return; sleep 20; done; return 1; }';

function hostScript() {
  const venue = `/bench/${options.commit}`;
  const inner = [
    "set -euo pipefail",
    "export DEBIAN_FRONTEND=noninteractive",
    RETRY,
    "retry timeout 600 apt-get update -qq",
    "retry timeout 900 apt-get install -y -qq git >/dev/null",
    "git config --global --add safe.directory /src",
    'npm install -g --silent pnpm@$(node -p \'require("/src/package.json").packageManager.split("@")[1]\')',
    "cd /src",
    "if ! pnpm install --frozen-lockfile; then",
    "  echo 'bench: pnpm install failed without a compiler; installing python3, make and g++ and trying again'",
    "  retry timeout 900 apt-get install -y -qq python3 make g++ >/dev/null",
    "  pnpm install --frozen-lockfile",
    "fi",
    "cd apps/server",
    `pnpm bench build --out ${venue} --days ${options.days} --bills-per-day ${options.billsPerDay} --seed ${options.seed} 2>&1 | tee /bench/out/build.log`,
    `cp ${venue}/volume.json ${venue}/request-timings.jsonl /bench/out/`,
    `for i in $(seq 1 ${options.measures}); do pnpm bench measure --venue ${venue} --out /bench/out/measure-$i.json > /bench/out/measure-$i.log 2>&1; done`,
    options.measures >= 2
      ? "pnpm bench compare --before /bench/out/measure-1.json --after /bench/out/measure-2.json > /bench/out/compare.txt 2>&1"
      : "true",
  ].join("\n");
  return [
    "set -euo pipefail",
    "export DEBIAN_FRONTEND=noninteractive",
    "mkdir -p /bench/out",
    "trap 'echo $? > /bench/out/exit-code' EXIT",
    "exec > /bench/out/setup.log 2>&1",
    RETRY,
    "retry timeout 600 apt-get update -qq",
    "retry timeout 900 apt-get install -y -qq docker.io git",
    `git init -q /src && git -C /src fetch -q --depth 1 ${REPOSITORY} ${options.commit} && git -C /src checkout -q FETCH_HEAD`,
    "docker pull -q node:26-slim",
    "docker image inspect --format '{{index .RepoDigests 0}}' node:26-slim > /bench/out/image-digest",
    `cat > /bench/inner.sh <<'INNER'\n${inner}\nINNER`,
    "docker run --rm --hostname waitron-bench -v /src:/src -v /bench:/bench node:26-slim bash /bench/inner.sh > /bench/out/container.log 2>&1",
  ].join("\n");
}

async function buildAndMeasure() {
  await ssh("sudo mkdir -p /bench && sudo tee /bench/run.sh >/dev/null", hostScript());
  await ssh("sudo systemd-run --quiet --unit waitron-bench bash /bench/run.sh");
  const marginMs = Math.min(15 * 60 * 1000, (options.maxHours * 3600 * 1000) / 2);
  const giveUpAt = Date.parse(record.deadline) - marginMs;
  for (;;) {
    await sleep(Math.max(0, Math.min(POLL_MS, giveUpAt - Date.now())));
    const report = await ssh(
      "cat /bench/out/exit-code 2>/dev/null || echo running; grep '^day ' /bench/out/build.log 2>/dev/null | tail -n 1 || true",
    );
    const [first, ...rest] = report.trim().split("\n");
    if (rest.length > 0) console.log(rest.join("\n"));
    if (first !== "running") {
      record.exitCode = Number(first);
      console.log(`the run on the machine finished with exit code ${first}`);
      return;
    }
    if (Date.now() >= giveUpAt) {
      console.log("giving up before the machine's time limit; copying back what exists");
      record.gaveUp = true;
      return;
    }
  }
}

async function copyBack() {
  await ssh("sudo chmod -R a+rX /bench/out");
  await run("scp", [...sshOptions(), "-q", "-r", `admin@${state.address}:/bench/out/.`, resultDir]);
  record.nodeImage = (await ssh("cat /bench/out/image-digest 2>/dev/null || true")).trim();
  console.log(`copied the results into ${resultDir}`);
}

/** Deletes every machine this run may have started. A launch that may have started one unseen is
 * looked for by tag until two minutes after the call ended; a failed look still deletes a known id. */
async function deleteMachines() {
  if (!state.launching) return;
  let ids;
  for (let until = Date.now() + 120000; ; await sleep(10000)) {
    if (state.inFlight) until = Date.now() + 120000;
    let tagged = [];
    try {
      const mine = await aws(`ec2 describe-instances --filters Name=tag:${TAG},Values=${runId}`);
      tagged = mine.Reservations.flatMap((each) => each.Instances.map((i) => i.InstanceId));
    } catch (error) {
      if (!state.instanceId && Date.now() >= until) throw error;
      console.error(`cleanup: ${error.message}`);
    }
    ids = [...new Set([state.instanceId, ...tagged])].filter(Boolean);
    if (ids.length > 0 || Date.now() >= until) break;
    console.error("cleanup: no machine found yet; looking again, in case the launch is under way");
  }
  if (ids.length === 0) return;
  state.deleting = ids;
  await aws("ec2 terminate-instances --instance-ids", ...ids);
  await aws("ec2 wait instance-terminated --instance-ids", ...ids);
  record.terminated = await aws("ec2 describe-instances --instance-ids", ...ids);
  console.log(`deleted ${ids.join(", ")}`);
}

let cleaning;
/** Resolves false when this run's machine may still be running. */
function cleanUp() {
  cleaning ??= (async () => {
    const step = async (name, work) => {
      try {
        await work();
        return true;
      } catch (error) {
        console.error(`cleanup: ${name}: ${error.message}`);
        return false;
      }
    };
    const closeSsh = ["ssh", [...sshOptions(), "-O", "exit", `admin@${state.address}`]];
    if (state.address) await run(...closeSsh).catch(() => {});
    const deleted = await step("delete the machine", deleteMachines);
    if (!deleted)
      console.error(
        `NOT DELETED: ${state.deleting ?? state.instanceId ?? `a machine tagged ${TAG}=${runId}`} may still be running and costing money; it should switch itself off at ${record.deadline ?? "its --max-hours limit, if its first-boot shutdown was scheduled"}, or delete it in the console (EC2 → Instances)`,
      );
    if (state.keyName)
      await step("delete key pair", () => aws("ec2 delete-key-pair --key-name", state.keyName));
    await step("close port 22", revokePort);
    record.end = new Date().toISOString();
    const runJson = `${JSON.stringify(record, null, 2)}\n`;
    if (state.resultDir)
      await step("write run.json", async () => writeFileSync(join(resultDir, "run.json"), runJson));
    rmSync(scratch, { recursive: true, force: true });
    return deleted;
  })();
  return cleaning;
}

const signals = { SIGINT: 130, SIGTERM: 143 };
for (const [signal, code] of Object.entries(signals))
  process.on(signal, () => {
    console.error(`${signal}: deleting the machine`);
    cleanUp().finally(() => process.exit(code));
  });

let exitCode = 0;
try {
  await refuseSecondRunAndTidy();
  mkdirSync(options.results, { recursive: true });
  mkdirSync(resultDir);
  state.resultDir = true;
  await rent();
  await buildAndMeasure();
  await copyBack();
  if (record.exitCode !== 0) exitCode = 1;
} catch (error) {
  console.error(error.message);
  exitCode = 1;
}
if (!(await cleanUp())) exitCode = 1;
process.exit(exitCode);
