import { diskKey, masterKeyId, sealingPublicKey } from "@waitron/credentials";
import { AppError } from "@waitron/shared";
import { askHost, createHostPlaces, type HostPlaces } from "./box-host-api.js";
import { boxHostRequests, type BoxHostRequests } from "./box-host-client.js";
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
) => Promise<void>;

export function diskMasterKeyWriter(host: BoxHostRequests, places: HostPlaces): WriteDiskMasterKey {
  return async (boxId, masterKey, retire) => {
    const write = host.diskMasterSlot;
    if (write === undefined)
      throw new AppError("box_host.unavailable", {
        reason: "unsupported",
        detail: "unknown_request",
      });
    const key = diskKey(masterKey, boxId);
    try {
      await askHost(
        places,
        () =>
          write({
            boxId,
            masterKeyId: masterKeyId(sealingPublicKey(masterKey)).toString("hex"),
            diskKey: key.toString("hex"),
            retire,
          }),
        { busy: "box_host.busy" },
      );
    } finally {
      key.fill(0);
    }
  };
}

export function localBoxHost(
  config: { installationOrigin?: "usb"; devMode: boolean },
  requests = boxHostRequests(),
) {
  const places = createHostPlaces();
  const writeDiskMasterKey =
    config.installationOrigin === "usb" && !config.devMode
      ? diskMasterKeyWriter(requests, places)
      : undefined;
  return { requests, places, writeDiskMasterKey };
}
