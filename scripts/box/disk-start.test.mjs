import { spawnSync } from "node:child_process";
import { fileURLToPath, URL } from "node:url";
import { afterAll, describe, expect, it, vi } from "vitest";
import { mkdtempSync, lstatSync, realpathSync, readdirSync, rmSync } from "node:fs";
import * as fs from "node:fs/promises";
import { TextDecoder } from "node:util";
import { createDiskRecoveryStore } from "./disk-key.mjs";
import { handleTagWrite } from "./name-tag-host.mjs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  diskStartupAction,
  inspectEncryptedHostState,
  runDiskCommand,
  readDiskOpening,
  startDisk,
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
  const writes = [];
  let recordBeforeAdd = false,
    enrollmentArgs,
    restartArgs;
  const command = async (name, args, secret) => {
    if (args[0] === "luksDump") return { status: 0, stdout: JSON.stringify(metadata) };
    if (args.includes("--test-passphrase")) {
      const slot = args[args.indexOf("--key-slot") + 1];
      if (args.includes("--key-slot") && verifyFails && slot !== "1")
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
  return handleTagWrite(line, {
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

const masterConsole = fileURLToPath(
  new URL("../../deploy/box/dracut/95waitron/unlock-master.sh", import.meta.url),
);
const groupedMaster = "222A 5AT7 UZRS FT4B J48X R4T7 TP8N";
const wrongMaster = "KQGT VBZM 585J J38Q RUAX WS3N G9AX";

it.each([
  { codes: ["typo", wrongMaster, groupedMaster], status: 0 },
  { codes: [wrongMaster, wrongMaster, wrongMaster], status: 1 },
])("asks for a valid master key and counts only wrong keys: $status", ({ codes, status }) => {
  const child = spawnSync(
    "bash",
    [
      "-c",
      `
    systemd-ask-password() {
      [ "$1" = --timeout=0 ] && [ "$3" = --echo=yes ] || return 42
      IFS= read -r typed || return 43
      printf '%s\n' "$typed"
    }
    cryptsetup() {
      if [ "$1" = luksDump ]; then
        printf '%s\n' '{"keyslots":{"3":{}},"tokens":{"1":{"type":"waitron-master-key","keyslots":["3"],"boxId":"00000000-0000-4000-8000-000000000001"}}}'
      elif [ "$*" = 'open --type luks --key-slot 3 --key-file - fixture waitron-data' ]; then
        [ "$(cat)" = 'rdflcfut-rvdkftbg-unechrdh-rulfbgbu-vfgefjrn-blijtfjd-etfvccjl-lcvgukvj' ] && return 0
        return 2
      else
        return 44
      fi
    }
    sleep() { :; }
    . "$1"
    waitron_master_unlock fixture "$2"
  `,
      "sh",
      masterConsole,
      join(masterConsole, "..", "decode-master-key.awk"),
    ],
    {
      input: `${codes.join("\n")}\n`,
      encoding: "utf8",
      timeout: 5000,
    },
  );
  expect(child.stdout, child.stderr).toContain("Wrong key. Tries left: 2.");
  expect(child.stdout).toContain("Clave incorrecta. Intentos restantes: 2.");
  if (status === 0) {
    expect(child.stdout).toContain("Code mistyped. Tries left: 3.");
  } else {
    expect(child.stdout).toContain("Wrong key. Tries left: 1.");
    expect(child.stdout).toContain("Disk still locked. The box will restart.");
  }
  expect(child.status).toBe(status);
});
