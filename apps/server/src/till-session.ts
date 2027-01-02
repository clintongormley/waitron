import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { and, eq, gt, isNull } from "drizzle-orm";
import {
  AppError,
  deviceId as brandDeviceId,
  diskFullIn,
  isUuid,
  PERSON_HEADER,
} from "@waitron/shared";
import type { DeviceId } from "@waitron/shared";
import { deviceNotDeleted, deviceProfiles, devices, nowIso, withTransaction } from "@waitron/db";
import type { Database, Transaction } from "@waitron/db";
import {
  authorize,
  hashSessionToken,
  tillSessions,
  sightingDue,
  type Permission,
} from "@waitron/identity";
import { isSharedDisplay, profileAllows, type ProfileAction } from "@waitron/layouts";
import { codeOf } from "@waitron/server-kit";
import {
  DEV_DEVICE_HEADER,
  chosenDeviceId,
  type DeviceAuthDeps,
  deviceBindingColumns,
  assertProfileAction,
  deviceProfileJoin,
  requireDeviceProof,
  recordSighting,
  takesPayments,
  toDeviceBinding,
  type DeviceBinding,
} from "./device-session.js";
// Side-effect only: the file that throws `session.required` imports its registry.
import "./errors.js";

export const SESSION_COOKIE = "waitron_till_session";

export const visitDeadline = () => new Date(Date.now() + 30_000).toISOString();

type SessionOptions = {
  snapshot?: { view: Transaction; dueAt?: string };
  permission?: Permission;
  action?: ProfileAction;
  passive?: boolean;
  allowVisit?: boolean;
};

/** The statuses of `requireSession`'s refusals of the session itself, for a surface's status map. */
export const SESSION_STATUS = {
  "session.required": 401,
  "session.person_not_signed_in": 409,
} as const satisfies Record<string, ContentfulStatusCode>;

export { isUuid };

/**
 * Canonicalise a UUID to the lowercase-hyphenated form `newId` mints, or `null` when the value is not
 * a UUID in any spelling. Two reasons to call it: the wrong-PIN throttle keys on the string
 * (`pin-throttle.ts`), so uncanonicalised spellings of one personId would each get a fresh back-off
 * bucket; and id columns are plain `text`, so a differently-spelled id matches no row.
 */
export function canonicaliseUuid(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const hex = value
    .trim()
    .replace(/^\{(.*)\}$/, "$1")
    .replace(/-/g, "")
    .toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(hex)) return null;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function sessionCookieName(c: Context): string | null {
  const device = c.req.header(DEV_DEVICE_HEADER);
  return device === undefined
    ? SESSION_COOKIE
    : isUuid(device)
      ? `${SESSION_COOKIE}_${device}`
      : null;
}

/** `secure` comes from `TillApiDeps.secureCookies`: false when the host serves plain HTTP. */
export function setSessionCookie(c: Context, token: string, secure: boolean): void {
  const name = sessionCookieName(c);
  if (name === null) throw new AppError("device.unauthorized", {});
  setCookie(c, name, token, {
    httpOnly: true,
    secure,
    sameSite: "Strict",
    path: "/",
  });
}

/** `path` must match the one `setSessionCookie` wrote with, or the browser keeps the original. */
export function clearSessionCookie(c: Context): void {
  const name = sessionCookieName(c);
  if (name !== null) deleteCookie(c, name, { path: "/" });
}

export function readSessionToken(c: Context): string | null {
  const name = sessionCookieName(c);
  return name === null ? null : (getCookie(c, name) ?? null);
}

export function hasSessionCookie(c: Context): boolean {
  return readSessionToken(c) !== null;
}

/** The person whose open session `token` names, on `deviceId` when one is given; `null` when it
 * names none. */
export async function openSessionPerson(
  db: Database | Transaction,
  token: string,
  deviceId?: string,
  forSignOut = false,
): Promise<string | null> {
  const [found] = await db
    .select({ personId: tillSessions.personId })
    .from(tillSessions)
    .where(
      and(
        eq(tillSessions.tokenHash, hashSessionToken(token)),
        deviceId === undefined ? undefined : eq(tillSessions.deviceId, deviceId),
        isNull(tillSessions.endedAt),
        forSignOut ? undefined : isNull(tillSessions.visitExpiresAt),
      ),
    );
  return found?.personId ?? null;
}

