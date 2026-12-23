import { generateKeyPairSync, randomInt, randomUUID } from "node:crypto";
import {
  pairingPayload,
  pairingVenueName,
  pairingGoLivePayload,
  type PairingAction,
} from "@waitron/contract";
import { AppError } from "@waitron/shared";
import { cloudArchiveAvailable } from "./cloud-archive-target.js";
import { installationClient } from "./cloud-installation.js";
import type { CloudChoice, CloudConnectionStatus } from "./cloud-client.js";
import type {
  CloudConnectionOptions,
  CloudPairingView,
  SavedCloudState,
} from "./cloud-client-types.js";
import { freshHandoverTunnelKey, readTunnelPublicKey } from "./cloud-tunnel.js";

async function preparation(options: CloudConnectionOptions, checkMenus = true) {
  const source = await options.preparation?.read(checkMenus);
  if (
    source &&
    (options.environment !== "production" ||
      source.origin !== options.origin ||
      source.nodeId !== options.preparation?.nodeId)
  )
    throw new AppError("cloud.binding_conflict", {});
  return source;
}

type AskStatus = (state: SavedCloudState, action: "status") => Promise<CloudPairingView>;
type Save = (state: SavedCloudState) => Promise<void>;

/** Whether Cloud still refuses the venue: the business that holds it may have approved since. */
async function venueRefused(state: SavedCloudState, ask: AskStatus, save: Save): Promise<boolean> {
  if (!state.view?.refusal) return false;
  try {
    state.view = await ask(state, "status");
  } catch (error) {
    // Nobody can approve an expired request, so its last answer stands.
    if (error instanceof AppError && error.code === "cloud.request_unavailable") return true;
    throw error;
  }
  await save(state);
  return state.view.refusal !== undefined;
}

/** False, with the pairing kept, unless it has ended or Cloud refuses the venue. The old pairing
 * stays saved throughout, so a press after any interruption starts again. */
export async function leaveEndedPairing(
  options: CloudConnectionOptions,
  state: SavedCloudState,
  ask: AskStatus,
  save: Save,
  authorize: () => Promise<void>,
): Promise<boolean> {
  const refused = await venueRefused(state, ask, save);
  if (!refused && (state.view?.state !== "complete" || !state.lifecycle?.revoked)) return false;
  await authorize();
  if (options.tunnelDir) {
    // Cloud keeps the ended installation's key and refuses it to another. Without an answer in
    // time the request stays on disk, and the old key is not offered while it does.
    await freshHandoverTunnelKey(options.tunnelDir, AbortSignal.timeout(8000));
    // The wait can outlast the person's rights or this box's primary role.
    await authorize();
  }
  // A real box asks for the same restaurant unless Cloud refuses it. Others forget it before the new
  // file is saved: a file naming a venue id the database no longer holds reads as not connected.
  if (refused || options.environment !== "production") await options.forgetVenueId();
  return true;
}

export async function newPairing(
  options: CloudConnectionOptions,
  remoteAccessOff: boolean,
): Promise<SavedCloudState> {
  const venueId = await options.readVenueId();
  const source = venueId === null ? await preparation(options) : undefined;
  let goLive;
  if (source) {
    const tunnelPublicKey =
      options.tunnelDir &&
      (await freshHandoverTunnelKey(options.tunnelDir, AbortSignal.timeout(8000)));
    if (!tunnelPublicKey) throw new AppError("cloud.tunnel_unavailable", {});
    goLive = {
      sourceInstallationId: source.installationId,
      nodeId: source.nodeId,
      tunnelPublicKey,
    };
  }
  const key = generateKeyPairSync("ed25519");
  return {
    version: 2,
    origin: options.origin,
    venueId: source?.venueId ?? venueId ?? "",
    ...(goLive && { goLive }),
    environment: options.environment,
    requestId: randomUUID(),
    code: randomInt(0, 100000000).toString().padStart(8, "0"),
    privateKey: key.privateKey.export({ format: "der", type: "pkcs8" }).toString("base64url"),
    publicKey: key.publicKey.export({ format: "der", type: "spki" }).toString("base64url"),
    ...(source
      ? { remoteAccessEnabled: source.remoteAccess }
      : remoteAccessOff
        ? { remoteAccessEnabled: false }
        : {}),
  };
}

export async function pairingBytes(
  options: CloudConnectionOptions,
  state: SavedCloudState,
  action: PairingAction,
  choice?: CloudChoice,
) {
  if (state.goLive) {
    const source = await preparation(options, action !== "status" || !state.goLive.confirmedBy);
    // The venue transaction clears the source before the connection file can be replaced.
    if (
      state.goLive.nodeId !== options.preparation?.nodeId ||
      (source
        ? state.venueId !== source.venueId ||
          state.goLive.sourceInstallationId !== source.installationId
        : action !== "status" ||
          !state.goLive.confirmedBy ||
          (await options.readVenueId()) !== state.venueId)
    )
      throw new AppError("cloud.binding_conflict", {});
    if (
      !options.tunnelDir ||
      (await readTunnelPublicKey(options.tunnelDir)) !== state.goLive.tunnelPublicKey
    )
      throw new AppError("cloud.tunnel_unavailable", {});
  }
  // Read before stamping issuedAt: a slow read must not age the proof past Cloud's 60-second window.
  const venueName = action === "start" ? pairingVenueName(await options.readVenueName()) : "";
  const claims = {
    origin: state.origin,
    action,
    requestId: state.requestId,
    publicKey: state.publicKey,
    venueId: state.view?.venueId ?? state.venueId,
    environment: state.environment,
    code: action === "start" ? state.code : "",
    organisationId: choice?.organisationId ?? "",
    legalBusinessId: choice?.legalBusinessId ?? "",
    issuedAt: Date.now(),
    venueName,
  };

  return state.goLive
    ? pairingGoLivePayload({ ...claims, environment: "production" }, state.goLive)
    : pairingPayload(claims);
}

// Keep the confirmed switch on disk until the scheduler can read an active registration.
export async function resumeGoLive(
  state: SavedCloudState,
  options: CloudConnectionOptions,
  write: (state: SavedCloudState) => Promise<void>,
  project: (state: SavedCloudState) => CloudConnectionStatus,
  refreshed = false,
) {
  if (!state.goLive || !state.view?.registration) return;
  const resume = options.preparation?.resume?.(async () => {
    if (!refreshed) await installationClient(state, write, options).refresh();
    return cloudArchiveAvailable(project(state));
  });
  // Confirmation is already durable. The regular refresh retries and reports any continuing failure.
  const resumed = refreshed ? await resume : await resume?.catch(() => false);
  if (resumed === false) return;
  delete state.goLive;
  await write(state);
}
