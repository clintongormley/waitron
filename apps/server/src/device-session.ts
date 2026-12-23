import { and, eq, isNull, lt, or } from "drizzle-orm";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { AppError, diskFullIn, isUuid } from "@waitron/shared";
import { deviceProfiles, devices, nowIso, withTransaction } from "@waitron/db";
import type { Database, Transaction } from "@waitron/db";
import { profileAllows } from "@waitron/layouts";
import type { CapabilityFlag, FormFactor, ProfileAction } from "@waitron/layouts";
import { signInWithToken, sightingDue, staleBefore } from "@waitron/identity";
// Side-effect only: keeps `device.unauthorized` (errors.ts) reachable from the file that throws it.
import "./errors.js";

// The transaction handle is the database handle (withTransaction); sightings stay with that
// open venue and remain useful when the full disk refuses the persisted stamp.
const liveSightings = new WeakMap<Transaction, Map<string, string>>();
const stationSightings = new WeakMap<
  Transaction,
  Map<string, { profileId: string; stations: ReadonlySet<string>; at: string }>
>();

export function reportStationControl(
  tx: Transaction,
  device: DeviceBinding,
  stationIds: readonly string[],
): void {
  let sightings = stationSightings.get(tx);
  if (sightings === undefined) {
    sightings = new Map();
    stationSightings.set(tx, sightings);
  }
  sightings.set(device.deviceId, {
    profileId: device.deviceProfileId,
    stations: new Set(stationIds),
    at: nowIso(),
  });
}

export function stationControlSighting(tx: Transaction, deviceId: string, profileId: string) {
  const report = stationSightings.get(tx)?.get(deviceId);
  return report?.profileId === profileId ? report : undefined;
}

export function lastDeviceSighting(
  tx: Transaction,
  deviceId: string,
  saved: string | null,
): string | null {
  const live = liveSightings.get(tx)?.get(deviceId);
  return live !== undefined && (saved === null || live > saved) ? live : saved;
}

/** The trusted-device cookie: a long-lived DEVICE identity, unlike the session cookies. */
export const DEVICE_COOKIE = "waitron_device";

/** A token-free device choice, accepted only when the server enables its chooser. */
export const DEV_DEVICE_HEADER = "x-waitron-dev-device";
/** The device's own clock, in milliseconds since the epoch, sent with its equipment read. */
export const DEVICE_CLOCK_HEADER = "x-waitron-device-clock";

/** One year: a kitchen display must stay enrolled across reboots and power cuts. Revocation does
 * not wait on it: `requireDevice` rejects an `active = false` device whatever the cookie's
 * lifetime. */
const DEVICE_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

/**
 * The `Domain` a device cookie is scoped to: the venue domain when the request host is it or a
 * subdomain of it, and host-only otherwise. The leading-dot check is what stops
 * `notdeli.waitron.app` from matching `deli.waitron.app`.
 */
export function cookieDomainFor(
  host: string | undefined,
  venueDomain: string | undefined,
): string | undefined {
  if (host === undefined || venueDomain === undefined) return undefined;
  const bare = host.replace(/:\d+$/, "").toLowerCase();
  return bare === venueDomain || bare.endsWith("." + venueDomain) ? venueDomain : undefined;
}

/**
 * The row id selects and the candidate token validates. The
 * `Domain` is resolved here, as {@link clearDeviceCookie} resolves it, so both compute the SAME
 * scope — an un-enrol that cleared a differently-scoped cookie would fail to delete it.
 */
export function setDeviceCookie(
  c: Context,
  value: string,
  secure: boolean,
  venueDomain?: string,
): void {
  const domain = cookieDomainFor(c.req.header("host"), venueDomain);
  // A host-only cookie from before would be sent ahead of the domain one. It is expired FIRST: a
  // browser that keys both as one entry would otherwise delete the cookie just set.
  if (domain !== undefined) deleteCookie(c, DEVICE_COOKIE, { path: "/" });
  setCookie(c, DEVICE_COOKIE, value, {
    httpOnly: true,
    secure,
    sameSite: "Strict",
    path: "/",
    maxAge: DEVICE_COOKIE_MAX_AGE_SECONDS,
    ...(domain === undefined ? {} : { domain }),
  });
}

/** `path` and `Domain` must match what {@link setDeviceCookie} wrote, or the browser keeps the
 * original cookie. */
export function clearDeviceCookie(c: Context, venueDomain?: string): void {
  const domain = cookieDomainFor(c.req.header("host"), venueDomain);
  deleteCookie(c, DEVICE_COOKIE, { path: "/" });
  if (domain !== undefined) deleteCookie(c, DEVICE_COOKIE, { path: "/", domain });
}

export function readDeviceCookie(c: Context): string | null {
  return getCookie(c, DEVICE_COOKIE) ?? null;
}

