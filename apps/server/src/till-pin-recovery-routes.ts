import { setTimeout as delay } from "node:timers/promises";
import { foldForUniqueness, withTransaction } from "@waitron/db";
import {
  assertPinLength,
  assertRecoveryAttemptAvailable,
  checkPinRecoveryCode,
  completePinRecoveryByCode,
  hashPinAsync,
  isValidEmail,
  normalizeEmail,
  queueAccountRecovery,
  type PinThrottle,
} from "@waitron/identity";
import { isSharedDisplay } from "@waitron/layouts";
import { readJsonBody } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import type { Context, Hono } from "hono";
import {
  createAccountActionRateLimiter,
  createPasswordResetCooldown,
} from "./account-rate-limit.js";
import { assertDeviceStillProven, requireDeviceProof } from "./device-session.js";
import type { Logger } from "./logger.js";
import type { TillApiDeps } from "./till-api-deps.js";
import { run } from "./till-api-errors.js";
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
      const body = await readJsonBody<{ email?: unknown; code?: unknown; pin?: unknown }>(c);
      const email = typeof body.email === "string" ? normalizeEmail(body.email) : "";
      if (!isValidEmail(email)) throw new AppError("account_action.invalid", {});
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
        if (step === "request") {
          await assertRecoveryAttemptAvailable(tx, email, "pin_recovery");
          if (acceptRequest(foldForUniqueness(email)))
            await queueAccountRecovery(tx, { email, purpose: "pin_recovery" });
          return true;
        }
        if (code === null) return false;
        const input = { email, code, keyRing: pinRecovery.keyRing };
        if (step === "check") return checkPinRecoveryCode(tx, input);
        if (pinHash === undefined) return false;
        return completePinRecoveryByCode(tx, { ...input, pinHash });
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
