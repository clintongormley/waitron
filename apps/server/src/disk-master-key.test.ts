import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { encodeMasterKeyCode } from "@waitron/shared";
import { DISK_ROOT_DIR } from "@waitron/store";
import { createHostPlaces } from "./box-host-api.js";
import { boxHostRequests, type BoxHostRequests } from "./box-host-client.js";
import { diskMasterKeyWriter, repairDiskRoot, restoreDiskHost } from "./disk-master-key.js";
import { diskKeyId } from "./disk-root.js";
import { answer, closeFakeBoxHosts, fakeBoxHost, noBoxHostPath } from "./testing/fake-box-host.js";

const hostSocket = vi.hoisted(() => ({ path: "" }));
vi.mock("./box-host-client.js", async (original) => {
  const actual = await original<typeof import("./box-host-client.js")>();
  return {
    ...actual,
    boxHostRequests: (deps: Parameters<typeof actual.boxHostRequests>[0] = {}) => {
      if (hostSocket.path === "") throw new Error("no test box-host socket is set");
      return actual.boxHostRequests({ ...deps, socketPath: hostSocket.path });
    },
  };
});

const BOX_ID = "00000000-0000-4000-8000-000000000001";
const MASTER_KEY = Buffer.from("000102030405060708090a0b0c0d0e0f", "hex");
let stateDir: string;

beforeEach(async () => {
  stateDir = await mkdtemp(join(tmpdir(), "disk-master-key-"));
  hostSocket.path = noBoxHostPath();
});

afterEach(async () => {
  await closeFakeBoxHosts();
  await rm(stateDir, { recursive: true, force: true });
});

it("refuses to write the disk key through a host client that has no disk slot request", async () => {
  const withoutSlot: BoxHostRequests = { ...boxHostRequests(), diskMasterSlot: undefined };
  const write = diskMasterKeyWriter(withoutSlot, createHostPlaces());

  await expect(write(BOX_ID, MASTER_KEY, false)).rejects.toMatchObject({
    code: "box_host.unavailable",
    params: { reason: "unsupported", detail: "unknown_request" },
  });
});

it("writes nothing when the held disk root cannot be read for any reason but its absence", async () => {
  await mkdir(join(stateDir, DISK_ROOT_DIR, diskKeyId(MASTER_KEY)), { recursive: true });
  const write = vi.fn(async () => {});

  await expect(
    repairDiskRoot(stateDir, write, BOX_ID, encodeMasterKeyCode(MASTER_KEY)),
  ).rejects.toMatchObject({ code: "EISDIR" });
  expect(write).not.toHaveBeenCalled();
});

it("gives a USB-installed box a disk key writer and a restore key retirer that ask the box host to retire the key", async () => {
  const host = await fakeBoxHost(answer('{"ok":true}\n'));
  hostSocket.path = host.path;
  const disk = restoreDiskHost({ WAITRON_INSTALLATION_ORIGIN: "usb" });

  expect(disk.write).toEqual(expect.any(Function));
  await disk.retireRestoreDiskKey!(BOX_ID, diskKeyId(MASTER_KEY));
  expect(host.lines).toEqual([
    `disk.master_slot {"boxId":"${BOX_ID}","masterKeyId":"88286ca83ba00be7","diskKey":null,"retire":true,"currentMasterKeyId":null,"actor":{"source":"server"}}`,
  ]);
});

it("gives a development box no disk host", () => {
  expect(restoreDiskHost({ WAITRON_INSTALLATION_ORIGIN: "usb", WAITRON_ENV: "dev" })).toEqual({});
});
