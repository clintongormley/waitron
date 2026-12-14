import { withTransaction, readNodeMembership } from "@waitron/db";
import {
  type PinThrottle,
  canUseDeviceProfile,
  hasDashboardEnrollment,
  loginWithPin,
  persons,
  readPersonAuthority,
  endManagementSession,
  endSession,
  setPersonLocale,
  listActiveStaff,
  listStaffAdmittedTo,
  tillSessions,
} from "@waitron/identity";
import { type FormFactor, isSharedDisplay } from "@waitron/layouts";
import { routableServers } from "@waitron/membership";
import { readJsonBody, readManagementSessionToken } from "@waitron/server-kit";
import { AppError, isAppError, isUuid, PERSON_HEADER, SUPPORTED_LOCALES } from "@waitron/shared";
import { eq } from "drizzle-orm";
import type { Context, Hono } from "hono";
import {
  requireDeviceProof,
  assertDeviceStillProven,
  DEV_DEVICE_HEADER,
  tryReadDevice,
} from "./device-session.js";
import { resolveLoginLocale } from "./login-locale.js";
import { inPinTurn, withPinCheckAhead } from "./pin-check-ahead.js";
import { run } from "./till-api-errors.js";
import type { TillApiDeps } from "./till-api-deps.js";
import {
  canonicaliseUuid,
  setSessionCookie,
  readSessionToken,
  openSessionPerson,
  personRefusal,
  clearSessionCookie,
  requireSession,
  assertRequestDevice,
  assertStillSignedIn,
  visitDeadline,
} from "./till-session.js";
import { completeTillSetup, readTillSetup, setupRevisionOf } from "./till-setup.js";
import { mountTillPinRecoveryRoutes } from "./till-pin-recovery-routes.js";
import type { Logger } from "./logger.js";
import "./errors.js";

