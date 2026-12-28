import { requestSocket } from "./encrypted-connection.js";
import { getCookie, setCookie } from "hono/cookie";
import { setTimeout as delay } from "node:timers/promises";
import type { KeyRing } from "@waitron/credentials";
import { withTransaction } from "@waitron/db";
import {
  readOwnProfile,
  withPassiveManagementRead,
  listActiveStaff,
  checkManagerPassword,
  checkTemporaryPassword,
  isResetPassword,
  loginManager,
  loginOutsideManager,
  shouldOfferPasskey,
  queueAccountRecovery,
  queueOutsideCode,
  completeDashboardPasswordReset,
  completeInvitationByCode,
  assertPasswordResetAttemptAvailable,
  endManagementSession,
} from "@waitron/identity";
import type { PasswordThrottle } from "@waitron/provisioning";
import {
  type Logger,
  requireManagementSession,
  readJsonBody,
  setManagementCookie,
  codeOf,
  clearManagementCookie,
  readManagementSessionToken,
} from "@waitron/server-kit";
import { AppError, isAppError, isUuid } from "@waitron/shared";
import type { Hono, Context } from "hono";
import {
  type AccountActionRateLimiter,
  type createOutsidePasswordQueue,
  createAccountActionRateLimiter,
  createPasswordResetCooldown,
} from "./account-rate-limit.js";
import { signInEmailAvailable, type ManagementApiDeps } from "./management-api-deps.js";
import { run } from "./management-api-errors.js";
import { type managementSite, isRemoteStaffRequest } from "./request-from-box.js";

