import { spawnSync } from "node:child_process";
import { fileURLToPath, URL } from "node:url";
import { afterAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, lstatSync, realpathSync, readdirSync, rmSync } from "node:fs";
import * as fs from "node:fs/promises";
import { TextDecoder } from "node:util";
import { createDiskRecoveryStore } from "./disk-key.mjs";
import { handleDiskRequest } from "./name-tag-host.mjs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import {
  DISK_NOT_LOCKED,
  changeOtherChipKey,
  diskStartupAction,
  inspectEncryptedHostState,
  runDiskCommand,
  readDiskOpening,
  startDisk,
  withTagLock,
} from "./disk-start.mjs";

vi.setConfig({ testTimeout: 10_000 });

describe("the installed disk's startup decision", () => {
  it.each([
    [{ keySlots: 1, tpmSlots: 0, emptyPassword: true, openedBy: "bootstrap" }, "enroll"],
    [{ keySlots: 3, tpmSlots: 1, emptyPassword: true, openedBy: "chip" }, "remove-empty"],
    [{ keySlots: 2, tpmSlots: 1, emptyPassword: false, openedBy: "chip" }, "ready"],
  ])("continues an accepted disk state %j", (state, action) => {
    expect(diskStartupAction(state)).toBe(action);
  });

  it.each([
    { keySlots: 2, tpmSlots: 0, emptyPassword: true, openedBy: "bootstrap" },
    { keySlots: 3, tpmSlots: 1, emptyPassword: true, openedBy: "bootstrap" },
    { keySlots: 3, tpmSlots: 1, emptyPassword: true, openedBy: "chip", masterSlots: 1 },
    { keySlots: 2, tpmSlots: 1, emptyPassword: false, openedBy: null },
  ])("refuses an interrupted enrollment or a missing chip opening %j", (state) => {
    expect(() => diskStartupAction(state)).toThrowError(
      expect.objectContaining({ code: "disk_start.refused" }),
    );
  });

  const refusesState = (state) =>
    expect(() => diskStartupAction(state)).toThrowError(
      expect.objectContaining({ code: "disk_start.refused" }),
    );
  it("refuses three chip keys", () => {
    refusesState({ keySlots: 4, tpmSlots: 3, emptyPassword: false, openedBy: "chip" });
  });
  it.each([3, 4])(
    "refuses two chip keys while the empty password still opens the disk: %i key slots",
    (keySlots) => {
      refusesState({ keySlots, tpmSlots: 2, emptyPassword: true, openedBy: "chip" });
    },
  );

  const notLocked = {
    notLocked: true,
    keySlots: 1,
    tpmSlots: 0,
    masterSlots: 0,
    emptyPassword: true,
    openedBy: "bootstrap",
  };
  it.each([0, 1, 3])(
    "is ready on a disk marked as not locked with %i master keys",
    (masterSlots) => {
      expect(diskStartupAction({ ...notLocked, masterSlots, keySlots: 1 + masterSlots })).toBe(
        "ready",
      );
    },
  );
  it.each([
    ["a chip key", { keySlots: 2, tpmSlots: 1 }],
    ["a chip key that takes the empty key's place", { tpmSlots: 1 }],
    [
      "the layout of a locked disk",
      { keySlots: 2, tpmSlots: 1, emptyPassword: false, openedBy: "chip" },
    ],
    ["the layout before the empty key goes", { keySlots: 3, tpmSlots: 1, openedBy: "chip" }],
    ["no empty key", { emptyPassword: false }],
    ["an opening by the chip", { openedBy: "chip" }],
    ["an opening by the master key", { keySlots: 2, masterSlots: 1, openedBy: "master" }],
    ["no recorded opening", { openedBy: null }],
    ["four master keys", { keySlots: 5, masterSlots: 4 }],
    ["a key nothing names", { keySlots: 2 }],
  ])("refuses a disk marked as not locked with %s", (_name, change) => {
    refusesState({ ...notLocked, ...change });
  });
});

const hostRoot = realpathSync(mkdtempSync(join(tmpdir(), "b3-host-mount-")));
afterAll(() => rmSync(hostRoot, { recursive: true, force: true }));
const DISK_UUID = "11111111-1111-4111-8111-111111111111";
const ROOT_UUID = "22222222-2222-4222-8222-222222222222";

it.each(["bound", "other-mount", "other-disk", "host-not-mounted", "other-root", "on-b", "on-c"])(
  "checks the encrypted host-state binding: %s",
  async (caseName) => {
    const fsroot = { "on-b": "/@rootfs-b", "on-c": "/@rootfs-c" }[caseName] ?? "/@rootfs-a";
    const mounts = {
      "/": {
        target: "/",
        source: `/dev/mapper/waitron-data[${fsroot}]`,
        fstype: "btrfs",
        fsroot,
        uuid: caseName === "other-root" ? DISK_UUID : ROOT_UUID,
      },
      [hostRoot]: {
        target: caseName === "host-not-mounted" ? "/" : hostRoot,
        source:
          caseName === "other-mount"
            ? "/dev/mapper/foreign[/@host-state]"
            : "/dev/mapper/waitron-data[/@host-state]",
        fstype: "btrfs",
        fsroot: "/@host-state",
        uuid: ROOT_UUID,
      },
    };
    const run = async (command, args) => {
      if (command === "findmnt") return JSON.stringify({ filesystems: [mounts[args.at(-1)]] });
      if (
        command === "cryptsetup" &&
        args[0] === "status" &&
        args[1] === "/dev/mapper/waitron-data"
      )
        return "  device: /dev/vda3\n";
      if (command === "cryptsetup" && args[0] === "luksUUID" && args[1] === "/dev/vda3")
        return caseName === "other-disk" ? ROOT_UUID : DISK_UUID;
      throw new Error("unexpected command");
    };
    const inspect = () =>
      inspectEncryptedHostState({
        hostRoot,
        run,
        readFile: async (path) => (path.endsWith("-luks") ? DISK_UUID : ROOT_UUID),
      });
    if (!["bound", "on-b"].includes(caseName)) {
      await expect(inspect()).rejects.toMatchObject({ code: "disk_start.refused" });
    } else {
      const stat = lstatSync(hostRoot, { bigint: true });
      await expect(inspect()).resolves.toEqual({
        hostRoot,
        diskUuid: DISK_UUID,
        rootId: `${stat.dev}:${stat.ino}`,
      });
    }
  },
);

it("passes secret bytes only through the inherited descriptor and erases them afterwards", async () => {
  const secret = Uint8Array.from([1, 2, 3, 4]);
  const result = await runDiskCommand(
    process.execPath,
    [
      "-e",
      'const fs=require("node:fs");process.stdout.write(require("node:crypto").createHash("sha256").update(fs.readFileSync(3)).digest("hex"));process.exit((fs.fstatSync(3).mode & 0o777) === 0o600 && fs.fstatSync(4).isFile() && fs.fstatSync(4).size === 0 ? 0 : 2)',
    ],
    secret,
    { runRoot: hostRoot, statfs: async () => ({ type: 0x01021994 }) },
  );
  expect(result).toEqual({
    status: 0,
    stdout: "9f64a747e1b97f131fabb6b447296c9b6f0201e79fb3c5356e6c77e89b6a806a",
  });
  expect([...secret]).toEqual([0, 0, 0, 0]);
  expect(readdirSync(hostRoot).filter((name) => name.startsWith("waitron-disk-key-"))).toEqual([]);
});

