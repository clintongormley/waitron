import { Buffer } from "node:buffer";
import { fileURLToPath } from "node:url";
import { constants, realpathSync } from "node:fs";
import * as fs from "node:fs/promises";
import { execFileSync, spawnSync } from "node:child_process";
import { lstat, readFile as readText } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { diskRecoveryKeyPassphrase } from "./disk-recovery-key.mjs";
import { HOST_ROOT, createDiskRecoveryStore } from "./disk-key.mjs";

const MASTER_TOKEN = "waitron-master-key";
const DISK_SLOT = /^(?:[0-9]|[12][0-9]|3[01])$/;

export function masterSlotTokens(metadata) {
  const chipSlots = Object.values(metadata.tokens)
    .filter((token) => token.type === "systemd-tpm2")
    .flatMap((token) => token.keyslots);
  return Object.entries(metadata.tokens).flatMap(([tokenId, token]) => {
    if (
      token.type !== MASTER_TOKEN ||
      !DISK_SLOT.test(tokenId) ||
      typeof token.boxId !== "string" ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(token.boxId) ||
      typeof token.masterKeyId !== "string" ||
      !/^[0-9a-f]{16}$/.test(token.masterKeyId) ||
      !Array.isArray(token.keyslots) ||
      token.keyslots.length > 1
    )
      return [];
    const bound = token.keyslots.length === 1;
    const slot = bound ? token.keyslots[0] : token.slot;
    if (typeof slot !== "string" || !DISK_SLOT.test(slot) || chipSlots.includes(slot)) return [];
    return [
      {
        tokenId,
        slot,
        bound,
        boxId: token.boxId,
        masterKeyId: token.masterKeyId,
        published:
          Number.isSafeInteger(token.published) && token.published > 0 ? token.published : 0,
      },
    ];
  });
}

const diskRefused = () =>
  Object.assign(new Error("disk_start.refused"), { code: "disk_start.refused" });

/**
 * @param {{keySlots:number, tpmSlots:number, masterSlots?:number, emptyPassword:boolean, openedBy:string|null}} state
 * @returns {'enroll'|'remove-empty'|'ready'}
 */
export function diskStartupAction(state) {
  if (
    state.keySlots === 1 &&
    state.tpmSlots === 0 &&
    state.emptyPassword === true &&
    state.openedBy === "bootstrap"
  )
    return "enroll";
  const masterSlots = state.masterSlots ?? 0;
  if (
    state.tpmSlots === 1 &&
    state.openedBy === "chip" &&
    state.keySlots === 3 &&
    state.emptyPassword === true &&
    masterSlots === 0
  )
    return "remove-empty";
  if (
    (state.tpmSlots === 1 || state.tpmSlots === 2) &&
    state.emptyPassword === false &&
    masterSlots <= 3 &&
    state.keySlots === 1 + state.tpmSlots + masterSlots &&
    (state.openedBy === "chip" || (state.openedBy === "master" && masterSlots > 0))
  )
    return "ready";
  throw Object.assign(new Error("disk_start.refused"), { code: "disk_start.refused" });
}

/**
 * @param {{hostRoot?:string, run?:(command:string, args:string[])=>Promise<string>, readFile?:(path:string, encoding:string)=>Promise<string>}} [deps]
 * @returns {Promise<import('./disk-key.mjs').HostStateIdentity>}
 */
export async function inspectEncryptedHostState({
  hostRoot = HOST_ROOT,
  run = async (command, args) =>
    execFileSync(command, args, {
      encoding: "utf8",
      timeout: 15000,
      env: { ...process.env, LC_ALL: "C" },
    }),
  readFile = readText,
} = {}) {
  const refuse = () => {
    throw Object.assign(new Error("disk_start.refused"), { code: "disk_start.refused" });
  };
  const mount = async (path) =>
    JSON.parse(
      await run("findmnt", [
        "--json",
        "--output",
        "TARGET,SOURCE,FSTYPE,FSROOT,UUID",
        "--target",
        path,
      ]),
    ).filesystems?.[0];
  const root = await mount("/");
  const host = await mount(hostRoot);
  const expectedRoot = (await readFile("/etc/waitron-dev-root", "utf8")).trim();
  const expectedDisk = (await readFile("/etc/waitron-dev-luks", "utf8")).trim();
  const source = (value) => (typeof value === "string" ? value.split("[")[0] : "");
  if (
    !root ||
    !host ||
    root.target !== "/" ||
    host.target !== hostRoot ||
    root.fstype !== "btrfs" ||
    host.fstype !== "btrfs" ||
    !["/@rootfs-a", "/@rootfs-b"].includes(root.fsroot) ||
    host.fsroot !== "/@host-state" ||
    !expectedRoot ||
    root.uuid !== expectedRoot ||
    host.uuid !== expectedRoot ||
    !source(root.source) ||
    source(root.source) !== source(host.source)
  )
    refuse();
  const status = await run("cryptsetup", ["status", source(root.source)]);
  const backing = /^\s*device:\s*(\/\S+)\s*$/m.exec(status)?.[1];
  if (!backing) refuse();
  const diskUuid = (await run("cryptsetup", ["luksUUID", backing])).trim();
  if (!expectedDisk || diskUuid !== expectedDisk) refuse();
  const stat = await lstat(hostRoot, { bigint: true });
  return { hostRoot, diskUuid, rootId: `${stat.dev}:${stat.ino}` };
}

