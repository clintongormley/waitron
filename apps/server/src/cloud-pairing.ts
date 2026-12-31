import { readCloudResponseBytes, signCloudPayload } from "./cloud-signed-request.js";
import { generateKeyPairSync, randomInt, randomUUID } from "node:crypto";
import { join } from "node:path";
import {
  pairingPayload,
  pairingVenueName,
  pairingGoLivePayload,
  type PairingAction,
} from "@waitron/contract";
import { AppError } from "@waitron/shared";
import { CLOUD_REPLACEMENT_FILE } from "@waitron/store";
import { fileExists } from "./box-tls-install.js";
import { cloudArchiveAvailable } from "./cloud-archive-target.js";
import { installationClient, projectCloudInstallation } from "./cloud-installation.js";
import type { CloudChoice, CloudConnectionStatus } from "./cloud-client.js";
import type {
  CloudConnectionOptions,
  CloudPairingView,
  CloudRegistration,
  SavedCloudState,
} from "./cloud-client-types.js";
import { isCloudDemo } from "./cloud-connection-status.js";
import {
  freshHandoverTunnelKey,
  readTunnelPublicKey,
  remoteAccessEnabledFor,
} from "./cloud-tunnel.js";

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

/** False, with the pairing kept, unless it has ended or, given `refusedRequest`, the pairing is that
 * request and Cloud still refuses its venue. The old pairing stays saved throughout, so a press
 * after any interruption starts again. */
