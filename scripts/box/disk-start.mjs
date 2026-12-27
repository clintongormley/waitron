import { Buffer } from "node:buffer";
import { fileURLToPath } from "node:url";
import { constants, realpathSync } from "node:fs";
import * as fs from "node:fs/promises";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { lstat, readFile as readText } from "node:fs/promises";
import { createHash, randomBytes } from "node:crypto";
import { join } from "node:path";
import { diskRecoveryKeyPassphrase } from "./disk-recovery-key.mjs";
import { HOST_ROOT, createDiskRecoveryStore } from "./disk-key.mjs";

const MASTER_TOKEN = "waitron-master-key";
const CHANGE_NOTE = "waitron-chip-key-change";
/** Marks a disk that starts with its empty key and holds no chip key. */
export const DISK_NOT_LOCKED = Object.freeze({ type: "waitron-disk-not-locked", keyslots: [] });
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

const hasNotLockedMark = (metadata) =>
  Object.values(metadata.tokens).some((token) => token.type === DISK_NOT_LOCKED.type);

/** Every key on a disk whose header holds no half-done change to a chip key. */
function diskKeys(metadata) {
  const slots = masterSlotTokens(metadata);
  const chips = Object.entries(metadata.tokens)
    .filter(([, token]) => token.type === "systemd-tpm2")
    .map(([tokenId, token]) => ({ ...token, tokenId, slot: token.keyslots[0] }));
  const chipSlots = chips.flatMap((token) => token.keyslots);
  const installerSlots = Object.keys(metadata.keyslots).filter(
    (slot) => !chipSlots.includes(slot) && !slots.some((master) => master.slot === slot),
  );
  const notLocked = hasNotLockedMark(metadata);
  if (
    (notLocked ? chips.length !== 0 : chips.length < 1 || chips.length > 2) ||
    chips.some((token) => token.keyslots.length !== 1) ||
    new Set(chipSlots).size !== chips.length ||
    installerSlots.length !== 1 ||
    slots.length !==
      Object.values(metadata.tokens).filter((token) => token.type === MASTER_TOKEN).length ||
    new Set(slots.map(({ slot }) => slot)).size !== slots.length
  )
    throw diskRefused();
  return { chips, slots, installerSlot: installerSlots[0], notLocked };
}

const changeNotes = (metadata) =>
  Object.entries(metadata.tokens).filter(([, token]) => token.type === CHANGE_NOTE);

/**
 * What to remove to finish one cut-off change to a chip key, its note last: at most one slot
 * without its token or one token without its slot. Null for a header no single change can leave.
 */
function halfDoneChange({ keyslots, tokens }) {
  const notes = changeNotes({ tokens });
  const keep = notes[0]?.[1].keep;
  if (notes.length !== 1 || !Array.isArray(keep)) return null;
  if (!keep.every((slot) => typeof slot === "string" && DISK_SLOT.test(slot))) return null;
  const named = Object.values(tokens).flatMap((token) => [...token.keyslots, token.slot]);
  const slots = Object.keys(keyslots).filter((slot) => ![...named, ...keep].includes(slot));
  const tokenIds = Object.keys(tokens).filter(
    (id) => tokens[id].type === "systemd-tpm2" && tokens[id].keyslots.length === 0,
  );
  const rest = { keyslots: { ...keyslots }, tokens: { ...tokens } };
  for (const slot of slots) delete rest.keyslots[slot];
  for (const id of tokenIds) delete rest.tokens[id];
  try {
    // One half beside the running system's key: a change removes the other key before adding one.
    if (slots.length + tokenIds.length + diskKeys(rest).chips.length > 2) return null;
  } catch {
    return null;
  }
  return { slots, tokenIds: [...tokenIds, notes[0][0]] };
}

/**
 * @param {{keySlots:number, tpmSlots:number, masterSlots?:number, emptyPassword:boolean, openedBy:string|null, notLocked?:boolean}} state
 * @returns {'enroll'|'remove-empty'|'ready'}
 */