/**
 * The refusal for a request whose person header does not name `personId`, the person of its open
 * session; `null` when it names that person. A request naming no one, with no header, an empty one
 * or one that is not a UUID, is refused as another person is, and echoes no id.
 */
export function personRefusal(c: Context, personId: string): AppError | null {
  const named = canonicaliseUuid(c.req.header(PERSON_HEADER));
  if (named !== null && named === canonicaliseUuid(personId)) return null;
  return new AppError("session.person_not_signed_in", { personId: named });
}

/** Who is signed in on a device, as the request sees it. */
export type SignedInPerson =
  | { outcome: "nobody" }
  | { outcome: "person"; personId: string }
  | { outcome: "refused"; refusal: AppError };

/** The person of the request's open session on `deviceId`. Nobody when there is none: a missing,
 * unknown or ended session, or one opened on another device. Refused when the request does not
 * name that session's person. */
export async function signedInPersonOn(
  tx: Transaction,
  c: Context,
  deviceId: string,
): Promise<SignedInPerson> {
  const token = readSessionToken(c);
  if (token === null || !isUuid(token)) return { outcome: "nobody" };
  const personId = await openSessionPerson(tx, token, deviceId);
  if (personId === null) return { outcome: "nobody" };
  const refusal = personRefusal(c, personId);
  return refusal === null ? { outcome: "person", personId } : { outcome: "refused", refusal };
}

export async function interactiveKitchen(tx: Transaction, deviceId: string): Promise<boolean> {
  const { VENUE_SERVICE } = await import("./modules.js");
  const screens = await VENUE_SERVICE.readDeviceKitchenScreens(tx, deviceId);
  return screens.some(
    (screen) => screen.available && (screen.kind === "station" || screen.kind === "pass"),
  );
}

export async function assertClockAccess(tx: Transaction, device: DeviceBinding, visit?: boolean) {
  if (
    visit &&
    isSharedDisplay(device.formFactor) &&
    (await interactiveKitchen(tx, device.deviceId))
  )
    return;
  assertProfileAction(device, "clock-in");
}

async function readSessionRow(
  tx: Database | Transaction,
  token: string,
  c: Context,
  allowVisit = false,
) {
  const [found] = await tx
    .select({
      id: tillSessions.id,
      visitExpiresAt: tillSessions.visitExpiresAt,
      personId: tillSessions.personId,
      deviceId: tillSessions.deviceId,
      active: devices.active,
      tokenHash: devices.tokenHash,
      lastSeenAt: devices.lastSeenAt,
      ...deviceBindingColumns,
    })
    .from(tillSessions)
    // Always matches: `device_id` is NOT NULL with a RESTRICT foreign key.
    .innerJoin(devices, eq(devices.id, tillSessions.deviceId))
    .innerJoin(deviceProfiles, deviceProfileJoin)
    .where(and(eq(tillSessions.tokenHash, hashSessionToken(token)), isNull(tillSessions.endedAt)));
  if (found === undefined) throw new AppError("session.required", {});
  if (found.visitExpiresAt !== null && (!allowVisit || found.visitExpiresAt <= nowIso()))
    throw new AppError("session.required", {});
  if (!found.active) throw new AppError("device.unauthorized", {});
  if (
    isSharedDisplay(found.formFactor) &&
    (found.visitExpiresAt === null || !(await interactiveKitchen(tx, found.deviceId)))
  )
    throw new AppError("session.required", {});
  const refusal = personRefusal(c, found.personId);
  if (refusal !== null) throw refusal;
  return found;
}

export async function readTillSession(db: Database, c: Context) {
  const token = readSessionToken(c);
  if (token === null || !isUuid(token)) throw new AppError("session.required", {});
  const row = await readSessionRow(db, token, c);
  return {
    personId: row.personId,
    sessionId: row.id,
    deviceId: brandDeviceId(row.deviceId),
    device: toDeviceBinding(row.deviceId, row),
  };
}