/** The candidate is the only proof for sign-in and status. A returning join can also read prior. */
export function parseDeviceCookie(
  raw: string | null,
): { id: string; token: string; prior?: string } | null {
  if (raw === null) return null;
  const [id, token, prior, extra] = raw.split(".");
  if (id === undefined || !isUuid(id) || !token || prior === "" || extra !== undefined) return null;
  return { id, token, ...(prior === undefined ? {} : { prior }) };
}

/** The identity a `requireDevice` call resolves the cookie to. Its equipment is read through
 * `device-equipment.ts`, not from this row. */
export interface DeviceBinding {
  deviceId: string;
  // Read from the device's profile; the device KIND is derived from it via `kindOfFormFactor`.
  formFactor: FormFactor;
  label: string;
  deviceProfileId: string;
  capabilities: CapabilityFlag[];
}

// The join always matches: `device_profile_id` is NOT NULL with a RESTRICT foreign key.
export const deviceProfileJoin = eq(deviceProfiles.id, devices.deviceProfileId);
export const deviceBindingColumns = {
  formFactor: deviceProfiles.formFactor,
  label: devices.label,
  deviceProfileId: devices.deviceProfileId,
  capabilities: deviceProfiles.capabilities,
};

/**
 * Carries NO authentication: the caller has already fetched an `active` row and, on the cookie
 * path, verified the token. A `tokenHash` on the passed row is never copied through.
 */
export function toDeviceBinding(
  deviceId: string,
  // `capabilities` arrives as `unknown` (device-profiles.ts leaves the column untyped), so it is
  // cast here.
  row: Omit<DeviceBinding, "deviceId" | "capabilities"> & { capabilities: unknown },
): DeviceBinding {
  return {
    deviceId,
    formFactor: row.formFactor,
    label: row.label,
    deviceProfileId: row.deviceProfileId,
    capabilities: row.capabilities as CapabilityFlag[],
  };
}

export interface DeviceAuthDeps {
  db: Database;
  devMode?: boolean;
  deviceChooserEnabled?: boolean;
}

/** {@link readDeviceProof}'s binding alone. */
export async function tryReadDevice(
  deps: DeviceAuthDeps,
  c: Context,
): Promise<DeviceBinding | null> {
  return (await readDeviceProof(deps, c))?.device ?? null;
}

/**
 * What authenticating a request's device proved: its binding, and the stored token hash the cookie
 * verified against — `null` for the chooser header, which carries no token.
 */
export interface DeviceProof {
  device: DeviceBinding;
  tokenHash: string | null;
}

/**
 * The device the chooser header names: `undefined` without the header, `null` when the server's
 * chooser is off or the header is not a UUID.
 */
export function chosenDeviceId(deps: DeviceAuthDeps, c: Context): string | null | undefined {
  const override = c.req.header(DEV_DEVICE_HEADER);
  if (override === undefined) return undefined;
  return (deps.deviceChooserEnabled ?? deps.devMode === true) && isUuid(override) ? override : null;
}

/**
 * A device row the caller has just read in this request, with `devices.active` as read: a passive
 * proof of that device checks the header or the cookie's token against it instead of reading the
 * device again.
 */
export interface KnownDeviceRow extends Omit<DeviceBinding, "capabilities"> {
  capabilities: unknown;
  active: boolean;
  tokenHash: string;
  lastSeenAt: string | null;
}

/**
 * Reads and authenticates the request's device, returning its {@link DeviceProof} or `null` at
 * EVERY miss — a missing or malformed cookie, an unknown or revoked device, or a token that does
 * not match. The id selects the row and the token validates it. A read that matches writes the
 * `last_seen_at` sighting only when one is due and the read is not passive; that sequence is
 * {@link signInWithToken}'s, which {@link readDevDevice} repeats for the dev header. `read` is used
 * only by a passive proof, which writes nothing and so never reads the row again under the lock.
 */