/**
 * @param {string} command
 * @param {string[]} args
 * @param {Uint8Array} [secret]
 * @param {{runRoot?:string, statfs?:typeof fs.statfs, otherSecret?:Uint8Array, timeoutMs?:number}} [options]
 */
export async function runDiskCommand(
  command,
  args,
  secret,
  { runRoot = "/run", statfs = fs.statfs, otherSecret, timeoutMs = 60_000 } = {},
) {
  let folder, handle, emptyHandle, failure;
  let answer;
  const refused = () =>
    Object.assign(new Error("disk_start.refused"), { code: "disk_start.refused" });
  try {
    if (secret) {
      if (Number((await statfs(runRoot)).type) !== 0x01021994) throw refused();
      folder = await fs.mkdtemp(`${runRoot}/waitron-disk-key-`);
      const path = `${folder}/passphrase`;
      await fs.writeFile(path, secret, { mode: 0o600, flag: "wx" });
      handle = await fs.open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
      await fs.writeFile(`${folder}/empty`, otherSecret ?? "", { mode: 0o600, flag: "wx" });
      emptyHandle = await fs.open(`${folder}/empty`, constants.O_RDONLY | constants.O_NOFOLLOW);
    }
    const result = spawnSync(command, args, {
      encoding: "utf8",
      timeout: timeoutMs,
      env: { ...process.env, LC_ALL: "C" },
      stdio: handle
        ? ["ignore", "pipe", "pipe", handle.fd, emptyHandle.fd]
        : ["ignore", "pipe", "pipe"],
    });
    answer = { status: result.status ?? 1, stdout: result.stdout ?? "" };
  } catch {
    failure = refused();
  } finally {
    secret?.fill(0);
    otherSecret?.fill(0);
    try {
      await handle?.close();
      await emptyHandle?.close();
      if (folder) await fs.rm(folder, { recursive: true, force: true });
    } catch {
      failure = refused();
    }
  }
  if (failure) throw failure;
  return answer;
}

export async function startDisk({
  checkOnly = false,
  report = () => {},
  hostRoot = HOST_ROOT,
  ownerUid = 0,
  inspect = () => inspectEncryptedHostState({ hostRoot }),
  command = runDiskCommand,
  openedBy = () => readDiskOpening({ ownerUid }),
} = {}) {
  const refused = () =>
    Object.assign(new Error("disk_start.refused"), { code: "disk_start.refused" });
  const { diskUuid } = await inspect();
  const device = `/dev/disk/by-uuid/${diskUuid}`;
  const checked = async (name, args, secret) => {
    try {
      const result = await command(name, args, secret);
      report({ command: name, operation: args[0], status: result.status });
      if (result.status !== 0) throw refused();
      return result.stdout;
    } finally {
      secret?.fill(0);
    }
  };
  const readState = async () => {
    const metadata = JSON.parse(
      await checked("cryptsetup", ["luksDump", "--dump-json-metadata", device]),
    );
    const tokens = Object.values(metadata.tokens);
    const chipTokens = tokens.filter((token) => token.type === "systemd-tpm2");
    const masterSlots = new Set(
      masterSlotTokens(metadata)
        .map(({ slot }) => slot)
        .filter((slot) => Object.hasOwn(metadata.keyslots, slot)),
    );
    const secret = new Uint8Array();
    const { status } = await command(
      "cryptsetup",
      ["open", "--test-passphrase", "--key-file", "/proc/self/fd/3", device],
      secret,
    );
    if (status !== 0 && status !== 2) throw refused();
    return {
      keySlots: Object.keys(metadata.keyslots).length,
      tpmSlots: chipTokens.length,
      masterSlots: masterSlots.size,
      emptyPassword: status === 0,
      openedBy: await openedBy(),
      tpmPcrs: chipTokens.map((token) => token["tpm2-pcrs"]),
    };
  };
  const store = createDiskRecoveryStore({ hostRoot, ownerUid, inspectHostState: inspect });
  let state = await readState();
  const action = diskStartupAction(state);
  if (checkOnly && action !== "ready") throw refused();
  if (action === "enroll") {
    const key = randomBytes(32);
    try {
      await store.store({ diskUuid, key });
      await checked(
        "cryptsetup",
        ["luksAddKey", "--key-file", "/proc/self/fd/4", device, "/proc/self/fd/3"],
        diskRecoveryKeyPassphrase(key),
      );
      await checked(
        "systemd-cryptenroll",
        [
          "--unlock-key-file=/proc/self/fd/3",
          "--tpm2-device=auto",
          "--tpm2-pcrs=5+7+8+9+15:sha256=0000000000000000000000000000000000000000000000000000000000000000",
          device,
        ],
        diskRecoveryKeyPassphrase(key),
      );
    } finally {
      key.fill(0);
    }
    report({ action: "restart", diskUuid });
    // The disk gate precedes the usable system bus, so address the boot manager directly.
    await checked("systemctl", [
      "start",
      "reboot.target",
      "--job-mode=replace-irreversibly",
      "--no-block",
    ]);
    return { action: "restart", diskUuid };
  }
  await store.withKey({ diskUuid }, async (key) => {
    await checked(
      "cryptsetup",
      ["open", "--test-passphrase", "--key-file", "/proc/self/fd/3", device],
      diskRecoveryKeyPassphrase(key),
    );
    if (action === "remove-empty")
      await checked(
        "systemd-cryptenroll",
        ["--unlock-key-file=/proc/self/fd/3", "--wipe-slot=empty", device],
        diskRecoveryKeyPassphrase(key),
      );
  });
  state = await readState();
  if (diskStartupAction(state) !== "ready") throw refused();
  return { action: "ready", diskUuid, ...state };
}