/**
 * Resolves the request's cookie to an OPEN shift session and the device it was opened on, or throws
 * `session.required`. The lookup is by the token's hash with `ended_at IS NULL`, so an unknown token
 * and a logged-out session fail as a missing cookie does. A session whose device has been revoked
 * throws `device.unauthorized`, and a request not naming its person `session.person_not_signed_in`.
 * Login and logout deliberately do not call this. With `permission`,
 * the session's person must also hold it (`authorize`, no override), checked in the same
 * transaction. An action needs proof of the same device. Only an interactive kitchen visit
 * permits personal clocking without a till profile granting clock-in.
 * When a full disk refuses that transaction, the same checks run outside it and nothing is stamped.
 */
export async function requireSession(
  deps: DeviceAuthDeps,
  c: Context,
  options: SessionOptions = {},
): Promise<{
  personId: string;
  sessionId: string;
  deviceId: DeviceId;
  device: DeviceBinding;
  visit?: true;
}> {
  const chosen = chosenDeviceId(deps, c);
  if (chosen === null) throw new AppError("device.unauthorized", {});
  let row: Awaited<ReturnType<typeof readSessionRow>>;
  try {
    row = await resolveSession(deps, c, options);
  } catch (error) {
    // The header's refusal wins over the session's.
    if (chosen !== undefined)
      await requireDeviceProof(deps, c, { passive: true, view: options.snapshot?.view });
    throw error;
  }
  if (chosen !== undefined || options.action !== undefined || row.visitExpiresAt !== null) {
    // Session resolution owns the activity stamp, so the proof is passive.
    const proven = await requireDeviceProof(deps, c, {
      passive: true,
      read: row,
      view: options.snapshot?.view,
    });
    if (proven.device.deviceId !== row.deviceId) throw new AppError("device.unauthorized", {});
    provenDevices.set(c, row.deviceId);
  }
  return {
    personId: row.personId,
    sessionId: row.id,
    deviceId: brandDeviceId(row.deviceId),
    device: toDeviceBinding(row.deviceId, row),
    ...(row.visitExpiresAt !== null ? { visit: true } : {}),
  };
}

export async function withSessionRead<T>(
  deps: DeviceAuthDeps,
  c: Context,
  read: (view: Transaction, session: Awaited<ReturnType<typeof requireSession>>) => Promise<T>,
): Promise<T> {
  const { result, session, dueAt } = await deps.db.withReadTransaction(async (view) => {
    const snapshot: { view: Transaction; dueAt?: string } = { view };
    const session = await requireSession(deps, c, { snapshot });
    return { result: await read(view, session), session, dueAt: snapshot.dueAt };
  });
  if (dueAt !== undefined) {
    try {
      await withTransaction(deps.db, async (tx) => {
        await assertStillSignedIn(tx, session);
        await recordSighting(tx, session.deviceId, dueAt);
      });
    } catch (error) {
      if (!diskFullIn(error)) throw error;
      await assertStillSignedIn(deps.db, session);
    }
  }
  return result;
}

async function resolveSession(deps: DeviceAuthDeps, c: Context, options: SessionOptions) {
  const token = readSessionToken(c);
  if (token === null) throw new AppError("session.required", {});
  const check = async (tx: Database | Transaction, stamp: boolean) => {
    const found = await readSessionRow(tx, token, c, options.allowVisit);
    const seenAt = nowIso();
    if (stamp && sightingDue(found.lastSeenAt, seenAt)) {
      if (options.snapshot) options.snapshot.dueAt = seenAt;
      else await recordSighting(tx, found.deviceId, seenAt);
    }
    if (options.permission !== undefined) {
      await authorize(tx, { sessionId: found.id, permission: options.permission });
    }
    if (
      options.action !== undefined &&
      !(
        options.action === "clock-in" &&
        found.visitExpiresAt !== null &&
        isSharedDisplay(found.formFactor)
      )
    ) {
      assertProfileAction(toDeviceBinding(found.deviceId, found), options.action);
    }
    return found;
  };
  if (options.snapshot) return check(options.snapshot.view, true);
  try {
    return await withTransaction(deps.db, (tx) => check(tx, options.passive !== true));
  } catch (error) {
    if (!diskFullIn(error)) throw error;
    return check(deps.db, false);
  }
}