export function mountTillSessionRoutes(
  app: Hono,
  deps: TillApiDeps,
  log: Logger,
  pinThrottle: PinThrottle,
): void {
  // Device-gated: the throttle keys on the authenticated device, so dropping the cookie cannot
  // evade it.
  const signIn = (visit: boolean) => (c: Context) =>
    run(c, log, async () => {
      const { personId: rawPersonId, pin } = await readJsonBody<{
        personId: string;
        pin?: unknown;
      }>(c);
      // Canonicalised before it keys the throttle and the lookup: the throttle keys on the string,
      // and the `text` id column folds no spellings (`canonicaliseUuid`).
      const personId = canonicaliseUuid(rawPersonId);
      // Not throttled: this id never reaches the lookup, so no PIN is being tried against anyone.
      if (personId === null) throw new AppError("pin.invalid", {}, { reason: "malformed" });
      const proof = await requireDeviceProof(deps, c);
      const { device } = proof;
      refuseSharedDisplaySignIn(device.formFactor);
      pinThrottle.check(device.deviceId, personId);
      const attempts = { throttle: pinThrottle, slot: device.deviceId };
      if (typeof pin !== "string") {
        // In turn, so it is counted after the attempts already being checked, not before them.
        return inPinTurn(attempts, personId, async () => {
          pinThrottle.check(device.deviceId, personId);
          pinThrottle.recordFailure(device.deviceId, personId);
          throw new AppError("pin.invalid", {}, { reason: "malformed" });
        });
      }
      const session = await withPinCheckAhead(
        deps.db,
        { personId, pin },
        attempts,
        async (checked) => {
          pinThrottle.check(device.deviceId, personId);
          try {
            const opened = await withTransaction(deps.db, async (tx) => {
              const current = await assertDeviceStillProven(tx, proof);
              refuseSharedDisplaySignIn(current.formFactor);
              const opened = await loginWithPin(tx, {
                deviceId: device.deviceId,
                personId,
                pin,
                checked,
                visitExpiresAt: visit ? visitDeadline() : undefined,
              });
              if (!visit && deps.attendance !== undefined) {
                const [stored] = await tx
                  .select({ openedAt: tillSessions.openedAt })
                  .from(tillSessions)
                  .where(eq(tillSessions.id, opened.id));
                await deps.attendance(tx, {
                  source: "session",
                  key: opened.id,
                  personId: opened.personId,
                  kind: "sign-in",
                  at: stored!.openedAt,
                  offsetMinutes: 0,
                  outcome: "qualified",
                });
              }
              const dashboardEnrolled =
                !visit && (await hasDashboardEnrollment(tx, opened.personId));
              return { ...opened, dashboardEnrolled };
            });
            pinThrottle.clear(device.deviceId, personId);
            return opened;
          } catch (err) {
            if (isAppError(err) && err.code === "pin.invalid") {
              pinThrottle.recordFailure(device.deviceId, personId);
            }
            throw err;
          }
        },
      );
      setSessionCookie(c, session.token, deps.secureCookies);
      // Display only: the server checks each permission itself, so a tampered client list grants
      // nothing.
      return c.json({
        personId: session.personId,
        permissions: visit ? [] : [...session.authority.permissions],
        locale: session.locale,
        ...(visit ? { visit: true } : {}),
        ...(session.dashboardEnrolled ? { dashboardEnrolled: true } : {}),
      });
    });
  app.post("/api/session", signIn(false));
  app.post("/api/session/visit", signIn(true));
  mountTillPinRecoveryRoutes(app, deps, log, pinThrottle);

  // A sign-out carrying the person header never clears the cookie: its answer can reach the browser after the
  // next person's sign-in has replaced it.
  app.delete("/api/session", (c) =>
    run(c, log, async () => {
      const carriesPersonHeader = c.req.header(PERSON_HEADER) !== undefined;
      const chosen =
        c.req.header(DEV_DEVICE_HEADER) === undefined
          ? null
          : await requireDeviceProof(deps, c, { passive: true });
      const token = readSessionToken(c);
      const dashboardToken =
        c.req.query("signOutDashboard") === "1" ? readManagementSessionToken(c) : null;
      if (token !== null)
        await withTransaction(deps.db, async (tx) => {
          const holder = await openSessionPerson(tx, token, chosen?.device.deviceId, true);
          if (holder === null) return;
          const refusal = personRefusal(c, holder);
          if (refusal !== null) throw refusal;
          if (
            dashboardToken !== null &&
            isUuid(dashboardToken) &&
            (await openSessionPerson(tx, token, chosen?.device.deviceId)) !== null
          ) {
            await endManagementSession(tx, dashboardToken, "signed_out", holder);
          }
          await endSession(tx, token);
        });
      if (!carriesPersonHeader) clearSessionCookie(c);
      return c.json({ ok: true });
    }),
  );

  // Profile admission can change while an operator session is open. Recheck it on reload.
  app.get("/api/session", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { passive: true, allowVisit: true });
      await assertRequestDevice(deps, c, session);
      const { personId } = session;
      return deps.db.withWriteLock(async () => {
        const tx = deps.db;
        if (
          !session.visit &&
          !(await canUseDeviceProfile(tx, session.device.deviceProfileId, personId))
        )
          throw new AppError("session.required", {}, { reason: "not_admitted" });
        const [person] = await tx
          .select({
            displayName: persons.displayName,
            locale: persons.locale,
            email: persons.email,
            telephone: persons.telephone,
          })
          .from(persons)
          .where(eq(persons.id, personId));
        const authority = session.visit ? null : await readPersonAuthority(tx, personId);
        const dashboardEnrolled = !session.visit && (await hasDashboardEnrollment(tx, personId));
        c.header("Cache-Control", "no-store");
        return c.json({
          personId,
          displayName: person!.displayName,
          permissions: [...(authority?.permissions ?? [])],
          locale: person!.locale,
          telephone: person!.telephone,
          ...(session.visit ? { visit: true } : { email: person!.email }),
          ...(dashboardEnrolled ? { dashboardEnrolled: true } : {}),
        });
      });
    }),
  );

  // The session, not the body, names the person, so an operator can set only their own locale. A
  // missing or non-string `locale` becomes "", refused as `locale.unsupported`.
  app.put("/api/session/locale", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { allowVisit: true });
      await assertRequestDevice(deps, c, session);
      const { personId } = session;
      const body = await readJsonBody<{ locale?: unknown }>(c);
      const locale = typeof body.locale === "string" ? body.locale : "";
      await withTransaction(deps.db, async (tx) => {
        if (session.visit) await assertStillSignedIn(tx, session);
        await setPersonLocale(tx, { personId, locale });
      });
      return c.body(null, 204);
    }),
  );

  // Deliberately unauthenticated: the lock screen's roster. No PIN material, role or status. A
  // request that identifies a device lists only the people its profile admits, and a kitchen screen
  // nobody, unless it asks for `everyone`, as a roster of colleagues does: that is the list a request
  // with no device gets.
  app.get("/api/staff", (c) =>
    run(c, log, async () => {
      // Resolve the device before this turn: a due sighting takes a turn of its own.
      const device = c.req.query("everyone") === "true" ? null : await tryReadDevice(deps, c);
      if (device !== null && isSharedDisplay(device.formFactor)) return c.json([]);
      const staff = await deps.db.withWriteLock(async () => {
        const tx = deps.db;
        return device === null
          ? listActiveStaff(tx)
          : listStaffAdmittedTo(tx, device.deviceProfileId);
      });
      return c.json(staff);
    }),
  );

  // Unauthenticated boot info the till needs before login; it carries no secrets.
  // A returning box also reads membership here when the signed startup request is refused.
  app.get("/api/till", (c) =>
    run(c, log, async () => {
      // Resolve the device before this turn: a due sighting takes a turn of its own.
      const device = await tryReadDevice(deps, c);
      const held = await readNodeMembership(deps.db);
      const setup = completeTillSetup(
        await deps.db.withWriteLock(() => readTillSetup(deps.db, deps, device)),
        deps.cloudEmergency?.() ?? null,
      );
      return c.json({
        ...setup,
        setupRevision: setupRevisionOf(setup),
        servers: routableServers(held),
        membership: held,
      });
    }),
  );

  // Unauthenticated: the till fetches it before login.
  app.get("/api/locales", (c) =>
    run(c, log, async () => {
      c.header("Vary", "Accept-Language");
      return c.json({
        locales: SUPPORTED_LOCALES,
        venueDefault: deps.venueLocale,
        loginDefault: resolveLoginLocale(c.req.header("Accept-Language"), deps.venueLocale),
      });
    }),
  );
}

// Decided by the device alone, whatever the person or PIN, so the answer is the same for every
// well-formed person id.
function refuseSharedDisplaySignIn(formFactor: FormFactor): void {
  if (isSharedDisplay(formFactor))
    throw new AppError("device.forbidden_action", { action: "sign_in" });
}
