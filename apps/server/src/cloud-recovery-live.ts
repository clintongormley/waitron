import { BUCKET_CODE_PREFIX } from "@waitron/recovery-pack";
import { readBucketConfig, type BucketConfig } from "@waitron/stream";
import { AppError } from "@waitron/shared";
import { isDeepStrictEqual } from "node:util";
import { parseBackupVerificationJson } from "./backup-verification-protocol.js";

function unavailable(): never {
  throw new AppError("cloud.unavailable", {});
}
function grant(code: unknown, venueId: string, until: number) {
  try {
    if (typeof code !== "string" || !code.startsWith(BUCKET_CODE_PREFIX)) unavailable();
    const kit = parseBackupVerificationJson(
      Buffer.from(code.slice(BUCKET_CODE_PREFIX.length), "base64url").toString(),
      65536,
    ) as Record<string, unknown>;
    const raw = kit.bucket as Record<string, unknown>;
    const { accessKeyId, secretAccessKey, ...location } = readBucketConfig(raw, unavailable);
    const { sessionToken, expiresAt } = raw;
    const expiry = typeof expiresAt === "string" ? Date.parse(expiresAt) : NaN;
    const { pointerSignerPublicKey, streamId } = kit;
    if (
      kit.version !== 2 ||
      streamId !== venueId ||
      typeof pointerSignerPublicKey !== "string" ||
      !pointerSignerPublicKey ||
      location.prefix !== "streams/" + venueId + "/" ||
      !location.endpoint?.startsWith("https://") ||
      typeof sessionToken !== "string" ||
      !sessionToken ||
      !(expiry > Date.now() && expiry <= until)
    )
      unavailable();
    return {
      location,
      pointerSignerPublicKey,
      streamId,
      access: { accessKeyId, secretAccessKey, sessionToken, expiration: new Date(expiry) },
    };
  } catch {
    return unavailable();
  }
}

export async function liveAccess(
  venueId: string,
  read: () => Promise<{ code: unknown; until: number; issuedAt: number }>,
) {
  const first = await read();
  const { access, ...target } = grant(first.code, venueId, first.until);
  let current = access;
  async function renew() {
    const next = await read();
    const { access, ...destination } = grant(next.code, venueId, next.until);
    if (!isDeepStrictEqual(destination, target)) unavailable();
    current = access;
    return current;
  }
  let pending: Promise<typeof access> | undefined;
  const bucket: BucketConfig = {
    ...target.location,
    accessKeyId: "",
    secretAccessKey: "",
    async credentials() {
      if (current.expiration.getTime() > Date.now() + 60000) return current;
      pending ??= renew().finally(() => {
        pending = undefined;
      });
      return pending;
    },
  };
  return {
    bucket,
    streamId: target.streamId,
    pointerSignerPublicKey: target.pointerSignerPublicKey,
    issuedAt: first.issuedAt,
    until: first.until,
  };
}
