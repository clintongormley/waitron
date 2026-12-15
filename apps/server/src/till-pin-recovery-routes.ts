import { setTimeout as delay } from "node:timers/promises";
import { withTransaction } from "@waitron/db";
import {
  assertPinLength,
  assertRecoveryAttemptAvailable,
  canRedeemTillInvitation,
  checkPinRecoveryCode,
  completePinRecoveryByCode,
  hashPinAsync,
  isValidEmail,
  persons,
  queueAccountRecovery,
  type PinThrottle,
} from "@waitron/identity";
import { isSharedDisplay } from "@waitron/layouts";
import { readJsonBody } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import { eq } from "drizzle-orm";
import type { Context, Hono } from "hono";
import {
  createAccountActionRateLimiter,
  createPasswordResetCooldown,
} from "./account-rate-limit.js";
import { assertDeviceStillProven, requireDeviceProof } from "./device-session.js";
import type { Logger } from "./logger.js";
import type { TillApiDeps } from "./till-api-deps.js";
import { run } from "./till-api-errors.js";
import { canonicaliseUuid } from "./till-session.js";
import "./errors.js";

export function mountTillPinRecoveryRoutes(
  app: Hono,
  deps: TillApiDeps,
  log: Logger,
  pinThrottle: PinThrottle,
): void {
  const rate = createAccountActionRateLimiter();
  const acceptRequest = createPasswordResetCooldown();
  const recover = (step: "request" | "check" | "complete") => (c: Context) =>
    run(c, log, async () => {
      const proof = await requireDeviceProof(deps, c);
      rate.check(proof.device.deviceId);
      const { pinRecovery } = deps;
      if (pinRecovery === undefined) throw new AppError("account_action.delivery_unavailable", {});
      await pinRecovery.assertPrimary();
      const body = await readJsonBody<{ personId?: unknown; code?: unknown; pin?: unknown }>(c);
      const personId = canonicaliseUuid(body.personId);
      if (personId === null) throw new AppError("account_action.invalid", {});
      if (step === "request" && !(await pinRecovery.mailAvailable()))
        throw new AppError("account_action.delivery_unavailable", {});
      const replyReady = delay(20);
      const code = typeof body.code === "string" && /^[0-9]{6}$/.test(body.code) ? body.code : null;
      let pinHash: string | undefined;
      if (step === "complete" && code !== null && !isSharedDisplay(proof.device.formFactor)) {
        if (typeof body.pin !== "string" || /\D/.test(body.pin))
          throw new AppError("profile.invalid", { field: "pin" });
        assertPinLength(body.pin);
        pinHash = await hashPinAsync(body.pin);
      }
      const result = await withTransaction(deps.db, async (tx) => {
        await pinRecovery.assertPrimary();
        const device = await assertDeviceStillProven(tx, proof);
        if (isSharedDisplay(device.formFactor))
          throw new AppError("device.forbidden_action", { action: "sign_in" });
        const [person] = await tx
          .select({ email: persons.email, status: persons.status })
          .from(persons)
          .where(eq(persons.id, personId));
        const address = person?.email ?? "";
        const invitation =
          person?.status === "pending" &&
          (await canRedeemTillInvitation(tx, device.deviceProfileId, personId));
        const purpose = invitation ? "invitation" : "pin_recovery";
        // Keep an unadmitted request out of the invitation's shared attempt count.
        const email =
          isValidEmail(address) && (invitation || person?.status === "active")
            ? address
            : `${personId}@pin-recovery.invalid`;
        if (step === "request") {
          await assertRecoveryAttemptAvailable(tx, email, purpose);
          if (acceptRequest(personId)) {
            const queued = await queueAccountRecovery(tx, {
              personId,
              email,
              purpose,
            });
            if (!queued)
              log("debug", "till.pin_recovery_not_queued", {
                reason: !person ? "missing" : email !== address ? "missing_email" : "ineligible",
              });
          }
          return true;
        }
        if (code === null) return false;
        const input = { personId, email, code, keyRing: pinRecovery.keyRing };
        if (step === "check") return checkPinRecoveryCode(tx, input, purpose);
        if (pinHash === undefined) return false;
        return completePinRecoveryByCode(tx, { ...input, pinHash }, purpose);
      });
      if (step === "request" || !result) await replyReady;
      if (!result) throw new AppError("account_action.invalid", {});
      if (typeof result === "string") pinThrottle.clear(proof.device.deviceId, result);
      return c.body(null, step === "request" ? 202 : 204);
    });
  app.post("/api/session/pin-recovery/request", recover("request"));
  app.post("/api/session/pin-recovery/check", recover("check"));
  app.post("/api/session/pin-recovery/complete", recover("complete"));
}