it("refuses secret staging outside tmpfs", async () => {
  await expect(
    runDiskCommand(process.execPath, ["-e", "process.exit(0)"], Uint8Array.of(1), {
      runRoot: hostRoot,
      statfs: async () => ({ type: 0 }),
    }),
  ).rejects.toMatchObject({ code: "disk_start.refused" });
});

const chipToken = (...keyslots) => ({
  type: "systemd-tpm2",
  keyslots,
  "tpm2-pcrs": [5, 7, 8, 9, 15],
});

async function startupFixture({
  chip = false,
  secondChip = false,
  empty = true,
  record = chip,
  opening = chip ? "chip" : "bootstrap",
  masterKeyIds = [],
  masterBoxId = "00000000-0000-4000-8000-000000000001",
  masterBoxIds = [],
  pending = false,
  bindFails = false,
  verifyFails = false,
  notLocked = false,
} = {}) {
  const root = mkdtempSync(join(hostRoot, "startup-"));
  const stat = lstatSync(root, { bigint: true });
  const inspect = async () => ({
    hostRoot: root,
    diskUuid: DISK_UUID,
    rootId: `${stat.dev}:${stat.ino}`,
  });
  const store = createDiskRecoveryStore({
    hostRoot: root,
    ownerUid: process.getuid(),
    inspectHostState: inspect,
  });
  if (record)
    await store.store({ diskUuid: DISK_UUID, key: Uint8Array.from({ length: 32 }, () => 1) });
  const metadata = { keyslots: empty ? { 0: {} } : {}, tokens: {} };
  if (chip) {
    metadata.keyslots[1] = {};
    metadata.keyslots[2] = {};
    metadata.tokens[0] = chipToken("2");
  }
  if (secondChip) {
    metadata.keyslots[9] = {};
    metadata.tokens[9] = chipToken("9");
  }
  for (const [index, masterKeyId] of masterKeyIds.entries()) {
    const slot = index + 3;
    metadata.keyslots[slot] = {};
    metadata.tokens[index + 1] = {
      type: "waitron-master-key",
      keyslots: pending ? [] : [String(slot)],
      ...(pending ? { slot: String(slot) } : {}),
      boxId: masterBoxIds[index] ?? masterBoxId,
      masterKeyId,
    };
  }
  if (notLocked) metadata.tokens[0] = { ...DISK_NOT_LOCKED };
  const writes = [];
  const masterSecrets = {};
  let recordBeforeAdd = false,
    enrollmentArgs,
    restartArgs;
  const command = async (name, args, secret, otherSecret) => {
    if (args[0] === "luksDump") return { status: 0, stdout: JSON.stringify(metadata) };
    if (args.includes("--test-passphrase")) {
      const slot = args[args.indexOf("--key-slot") + 1];
      if (args.includes("--key-slot") && verifyFails && slot !== "1")
        return { status: 2, stdout: "" };
      if (masterSecrets[slot] && masterSecrets[slot] !== new TextDecoder().decode(secret))
        return { status: 2, stdout: "" };
      return { status: secret.length === 0 && !empty ? 2 : 0, stdout: "" };
    }
    if (args[0] === "token") {
      const tokenId = args[args.indexOf("--token-id") + 1];
      if (args[1] === "import") {
        if (bindFails && args.includes("--token-replace")) throw new Error("header full");
        metadata.tokens[tokenId] = JSON.parse(new TextDecoder().decode(secret));
      } else {
        delete metadata.tokens[tokenId];
      }
      return { status: 0, stdout: "" };
    }
    // Only the empty key can authorise a change to a disk that holds no recovery key.
    if (notLocked && ["luksKillSlot", "luksAddKey"].includes(args[0]) && secret.length !== 0)
      return { status: 2, stdout: "" };
    if (args[0] === "luksKillSlot") {
      const slot = args.at(-1);
      delete metadata.keyslots[slot];
      for (const token of Object.values(metadata.tokens)) {
        token.keyslots = token.keyslots.filter((entry) => entry !== slot);
      }
      return { status: 0, stdout: "" };
    }
    if (args[0] === "luksAddKey") {
      recordBeforeAdd = await fs.access(join(root, "disk-recovery", `${DISK_UUID}.json`)).then(
        () => true,
        () => false,
      );
      writes.push("add-key");
      const slot = args.includes("--new-key-slot") ? args[args.indexOf("--new-key-slot") + 1] : "1";
      metadata.keyslots[slot] = {};
      if (otherSecret) masterSecrets[slot] = new TextDecoder().decode(otherSecret);
    } else if (name === "systemd-cryptenroll" && args.includes("--wipe-slot=empty")) {
      writes.push("remove-empty");
      empty = false;
      delete metadata.keyslots[0];
    } else if (name === "systemd-cryptenroll") {
      writes.push("enroll");
      enrollmentArgs = args;
      metadata.keyslots[2] = {};
      metadata.tokens[0] = chipToken("2");
    } else if (name === "systemctl") {
      restartArgs = args;
      writes.push("restart");
    } else throw new Error("unexpected command");
    return { status: 0, stdout: "" };
  };
  return {
    writes,
    store,
    metadata,
    facts: () => ({ recordBeforeAdd, enrollmentArgs, restartArgs }),
    deps: {
      hostRoot: root,
      ownerUid: process.getuid(),
      inspect,
      command,
      openedBy: async () => opening,
    },
  };
}

const OLD_MASTER = "0123456789abcdef";
const NEW_MASTER = "abcdef0123456789";
const MASTER_BOX = "00000000-0000-4000-8000-000000000001";

const readyDisk = (options) => startupFixture({ chip: true, empty: false, ...options });

it("retains the key before enrollment and asks the box to restart without removing the empty slot", async () => {
  const f = await startupFixture();
  expect(await startDisk(f.deps)).toMatchObject({ action: "restart" });
  expect(f.writes).toEqual(["add-key", "enroll", "restart"]);
  expect(f.facts().restartArgs).toEqual([
    "start",
    "reboot.target",
    "--job-mode=replace-irreversibly",
    "--no-block",
  ]);
  expect(f.facts().recordBeforeAdd).toBe(true);
  expect(f.facts().enrollmentArgs).toContain(
    "--tpm2-pcrs=5+7+8+9+15:sha256=0000000000000000000000000000000000000000000000000000000000000000",
  );
});
it("removes the empty slot after chip opening, while the later gate only reads", async () => {
  const f = await startupFixture({ chip: true });
  expect(await startDisk(f.deps)).toMatchObject({ action: "ready", emptyPassword: false });
  expect(f.writes).toEqual(["remove-empty"]);
  expect(await startDisk({ ...f.deps, checkOnly: true })).toMatchObject({
    action: "ready",
    emptyPassword: false,
  });
  expect(f.writes).toEqual(["remove-empty"]);
});
it.each([
  ["chip", ["0000000000000001"]],
  ["master", ["0000000000000001"]],
  ["master", ["0000000000000001", "0000000000000002"]],
])("continues a %s opening with enrolled master slots %j", async (opening, masterKeyIds) => {
  const f = await startupFixture({ chip: true, empty: false, opening, masterKeyIds });
  await expect(startDisk({ ...f.deps, checkOnly: true })).resolves.toMatchObject({
    action: "ready",
    openedBy: opening,
    emptyPassword: false,
  });
  expect(f.writes).toEqual([]);
});

