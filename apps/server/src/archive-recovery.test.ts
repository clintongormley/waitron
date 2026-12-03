import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { masterKeyId } from "@waitron/credentials";
import { TEST_MASTER_KEY, TEST_SEALING_KEY } from "../test/bucket-restore-command.js";
import { openArchiveRecovery } from "./archive-recovery.js";
import { sealNodeState } from "./sealed-state.js";
import { WRONG_MASTER_KEY } from "./testing/master-key.js";

const SOURCE = "source-1";
const testKeyId = masterKeyId(TEST_SEALING_KEY).toString("hex");
const bytes = new TextEncoder().encode("x");
let databasePath: string;
let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "archive-recovery-"));
  databasePath = join(dir, "missing.db");
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const open = (packet: Uint8Array, masterKey?: string) =>
  openArchiveRecovery(packet, undefined, SOURCE, databasePath, {
    skipSecrets: false,
    ...(masterKey === undefined ? {} : { masterKey }),
  });

it("refuses bytes that are not a sealed packet as an invalid artifact naming why", async () => {
  await expect(open(new Uint8Array(3), TEST_MASTER_KEY)).rejects.toMatchObject({
    code: "backup.artifact_invalid",
    params: { reason: "sealed_packet.malformed" },
  });
});

it("asks for the master key a packet was sealed to, unnamed when the copy cannot be read", async () => {
  const error = await open(sealNodeState([], TEST_SEALING_KEY)).catch((e: unknown) => e);

  expect(error).toMatchObject({
    code: "promotion.break_glass_invalid",
    params: { masterKeyId: testKeyId },
  });
  expect((error as { params: object }).params).not.toHaveProperty("keyName");
});

it("passes on a packet whose bytes were altered rather than taking it for another key's", async () => {
  const packet = sealNodeState([], TEST_SEALING_KEY);
  packet[packet.length - 1] ^= 1;

  await expect(open(packet, TEST_MASTER_KEY)).rejects.toMatchObject({
    code: "backup.artifact_invalid",
    params: { reason: "sealed_packet.unopenable" },
  });
});

it("refuses a sealed entry outside the recovery files", async () => {
  const packet = sealNodeState([{ name: "secrets/other.env", bytes }], TEST_SEALING_KEY);

  await expect(open(packet, TEST_MASTER_KEY)).rejects.toMatchObject({
    code: "restore.unsafe_entry_path",
    params: { name: "secrets/other.env" },
  });
});

it("refuses a sealed entry named twice", async () => {
  const entry = { name: "secrets/secrets.env", bytes };
  const packet = sealNodeState([entry, entry], TEST_SEALING_KEY);

  await expect(open(packet, TEST_MASTER_KEY)).rejects.toMatchObject({
    code: "restore.unsafe_entry_path",
    params: { name: "secrets/secrets.env" },
  });
});

it("refuses sealed state missing a recovery file", async () => {
  const packet = sealNodeState([{ name: "secrets/secrets.env", bytes }], TEST_SEALING_KEY);

  await expect(open(packet, TEST_MASTER_KEY)).rejects.toMatchObject({
    code: "restore.archive_incomplete",
    params: { missing: "secrets/tls/ca.crt" },
  });
});

it("asks for the right master key when another one is given", async () => {
  await expect(open(sealNodeState([], TEST_SEALING_KEY), WRONG_MASTER_KEY)).rejects.toMatchObject({
    code: "promotion.break_glass_invalid",
    params: { masterKeyId: testKeyId },
  });
});