/** @param {Record<string, unknown>} occupied */
function freeSlot(occupied) {
  const free = Array.from({ length: 32 }, (_, number) => String(number)).find(
    (slot) => !Object.hasOwn(occupied, slot),
  );
  if (free === undefined) throw diskRefused();
  return free;
}

/**
 * The host holds the name-tag lock while it changes the LUKS header.
 * @param {{boxId:string, masterKeyId:string, diskKey:string|null, retire:boolean, currentMasterKeyId:string|null}} input
 */
export async function changeDiskMasterSlot(
  { boxId, masterKeyId, diskKey, retire, currentMasterKeyId },
  {
    hostRoot = HOST_ROOT,
    ownerUid = 0,
    inspect = () => inspectEncryptedHostState({ hostRoot }),
    command = (name, args, secret, otherSecret) =>
      runDiskCommand(name, args, secret, { otherSecret }),
    run,
  },
) {
  const { diskUuid } = await inspect();
  const device = `/dev/disk/by-uuid/${diskUuid}`;
  const metadata = JSON.parse(
    await run("cryptsetup", ["luksDump", "--dump-json-metadata", device]),
  );
  const slots = masterSlotTokens(metadata);
  const occupied = (slot) => Object.hasOwn(metadata.keyslots, slot);
  const chips = Object.values(metadata.tokens).filter((token) => token.type === "systemd-tpm2");
  const chipSlots = chips.flatMap((token) => token.keyslots);
  const installerSlots = Object.keys(metadata.keyslots).filter(
    (slot) => !chipSlots.includes(slot) && !slots.some((master) => master.slot === slot),
  );
  if (
    chips.length < 1 ||
    chips.length > 2 ||
    chips.some((token) => token.keyslots.length !== 1) ||
    new Set(chipSlots).size !== chips.length ||
    installerSlots.length !== 1 ||
    slots.length !==
      Object.values(metadata.tokens).filter((token) => token.type === MASTER_TOKEN).length ||
    new Set(slots.map(({ slot }) => slot)).size !== slots.length
  )
    throw diskRefused();
  const current = slots.find((slot) => slot.masterKeyId === masterKeyId && slot.boxId === boxId);
  const latestPublication = Math.max(0, ...slots.map((slot) => slot.published));
  const checked = async (args, secret, otherSecret) => {
    try {
      if ((await command("cryptsetup", args, secret, otherSecret)).status !== 0)
        throw diskRefused();
    } finally {
      secret?.fill(0);
      otherSecret?.fill(0);
    }
  };
  const verify = (slot, key) =>
    checked(
      ["open", "--test-passphrase", "--key-slot", slot, "--key-file", "/proc/self/fd/3", device],
      diskRecoveryKeyPassphrase(key),
    );
  const writeToken = (tokenId, slot, bound, replace, published = 0) =>
    run(
      "cryptsetup",
      [
        "token",
        "import",
        "--token-id",
        tokenId,
        ...(replace ? ["--token-replace"] : []),
        "--json-file",
        "-",
        device,
      ],
      Buffer.from(
        JSON.stringify({
          type: MASTER_TOKEN,
          keyslots: bound ? [slot] : [],
          slot,
          boxId,
          masterKeyId,
          ...(published ? { published } : {}),
        }),
      ),
    );
  const key = diskKey === null ? null : Buffer.from(diskKey, "hex");
  try {
    const store = createDiskRecoveryStore({ hostRoot, ownerUid, inspectHostState: inspect });
    await store.withKey({ diskUuid }, async (installer) => {
      await verify(installerSlots[0], installer);
      const removeSlot = async (old) => {
        if (occupied(old.slot)) {
          await checked(
            ["luksKillSlot", "--batch-mode", "--key-file", "/proc/self/fd/3", device, old.slot],
            diskRecoveryKeyPassphrase(installer),
          );
          delete metadata.keyslots[old.slot];
        }
        await run("cryptsetup", ["token", "remove", "--token-id", old.tokenId, device]);
        delete metadata.tokens[old.tokenId];
      };
      if (retire) {
        if (!current?.bound || !occupied(current.slot)) throw diskRefused();
        if (key !== null) await verify(current.slot, key);
        // A reset may erase the venue's current key ID before old-slot cleanup can finish.
        if (current.published === 0 || current.published < latestPublication)
          await writeToken(current.tokenId, current.slot, true, true, latestPublication + 1);
        for (const old of slots.filter((slot) => slot.tokenId !== current.tokenId))
          await removeSlot(old);
        return;
      }
      if (key === null) throw diskRefused();
      if (current?.bound) {
        await verify(current.slot, key);
        return;
      }
      const freshSetup = currentMasterKeyId === "fresh-setup";
      const unknownCurrent = freshSetup || currentMasterKeyId === null;
      if (!current && slots.length >= (unknownCurrent ? 3 : 2)) {
        // Setup admits a new box ID before writing a key. With no venue row, either inherited
        // slot could still be the current one. Only this setup's own candidate can be replaced.
        const abandoned = slots.find((slot) =>
          unknownCurrent
            ? freshSetup && slot.boxId === boxId
            : slot.masterKeyId !== currentMasterKeyId || slot.boxId !== boxId,
        );
        if (abandoned === undefined) throw diskRefused();
        await removeSlot(abandoned);
        slots.splice(slots.indexOf(abandoned), 1);
      }
      const slot =
        current?.slot ??
        freeSlot({
          ...metadata.keyslots,
          ...Object.fromEntries(slots.map(({ slot }) => [slot, true])),
        });
      const tokenId = current?.tokenId ?? freeSlot(metadata.tokens);
      // A token cannot bind to a slot that does not exist. Reserve its number before adding it so
      // a power cut leaves enough information to boot and to retry the same enrolment.
      if (!current) await writeToken(tokenId, slot, false, false);
      if (!occupied(slot))
        await checked(
          [
            "luksAddKey",
            "--new-key-slot",
            slot,
            "--key-file",
            "/proc/self/fd/3",
            device,
            "/proc/self/fd/4",
          ],
          diskRecoveryKeyPassphrase(installer),
          diskRecoveryKeyPassphrase(key),
        );
      await verify(slot, key);
      await writeToken(tokenId, slot, true, true, latestPublication + 1);
    });
  } finally {
    key?.fill(0);
  }
}