it.each([
  ["chip", []],
  ["chip", [OLD_MASTER]],
  ["master", [OLD_MASTER]],
])(
  "starts with a second chip key for the other system: opened by %s, master keys %j",
  async (opening, masterKeyIds) => {
    const f = await readyDisk({ secondChip: true, opening, masterKeyIds });
    expect(await startDisk(f.deps)).toMatchObject({
      action: "ready",
      keySlots: 3 + masterKeyIds.length,
      tpmSlots: 2,
      masterSlots: masterKeyIds.length,
    });
    expect(f.writes).toEqual([]);
  },
);

it("reports the registers of every chip key", async () => {
  const f = await readyDisk({ secondChip: true });
  f.metadata.tokens[9]["tpm2-pcrs"] = [7];
  expect(await startDisk(f.deps)).toMatchObject({ tpmPcrs: [[5, 7, 8, 9, 15], [7]] });
});

it.each([
  { masterKeyIds: [] },
  { masterKeyIds: [null] },
  { masterKeyIds: ["0000000000000001"], masterBoxId: "" },
])("refuses manual opening without a valid master-slot token %j", async (token) => {
  const f = await startupFixture({ ...token, chip: true, empty: false, opening: "master" });
  await expect(startDisk({ ...f.deps, checkOnly: true })).rejects.toMatchObject({
    code: "disk_start.refused",
  });
});

const unlockedDisk = (options) => startupFixture({ notLocked: true, ...options });
const noRecoveryKey = (f) =>
  expect(fs.readdir(join(f.deps.hostRoot, "disk-recovery"))).rejects.toMatchObject({
    code: "ENOENT",
  });

it("starts a disk marked as not locked twice, changing nothing and asking for no restart", async () => {
  const f = await unlockedDisk();
  const before = JSON.stringify(f.metadata);
  const reports = [];
  for (const checkOnly of [false, true, false, true])
    expect(
      await startDisk({ ...f.deps, checkOnly, report: (value) => reports.push(value) }),
    ).toMatchObject({ action: "ready", notLocked: true, openedBy: "bootstrap", tpmSlots: 0 });
  expect(f.writes).toEqual([]);
  expect(reports.filter(({ operation }) => operation !== "luksDump")).toEqual([]);
  expect(JSON.stringify(f.metadata)).toBe(before);
  await noRecoveryKey(f);
});
it("says that an ordinary disk is not marked", async () => {
  const f = await readyDisk();
  expect(await startDisk(f.deps)).toMatchObject({ action: "ready", notLocked: false });
});
it("refuses a disk marked as not locked that has a chip key", async () => {
  const f = await unlockedDisk();
  f.metadata.keyslots[2] = {};
  f.metadata.tokens[4] = chipToken("2");
  await expect(startDisk(f.deps)).rejects.toMatchObject({ code: "disk_start.refused" });
  expect(f.writes).toEqual([]);
});
it("stops an unmarked disk whose chip enrolment fails, keeping its empty key", async () => {
  const f = await startupFixture();
  const command = f.deps.command;
  f.deps.command = async (name, args, secret) =>
    name === "systemd-cryptenroll" ? { status: 1, stdout: "" } : command(name, args, secret);
  await expect(startDisk(f.deps)).rejects.toMatchObject({ code: "disk_start.refused" });
  expect(f.writes).toEqual(["add-key"]);
  expect(Object.keys(f.metadata.keyslots)).toEqual(["0", "1"]);
  await expect(startDisk({ ...f.deps, checkOnly: true })).rejects.toMatchObject({
    code: "disk_start.refused",
  });
});

it("the read-only gate refuses bootstrap without enrolling or removing slots", async () => {
  const f = await startupFixture();
  await expect(startDisk({ ...f.deps, checkOnly: true })).rejects.toMatchObject({
    code: "disk_start.refused",
  });
  expect(f.writes).toEqual([]);
});
it("keeps the empty slot when the retained-key record cannot be read", async () => {
  const f = await startupFixture({ chip: true, record: false });
  await expect(startDisk(f.deps)).rejects.toMatchObject({ code: "disk_recovery.refused" });
  expect(f.writes).toEqual([]);
});

it.each(["chip", "bootstrap", "master"])(
  "reads the protected %s opening marker",
  async (openedBy) => {
    const path = join(hostRoot, `opening-${openedBy}`);
    await fs.writeFile(path, `${openedBy}\n`, { mode: 0o600 });
    expect(await readDiskOpening({ path, ownerUid: process.getuid() })).toBe(openedBy);
  },
);
it.each(["public", "other-owner"])("refuses a %s opening marker", async (kind) => {
  const path = join(hostRoot, `opening-${kind}`);
  await fs.writeFile(path, "chip\n", { mode: kind === "public" ? 0o644 : 0o600 });
  await expect(
    readDiskOpening({ path, ownerUid: process.getuid() + (kind === "other-owner" ? 1 : 0) }),
  ).rejects.toMatchObject({ code: "disk_start.refused" });
});

const SLOT_ACCEPTED = '{"ok":true}\n';
const SLOT_REFUSED = '{"ok":false,"reason":"host_failed"}\n';

function changeMasterSlot(f, retire = false, change = {}, host = {}) {
  const line = `disk.master_slot ${JSON.stringify({
    boxId: MASTER_BOX,
    masterKeyId: NEW_MASTER,
    diskKey: "23".repeat(32),
    retire,
    currentMasterKeyId: null,
    ...change,
    actor: { source: "server" },
  })}`;
  return handleDiskRequest(line, {
    run: async (name, args, input) => (await f.deps.command(name, args, input)).stdout,
    disk: f.deps,
    ...host,
  });
}

it("lets disk enrolment commands share a longer budget than a name-tag write", async () => {
  const f = await readyDisk({ masterKeyIds: [OLD_MASTER] });
  let time = 0;
  const timeouts = [];
  const host = {
    run: undefined,
    now: () => time,
    exec: (_name, [operation, action], { timeout }) => {
      timeouts.push(timeout);
      if (operation === "luksDump") return JSON.stringify(f.metadata);
      if (operation !== "token" || action !== "import") throw new Error("unexpected command");
      time += 15000;
      return "";
    },
  };
  expect(await changeMasterSlot(f, false, {}, host)).toBe('{"ok":true}\n');
  expect(timeouts).toEqual([50000, 50000, 35000]);
});