async function readDeviceProof(
  deps: DeviceAuthDeps,
  c: Context,
  options: { passive?: boolean; view?: Transaction | undefined; read?: KnownDeviceRow } = {},
): Promise<DeviceProof | null> {
  const read = options.passive === true ? options.read : undefined;
  // The dev header WINS over the cookie and does not fall back to it: an override naming a bad
  // device is a clean miss, not a silent switch to the cookie's identity.
  const override = chosenDeviceId(deps, c);
  if (override !== undefined) {
    if (override === null) return null;
    if (read?.deviceId === override)
      return read.active ? { device: toDeviceBinding(override, read), tokenHash: null } : null;
    const device = await readDevDevice(deps.db, override, options);
    return device === null ? null : { device, tokenHash: null };
  }

  const parsed = parseDeviceCookie(readDeviceCookie(c));
  if (parsed === null) return null;
  const { id: deviceId, token } = parsed;

  const readRow = async (on: Database | Transaction) => {
    // `active = true` is the revocation filter: a revoked device is simply not found.
    if (read?.deviceId === deviceId) return read.active ? read : undefined;
    const [found] = await (options.view ?? on)
      .select({
        tokenHash: devices.tokenHash,
        lastSeenAt: devices.lastSeenAt,
        ...deviceBindingColumns,
      })
      .from(devices)
      .innerJoin(deviceProfiles, deviceProfileJoin)
      .where(and(eq(devices.id, deviceId), eq(devices.active, true)));
    return found;
  };
  const row = await signInWithToken(deps.db, {
    token,
    readRow,
    recordSighting: (tx, seenAt) => recordSighting(tx, deviceId, seenAt),
    passive: options.passive,
  });
  if (row === null) return null;
  if (options.passive !== true) noteLiveSighting(deps.db, deviceId);
  return { device: toDeviceBinding(deviceId, row), tokenHash: row.tokenHash };
}

function noteLiveSighting(db: Database, deviceId: string): void {
  let sightings = liveSightings.get(db);
  if (sightings === undefined) {
    sightings = new Map();
    liveSightings.set(db, sightings);
  }
  sightings.set(deviceId, nowIso());
}

/** {@link signInWithToken}'s sequence for the dev header, which carries no token to check. */
async function readDevDevice(
  db: Database,
  deviceId: string,
  options: { passive?: boolean; view?: Transaction | undefined },
): Promise<DeviceBinding | null> {
  const readRow = async (on: Database | Transaction) => {
    const [found] = await on
      .select({ lastSeenAt: devices.lastSeenAt, ...deviceBindingColumns })
      .from(devices)
      .innerJoin(deviceProfiles, deviceProfileJoin)
      .where(and(eq(devices.id, deviceId), eq(devices.active, true)));
    return found;
  };
  let row = await readRow(options.view ?? db);
  if (row === undefined) return null;
  if (options.passive === true) return toDeviceBinding(deviceId, row);

  const seenAt = nowIso();
  if (sightingDue(row.lastSeenAt, seenAt)) {
    try {
      row = await withTransaction(db, async (tx) => {
        const current = await readRow(tx);
        if (current !== undefined) await recordSighting(tx, deviceId, seenAt);
        return current;
      });
    } catch (error) {
      if (!diskFullIn(error)) throw error;
      row = await readRow(db);
    }
    if (row === undefined) return null;
  }
  noteLiveSighting(db, deviceId);
  return toDeviceBinding(deviceId, row);
}

/**
 * Records that `deviceId` was seen at `seenAt`, unless a sighting inside the last minute is already
 * recorded: the same check in the update keeps concurrent requests that all read a stale row to one
 * write. At most one a minute because it is checked on every authenticated request, and the
 * dashboard shows last-seen only to the minute (`devices-screen.ts`'s `#lastSeen`).
 */
export async function recordSighting(
  tx: Transaction,
  deviceId: string,
  seenAt: string,
): Promise<void> {
  await tx
    .update(devices)
    .set({ lastSeenAt: seenAt })
    .where(
      and(
        eq(devices.id, deviceId),
        // A never-seen device has NULL here and `<` is UNKNOWN for NULL, so the first sighting
        // needs its own alternative or it would never be written.
        or(isNull(devices.lastSeenAt), lt(devices.lastSeenAt, staleBefore(seenAt))),
      ),
    );
}

/** Throwing wrapper over {@link requireDeviceProof}: every miss becomes the SAME
 * `device.unauthorized`. */
export async function requireDevice(deps: DeviceAuthDeps, c: Context): Promise<DeviceBinding> {
  return (await requireDeviceProof(deps, c)).device;
}

/** {@link requireDevice}, keeping the proof for {@link assertDeviceStillProven}. */
export async function requireDeviceProof(
  deps: DeviceAuthDeps,
  c: Context,
  options: { passive?: boolean; view?: Transaction | undefined; read?: KnownDeviceRow } = {},
): Promise<DeviceProof> {
  const proof = await readDeviceProof(deps, c, options);
  if (proof === null) throw new AppError("device.unauthorized", {});
  return proof;
}

/**
 * Refuses `device.unauthorized`, as {@link requireDevice} refuses a miss, unless the device is
 * still active and still holds the token hash `proof` verified: a device disabled and enabled again
 * since holds a new one. A proof with no hash (a dev-header proof, or a binding resolved from a shift
 * session) has only `active` checked again. Call it
 * inside the transaction when writing on the device's behalf, so the check and those writes share
 * the venue's write lock. Returns the device's binding as it stands now, which may name another
 * profile than `proof` does.
 */