export function mountManagementAccountRoutes(
  app: Hono,
  deps: ManagementApiDeps,
  log: Logger,
  recoveries: Set<Promise<void>>,
  credentialKeyRing: KeyRing,
  passkeySite: (c: Context) => ReturnType<typeof managementSite>,
  secureCookie: (c: Context) => boolean,
  passwordThrottle: PasswordThrottle,
  acceptPasswordReset: (email: string) => boolean,
  passwordResetRateLimiter: AccountActionRateLimiter,
  completionRateLimiter: AccountActionRateLimiter,
  outside: ReturnType<typeof createOutsidePasswordQueue>,
): void {
  const resetCookie = "__Host-waitron-reset";
  const acceptOutsideReset = createPasswordResetCooldown();
  const outsideReset = createAccountActionRateLimiter();
  function afterReply(queue: () => Promise<void>) {
    const recovery = new Promise<void>((resolve) => setImmediate(resolve))
      .then(queue)
      .catch((error) => {
        log("error", "account_action.request_failed", { errorCode: codeOf(error) });
      })
      .catch(() => {})
      .finally(() => recoveries.delete(recovery));
    recoveries.add(recovery);
  }

  async function refuseOutside(c: Context, reason = "malformed"): Promise<never> {
    if (!(await outside.refuse())) c.header("Connection", "close");
    throw new AppError("password.invalid", {}, { reason });
  }
  app.get("/management-api/staff-roster", (c) =>
    run(c, log, async () => {
      if (isRemoteStaffRequest(c))
        await withPassiveManagementRead(() =>
          readOwnProfile(deps.db, { managementSessionId: requireManagementSession(c) }),
        );
      return c.json(await listActiveStaff(deps.db));
    }),
  );

  // A malformed body is refused as `password.invalid`, the same code `loginManager` gives an unknown
  // email or a wrong password, so the response does not say which field failed.
  app.post("/management-api/session", (c) =>
    run(c, log, async () => {
      const now = new Date();
      const body = await readJsonBody<{
        codeRequest?: unknown;
        email?: string;
        password?: string;
        totp?: string;
        recoveryCode?: string;
      }>(c);
      if (
        typeof body.email !== "string" ||
        body.email.trim() === "" ||
        typeof body.password !== "string" ||
        (body.totp !== undefined && typeof body.totp !== "string") ||
        (body.recoveryCode !== undefined && typeof body.recoveryCode !== "string")
      ) {
        if (isRemoteStaffRequest(c)) return refuseOutside(c);
        throw new AppError("password.invalid", {}, { reason: "malformed" });
      }
      const { email, password, totp, recoveryCode } = body;
      const remote = isRemoteStaffRequest(c);
      const codeRequest =
        remote &&
        totp === undefined &&
        recoveryCode === undefined &&
        (body.codeRequest === "login" || body.codeRequest === "resend")
          ? body.codeRequest
          : undefined;
      let checkedPassword: Awaited<ReturnType<typeof checkManagerPassword>> | undefined;
      let reason = "temporary_password_invalid";
      const onRefusal = (cause: string) => {
        reason = cause;
      };
      let finishAttempt: ReturnType<PasswordThrottle["begin"]> | undefined;
      let ordinaryWait: unknown;
      if (!remote) {
        try {
          finishAttempt = passwordThrottle.begin(email);
        } catch (error) {
          if (
            !isAppError(error) ||
            error.code !== "password.throttled" ||
            !isResetPassword(password)
          )
            throw error;
          ordinaryWait = error;
        }
      }
      const signIn = async () => {
        const checked = await checkManagerPassword(deps.db, { email }, password);
        checkedPassword = checked;
        if (!checked.matches && (isResetPassword(password) || /^[0-9]{6}$/.test(password))) {
          const changeRequired = await checkTemporaryPassword(
            deps.db,
            {
              email,
              code: password,
              keyRing: credentialKeyRing,
              totp,
              recoveryCode,
              issueCookie: (value, expires) =>
                setCookie(c, resetCookie, value, {
                  expires,
                  secure: true,
                  httpOnly: true,
                  path: "/",
                  sameSite: "Strict",
                }),
              onRefusal,
            },
            checked,
          );
          if (ordinaryWait && !changeRequired) throw ordinaryWait;
          return { changeRequired };
        }
        if (ordinaryWait) throw ordinaryWait;
        return withTransaction(deps.db, async (tx) => {
          const input = {
            email,
            password,
            totp,
            recoveryCode,
            totpKeyRing: credentialKeyRing,
            checked,
          };
          const opened = remote
            ? await loginOutsideManager(tx, { ...input, onRefusal })
            : await loginManager(tx, input);
          if (!opened) return null;
          // Deliberately in the sign-in's transaction: if this read throws, the sign-in fails with
          // it rather than leaving a session half open. Read only after the sign-in succeeded, so the
          // offer says nothing to an unauthenticated caller.
          return {
            ...opened,
            offerPasskey: await shouldOfferPasskey(tx, {
              personId: opened.personId,
            }),
          };
        });
      };
      let session;
      try {
        session = await (remote ? outside.check(signIn, requestSocket(c)) : signIn());
      } catch (error) {
        finishAttempt?.(
          isAppError(error) && error.code === "password.invalid" ? "invalid" : "error",
        );
        throw error;
      }
      if (
        codeRequest &&
        checkedPassword &&
        (!session || ("changeRequired" in session && !session.changeRequired))
      ) {
        const emailAvailable = await signInEmailAvailable(deps);
        if (!(await outside.refuse())) c.header("Connection", "close");
        if (emailAvailable && checkedPassword.matches) {
          const checked = checkedPassword;
          const origin = passkeySite(c).origin;
          afterReply(async () => {
            await deps.assertAccountMailPrimary?.();
            await withTransaction(deps.db, (tx) =>
              queueOutsideCode(tx, { email, password, checked, codeRequest, origin, now }),
            );
          });
        }
        return c.json({ codeRequired: true, emailAvailable }, 202);
      }
      if (!session) return refuseOutside(c, reason);
      if ("changeRequired" in session) {
        // Reset attempts have their own count and must not clear ordinary password failures.
        finishAttempt?.(session.changeRequired ? "error" : "invalid");
        if (session.changeRequired) return c.json(session);
        if (remote) return refuseOutside(c, reason);
        throw new AppError("password.invalid", {}, { reason });
      }
      finishAttempt?.("success");
      setManagementCookie(c, session.token, secureCookie(c));
      return c.json({ personId: session.personId, offerPasskey: session.offerPasskey });
    }),
  );

  // The answer never says whether the address has an account. A box that cannot send email refuses
  // before reading the address's reset attempts.
  app.post("/management-api/password-reset", (c) =>
    run(c, log, async () => {
      await deps.assertAccountMailPrimary?.();
      const body = await readJsonBody<{ email?: unknown }>(c);
      const remote = isRemoteStaffRequest(c);
      if (!remote)
        passwordResetRateLimiter.check(
          typeof body.email === "string" ? body.email.trim().toLowerCase() : "invalid-email",
        );
      if (((await deps.accountMailMode?.(deps.db)) ?? "unconfigured") === "unconfigured")
        throw new AppError("account_action.delivery_unavailable", {});
      if (typeof body.email === "string") {
        if (!remote && !acceptPasswordReset(body.email)) return c.body(null, 202);
        // Answered before the lookup, so a known address answers as fast as an unknown one.
        // Shutdown waits for the write through `settle`, not for the email.
        const email = body.email;
        afterReply(() =>
          withTransaction(deps.db, async (tx) => {
            const mode = (await deps.accountMailMode?.(tx)) ?? "unconfigured";
            if (mode === "unconfigured") {
              log("warn", "account_mail.unconfigured", {});
              return;
            }
            try {
              await assertPasswordResetAttemptAvailable(tx, email);
              await queueAccountRecovery(
                tx,
                { email, origin: passkeySite(c).origin },
                remote
                  ? (address) => {
                      outsideReset.check(address.toLowerCase());
                      return acceptOutsideReset(address);
                    }
                  : undefined,
              );
            } catch (error) {
              if (isAppError(error) && error.code === "account_action.rate_limited") return;
              throw error;
            }
          }),
        );
      }
      return c.body(null, 202);
    }),
  );

  app.post("/management-api/account-actions/complete", (c) =>
    run(c, log, async () => {
      const body = await readJsonBody<{
        purpose?: unknown;
        password?: unknown;
        pin?: unknown;
        totp?: unknown;
        recoveryCode?: unknown;
        email?: unknown;
        code?: unknown;
      }>(c);
      const { purpose, email, code, password, pin, totp, recoveryCode } = body;
      const remote = isRemoteStaffRequest(c);
      if (
        typeof email !== "string" ||
        typeof code !== "string" ||
        typeof password !== "string" ||
        (totp !== undefined && typeof totp !== "string") ||
        (recoveryCode !== undefined && typeof recoveryCode !== "string") ||
        (remote && purpose !== "password_reset") ||
        (purpose !== "password_reset" && (purpose !== "invitation" || typeof pin !== "string"))
      ) {
        if (remote) return refuseOutside(c);
        throw new AppError("account_action.invalid", {});
      }

      if (!remote) completionRateLimiter.check(email.trim().toLowerCase());
      // The refusal deadline runs outside the database write lock.
      const refusalReady = delay(20);
      const credentials = { email, code, password, keyRing: credentialKeyRing };
      let reason = "temporary_password_invalid";
      const completion = remote
        ? await outside.check(
            () =>
              completeDashboardPasswordReset(deps.db, {
                ...credentials,
                resetCookie: getCookie(c, resetCookie) ?? "",
                onRefusal: (cause) => {
                  reason = cause;
                },
              }),
            requestSocket(c),
          )
        : typeof pin === "string" && purpose === "invitation"
          ? await withTransaction(deps.db, (tx) =>
              completeInvitationByCode(tx, { ...credentials, pin }),
            )
          : await completeDashboardPasswordReset(deps.db, credentials);
      if (completion === null) {
        if (remote) return refuseOutside(c, reason);
        await refusalReady;
        throw new AppError("account_action.invalid", {});
      }
      if (completion.session === null) clearManagementCookie(c);
      else setManagementCookie(c, completion.session.token, secureCookie(c));
      return c.json({
        personId: completion.personId,
        authenticated: completion.session !== null,
        offerPasskey: completion.offerPasskey,
      });
    }),
  );

  // Idempotent: with no cookie, or one naming no session, it still clears the cookie and answers 204.
  app.delete("/management-api/session", (c) =>
    run(c, log, async () => {
      const token = readManagementSessionToken(c);
      if (token !== null && isUuid(token)) {
        await withTransaction(deps.db, async (tx) => {
          await endManagementSession(tx, token, "signed_out");
        });
      }
      clearManagementCookie(c);
      return c.body(null, 204);
    }),
  );
}
