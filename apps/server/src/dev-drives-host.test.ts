import { Socket } from "node:net";
import { TLSSocket } from "node:tls";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { backupArchiveKey } from "./backup-keys.js";
import { createHostPlaces } from "./box-host-api.js";
import { devDrivesHost } from "./dev-drives-host.js";
import type { DriveHost } from "./drive-backup-files.js";
import { mountSetup } from "./setup-api.js";

const sockets: TLSSocket[] = [];
afterEach(() => {
  for (const socket of sockets.splice(0)) socket.destroy();
});
function tls() {
  const socket = new TLSSocket(new Socket());
  sockets.push(socket);
  return { incoming: { socket } };
}

const LIST = { method: "POST", headers: { "content-type": "application/json" }, body: "{}" };

function realHost(): DriveHost {
  return {
    requests: {
      storageList: vi.fn(async () => ({ available: false as const, reason: "timeout" as const })),
      storageRelease: vi.fn(async () => ({ available: true as const, released: 0 })),
    },
    places: createHostPlaces(),
  };
}

async function folder() {
  const root = await mkdtemp(join(tmpdir(), "dev-drives-"));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const name = backupArchiveKey(new Date("2026-06-01T10:00:00Z"), {
    nodeId: "d0000000-0000-4000-8000-000000000001",
  });
  await mkdir(join(root, "sda1", "backups"), { recursive: true });
  await writeFile(join(root, "sda1", "backups", name), Uint8Array.from([1, 2, 3]));
  await mkdir(join(root, "sdb"));
  return { root, name };
}

it("in development mode a folder stands in for the drives", async () => {
  const { root, name } = await folder();
  const real = realHost();
  const drives = devDrivesHost(true, { WAITRON_DEV_DRIVES_DIR: root }, real);
  const app = new Hono();
  mountSetup(app, { environment: "preproduction", drives }, () => {});

  const listed = await app.request("/setup-api/recovery/drives", LIST, tls());
  expect(listed.status).toBe(200);
  expect(await listed.json()).toEqual({
    drives: [
      { drive: "sda1", fileSystem: "other", readable: true },
      { drive: "sdb", fileSystem: "other", readable: true },
    ],
    files: [
      { drive: "sda1", path: `backups/${name}`, size: 3, takenAt: "2026-06-01T10:00:00.000Z" },
    ],
  });
  expect(drives.root).toBe(root);
  expect(await drives.requests.storageRelease({ source: "server" })).toEqual({
    available: true,
    released: 0,
  });
  expect(real.requests.storageList).not.toHaveBeenCalled();
  expect(real.requests.storageRelease).not.toHaveBeenCalled();
});

it("a subfolder whose name is not a drive name is not listed", async () => {
  const { root } = await folder();
  await mkdir(join(root, "backups"));
  await mkdir(join(root, "sda1234"));
  await writeFile(join(root, "sdc"), "a file, not a folder");
  const drives = devDrivesHost(true, { WAITRON_DEV_DRIVES_DIR: root }, realHost());
  expect(await drives.requests.storageList({ source: "server" })).toEqual({
    available: true,
    drives: [
      { drive: "sda1", fileSystem: "other", readable: true },
      { drive: "sdb", fileSystem: "other", readable: true },
    ],
  });
});

it("the variable is ignored outside development mode, and an empty one counts as unset", async () => {
  const { root } = await folder();
  const real = realHost();
  expect(devDrivesHost(false, { WAITRON_DEV_DRIVES_DIR: root }, real)).toBe(real);
  expect(devDrivesHost(true, { WAITRON_DEV_DRIVES_DIR: "" }, real)).toBe(real);
  expect(devDrivesHost(true, {}, real)).toBe(real);
});

it("a folder that does not exist answers that the drives are unavailable, as the real host does", async () => {
  const { root } = await folder();
  const missing = join(root, "not-there");
  const drives = devDrivesHost(true, { WAITRON_DEV_DRIVES_DIR: missing }, realHost());
  expect(await drives.requests.storageList({ source: "server" })).toEqual({
    available: false,
    reason: "missing",
    detail: "ENOENT",
  });
  const app = new Hono();
  mountSetup(app, { environment: "preproduction", drives }, () => {});
  const listed = await app.request("/setup-api/recovery/drives", LIST, tls());
  expect(await listed.json()).toEqual({
    error: { code: "box_host.unavailable", params: { reason: "missing", detail: "ENOENT" } },
  });
});
