import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { AppError } from "@waitron/shared";
import { STOP_MARK_FILE } from "@waitron/store";
import {
  clearReplacementMark,
  hasReplacementMark,
  readPreviousStop,
  writeRestartMark,
} from "./stop-mark.js";

let dir: string;
let stateDir: string;
let logged: unknown[][];
const log = (...entry: unknown[]) => {
  logged.push(entry);
};
const noHolder = () => null;
const held = async () => ({ release: () => {} });

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "stop-mark-"));
  stateDir = join(dir, "state");
  await mkdir(stateDir);
  logged = [];
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

it("passes on a replacement mark it cannot look for", async () => {
  const notAFolder = join(dir, "file");
  await writeFile(notAFolder, "");

  await expect(hasReplacementMark(notAFolder)).rejects.toMatchObject({ code: "ENOTDIR" });
  await expect(clearReplacementMark(notAFolder)).rejects.toMatchObject({ code: "ENOTDIR" });
});

it("reads no restart from a mark it cannot read, and logs it", async () => {
  await mkdir(join(stateDir, STOP_MARK_FILE));

  expect(
    await readPreviousStop({ stateDir, venueDir: dir }, log as never, held as never, noHolder),
  ).toEqual({ restart: false, heartbeatAt: null });
  expect(logged[0]).toEqual(["warn", "server.stop_mark_unreadable"]);
});

it("reads no restart and keeps the mark while another process holds the venue folder", async () => {
  await writeRestartMark(stateDir);
  const inUse = async () => {
    throw new AppError("provisioning.database_in_use", { database: "venue" });
  };

  expect(
    await readPreviousStop({ stateDir, venueDir: dir }, log as never, inUse as never, noHolder),
  ).toEqual({ restart: false, heartbeatAt: null });
  expect(logged).toEqual([]);
  await expect(
    readPreviousStop({ stateDir, venueDir: dir }, log as never, held as never, noHolder),
  ).resolves.toEqual({ restart: true, heartbeatAt: null });
});

it("reads no restart and logs why when the venue folder cannot be locked", async () => {
  await writeRestartMark(stateDir);
  const broken = async () => {
    throw new AppError("storage.disk_full", {});
  };

  expect(
    await readPreviousStop({ stateDir, venueDir: dir }, log as never, broken as never, noHolder),
  ).toEqual({ restart: false, heartbeatAt: null });
  expect(logged).toEqual([
    ["warn", "server.stop_mark_unreadable", { errorCode: "storage.disk_full" }],
  ]);
});
