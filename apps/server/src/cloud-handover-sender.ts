import { createPrivateKey, createPublicKey, randomUUID } from "node:crypto";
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
    if ((await tunnelKey()) !== keys.successorTunnelPublicKey) return;
    let attempt: Attempt;
    try {
      attempt = JSON.parse(await readFile(path, "utf8")) as Attempt;
      const privateKey = createPrivateKey({
        key: Buffer.from(attempt.cloudPrivateKey, "base64url"),
        format: "der",
        type: "pkcs8",
      });
      if (
        !isOperationId(attempt.sourceInstallationId) ||
        attempt.successorTunnelPublicKey !== keys.successorTunnelPublicKey ||
        createPublicKey(privateKey)
          .export({ format: "der", type: "spki" })
          .toString("base64url") !== keys.successorCloudPublicKey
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

    let submitBefore = Infinity;
    if (!attempt.attempted) {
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
        if (
          typeof nonce !== "string" ||
          !/^[\w-]{43}$/.test(nonce) ||
          Buffer.from(nonce, "base64url").toString("base64url") !== nonce
        )
          throw new Error();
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
        if (
          confirmation.payload !== expected ||
          !/^[\w-]{86}$/.test(confirmation.signature) ||
          now() >= submitBefore
        )
          throw new Error();
        attempt.confirmation = confirmation;
        await save();
      } catch {
        await stop(reason);
        return;
      }
    } else if (
      now() <
      (replay?.path === path ? replay.after : started + Math.max(15_000, attempt.retryMs ?? 0))
    )
      return;

    if (!attempt.confirmation || !(await eligible())) return;
    if (now() >= submitBefore) {
      await stop("submit_deadline");
      return;
    }
    try {
      const response = await post("submit", attempt.confirmation, 8000);
      if (response.status === 429) {
        const seconds = Number(response.headers.get("retry-after"));
        await response.body?.cancel();
        if (Number.isSafeInteger(seconds) && seconds > 0) {
          attempt.retryMs = seconds * 1000;
          replay = { path, after: Math.max(replay?.after ?? 0, now() + attempt.retryMs) };
          await save();
        }
        return;
      }
      if (!response.ok) {
        await response.body?.cancel();
        if ([400, 401, 403, 409].includes(response.status)) await stop("cloud_refused");
        else report("submit_unconfirmed");
        return;
      }
      const result = (await readInstallationReply(response)) as Record<string, unknown>;
      const { installationId } = result;
      if (
        !isOperationId(installationId) ||
        installationId === sourceInstallationId ||
        result.venueId !== venueId ||
        !tunnelPlacement(
          result.placement,
          { installationId, venueId },
          keys.successorTunnelPublicKey,
        )
      ) {
        await stop("placement_mismatch");
        return;
      }
      if (
        await adopt(
          {
            venueId,
            installationId,
            operationId,
            privateKey: attempt.cloudPrivateKey,
            publicKey: keys.successorCloudPublicKey,
            tunnelPublicKey: keys.successorTunnelPublicKey,
          },
          eligible,
          signal,
        )
      )
        await unlink(path);
    } catch {
      report("submit_or_renewal_unconfirmed");
    }
  };
}