it("enrols the new master slot before retiring only the old numbered master slot", async () => {
  const f = await readyDisk({ masterKeyIds: [OLD_MASTER] });
  expect(await changeMasterSlot(f, true)).toBe(SLOT_REFUSED);
  expect(await changeMasterSlot(f)).toBe(SLOT_ACCEPTED);
  expect(await changeMasterSlot(f)).toBe(SLOT_ACCEPTED);
  expect(f.writes).toEqual(["add-key"]);
  expect(f.metadata.tokens[2]).toMatchObject({
    type: "waitron-master-key",
    keyslots: ["0"],
    boxId: MASTER_BOX,
    masterKeyId: NEW_MASTER,
  });
  expect(Object.keys(f.metadata.keyslots)).toEqual(["0", "1", "2", "3"]);
  expect(await startDisk(f.deps)).toMatchObject({ action: "ready", masterSlots: 2 });
  expect(await changeMasterSlot(f, true)).toBe('{"ok":true}\n');
  expect(Object.keys(f.metadata.keyslots)).toEqual(["0", "1", "2"]);
  expect(f.metadata.tokens[1]).toBeUndefined();
  expect(f.metadata.tokens[0]).toMatchObject({ type: "systemd-tpm2", keyslots: ["2"] });
  expect(await changeMasterSlot(f, true)).toBe('{"ok":true}\n');
});

it.each([
  ["retire older master keys", true],
  ["add a master key that is already bound", false],
])("refuses to %s with a key that does not open its slot", async (_name, retire) => {
  const f = await readyDisk({ masterKeyIds: [OLD_MASTER] });
  expect(await changeMasterSlot(f)).toBe(SLOT_ACCEPTED);
  const before = JSON.stringify(f.metadata);
  expect(await changeMasterSlot(f, retire, { diskKey: "45".repeat(32) })).toBe(SLOT_REFUSED);
  expect(JSON.stringify(f.metadata)).toBe(before);
  expect(f.writes).toEqual(["add-key"]);
  expect(await changeMasterSlot(f, retire)).toBe(SLOT_ACCEPTED);
});

it("adds, rotates and retires the master key of a disk that is not locked", async () => {
  const f = await unlockedDisk();
  const unchanged = async (masterSlots) => {
    expect(f.metadata.tokens[0]).toEqual(DISK_NOT_LOCKED);
    expect(f.metadata.keyslots).toHaveProperty("0");
    expect(await startDisk(f.deps)).toMatchObject({
      action: "ready",
      notLocked: true,
      masterSlots,
    });
    await noRecoveryKey(f);
  };
  const old = { masterKeyId: OLD_MASTER };
  expect(await changeMasterSlot(f, false, old)).toBe(SLOT_ACCEPTED);
  expect(await changeMasterSlot(f, true, old)).toBe(SLOT_ACCEPTED);
  await unchanged(1);
  expect(await changeMasterSlot(f, false, { currentMasterKeyId: OLD_MASTER })).toBe(SLOT_ACCEPTED);
  await unchanged(2);
  expect(await changeMasterSlot(f, true)).toBe(SLOT_ACCEPTED);
  await unchanged(1);
  expect(Object.keys(f.metadata.keyslots)).toEqual(["0", "2"]);
  expect(Object.values(f.metadata.tokens).map(({ masterKeyId }) => masterKeyId)).toEqual([
    undefined,
    NEW_MASTER,
  ]);
});

it("replaces an abandoned setup's key on a disk that is not locked", async () => {
  const f = await unlockedDisk({ masterKeyIds: [OLD_MASTER, "3434567890abcdef"] });
  const change = { currentMasterKeyId: OLD_MASTER };
  expect(await changeMasterSlot(f, false, change)).toBe(SLOT_ACCEPTED);
  expect(Object.values(f.metadata.tokens)).toContainEqual(DISK_NOT_LOCKED);
  expect(await startDisk(f.deps)).toMatchObject({ action: "ready", masterSlots: 2 });
});

it.each([
  [
    "a chip key",
    (f) => {
      f.metadata.keyslots[2] = {};
      f.metadata.tokens[4] = chipToken("2");
    },
  ],
  ["a second key that nothing names", (f) => (f.metadata.keyslots[7] = {})],
  ["no key but the master key", (f) => delete f.metadata.keyslots[0]],
])(
  "refuses to change the master key of a disk marked as not locked with %s",
  async (_name, spoil) => {
    const f = await unlockedDisk({ masterKeyIds: [OLD_MASTER] });
    spoil(f);
    const before = JSON.stringify(f.metadata);
    expect(await changeMasterSlot(f)).toBe(SLOT_REFUSED);
    expect(JSON.stringify(f.metadata)).toBe(before);
  },
);

it("refuses to change the master key when the empty key no longer opens the marked disk", async () => {
  const f = await unlockedDisk({ empty: false });
  f.metadata.keyslots[0] = {};
  expect(await changeMasterSlot(f)).toBe(SLOT_REFUSED);
  expect(f.writes).toEqual([]);
});

it("refuses to change the master key of an unmarked disk that has no chip key", async () => {
  const f = await startupFixture({ record: true });
  expect(await changeMasterSlot(f)).toBe(SLOT_REFUSED);
  expect(f.writes).toEqual([]);
});

it.each(["bootstrap", "chip"])(
  "adds no chip key to a disk marked as not locked that records a %s opening",
  async (opening) => {
    const f = await unlockedDisk({ opening });
    const readFile = async () => "0".repeat(64);
    await expect(
      changeOtherChipKey(
        { registers: { 8: "a".repeat(64), 9: "b".repeat(64) } },
        { ...f.deps, readFile, locked: (work) => work() },
      ),
    ).rejects.toMatchObject({ code: "disk_start.refused" });
    expect(f.writes).toEqual([]);
  },
);

it("refuses a header whose master token names the chip's slot", async () => {
  const f = await readyDisk({ masterKeyIds: [OLD_MASTER] });
  f.metadata.tokens[1].keyslots = ["2"];
  expect(await changeMasterSlot(f)).toBe(SLOT_REFUSED);
  expect(f.writes).toEqual([]);
});

it("changing the master key keeps both chip keys", async () => {
  const f = await readyDisk({ secondChip: true, masterKeyIds: [OLD_MASTER] });
  const expectBothChipKeys = () => {
    expect(f.metadata.tokens[0]).toEqual(chipToken("2"));
    expect(f.metadata.tokens[9]).toEqual(chipToken("9"));
    expect(Object.keys(f.metadata.keyslots)).toEqual(expect.arrayContaining(["2", "9"]));
  };
  expect(await changeMasterSlot(f)).toBe(SLOT_ACCEPTED);
  expectBothChipKeys();
  expect(await startDisk(f.deps)).toMatchObject({ action: "ready", tpmSlots: 2, masterSlots: 2 });
  expect(await changeMasterSlot(f, true)).toBe(SLOT_ACCEPTED);
  expectBothChipKeys();
  expect(Object.keys(f.metadata.keyslots)).toEqual(["0", "1", "2", "9"]);
  expect(await startDisk(f.deps)).toMatchObject({ action: "ready", tpmSlots: 2, masterSlots: 1 });
});