export function diskStartupAction(state) {
  const masterSlots = state.masterSlots ?? 0;
  if (state.notLocked) {
    if (
      state.tpmSlots === 0 &&
      state.emptyPassword === true &&
      state.openedBy === "bootstrap" &&
      masterSlots <= 3 &&
      state.keySlots === 1 + masterSlots
    )
      return "ready";
    throw diskRefused();
  }
  if (
    state.keySlots === 1 &&
    state.tpmSlots === 0 &&
    state.emptyPassword === true &&
    state.openedBy === "bootstrap"
  )
    return "enroll";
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

/** Runs a disk command that must succeed, reports its status and erases its secret. */
const checkedCommand =
  (command, report = () => {}) =>
  async (name, args, secret) => {
    try {
      const { status, stdout } = await command(name, args, secret);
      report({ command: name, operation: args[0], status });
      if (status !== 0) throw diskRefused();
      return stdout;
    } finally {
      secret?.fill(0);
    }
  };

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
  const checked = checkedCommand(command, report);
  const store = createDiskRecoveryStore({ hostRoot, ownerUid, inspectHostState: inspect });
  const chipKeys = chipKeyDisk({ store, run: checked, diskUuid });
  const readState = async (metadata) => {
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
      notLocked: hasNotLockedMark(metadata),
      keySlots: Object.keys(metadata.keyslots).length,
      tpmSlots: chipTokens.length,
      masterSlots: masterSlots.size,
      emptyPassword: status === 0,
      openedBy: await openedBy(),
      tpmPcrs: chipTokens.map((token) => token["tpm2-pcrs"]),
    };
  };
  let metadata = await chipKeys.readHeader();
  if (!checkOnly && (await openedBy()) === "chip") {
    // A repair that fails does not decide the start: the disk check below judges the header.
    const repaired = await chipKeys.finishChange(metadata).catch((error) => {
      report({ action: "repair-failed", code: error.code });
      return true;
    });
    if (repaired) metadata = await chipKeys.readHeader();
  }
  let state = await readState(metadata);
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
  if (state.notLocked) return { action, diskUuid, ...state };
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
  state = await readState(await chipKeys.readHeader());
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
  const { slots, installerSlot, notLocked } = diskKeys(metadata);
  const occupied = (slot) => Object.hasOwn(metadata.keyslots, slot);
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
  const verify = (slot, secret) =>
    checked(
      ["open", "--test-passphrase", "--key-slot", slot, "--key-file", "/proc/self/fd/3", device],
      secret,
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
    const withInstaller = notLocked
      ? (work) => work(() => new Uint8Array())
      : (work) =>
          store.withKey({ diskUuid }, (kept) => work(() => diskRecoveryKeyPassphrase(kept)));
    await withInstaller(async (installerSecret) => {
      await verify(installerSlot, installerSecret());
      const removeSlot = async (old) => {
        if (occupied(old.slot)) {
          await checked(
            ["luksKillSlot", "--batch-mode", "--key-file", "/proc/self/fd/3", device, old.slot],
            installerSecret(),
          );
          delete metadata.keyslots[old.slot];
        }
        await run("cryptsetup", ["token", "remove", "--token-id", old.tokenId, device]);
        delete metadata.tokens[old.tokenId];
      };
      if (retire) {
        if (!current?.bound || !occupied(current.slot)) throw diskRefused();
        if (key !== null) await verify(current.slot, diskRecoveryKeyPassphrase(key));
        // A reset may erase the venue's current key ID before old-slot cleanup can finish.
        if (current.published === 0 || current.published < latestPublication)
          await writeToken(current.tokenId, current.slot, true, true, latestPublication + 1);
        for (const old of slots.filter((slot) => slot.tokenId !== current.tokenId))
          await removeSlot(old);
        return;
      }
      if (key === null) throw diskRefused();
      if (current?.bound) {
        await verify(current.slot, diskRecoveryKeyPassphrase(key));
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
          installerSecret(),
          diskRecoveryKeyPassphrase(key),
        );
      await verify(slot, diskRecoveryKeyPassphrase(key));
      await writeToken(tokenId, slot, true, true, latestPublication + 1);
    });
  } finally {
    key?.fill(0);
  }
}

/**
 * Runs `work` under the lock that waitron-box.sh holds while the name tag or a master key changes.
 * @template T @param {() => Promise<T>} work @returns {Promise<T>}
 */
export async function withTagLock(work, { folder = "/run/waitron-box-state" } = {}) {
  await fs.mkdir(folder, { recursive: true, mode: 0o700 });
  const handle = await fs.open(join(folder, "tag.lock"), "a", 0o600);
  try {
    // The lock belongs to the open file, which this process shares, so it outlives the tool.
    const stdio = ["ignore", "ignore", "ignore", handle.fd];
    const tool = spawn("flock", ["-w", "15", "3"], { stdio });
    const status = await new Promise((resolve) => {
      tool.once("error", resolve).once("close", resolve);
    });
    if (status !== 0) throw diskRefused();
    return await work();
  } finally {
    await handle.close();
  }
}

