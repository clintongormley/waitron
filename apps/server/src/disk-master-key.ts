import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { diskKey, diskRoot, masterKeyId, masterKeyMatches } from "@waitron/credentials";
import { readCurrentMasterKey, readCurrentMasterKeyCheck, type Database } from "@waitron/db";
import { AppError, decodeMasterKeyCode, readVariable } from "@waitron/shared";
import { DISK_ROOT_DIR, openBackupQuery } from "@waitron/store";
import { errnoOf } from "./errno.js";
import { diskKeyId, pruneDiskRoots, restoreDiskRoot, saveDiskRoot } from "./disk-root.js";
import { isDevMode } from "./config.js";
import { wrongMasterKey } from "./operation-authentication.js";
import { readCopyNode, type ValidatedArtifact } from "./restore.js";
import { askHost, createHostPlaces, type HostPlaces } from "./box-host-api.js";
import { boxHostRequests, type BoxHostRequests, type DiskMasterSlot } from "./box-host-client.js";
import "./errors.js";

export const DISK_HOST_STATUS = {
  "box_host.busy": 409,
  "box_host.unavailable": 409,
  "box_host.failed": 502,
} as const;

export type WriteDiskMasterKey = (
  boxId: string,
  masterKey: Uint8Array,
  retire: boolean,
  currentMasterKeyId?: string | null,
) => Promise<void>;

function askDiskSlot(host: BoxHostRequests, places: HostPlaces, slot: DiskMasterSlot) {
  const write = host.diskMasterSlot;
  if (write === undefined)
    throw new AppError("box_host.unavailable", {
      reason: "unsupported",
      detail: "unknown_request",
    });
  return askHost(places, () => write(slot), { busy: "box_host.busy" });
}

export function diskMasterKeyWriter(host: BoxHostRequests, places: HostPlaces): WriteDiskMasterKey {
  return async (boxId, masterKey, retire, currentMasterKeyId = null) => {
    const key = diskKey(masterKey, boxId);
    try {
      await askDiskSlot(host, places, {
        boxId,
        masterKeyId: diskKeyId(masterKey),
        diskKey: key.toString("hex"),
        retire,
        currentMasterKeyId,
      });
    } finally {
      key.fill(0);
    }
  };
}

export async function repairDiskRoot(
  stateDir: string,
  write: WriteDiskMasterKey | undefined,
  boxId: string,
  code: string,
): Promise<void> {
  if (write === undefined) return;
  const bytes = decodeMasterKeyCode(code);
  try {
    const id = diskKeyId(bytes);
    const held = await readFile(join(stateDir, DISK_ROOT_DIR, id)).catch((error: unknown) => {
      if (errnoOf(error) !== "ENOENT") throw error;
      return null;
    });
    if (held !== null) {
      const expected = diskRoot(bytes);
      const matches = held.equals(expected);
      held.fill(0);
      expected.fill(0);
      if (matches) return;
    }
    await write(boxId, bytes, false, id);
    await saveDiskRoot(stateDir, bytes);
  } finally {
    bytes.fill(0);
  }
}

export type RetireRestoreDiskKey = (boxId: string, keyId: string) => Promise<void>;

export function restoreDiskHost(env: Readonly<Record<string, string | undefined>>) {
  if (readVariable(env, "WAITRON_INSTALLATION_ORIGIN") !== "usb" || isDevMode(env)) return {};
  const host = boxHostRequests();
  const places = createHostPlaces();
  const retireRestoreDiskKey: RetireRestoreDiskKey = async (boxId, masterKeyId) => {
    await askDiskSlot(host, places, {
      boxId,
      masterKeyId,
      diskKey: null,
      retire: true,
      currentMasterKeyId: null,
    });
  };
  return { write: diskMasterKeyWriter(host, places), retireRestoreDiskKey };
}

export function setupDiskSlotWriter(
  write: WriteDiskMasterKey | undefined,
  stateDir: string,
  db: Database,
) {
  return async (boxId: string, code: string, retire: boolean): Promise<void> => {
    if (write === undefined) return;
    const current = retire ? null : await readCurrentMasterKey(db);
    const previous =
      current === null
        ? retire
          ? null
          : "fresh-setup"
        : masterKeyId(current.publicKey).toString("hex");
    const bytes = decodeMasterKeyCode(code);
    try {
      await write(boxId, bytes, retire, previous);
      if (retire) await pruneDiskRoots(stateDir, diskKeyId(bytes));
      else await saveDiskRoot(stateDir, bytes);
    } finally {
      bytes.fill(0);
    }
  };
}

export function enrolRestoreDiskKey(write: WriteDiskMasterKey | undefined, masterKey?: string) {
  if (write === undefined || masterKey === undefined) return undefined;
  return async (copy: ValidatedArtifact) => {
    const bytes = decodeMasterKeyCode(masterKey);
    try {
      const opened = await openBackupQuery(copy.databasePath);
      let boxId: string;
      try {
        const current = await readCurrentMasterKeyCheck(opened.query);
        if (current === null || !masterKeyMatches(bytes, current.checkValue))
          throw wrongMasterKey(current?.name);
        boxId = (await readCopyNode(opened.query, copy.secretEntries)).node.nodeId;
      } finally {
        await opened.close();
      }
      await write(boxId, bytes, false);
      return restoreDiskRoot(bytes);
    } finally {
      bytes.fill(0);
    }
  };
}

export function localBoxHost(
  config: { installationOrigin?: "usb"; devMode: boolean },
  requests = boxHostRequests(),
) {
  const places = createHostPlaces();
  const installed = config.installationOrigin === "usb" && !config.devMode;
  return {
    requests,
    places,
    writeDiskMasterKey: installed ? diskMasterKeyWriter(requests, places) : undefined,
    writeDiskMasterSlot: installed
      ? (slot: DiskMasterSlot) => askDiskSlot(requests, places, slot)
      : undefined,
  };
}