it.each([
  ["three chip keys", { 0: ["2"], 8: ["8"], 9: ["9"] }],
  ["two chip keys on one slot", { 0: ["2"], 9: ["2"] }],
  ["a chip key on two slots", { 0: ["2"], 9: ["2", "9"] }],
])("refuses to change the master key with %s", async (_name, chips) => {
  const f = await readyDisk({ masterKeyIds: [OLD_MASTER] });
  for (const [tokenId, keyslots] of Object.entries(chips)) {
    f.metadata.tokens[tokenId] = chipToken(...keyslots);
    for (const slot of keyslots) f.metadata.keyslots[slot] = {};
  }
  expect(await changeMasterSlot(f)).toBe(SLOT_REFUSED);
  expect(f.writes).toEqual([]);
});

it("boots after power is lost between adding the master slot and binding its token", async () => {
  const f = await readyDisk({ masterKeyIds: [NEW_MASTER], pending: true });
  expect(await startDisk(f.deps)).toMatchObject({ action: "ready", masterSlots: 1 });
  expect(await changeMasterSlot(f)).toBe('{"ok":true}\n');
  expect(f.metadata.tokens[1]).toMatchObject({ keyslots: ["3"], masterKeyId: NEW_MASTER });
  expect(Object.keys(f.metadata.keyslots)).toEqual(["1", "2", "3"]);
});

it.each([{ bindFails: true }, { verifyFails: true }])(
  "refuses to publish a slot when its verification fails %j",
  async (failure) => {
    const f = await readyDisk({ masterKeyIds: [OLD_MASTER], ...failure });
    expect(await changeMasterSlot(f)).toBe('{"ok":false,"reason":"host_failed"}\n');
    expect(f.metadata.tokens[1]).toMatchObject({ keyslots: ["3"], masterKeyId: OLD_MASTER });
    expect(Object.keys(f.metadata.keyslots)).toEqual(["0", "1", "2", "3"]);
    expect(await startDisk(f.deps)).toMatchObject({ action: "ready", masterSlots: 2 });
  },
);

it.each(["key change", "same key on a different box"])(
  "keeps the published box and key when enrolling after %s",
  async (kind) => {
    const otherBox = "00000000-0000-4000-8000-000000000002";
    const abandoned = {
      boxId: kind === "same key on a different box" ? otherBox : MASTER_BOX,
      masterKeyId: kind === "same key on a different box" ? OLD_MASTER : "3434567890abcdef",
    };
    const f = await readyDisk({
      masterKeyIds: [abandoned.masterKeyId, OLD_MASTER],
      masterBoxIds: [abandoned.boxId, MASTER_BOX],
    });
    expect(await changeMasterSlot(f, false, { currentMasterKeyId: OLD_MASTER })).toBe(
      '{"ok":true}\n',
    );
    expect(f.metadata.tokens[2]).toMatchObject({
      boxId: MASTER_BOX,
      masterKeyId: OLD_MASTER,
      keyslots: ["4"],
    });
    expect(Object.values(f.metadata.tokens)).not.toContainEqual(expect.objectContaining(abandoned));
    expect(Object.values(f.metadata.tokens)).toContainEqual(
      expect.objectContaining({ boxId: MASTER_BOX, masterKeyId: NEW_MASTER }),
    );
    expect(Object.keys(f.metadata.keyslots)).toEqual(["0", "1", "2", "4"]);
    expect(await startDisk(f.deps)).toMatchObject({ action: "ready", masterSlots: 2 });
  },
);

it("keeps both inherited keys if reset happens before commit or after a cleanup refusal", async () => {
  const f = await readyDisk({ masterKeyIds: [OLD_MASTER] });
  f.metadata.tokens[1].published = 1;
  expect(await changeMasterSlot(f, false, { currentMasterKeyId: OLD_MASTER })).toBe(SLOT_ACCEPTED);
  expect(f.metadata.tokens[2].published).toBe(2);
  const beforeCommit = JSON.parse(JSON.stringify(f.metadata));
  const command = f.deps.command;
  const disk = {
    ...f.deps,
    command: async (name, args, secret) =>
      args[0] === "luksKillSlot" ? { status: 1, stdout: "" } : command(name, args, secret),
  };
  expect(await changeMasterSlot(f, true, { diskKey: null }, { disk })).toBe(SLOT_REFUSED);
  expect(f.metadata).toEqual(beforeCommit);
  const boxId = "00000000-0000-4000-8000-000000000003";
  const setup = { boxId, currentMasterKeyId: "fresh-setup" };
  expect(await changeMasterSlot(f, false, { ...setup, masterKeyId: "3434567890abcdef" })).toBe(
    SLOT_ACCEPTED,
  );
  const nextSetup = { ...setup, boxId: "00000000-0000-4000-8000-000000000004" };
  expect(await changeMasterSlot(f, false, nextSetup)).toBe(SLOT_REFUSED);
  const successor = { boxId, masterKeyId: "5656567890abcdef" };
  expect(await changeMasterSlot(f, false, { ...setup, ...successor })).toBe(SLOT_ACCEPTED);
  expect(f.metadata.tokens[1]).toMatchObject({ masterKeyId: OLD_MASTER, keyslots: ["3"] });
  expect(f.metadata.tokens[2]).toMatchObject({ masterKeyId: NEW_MASTER, keyslots: ["0"] });
  expect(await startDisk(f.deps)).toMatchObject({ action: "ready", masterSlots: 3 });
  expect(await changeMasterSlot(f, true, successor)).toBe(SLOT_ACCEPTED);
  expect(Object.keys(f.metadata.keyslots)).toEqual(["1", "2", "4"]);
});

it("accepts a fourth try at going live after three cut short with their slot added, each cleaned up by the next", async () => {
  const f = await readyDisk({ masterKeyIds: [OLD_MASTER] });
  const practice = { boxId: MASTER_BOX, masterKeyId: OLD_MASTER };
  const boxIds = () => Object.values(f.metadata.tokens).flatMap(({ boxId }) => boxId ?? []);
  for (const last of ["3", "4", "5", "6"]) {
    const boxId = MASTER_BOX.slice(0, -1) + last;
    const live = {
      boxId,
      masterKeyId: `${last}434567890abcdef`,
      currentMasterKeyId: "fresh-setup",
    };
    expect(await changeMasterSlot(f, true, { ...practice, diskKey: null })).toBe(SLOT_ACCEPTED);
    expect(boxIds()).toEqual([MASTER_BOX]);
    expect(await changeMasterSlot(f, false, live)).toBe(SLOT_ACCEPTED);
    expect(boxIds()).toEqual([MASTER_BOX, boxId]);
  }
  expect(await startDisk(f.deps)).toMatchObject({ action: "ready", masterSlots: 2 });
});

it("retires an old box slot with the same master-key ID after the restored slot is verified", async () => {
  const f = await readyDisk({
    masterKeyIds: [NEW_MASTER, NEW_MASTER],
    masterBoxIds: ["00000000-0000-4000-8000-000000000002", MASTER_BOX],
  });
  expect(await changeMasterSlot(f, true, { diskKey: null })).toBe('{"ok":true}\n');
  expect(f.metadata.tokens[1]).toBeUndefined();
  expect(f.metadata.tokens[2]).toMatchObject({
    keyslots: ["4"],
    masterKeyId: NEW_MASTER,
    boxId: MASTER_BOX,
  });
  expect(Object.keys(f.metadata.keyslots)).toEqual(["1", "2", "4"]);
});

