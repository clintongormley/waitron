import { withTransaction } from "@waitron/db";
import {
  assertPinLength,
  checkedPersonTelephone,
  hashPinAsync,
  listManagerPinStaff,
  persons,
  replacePersonPin,
  setManagerPin,
  tillSessions,
  verifyThrottledCredential,
  type PinThrottle,
} from "@waitron/identity";
import { isSharedDisplay } from "@waitron/layouts";
import { readJsonBody, requireNullableString } from "@waitron/server-kit";
import { AppError, createLabelComparator } from "@waitron/shared";
import { and, eq, isNotNull } from "drizzle-orm";
import type { Context, Hono } from "hono";
import { requireDeviceProof } from "./device-session.js";
import type { Logger } from "./logger.js";
import { inPinTurn, withPinCheckAhead } from "./pin-check-ahead.js";
import type { TillApiDeps } from "./till-api-deps.js";
import { run } from "./till-api-errors.js";
import { recordSignIn } from "./till-sign-in-use.js";
import {
  assertRequestDevice,
  assertStillSignedIn,
  canonicaliseUuid,
  requireSession,
  interactiveKitchen,
  visitDeadline,
} from "./till-session.js";
import "./errors.js";

export function mountTillAccountRoutes(
  app: Hono,
  deps: TillApiDeps,
  log: Logger,
  throttle: PinThrottle,
): void {
  const ownSession = async (c: Context) => {
    const session = await requireSession(deps, c, { allowVisit: true, passive: true });
    await assertRequestDevice(deps, c, session);
    return session;
  };

  const managerSession = async (c: Context) => {
    const session = await requireSession(deps, c, { permission: "person.manage" });
    await assertRequestDevice(deps, c, session);
    return session;
  };

  app.get("/api/session/manager-pin", (c) =>
    run(c, log, async () => {
      const session = await managerSession(c);
      const staff = await withTransaction(deps.db, async (tx) => {
        await assertStillSignedIn(tx, session);
        return listManagerPinStaff(tx, session.personId, deps.venueLocale);
      });
      return c.json(staff, { headers: { "Cache-Control": "no-store" } });
    }),
  );

  app.put("/api/session/manager-pin", (c) =>
    run(c, log, async () => {
      const session = await managerSession(c);
      const body = await readJsonBody<{ personId?: unknown; pin?: unknown }>(c);
      const personId = canonicaliseUuid(body.personId);
      if (personId === null) throw new AppError("profile.invalid", { field: "personId" });
      if (typeof body.pin !== "string" || /\D/.test(body.pin))
        throw new AppError("profile.invalid", { field: "pin" });
      assertPinLength(body.pin);
      const pinHash = await hashPinAsync(body.pin);
      await withTransaction(deps.db, async (tx) => {
        await assertStillSignedIn(tx, session);
        await setManagerPin(tx, { actorId: session.personId, personId, pinHash });
      });
      return c.body(null, 204);
    }),
  );

  app.get("/api/session/visit/staff", (c) =>
    run(c, log, async () => {
      const { device } = await requireDeviceProof(deps, c, { passive: true });
      if (
        isSharedDisplay(device.formFactor) &&
        !(await interactiveKitchen(deps.db, device.deviceId))
      )
        throw new AppError("session.required", {});
      const people = await deps.db
        .select({ personId: persons.id, displayName: persons.displayName })
        .from(persons)
        .where(and(eq(persons.status, "active"), isNotNull(persons.pinHash)));
      const compare = createLabelComparator(deps.venueLocale);
      people.sort(
        (a, b) => compare(a.displayName, b.displayName) || a.personId.localeCompare(b.personId),
      );
      return c.json(people);
    }),
  );

  app.post("/api/session/visit/activity", (c) =>
    run(c, log, async () => {
      const session = await ownSession(c);
      if (!session.visit) throw new AppError("session.required", {});
      await withTransaction(deps.db, async (tx) => {
        await assertStillSignedIn(tx, session);
        await tx
          .update(tillSessions)
          .set({ visitExpiresAt: visitDeadline() })
          .where(eq(tillSessions.id, session.sessionId));
      });
      return c.body(null, 204);
    }),
  );

  app.post("/api/session/till-use", (c) =>
    run(c, log, async () => {
      const session = await ownSession(c);
      if (session.visit) throw new AppError("session.required", {});
      await withTransaction(deps.db, async (tx) => {
        await assertStillSignedIn(tx, session);
        if (deps.attendance !== undefined) await recordSignIn(deps.attendance, tx, session);
      });
      return c.body(null, 204);
    }),
  );

  app.put("/api/session/phone", (c) =>
    run(c, log, async () => {
      const session = await ownSession(c);
      const body = await readJsonBody<{ telephone?: unknown }>(c);
      const input = requireNullableString(body.telephone, "telephone");
      const telephone = await withTransaction(deps.db, async (tx) => {
        await assertStillSignedIn(tx, session);
        const [saved] = await tx
          .select({ telephone: persons.telephone })
          .from(persons)
          .where(eq(persons.id, session.personId));
        const telephone = await checkedPersonTelephone(tx, input, saved?.telephone);
        await tx.update(persons).set({ telephone }).where(eq(persons.id, session.personId));
        return telephone;
      });
      return c.json({ telephone });
    }),
  );

  app.put("/api/session/pin", (c) =>
    run(c, log, async () => {
      const session = await ownSession(c);
      const { currentPin, pin } = await readJsonBody<{ currentPin?: unknown; pin?: unknown }>(c);
      if (typeof pin !== "string") throw new AppError("profile.invalid", { field: "pin" });
      assertPinLength(pin);
      const { personId, deviceId } = session;
      const attempts = { throttle, slot: deviceId };
      const credential = typeof currentPin === "string" ? { personId, pin: currentPin } : undefined;
      const replace = async (checked?: Parameters<typeof verifyThrottledCredential>[4]) => {
        throttle.check(deviceId, personId);
        const pinHash = await hashPinAsync(pin);
        await withTransaction(deps.db, async (tx) => {
          await assertStillSignedIn(tx, session);
          await verifyThrottledCredential(tx, personId, currentPin, attempts, checked);
          await replacePersonPin(tx, personId, pinHash);
        });
      };
      if (credential === undefined) await inPinTurn(attempts, personId, replace);
      else await withPinCheckAhead(deps.db, credential, attempts, replace);
      return c.body(null, 204);
    }),
  );
}