export async function readDiskOpening({ path = "/run/waitron-disk-opened", ownerUid = 0 } = {}) {
  const handle = await fs.open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.uid !== ownerUid || (stat.mode & 0o077) !== 0 || stat.size > 16)
      throw Object.assign(new Error("disk_start.refused"), { code: "disk_start.refused" });
    const text = await handle.readFile("utf8");
    if (text === "chip\n") return "chip";
    if (text === "master\n") return "master";
    return text === "bootstrap\n" ? "bootstrap" : null;
  } finally {
    await handle.close();
  }
}

// Bundled readers share the entry module's URL.
const isEntry = process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntry && fileURLToPath(import.meta.url).endsWith("/disk-start.mjs")) {
  const mode = process.argv[2];
  try {
    if (process.getuid() !== 0 || !["prepare", "check"].includes(mode))
      throw Object.assign(new Error("disk_start.refused"), { code: "disk_start.refused" });
    const result = await startDisk({
      checkOnly: mode === "check",
      report:
        mode === "prepare"
          ? (value) => console.log(`B3_DISK_START:${JSON.stringify(value)}`)
          : undefined,
    });
    if (mode === "check") console.log(JSON.stringify(result));
    else if (result.action === "ready") console.log(`B3_DISK_START:${JSON.stringify(result)}`);
  } catch (error) {
    console.error("disk_start.refused", {
      code: error.code,
      reason: error.reason,
      kind: error.name,
    });
    process.exitCode = 1;
  }
}