// Registers and policy hashes as swtpm and systemd-cryptenroll 257 gave them for five registers.
const RUNNING_REGISTERS = {
  5: "E5E4A86C9B46E6951E1516BD3F360B52A2084352AD28FBE82BB51789708B9B07",
  7: "21C90DE40214D1A712F82BAB62718B5159A9F3406942217530F8DCCC23981199",
  8: "C4DAC65F1911C0B8469643D7548786BC7A5A55696705F56B8137585EA2D57B47",
  9: "7D875048A47A5DB0A34E80E985109E983392041A2A596E2F425A09F673F89B88",
};
const RUNNING_POLICY = "6ef0c0a0ae761914602e2cc6d9b5b2d2d75a386dd13c33e8127a19cafb624f88";
const OTHER_POLICY = "9bd9b3122182b4de609547ef1257e3a791bf8f0a9573e252ecc07f0ddcf90293";
const OTHER_REGISTERS = { 8: "a".repeat(64), 9: "b".repeat(64) };
const systemKey = (slot, policy) => ({ ...chipToken(slot), "tpm2-policy-hash": policy });

const changeNote = (...keep) => ({ type: "waitron-chip-key-change", keyslots: [], keep });
const notesOf = ({ metadata }) =>
  Object.values(metadata.tokens).filter(({ type }) => type === "waitron-chip-key-change");

/** The other system's key sits in slot 0, the number systemd-cryptenroll picks again. */
async function twoSystems({ running = "2", other = "0", ...options } = {}) {
  const f = await readyDisk(options);
  delete f.metadata.keyslots[2];
  delete f.metadata.tokens[0];
  f.metadata.keyslots[running] = {};
  f.metadata.tokens[5] = systemKey(running, RUNNING_POLICY);
  if (other !== null) {
    f.metadata.keyslots[other] = {};
    f.metadata.tokens[6] = systemKey(other, OTHER_POLICY);
  }
  const changes = [];
  const reads = [];
  // `cut` counts down the changing commands; "half" stops the enrolment before its token.
  const state = { cut: undefined, locks: 0, adds: true, fails: undefined };
  const command = f.deps.command;
  const apply = async (name, args, secret) => {
    if (name !== "systemd-cryptenroll") return command(name, args, secret);
    if (!state.adds) return { status: 0, stdout: "" };
    const slot = String([0, 1, 2, 3, 4, 5].find((n) => !Object.hasOwn(f.metadata.keyslots, n)));
    f.metadata.keyslots[slot] = {};
    if (state.cut === "half") throw new Error("power cut");
    f.metadata.tokens[7] = systemKey(slot, OTHER_POLICY);
    return { status: 0, stdout: "" };
  };
  f.deps.command = async (name, args, secret) => {
    const changed = { token: `token ${args[1]}`, luksKillSlot: "luksKillSlot" }[args[0]] ?? name;
    if (args[0] === "luksDump") reads.push(changed);
    if (changed === "cryptsetup") return command(name, args, secret);
    changes.push({ changed, args, notes: notesOf(f), locks: state.locks });
    if (state.fails === changed) return { status: 1, stdout: "" };
    const answer = await apply(name, args, secret);
    if (typeof state.cut === "number" && --state.cut === 0) throw new Error("power cut");
    return answer;
  };
  f.deps.locked = async (work) => {
    state.locks += 1;
    try {
      return await work();
    } finally {
      state.locks -= 1;
    }
  };
  const readFile = async (path) =>
    `${RUNNING_REGISTERS[/^\/sys\/class\/tpm\/tpm0\/pcr-sha256\/(\d+)$/.exec(path)[1]]}\n`;
  const change = (registers = OTHER_REGISTERS) =>
    changeOtherChipKey({ registers }, { ...f.deps, readFile });
  return { ...f, state, changes, reads, change };
}
const header = (f) => JSON.parse(JSON.stringify(f.metadata));
const REFUSED = { code: "disk_start.refused" };

it.each([
  ["one chip key", null, []],
  ["two chip keys", "0", ["luksKillSlot", "token remove"]],
])("notes the slots it keeps before it changes a key: %s", async (_name, other, removal) => {
  const f = await twoSystems({ other });
  await f.change();
  expect(f.changes.map(({ changed }) => changed)).toEqual([
    "token import",
    ...removal,
    "systemd-cryptenroll",
    "token remove",
  ]);
  for (const { notes } of f.changes.slice(1)) expect(notes).toEqual([changeNote("1", "2")]);
  expect(f.changes.every(({ locks }) => locks === 1)).toBe(true);
  expect(notesOf(f)).toEqual([]);
});

it.each([
  { running: "2", other: "0" },
  { running: "0", other: "2" },
])("wipes only the key that is not the running system's: %j", async (slots) => {
  const f = await twoSystems({ ...slots, masterKeyIds: [OLD_MASTER] });
  const before = header(f);
  await f.change();
  const [, kill, , enrol] = f.changes;
  expect(kill.args.at(-1)).toBe(slots.other);
  expect(enrol.args).toContain(
    `--tpm2-pcrs=5+7+8:sha256=${OTHER_REGISTERS[8]}+9:sha256=${OTHER_REGISTERS[9]}+15:sha256=${"0".repeat(64)}`,
  );
  delete before.tokens[6];
  before.tokens[7] = systemKey(slots.other, OTHER_POLICY);
  expect(f.metadata.tokens).toEqual(before.tokens);
  expect(await startDisk(f.deps)).toMatchObject({ action: "ready", tpmSlots: 2, masterSlots: 1 });
});

it.each([
  ["neither key fits this start", (f) => (f.metadata.tokens[5] = systemKey("2", "0".repeat(64)))],
  [
    "the only key does not fit this start",
    (f) => {
      delete f.metadata.keyslots[0];
      delete f.metadata.tokens[6];
      f.metadata.tokens[5] = systemKey("2", OTHER_POLICY);
    },
  ],
  ["both keys fit this start", (f) => (f.metadata.tokens[6] = systemKey("0", RUNNING_POLICY))],
  ["the master key opened the disk", (f) => (f.deps.openedBy = async () => "master")],
  [
    "a master key has only reserved its slot",
    (f) => (f.metadata.tokens[1] = { ...f.metadata.tokens[1], keyslots: [], slot: "3" }),
  ],
])("changes no chip key when %s", async (_name, spoil) => {
  const f = await twoSystems({ masterKeyIds: [OLD_MASTER] });
  spoil(f);
  const before = header(f);
  await expect(f.change()).rejects.toMatchObject(REFUSED);
  expect(f.metadata).toEqual(before);
});

it("changes no chip key for a register value that is not a sha256 value", async () => {
  const f = await twoSystems();
  await expect(f.change({ ...OTHER_REGISTERS, 9: "b" })).rejects.toMatchObject(REFUSED);
  expect(f.changes).toEqual([]);
});

it("reports a chip key that the tool says it added and did not", async () => {
  const f = await twoSystems({ other: null });
  f.state.adds = false;
  await expect(f.change()).rejects.toMatchObject(REFUSED);
});