export async function leaveEndedPairing(
  options: CloudConnectionOptions,
  state: SavedCloudState,
  ask: AskStatus,
  save: Save,
  authorize: () => Promise<void>,
  refusedRequest?: string,
): Promise<boolean> {
  const refused = refusedRequest !== undefined;
  // The business that holds the venue may have approved since.
  const stillRefused = async () => {
    if (state.requestId !== refusedRequest || !state.view?.refusal) return false;
    state.view = await ask(state, "status");
    await save(state);
    return state.view.refusal !== undefined;
  };
  const ended = state.view?.state === "complete" && state.lifecycle?.revoked;
  if (!(refused ? await stillRefused() : ended)) return false;
  await authorize();
  if (options.tunnelDir) {
    // Cloud keeps the ended installation's key and refuses it to another. Without an answer in
    // time the request stays on disk, and the old key is not offered while it does.
    await freshHandoverTunnelKey(options.tunnelDir, AbortSignal.timeout(8000));
    if (refused && !(await stillRefused())) return false;
    // The waits can outlast the person's rights or this box's primary role.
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
  authorize?: () => Promise<void>,
): Promise<SavedCloudState> {
  const venueId = await options.readVenueId();
  const source = venueId === null ? await preparation(options) : undefined;
  let goLive;
  if (source) {
    const tunnelPublicKey =
      options.tunnelDir &&
      (await freshHandoverTunnelKey(options.tunnelDir, AbortSignal.timeout(8000)));
    if (!tunnelPublicKey) throw new AppError("cloud.tunnel_unavailable", {});
    await authorize?.();
    goLive = {
      sourceInstallationId: source.installationId,
      nodeId: source.nodeId,
      tunnelPublicKey,
    };
  }
  return {
    ...freshPairing(options.origin, options.environment, source?.venueId ?? venueId ?? ""),
    ...(goLive && { goLive }),
    ...(source
      ? { remoteAccessEnabled: source.remoteAccess }
      : remoteAccessOff
        ? { remoteAccessEnabled: false }
        : {}),
  };
}

/** Except for Go live, which saves the key itself, the pairing is saved before the key changes: an
 * earlier reconnection request is then refused, so it cannot finish with the discarded key. */
export async function savedNewPairing(
  options: CloudConnectionOptions,
  remoteAccessOff: boolean,
  save: Save,
  authorize?: () => Promise<void>,
): Promise<SavedCloudState> {
  const state = await newPairing(options, remoteAccessOff, authorize);
  await save(state);
  if (
    !state.goLive &&
    options.tunnelDir &&
    (await fileExists(join(options.stateDir, CLOUD_REPLACEMENT_FILE)))
  ) {
    // Cloud refuses a key that a reconnection request has named, approved or not.
    await freshHandoverTunnelKey(options.tunnelDir, AbortSignal.timeout(8000));
    await authorize?.();
  }
  return state;
}

function freshPairing(
  origin: string,
  environment: SavedCloudState["environment"],
  venueId: string,
): SavedCloudState {
  const key = generateKeyPairSync("ed25519");
  return {
    version: 2,
    origin,
    environment,
    venueId,
    requestId: randomUUID(),
    code: randomInt(0, 100000000).toString().padStart(8, "0"),
    privateKey: key.privateKey.export({ format: "der", type: "pkcs8" }).toString("base64url"),
    publicKey: key.publicKey.export({ format: "der", type: "spki" }).toString("base64url"),
  };
}

export interface ConnectedStart {
  registration: CloudRegistration;
  nodeId: string;
  confirmedBy: string;
  business: { country: string; taxId: string; legalName: string };
}

export async function startConnected(
  options: CloudConnectionOptions,
  practice: SavedCloudState | undefined,
  { registration, nodeId, confirmedBy, business }: ConnectedStart,
  readView: (value: unknown, state: SavedCloudState) => CloudPairingView,
  save: Save,
  signal: AbortSignal,
) {
  const source = practice?.view?.registration;
  const installation = practice && projectCloudInstallation(practice);
  if (installation?.state === "unavailable" || installation?.state === "pending")
    throw new AppError("cloud.unavailable", {});
  if (
    !practice ||
    !source ||
    practice.environment !== "test" ||
    isCloudDemo(practice) ||
    installation?.state !== "active" ||
    source.installationId !== registration.installationId ||
    source.venueId !== registration.venueId
  )
    throw new AppError("cloud.registration_conflict", {});
  const tunnelPublicKey = options.tunnelDir && (await readTunnelPublicKey(options.tunnelDir));
  if (!tunnelPublicKey) throw new AppError("cloud.unavailable", {});
  const live = freshPairing(options.origin, "production", source.venueId);
  live.goLive = {
    sourceInstallationId: source.installationId,
    nodeId,
    confirmedBy,
    automatic: true,
    tunnelPublicKey,
  };
  live.remoteAccessEnabled = remoteAccessEnabledFor(practice);
  const name = pairingVenueName(await options.readVenueName());
  for (const action of ["start", "status"] as const) {
    const start = action === "start";
    const bytes = pairingGoLivePayload(
      {
        ...source,
        action,
        environment: "production",
        origin: options.origin,
        publicKey: live.publicKey,
        requestId: live.requestId,
        issuedAt: Date.now(),
        venueName: start ? name : "",
        code: start ? live.code : "",
      },
      live.goLive,
      business,
    );
    const view = await requestPairing(
      options.origin,
      action,
      bytes,
      live.privateKey,
      (value) => readView(value, live),
      true,
      true,
      signal,
      start ? signCloudPayload(bytes, practice.privateKey) : undefined,
    ).catch(async (error: unknown) => {
      if (error instanceof AppError && error.reason === "placement_conflict")
        await installationClient(practice, save, options)
          .replaceUnheldTunnelKey(options.tunnelDir!, signal)
          .catch(() => undefined);
      if (
        error instanceof AppError &&
        error.code === "cloud.binding_conflict" &&
        retryableRefusal(error.reason)
      )
        throw new AppError(
          "cloud.binding_conflict",
          {
            reason: error.reason,
            ...(error.reason === "backup_settings_missing"
              ? {}
              : { accountUrl: `${options.origin}/account` }),
          },
          { reason: error.reason },
        );
      if (
        error instanceof AppError &&
        (error.code === "cloud.request_unavailable" || error.reason === ANSWERED_NO)
      )
        throw new AppError("cloud.binding_conflict", {});
      throw error;
    });
    if (
      view.state !== "awaiting_local" ||
      Date.parse(view.expiresAt) <= Date.now() ||
      view.organisationId !== source.organisationId ||
      view.legalBusinessId !== source.legalBusinessId
    )
      throw new AppError("cloud.unavailable", {});
    live.view = view;
  }
  return live;
}

export async function pairingBytes(
  options: CloudConnectionOptions,
  state: SavedCloudState,
  action: PairingAction,
  choice?: CloudChoice,
) {
  if (state.goLive) {
    const source = await preparation(
      options,
      !state.goLive.automatic && (action !== "status" || !state.goLive.confirmedBy),
    );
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
    const key = options.tunnelDir && (await readTunnelPublicKey(options.tunnelDir));
    if (!key) throw new AppError("cloud.tunnel_unavailable", {});
    if (key !== state.goLive.tunnelPublicKey)
      throw new AppError("cloud.tunnel_unavailable", {}, { reason: "placement_conflict" });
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

/** The log's reason when Cloud answered and refused without a reason this box knows. */
const ANSWERED_NO = "refused";

export async function requestPairing<T>(
  origin: string,
  action: string,
  bytes: Buffer,
  privateKey: string,
  readReply: (value: unknown) => T,
  reportBindingConflict = false,
  byCode = false,
  signal?: AbortSignal,
  sourceSignature?: string,
): Promise<T> {
  const signature = signCloudPayload(bytes, privateKey);
  try {
    const response = await fetch(`${origin}/api/pairing/${action}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ payload: bytes.toString("base64url"), signature, sourceSignature }),
      redirect: "error",
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(8000)])
        : AbortSignal.timeout(8000),
    });
    const replyBytes = await readCloudResponseBytes(response, 16384);
    const value: unknown = JSON.parse(replyBytes.toString());
    if (!response.ok) {
      if (value && typeof value === "object" && "error" in value) {
        if (value.error === "pairing_unavailable")
          throw new AppError("cloud.request_unavailable", {});
        // When signing in, the same refusal concerns the account, not another box.
        if (byCode && value.error === "registration_conflict")
          throw new AppError("cloud.registration_conflict", {});
        if (
          reportBindingConflict &&
          (retryableRefusal(value.error) ||
            value.error === "binding_conflict" ||
            value.error === "placement_conflict")
        )
          throw new AppError("cloud.binding_conflict", {}, { reason: value.error });
        const { status } = response;
        if (typeof value.error === "string" && status < 500 && status !== 408 && status !== 429)
          throw new AppError("cloud.unavailable", {}, { reason: ANSWERED_NO });
      }
      throw new Error();
    }
    return readReply(value);
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("cloud.unavailable", {});
  }
}

function retryableRefusal(reason: unknown) {
  return (
    reason === "transfer_pending" ||
    reason === "billing_business_change" ||
    reason === "permission_denied" ||
    reason === "backup_settings_missing"
  );
}

export function pairingKeyConflict(error: AppError) {
  return error.reason === "placement_conflict" || error.reason === "binding_conflict";
}

export function pairingRefusal(error: unknown) {
  return (
    error instanceof AppError &&
    error.code === "cloud.binding_conflict" &&
    (pairingKeyConflict(error) || retryableRefusal(error.reason))
  );
}

export async function finishAutomaticPairing(
  state: SavedCloudState,
  checkPrimary: () => Promise<void>,
  exchange: (
    state: SavedCloudState,
    action: "status" | "complete",
    choice?: CloudChoice,
    beforeSend?: () => Promise<void>,
    signal?: AbortSignal,
  ) => Promise<CloudPairingView>,
  save: Save,
  signal?: AbortSignal,
) {
  const attempt = state.goLive!;
  let checking = true;
  try {
    await checkPrimary();
    const view = await exchange(state, "status", undefined, undefined, signal);
    await checkPrimary();
    if (view.state === "complete") state.view = view;
    else {
      if (attempt.refused) throw new AppError("cloud.binding_conflict", {});
      if (
        view.state !== "awaiting_local" ||
        !view.organisationId ||
        !view.legalBusinessId ||
        state.view?.state !== "awaiting_local"
      )
        throw new AppError("cloud.unavailable", {});
      checking = false;
      state.view = await exchange(
        state,
        "complete",
        {
          requestId: state.requestId,
          organisationId: view.organisationId,
          legalBusinessId: view.legalBusinessId,
        },
        checkPrimary,
      );
      await checkPrimary();
      if (!state.view.registration) throw new AppError("cloud.unavailable", {});
    }
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    if (
      !checking &&
      error.code === "cloud.unavailable" &&
      attempt.retryReason &&
      !state.view?.registration
    ) {
      delete attempt.retryReason;
      await save(state);
    }
    if (retryableRefusal(error.reason) && attempt.retryReason !== error.reason) {
      attempt.retryReason = error.reason;
      await save(state);
    }
    // At expiry a refused complete can still be renewed by the next signed status.
    if (
      !attempt.refused &&
      ((checking && error.code === "cloud.request_unavailable") || pairingKeyConflict(error))
    ) {
      delete attempt.retryReason;
      attempt.refused = true;
      await save(state);
    }
    throw error;
  }
  await save(state);
}