export async function assertDeviceStillProven(
  tx: Database | Transaction,
  proof: DeviceProof,
): Promise<DeviceBinding> {
  const { deviceId } = proof.device;
  const [row] = await tx
    .select({ tokenHash: devices.tokenHash, ...deviceBindingColumns })
    .from(devices)
    .innerJoin(deviceProfiles, deviceProfileJoin)
    .where(and(eq(devices.id, deviceId), eq(devices.active, true)));
  if (row === undefined || (proof.tokenHash !== null && row.tokenHash !== proof.tokenHash)) {
    throw new AppError("device.unauthorized", {});
  }
  return toDeviceBinding(deviceId, row);
}

/**
 * Refuses `device.forbidden_action` when the device's active profile does not permit `action`
 * (`profileAllows`: a shared display may only take, prepare and hand over). `label` is the
 * refusal's `action` param, which the routes that predate the action names keep. `null` (no
 * device) passes.
 */
export function assertProfileAction(
  device: DeviceBinding | null,
  action: ProfileAction,
  label: string = action,
): void {
  if (device !== null && !profileAllows(device, action)) {
    throw new AppError("device.forbidden_action", { action: label });
  }
}

/**
 * {@link assertProfileAction} for a route that may not have resolved its device: `device` is a
 * pre-resolved binding, `null` for no device, which passes; omitted, the request's device cookie is
 * read here.
 */
export async function assertDeviceCapability(
  deps: DeviceAuthDeps,
  c: Context,
  capability: ProfileAction,
  action: string,
  device?: DeviceBinding | null,
): Promise<void> {
  const resolved = device === undefined ? await tryReadDevice(deps, c) : device;
  assertProfileAction(resolved, capability, action);
}

/** A device whose profile does not take cash is refused a cash payment. No device passes, as in {@link assertDeviceCapability}. */
export function assertTakesCash(device: DeviceBinding | null): void {
  if (device !== null && !profileAllows(device, "take-cash")) {
    throw new AppError("device.cash_not_allowed", {});
  }
}

/** How money is taken or given back: cash, a card keyed on a separate terminal, or a card on a
 * connected reader. */
export type TenderKind = "cash" | "hand-keyed-card" | "reader-card";

/**
 * Refuses a tender the device's profile does not take: cash as {@link assertTakesCash}, a hand-keyed
 * card without `hand-keyed-card-payment`, a reader card without `integrated-card-payment` (refused
 * as action `pay`). No tender, or no device, passes.
 */
export function assertTakesTender(
  device: DeviceBinding | null,
  tender: TenderKind | undefined,
): void {
  if (tender === "cash") assertTakesCash(device);
  if (tender === "hand-keyed-card") assertProfileAction(device, "hand-keyed-card-payment");
  if (tender === "reader-card") assertProfileAction(device, "integrated-card-payment", "pay");
}

const PAYMENT_ACTIONS = [
  "take-cash",
  "integrated-card-payment",
  "hand-keyed-card-payment",
] as const satisfies readonly ProfileAction[];

/** Whether the device's profile takes any kind of payment. */
export function takesPayments(device: DeviceBinding): boolean {
  return PAYMENT_ACTIONS.some((action) => profileAllows(device, action));
}

/** Whether `device` takes orders or any payment; `null` (no device) counts as one that does. */
export function takesOrdersOrPayment(device: DeviceBinding | null): boolean {
  return (
    device === null ||
    profileAllows(device, "take-orders") ||
    takesPayments(device)
  );
}

/** Whether `device` may email a sale's document on the till's delivery routes (`/deliveries` and its
 * retry): it takes orders or any payment, or prints receipts; `null` (no device) may. */
export function mayEmailDocument(device: DeviceBinding | null): boolean {
  return device === null || takesOrdersOrPayment(device) || profileAllows(device, "print-receipt");
}

/** Refuses a device {@link mayEmailDocument} does not allow, with `label` as the `action` param. */
export function assertMayEmailDocument(device: DeviceBinding | null, label: string): void {
  if (!mayEmailDocument(device)) throw new AppError("device.forbidden_action", { action: label });
}

/** Whether a reopen of a printed bill on this device may stop its unserved dishes: no device, or a
 * profile that takes orders. */
export function mayStopDishes(device: DeviceBinding | null): boolean {
  return device === null || profileAllows(device, "take-orders");
}

/**
 * Reopening a printed bill (Reopen bill, or Pay for items on it) is allowed to a profile that takes
 * orders, or, when no dish is stopped, to one that takes any payment. Refused as `take-orders`;
 * `null` (no device) passes.
 */
export function assertMayReopenPrinted(
  device: DeviceBinding | null,
  { stopsDishes }: { stopsDishes: boolean },
): void {
  if (stopsDishes ? mayStopDishes(device) : takesOrdersOrPayment(device)) return;
  throw new AppError("device.forbidden_action", { action: "take-orders" });
}