const cutOff = async (cut, options) => {
  const f = await twoSystems(options);
  f.state.cut = cut;
  await expect(f.change()).rejects.toThrow();
  expect(f.state.cut).toBe(cut === "half" ? "half" : 0);
  f.state.cut = undefined;
  f.changes.length = 0;
  return f;
};

describe.each([
  ["without a master key", []],
  ["with a master key", [OLD_MASTER]],
])("a change cut off by a power cut, %s", (_name, masterKeyIds) => {
  const ready = { action: "ready", masterSlots: masterKeyIds.length };

  it.each([1, 2, 3, "half", 4, 5])(
    "after its command %s: the box starts, and the next change succeeds",
    async (cut) => {
      const f = await cutOff(cut, { masterKeyIds });
      const { tpmSlots } = await startDisk(f.deps);
      expect(tpmSlots).toBe({ 1: 2, 4: 2, 5: 2 }[cut] ?? 1);
      expect(f.metadata.tokens[5]).toEqual(systemKey("2", RUNNING_POLICY));
      expect(notesOf(f)).toEqual([]);
      await f.change();
      expect(await startDisk(f.deps)).toMatchObject({ ...ready, tpmSlots: 2 });
    },
  );

  it.each([
    [2, 1],
    [2, 2],
    ["half", 1],
    ["half", 2],
  ])("after its command %s, and its repair after command %i", async (cut, repairCut) => {
    const f = await cutOff(cut, { masterKeyIds });
    f.state.cut = repairCut;
    await startDisk(f.deps);
    expect(f.state.cut).toBe(0);
    f.state.cut = undefined;
    expect(await startDisk(f.deps)).toMatchObject({ ...ready, tpmSlots: 1 });
    expect(notesOf(f)).toEqual([]);
  });
});

describe.each([
  ["a slot added without its token", "half", "luksKillSlot", "disk_recovery.refused"],
  ["a token left without its slot", 2, "token remove", "disk_start.refused"],
])("%s", (_name, cut, repair, code) => {
  it("is repaired by the next change, too", async () => {
    const f = await cutOff(cut);
    await f.change();
    expect(await startDisk(f.deps)).toMatchObject({ action: "ready", tpmSlots: 2 });
  });

  it("is refused when the master key opened the disk", async () => {
    const f = await cutOff(cut, { masterKeyIds: [OLD_MASTER] });
    f.deps.openedBy = async () => "master";
    await expect(startDisk(f.deps)).rejects.toMatchObject(REFUSED);
    expect(f.changes).toEqual([]);
  });

  it("is refused by the read-only gate, which changes nothing", async () => {
    const f = await cutOff(cut);
    await expect(startDisk({ ...f.deps, checkOnly: true })).rejects.toMatchObject(REFUSED);
    expect(f.changes).toEqual([]);
  });

  it("is reported when repaired, and refused and reported when it cannot be", async () => {
    const f = await cutOff(cut);
    const line = { command: "cryptsetup", operation: repair.split(" ")[0] };
    const report = vi.fn();
    f.state.fails = repair;
    await expect(startDisk({ ...f.deps, report })).rejects.toMatchObject(REFUSED);
    expect(report).toHaveBeenCalledWith({ ...line, status: 1 });
    expect(report).toHaveBeenCalledWith({ action: "repair-failed", code });
    f.state.fails = undefined;
    report.mockClear();
    await startDisk({ ...f.deps, report });
    expect(report).toHaveBeenCalledWith({ ...line, status: 0 });
    expect(report).not.toHaveBeenCalledWith(expect.objectContaining({ action: "repair-failed" }));
  });
});

it("starts a healthy disk whose leftover note cannot be cleared", async () => {
  const f = await twoSystems();
  f.metadata.tokens[8] = changeNote("1", "2");
  f.state.fails = "token remove";
  expect(await startDisk(f.deps)).toMatchObject({ action: "ready", tpmSlots: 2 });
  expect(f.changes).toHaveLength(1);
});

it.each([
  ["no note", undefined, 2],
  ["a note", changeNote("1", "2"), 3],
])("reads the header only as often as it needs: %s", async (_name, note, reads) => {
  const f = await twoSystems();
  if (note) f.metadata.tokens[8] = note;
  await startDisk(f.deps);
  expect(f.reads).toHaveLength(reads);
});

it("changes the master key beside a leftover note", async () => {
  const f = await twoSystems({ masterKeyIds: [OLD_MASTER] });
  f.metadata.tokens[8] = changeNote("1", "2", "3");
  expect(await changeMasterSlot(f)).toBe(SLOT_ACCEPTED);
  expect(await changeMasterSlot(f, true)).toBe(SLOT_ACCEPTED);
  expect(await startDisk(f.deps)).toMatchObject({ action: "ready", tpmSlots: 2, masterSlots: 1 });
});

it.each([
  ["one that cannot be read", [changeNote(1)]],
  ["two", [changeNote("1", "2"), changeNote("1", "2")]],
])("holds one note during a change that follows leftover notes: %s", async (_name, leftovers) => {
  const f = await twoSystems();
  for (const [index, note] of leftovers.entries()) f.metadata.tokens[8 + index] = note;
  await f.change();
  const { notes } = f.changes.find(({ changed }) => changed === "systemd-cryptenroll");
  expect(notes).toEqual([changeNote("1", "2")]);
  expect(notesOf(f)).toEqual([]);
});

const noted = changeNote("1", "2");
it.each([
  ["no note", [], { slots: ["4"] }],
  ["a note without its list", [{ ...noted, keep: "1" }], { slots: ["4"] }],
  ["a note whose list holds a number", [changeNote("1", "2", 3)], { slots: ["4"] }],
  ["a note whose list holds no slot number", [changeNote("1", "2", "32")], { slots: ["4"] }],
  ["two notes", [noted, noted], { slots: ["4"] }],
  ["a note that lists the slot", [changeNote("1", "2", "4")], { slots: ["4"] }],
  ["two slots", [noted], { slots: ["4", "6"] }],
  ["two tokens", [noted], { emptyTokens: 2 }],
  // The start counts a slot and a token as one whole key, and the running system's key is sound.
  ["a slot and a token", [noted], { slots: ["4"], emptyTokens: 1, starts: true }],
  ["a slot beside two whole keys", [noted], { other: "0", slots: ["4"] }],
  ["a token beside two whole keys", [noted], { other: "0", emptyTokens: 1 }],
  ["a running key without its token", [noted], { other: "0", lost: "5" }],
])(
  "removes nothing from a header that one cut-off change cannot have left: %s",
  async (_name, notes, { other = null, slots = [], emptyTokens = 0, lost, starts }) => {
    const f = await twoSystems({ other });
    for (const slot of slots) f.metadata.keyslots[slot] = {};
    for (let id = 10; id < 10 + emptyTokens; id += 1) f.metadata.tokens[id] = chipToken();
    for (const [index, note] of notes.entries()) f.metadata.tokens[20 + index] = note;
    delete f.metadata.tokens[lost];
    if (starts) await startDisk(f.deps);
    else await expect(startDisk(f.deps)).rejects.toMatchObject(REFUSED);
    await expect(f.change()).rejects.toMatchObject(REFUSED);
    expect(f.changes).toEqual([]);
  },
);