function chipKeyDisk({ store, run, diskUuid }) {
  const device = `/dev/disk/by-uuid/${diskUuid}`;
  const withInstaller = (name, args) =>
    store.withKey({ diskUuid }, async (key) => {
      await run(name, args, diskRecoveryKeyPassphrase(key));
    });
  const remove = async (slots, tokenIds) => {
    const kill = ["luksKillSlot", "--batch-mode", "--key-file", "/proc/self/fd/3", device];
    for (const slot of slots) await withInstaller("cryptsetup", [...kill, slot]);
    for (const tokenId of tokenIds)
      await run("cryptsetup", ["token", "remove", "--token-id", tokenId, device]);
  };
  return {
    readHeader: async () =>
      JSON.parse(await run("cryptsetup", ["luksDump", "--dump-json-metadata", device])),
    remove,
    /** Notes which slots a change keeps, in place of any note left before, and returns its token. */
    async writeNote(metadata, keep) {
      const old = changeNotes(metadata).map(([id]) => id);
      await remove([], old);
      const tokenId = freeSlot(metadata.tokens);
      await run(
        "cryptsetup",
        ["token", "import", "--token-id", tokenId, "--json-file", "/proc/self/fd/3", device],
        Buffer.from(JSON.stringify({ type: CHANGE_NOTE, keyslots: [], keep })),
      );
      return tokenId;
    },
    async addKey(registers) {
      // Register 15 is given as the start found it: unlock.sh changes it once the disk is open.
      await withInstaller("systemd-cryptenroll", [
        "--unlock-key-file=/proc/self/fd/3",
        "--tpm2-device=auto",
        `--tpm2-pcrs=5+7+8:sha256=${registers[8]}+9:sha256=${registers[9]}+15:sha256=${"0".repeat(64)}`,
        device,
      ]);
    },
    /** Whether the header held a change to finish, and so has changed. */
    async finishChange(metadata) {
      const change = halfDoneChange(metadata);
      if (change) await remove(change.slots, change.tokenIds);
      return change !== null;
    },
  };
}

/** The chip key whose registers are the ones this start left in the chip. */
async function runningChipKey(chips, readFile) {
  const values = await Promise.all(
    [5, 7, 8, 9].map((register) => readFile(`/sys/class/tpm/tpm0/pcr-sha256/${register}`, "utf8")),
  );
  const sha256 = (...parts) => createHash("sha256").update(Buffer.concat(parts)).digest();
  const start = Buffer.alloc(32);
  const registers = sha256(...values.map((value) => Buffer.from(value.trim(), "hex")), start);
  // TPM2_PolicyPCR over the sha256 bank: command code, one selection, then registers 5, 7, 8, 9, 15.
  const selection = Buffer.from("0000017f00000001000b03a08300", "hex");
  const policy = sha256(start, selection, registers).toString("hex");
  const matches = chips.filter((chip) => chip["tpm2-policy-hash"] === policy);
  if (matches.length !== 1) throw diskRefused();
  return matches[0];
}

/**
 * Replaces the chip key of the system that is not running. `registers` holds that system's
 * registers 8 and 9 as lowercase hex; 5 and 7 are taken from the chip.
 * @param {{registers:{8:string, 9:string}}} input
 */
export async function changeOtherChipKey(
  { registers },
  {
    hostRoot = HOST_ROOT,
    ownerUid = 0,
    inspect = () => inspectEncryptedHostState({ hostRoot }),
    command = runDiskCommand,
    openedBy = () => readDiskOpening({ ownerUid }),
    locked = withTagLock,
    readFile = readText,
  } = {},
) {
  if (![registers[8], registers[9]].every((value) => /^[0-9a-f]{64}$/.test(value)))
    throw diskRefused();
  if ((await openedBy()) !== "chip") throw diskRefused();
  const { diskUuid } = await inspect();
  const store = createDiskRecoveryStore({ hostRoot, ownerUid, inspectHostState: inspect });
  const disk = chipKeyDisk({ store, run: checkedCommand(command), diskUuid });
  await locked(async () => {
    let metadata = await disk.readHeader();
    if (await disk.finishChange(metadata)) metadata = await disk.readHeader();
    const { chips, slots } = diskKeys(metadata);
    // systemd-cryptenroll picks the slot, and could pick one that a master key has only reserved.
    if (slots.some(({ bound }) => !bound)) throw diskRefused();
    const running = await runningChipKey(chips, readFile);
    const other = chips.find((chip) => chip !== running);
    // The wiped slot is left out: systemd-cryptenroll may give its number to the new key.
    const keep = Object.keys(metadata.keyslots).filter((slot) => slot !== other?.slot);
    const noteId = await disk.writeNote(metadata, keep);
    if (other) await disk.remove([other.slot], [other.tokenId]);
    await disk.addKey(registers);
    // The tool succeeds without adding a key when it finds the same registers already enrolled.
    if (diskKeys(await disk.readHeader()).chips.length !== 2) throw diskRefused();
    await disk.remove([], [noteId]);
  });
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
