import { randomUUID } from "node:crypto";
import { readFile, unlink } from "node:fs/promises";
import { encodePlannedHandoverConfirmation, type SignedEnvelope } from "@waitron/contract";
import { isOperationId } from "@waitron/handover";
import { writeFileDurable } from "@waitron/provisioning";
import type { CloudHandoverKeys, CloudHandoverTarget } from "./cloud-handover-keys.js";
import { postCloudInstallation, readInstallationReply } from "./cloud-installation.js";
import { tunnelPlacement } from "./cloud-tunnel.js";
import type { Logger } from "./logger.js";

export interface PlannedCloudTarget {
  path: string;
  venueId: string;
  operationId: string;
  successorNodeId: string;
  keys: CloudHandoverKeys;
  confirm(nonce: string): Promise<SignedEnvelope>;
}
interface Attempt extends CloudHandoverTarget {
  cloudPrivateKey: string;
  attempted?: true;
  confirmation?: SignedEnvelope;
  retryMs?: number;
}
export interface CloudHandoverSuccessor {
  venueId: string;
  installationId: string;
  privateKey: string;
  publicKey: string;
  tunnelPublicKey: string;
  operationId: string;
  remoteAccess?: false;
}

export const isCloudHandoverRefusal = (status: number) => [400, 401, 403, 409].includes(status);
export function cloudHandoverRetryMs(response: Response): number | undefined {
  const seconds = Number(response.headers.get("retry-after"));
  if (Number.isSafeInteger(seconds) && seconds > 0) return seconds * 1000;
}

export function successorInstallationId(
  result: unknown,
  sourceInstallationId: string,
  venueId: string,
  tunnelPublicKey: string,
): string | undefined {
  if (!result || typeof result !== "object") return;
  const { installationId, placement, venueId: returnedVenueId } = result as Record<string, unknown>;
  if (
    isOperationId(installationId) &&
    installationId !== sourceInstallationId &&
    returnedVenueId === venueId &&
    (placement === undefined ||
      tunnelPlacement(placement, { installationId, venueId }, tunnelPublicKey))
  )
    return installationId;
}

export function createCloudHandoverSender({
  origin,
  readTarget,
  tunnelKey,
  adopt,
  log,
  now = () => performance.now(),
}: {
  origin: string;
  readTarget: () => Promise<PlannedCloudTarget | undefined>;
  tunnelKey: () => Promise<string | undefined>;
  adopt: (
    binding: CloudHandoverSuccessor,
    authorized: () => Promise<boolean>,
    signal: AbortSignal,
  ) => Promise<boolean>;
  log: Logger;
  now?: () => number;
}) {
  const started = now();
  let replay: { path: string; after: number } | undefined;

  return async (signal: AbortSignal) => {
    const target = await readTarget();
    if (!target || signal.aborted) return;
    const { path, operationId, venueId, successorNodeId, keys } = target;
    const eligible = async () =>
      !signal.aborted &&
      (await readTarget())?.path === path &&
      (await tunnelKey()) === keys.successorTunnelPublicKey;
    let attempt: Attempt;
    try {
      attempt = JSON.parse(await readFile(path, "utf8")) as Attempt;
      if (
        !isOperationId(attempt.sourceInstallationId) ||
        attempt.successorTunnelPublicKey !== keys.successorTunnelPublicKey
      )
        return;
    } catch {
      return;
    }
    const sourceInstallationId = attempt.sourceInstallationId;
    const save = () => writeFileDurable(path, JSON.stringify(attempt), 0o600);
    const post = (tag: "challenge" | "submit", body: string | SignedEnvelope, timeout: number) =>
      postCloudInstallation(
        {
          origin,
          privateKey: attempt.cloudPrivateKey,
          view: { registration: { installationId: sourceInstallationId } },
        },
        tag === "challenge" ? "planned-handover/challenge" : "planned-handover",
        {
          action: "planned-handover",
          operationId: randomUUID(),
          lease: "",
          body: JSON.stringify([`planned-handover-${tag}`, body]),
        },
        signal,
        timeout,
      );
    const report = (reason: string) => {
      if (!signal.aborted) log("warn", "cloud.planned_handover_failed", { operationId, reason });
    };
    const stop = async (reason: string) => {
      delete attempt.confirmation;
      await save();
      report(reason);
    };

    const firstSubmit = !attempt.attempted;
    let submitBefore = Infinity;
    if (firstSubmit) {
      if (!(await eligible())) return;
      attempt.attempted = true;
      await save();
      submitBefore = now() + 10_000;
      let reason = "challenge_unavailable";
      try {
        const response = await post("challenge", keys.successorCloudPublicKey, 4000);
        if (!response.ok) {
          await response.body?.cancel();
          throw new Error();
        }
        const { nonce } = (await readInstallationReply(response)) as { nonce?: unknown };
        if (typeof nonce !== "string") throw new Error();
        replay = { path, after: now() + 15_000 };
        reason = "source_confirmation_unavailable";
        const confirmation = await target.confirm(nonce);
        const expected = encodePlannedHandoverConfirmation({
          origin,
          venueId,
          sourceInstallationId,
          operationId,
          successorNodeId,
          ...keys,
          challengeNonce: nonce,
        }).toString("base64url");
        if (confirmation.payload !== expected) throw new Error();
        attempt.confirmation = confirmation;
      } catch {
        await stop(reason);
        return;
      }
    } else if (
      now() <
      (replay?.path === path ? replay.after : started + Math.max(15_000, attempt.retryMs ?? 0))
    )
      return;

    if (!attempt.confirmation) return;
    if (!(await eligible())) {
      if (firstSubmit) await stop("authority_changed");
      return;
    }
    // Save the proof only when a submit may reach Cloud and need readback.
    if (firstSubmit && now() < submitBefore) await save();
    if (now() >= submitBefore) {
      await stop("submit_deadline");
      return;
    }
    try {
      const response = await post("submit", attempt.confirmation, 8000);
      if (response.status === 429) {
        const retryMs = cloudHandoverRetryMs(response);
        await response.body?.cancel();
        if (retryMs !== undefined) {
          attempt.retryMs = retryMs;
          replay = { path, after: Math.max(replay?.after ?? 0, now() + attempt.retryMs) };
          await save();
        }
        return;
      }
      if (!response.ok) {
        await response.body?.cancel();
        if (isCloudHandoverRefusal(response.status)) await stop("cloud_refused");
        else report("submit_unconfirmed");
        return;
      }
      const installationId = successorInstallationId(
        await readInstallationReply(response),
        sourceInstallationId,
        venueId,
        keys.successorTunnelPublicKey,
      );
      if (!installationId) {
        await stop("placement_mismatch");
        return;
      }
      const adopted = await adopt(
        {
          venueId,
          installationId,
          operationId,
          privateKey: attempt.cloudPrivateKey,
          publicKey: keys.successorCloudPublicKey,
          tunnelPublicKey: keys.successorTunnelPublicKey,
          ...(attempt.remoteAccess === false && { remoteAccess: false }),
        },
        eligible,
        signal,
      );
      if (!adopted) {
        report("adoption_refused");
        return;
      }
      await unlink(path).catch(() => report("staged_key_cleanup_failed"));
    } catch {
      report("submit_or_renewal_unconfirmed");
    }
  };
}