it.each([
  ["the running system's key", "2", false],
  ["the installer's slot", "1", false],
  ["a master-key slot", "3", false],
  ["a master-key slot that is only reserved", "3", true],
])("never removes a key that a note fails to list: %s", async (_name, missing, pending) => {
  const f = await twoSystems({ other: null, masterKeyIds: [OLD_MASTER], pending });
  const before = header(f);
  f.metadata.tokens[8] = changeNote(...["1", "2", "3"].filter((slot) => slot !== missing));
  expect(await startDisk(f.deps)).toMatchObject({ action: "ready", tpmSlots: 1, masterSlots: 1 });
  delete f.metadata.tokens[8];
  expect(f.metadata).toEqual(before);
});

/** Takes the same lock as the real tool, and gives up after one second. */
const fakeFlock = async (folder) => {
  await fs.writeFile(
    join(folder, "flock"),
    '#!/usr/bin/perl\nalarm 1;\nopen(my $file, "<&=", $ARGV[-1]) or exit 2;\nexit(flock($file, 2) ? 0 : 1);\n',
    { mode: 0o700 },
  );
  vi.stubEnv("PATH", folder);
};

it("holds the name-tag lock itself, not only while flock runs", async () => {
  const folder = mkdtempSync(join(hostRoot, "lock-"));
  await fakeFlock(folder);
  try {
    const inner = vi.fn();
    await withTagLock(() => expect(withTagLock(inner, { folder })).rejects.toMatchObject(REFUSED), {
      folder,
    });
    expect(inner).not.toHaveBeenCalled();
    expect(await withTagLock(async () => "done", { folder })).toBe("done");
  } finally {
    vi.unstubAllEnvs();
  }
});

it("lets a second caller in the same process wait for the lock", async () => {
  const folder = mkdtempSync(join(hostRoot, "lock-"));
  if (spawnSync("flock", ["--version"]).error) await fakeFlock(folder);
  try {
    const order = [];
    let inside;
    const entered = new Promise((resolve) => (inside = resolve));
    const first = withTagLock(
      async () => {
        inside();
        await sleep(300);
        order.push("first");
      },
      { folder },
    );
    await entered;
    await Promise.all([first, withTagLock(async () => order.push("second"), { folder })]);
    expect(order).toEqual(["first", "second"]);
  } finally {
    vi.unstubAllEnvs();
  }
});

it("refuses when the lock tool cannot run", async () => {
  const folder = mkdtempSync(join(hostRoot, "lock-"));
  vi.stubEnv("PATH", folder);
  try {
    await expect(withTagLock(async () => {}, { folder })).rejects.toMatchObject(REFUSED);
  } finally {
    vi.unstubAllEnvs();
  }
});

const masterConsole = fileURLToPath(
  new URL("../../deploy/box/dracut/95waitron/unlock-master.sh", import.meta.url),
);
const groupedMaster = "222A 5AT7 UZRS FT4B J48X R4T7 TP8N";
const wrongMaster = "KQGT VBZM 585J J38Q RUAX WS3N G9AX";

const masterHeader = {
  keyslots: { 3: {} },
  tokens: {
    1: {
      type: "waitron-master-key",
      keyslots: ["3"],
      boxId: "00000000-0000-4000-8000-000000000001",
    },
  },
};

function runConsole(codes, header = JSON.stringify(masterHeader), refusal = 2) {
  return spawnSync(
    "bash",
    [
      "-c",
      `
    exec 3>&1
    systemd-ask-password() {
      printf '%s' "$4" >&3
      [ "$1" = --timeout=0 ] && [ "$3" = --echo=yes ] || return 42
      IFS= read -r typed || return 43
      printf '%s\n' "$typed"
    }
    cryptsetup() {
      if [ "$1" = luksDump ]; then
        [ -n "$HEADER" ] || return 3
        printf '%s\n' "$HEADER"
      elif [ "$*" = 'open --type luks --key-slot 3 --key-file - fixture waitron-data' ]; then
        [ "$(cat)" = 'rdflcfut-rvdkftbg-unechrdh-rulfbgbu-vfgefjrn-blijtfjd-etfvccjl-lcvgukvj' ] && return 0
        echo "tool diagnostic" >&2
        return "$REFUSAL"
      else
        return 44
      fi
    }
    stty() { echo "stty $*" >&3; }
    sleep() { echo "sleep $*" >&3; exit 45; }
    . "$1"
    waitron_master_unlock fixture "$2"
  `,
      "sh",
      masterConsole,
      join(masterConsole, "..", "decode-master-key.awk"),
    ],
    {
      env: { ...process.env, HEADER: header, REFUSAL: String(refusal) },
      input: codes.length ? `${codes.join("\n")}\n` : "",
      encoding: "utf8",
      timeout: 5000,
    },
  );
}

const clearConsole = "\x1b[2J\x1b[3J\x1b[H";
it("accepts a grouped key after a typo and three rejected keys without rebooting or waiting", () => {
  const child = runConsole(["typo", wrongMaster, wrongMaster, wrongMaster, groupedMaster]);
  expect(child.status, child.stderr).toBe(0);
  const field = "Clave maestra / Master key:";
  expect(child.stdout.split(clearConsole)).toEqual([
    "",
    [
      "Waitron",
      "Waitron necesita la clave maestra para arrancar.",
      "Waitron needs the master key to start.",
      "Está en tu paquete de recuperación.",
      "It is in your recovery pack.",
      field,
    ].join("\n"),
    ...Array(4).fill("Clave maestra incorrecta. / Wrong master key.\n" + field),
    "",
  ]);
  expect(child.stderr).toBe("");
});

it.each([
  ["unreadable", "invalid"],
  ["missing slot", JSON.stringify({ ...masterHeader, keyslots: {} })],
  [
    "not locked",
    JSON.stringify({
      ...masterHeader,
      tokens: { ...masterHeader.tokens, 2: { type: "waitron-disk-not-locked" } },
    }),
  ],
])("leaves only the disk failure on screen for %s metadata", (_, header) => {
  const child = runConsole([groupedMaster], header);
  expect(child.stdout).toBe(
    "stty -echo\n" +
      clearConsole +
      "Waitron\nWaitron no puede abrir el disco. / Waitron cannot open the disk.\nsleep infinity\n",
  );
  expect(child.status).toBe(45);
  expect(child.stderr).toBe("");
});

it("clears a cancelled key entry without claiming the disk cannot open", () => {
  const child = runConsole([]);
  expect(child.status).toBe(1);
  expect(child.stdout.endsWith("Master key:" + clearConsole)).toBe(true);
});

it("returns to the startup hook for a tool failure instead of declaring the disk unusable", () => {
  const child = runConsole([wrongMaster], undefined, 4);
  expect(child.status).toBe(1);
  expect(child.stdout.endsWith("Master key:" + clearConsole)).toBe(true);
  expect(child.stderr).toBe("");
});

it("returns to the startup hook if the header command itself fails", () => {
  const child = runConsole([], "");
  expect(child.status).toBe(1);
  expect(child.stdout).toBe("");
});