// Module-private rather than Hono's request variables (`c.set`), so that nothing outside this file
// can mark a device proven.
const provenDevices = new WeakMap<Context, string>();

export async function assertRequestDevice(
  deps: DeviceAuthDeps,
  c: Context,
  session: { deviceId: string },
): Promise<void> {
  if (provenDevices.get(c) === session.deviceId) return;
  // Session resolution owns the activity stamp, including whether this request is passive.
  const proven = await requireDeviceProof(deps, c, { passive: true });
  if (proven.device.deviceId !== session.deviceId) throw new AppError("device.unauthorized", {});
  provenDevices.set(c, session.deviceId);
}

/** Whether a delivery status read may show the addresses emailed to and offer an A4 retry: the
 * profile of `session`'s device may print receipts and the request proves that device. A request
 * without the proof answers false. */
export async function mayDeliverInvoice(
  deps: DeviceAuthDeps,
  c: Context,
  session: { deviceId: string; device: DeviceBinding },
): Promise<boolean> {
  return profileAllows(session.device, "print-receipt") && (await provesDevice(deps, c, session));
}

/** Whether this request may see the address a reopened bill's correction would be emailed to: it
 * proves `session`'s device, whose profile may print receipts or takes payments. A till that takes
 * payments closes the bill, which sends that email, so it is shown where it goes. */
export async function maySeeCorrectionAddress(
  deps: DeviceAuthDeps,
  c: Context,
  session: { deviceId: string; device: DeviceBinding },
): Promise<boolean> {
  return (
    (profileAllows(session.device, "print-receipt") || takesPayments(session.device)) &&
    (await provesDevice(deps, c, session))
  );
}

async function provesDevice(
  deps: DeviceAuthDeps,
  c: Context,
  session: { deviceId: string },
): Promise<boolean> {
  return assertRequestDevice(deps, c, session).then(
    () => true,
    (error: unknown) => {
      if (codeOf(error) === "device.unauthorized") return false;
      throw error;
    },
  );
}

type SignIn = { deviceId: string; sessionId: string; personId: string; visit?: boolean };

async function assertOpenSession(tx: Transaction, ids: SignIn): Promise<void> {
  const [session] = await tx
    .select({ id: tillSessions.id })
    .from(tillSessions)
    .where(
      and(
        eq(tillSessions.id, ids.sessionId),
        eq(tillSessions.deviceId, ids.deviceId),
        eq(tillSessions.personId, ids.personId),
        isNull(tillSessions.endedAt),
        ids.visit === true
          ? gt(tillSessions.visitExpiresAt, nowIso())
          : isNull(tillSessions.visitExpiresAt),
      ),
    );
  if (session === undefined) throw new AppError("session.required", {});
}

function activeDevice(deviceId: string) {
  return and(eq(devices.id, deviceId), eq(devices.active, true), deviceNotDeleted());
}

export async function assertStillSignedIn(tx: Transaction, ids: SignIn): Promise<void> {
  await assertOpenSession(tx, ids);
  const [device] = await tx
    .select({ id: devices.id })
    .from(devices)
    .where(activeDevice(ids.deviceId));
  if (device === undefined) throw new AppError("device.unauthorized", {});
}

// Equipment and profile changes report a removed device even when removal also ended the session.
export async function requireSignedInDevice(tx: Transaction, ids: SignIn) {
  const [device] = await tx
    .select({ id: devices.id, ...deviceBindingColumns })
    .from(devices)
    .innerJoin(deviceProfiles, deviceProfileJoin)
    .where(activeDevice(ids.deviceId));
  if (device === undefined) throw new AppError("device.unauthorized", {});
  await assertOpenSession(tx, ids);
  return device;
}
