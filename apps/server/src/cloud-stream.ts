import { isDeepStrictEqual } from "node:util";
import { randomUUID } from "node:crypto";
import { AppError } from "@waitron/shared";
import { readBucketConfig, type BucketConfig } from "@waitron/stream";
import type { SavedCloudState } from "./cloud-client-types.js";
import {
  CloudAccessRefused,
  postCloudInstallation,
  readInstallationReply,
} from "./cloud-installation.js";

class RevokedRegistration extends AppError<"cloud.binding_conflict"> {}

export function captureConflict(state: SavedCloudState | undefined) {
  return state?.lifecycle?.revoked
    ? new RevokedRegistration("cloud.binding_conflict", {})
    : new AppError("cloud.binding_conflict", {});
}

export class StreamAccessRefused extends CloudAccessRefused {
  // The storage probe recognises denied credentials by the SDK's forbidden response.
  readonly $metadata = { httpStatusCode: 403 };
}

const action = "backup-stream-configure";
function unavailable(): never {
  throw new AppError("cloud.unavailable", {});
}
type Source = { sourceNodeId: string; pointerSignerPublicKey: string };

function readGrant(
  reply: Record<string, unknown>,
  { installationId, venueId }: { installationId: string; venueId: string },
  revision: number,
  sourceNodeId: string,
) {
  if (
    reply?.installationId !== installationId ||
    reply.venueId !== venueId ||
    reply.streamId !== venueId ||
    reply.sourceNodeId !== sourceNodeId ||
    (reply.configurationRevision !== revision && reply.configurationRevision !== revision + 1)
  )
    unavailable();
  const raw = reply.bucket as Record<string, unknown>;
  const { accessKeyId, secretAccessKey, ...location } = readBucketConfig(raw, unavailable);
  const { sessionToken, expiresAt } = raw;
  const expiry = typeof expiresAt === "string" ? Date.parse(expiresAt) : NaN;
  if (
    location.prefix !== "streams/" + venueId + "/" ||
    !location.endpoint?.startsWith("https://") ||
    typeof sessionToken !== "string" ||
    !sessionToken ||
    // Allow the same five seconds as the device check at startup.
    !(expiry > Date.now() && expiry <= Date.now() + 905000)
  )
    unavailable();
  return {
    streamId: venueId,
    location,
    access: { accessKeyId, secretAccessKey, sessionToken, expiration: new Date(expiry) },
  };
}

export function streamConfigurator(
  run: <T>(work: () => Promise<T>, wait: boolean, signal: AbortSignal) => Promise<T>,
  refresh: (signal: AbortSignal) => Promise<SavedCloudState>,
) {
  let configured: string | undefined;
  function changed(installation: string | undefined) {
    if (!configured || !installation || configured === installation) return false;
    configured = undefined;
    return true;
  }
  async function configureStream(source: Source) {
    let installation: string | undefined;
    let temporary = false;
    let refused = false;
    async function issue() {
      temporary = false;
      refused = false;
      const signal = AbortSignal.timeout(30000);
      return run(
        async () => {
          for (let attempt = 0; ; attempt++) {
            const state = await refresh(signal);
            const registration = state.view?.registration;
            const revision = state.lifecycle?.view?.revision;
            if (!registration || revision === undefined || !state.lifecycle?.lease) unavailable();
            const { installationId } = registration;
            installation ??= installationId;
            if (installation !== installationId) unavailable();
            const response = await postCloudInstallation(
              state,
              action,
              {
                action,
                operationId: randomUUID(),
                lease: JSON.stringify(state.lifecycle.lease),
                body: JSON.stringify({
                  revision,
                  sourceNodeId: source.sourceNodeId,
                  pointerSignerPublicKey: source.pointerSignerPublicKey,
                }),
              },
              signal,
            ).catch(() => {
              temporary = true;
              return unavailable();
            });
            temporary = response.status >= 500;
            refused = response.status === 401 || response.status === 403;
            const reply = (await readInstallationReply(response)) as Record<string, unknown>;
            if (attempt === 0 && response.status === 409 && reply?.error === "conflict") continue;
            if (!response.ok) unavailable();
            return readGrant(reply, registration, revision, source.sourceNodeId);
          }
        },
        true,
        signal,
      ).catch((error: unknown) => {
        if (
          refused ||
          error instanceof CloudAccessRefused ||
          error instanceof RevokedRegistration
        ) {
          refused = true;
          throw new StreamAccessRefused();
        }
        return unavailable();
      });
    }
    const { streamId, location, access } = await issue();
    configured = installation;
    let current = access;
    let retryAt = 0;
    let pending: Promise<typeof access> | undefined;
    function duringBackoff() {
      if (temporary && current.expiration.getTime() > Date.now()) return current;
      if (refused) throw new StreamAccessRefused();
      return unavailable();
    }
    const bucket: BucketConfig = {
      ...location,
      accessKeyId: "",
      secretAccessKey: "",
      async credentials() {
        if (current.expiration.getTime() > Date.now() + 60000) return current;
        if (Date.now() < retryAt) return duringBackoff();
        pending ??= issue()
          .then((next) => {
            if (!isDeepStrictEqual(next.location, location)) unavailable();
            current = next.access;
            return current;
          })
          .catch(() => {
            retryAt = Date.now() + 60000;
            return duringBackoff();
          })
          .finally(() => {
            pending = undefined;
          });
        return pending;
      },
    };
    return { streamId, bucket };
  }
  return { configureStream, changed };
}
