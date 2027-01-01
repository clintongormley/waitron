import {
  defineSettingsDocument,
  readSettings,
  readVenueClock,
  saveSettings,
  type SettingsChange,
  type SettingsParse,
  type Transaction,
} from "@waitron/db";
import { openDates } from "./opens.js";
import { onlineAreaSizes } from "./online-areas.js";
import { AppError, businessDayAt, normalizeOptionalTranslations } from "@waitron/shared";
import {
  assertDepartment,
  byDepartment,
  fillAddresses,
  isRecord,
  listDepartments,
  parseAddress,
} from "@waitron/venue-service";
import type { Booking } from "../bookings.js";
import { whole, wrongField, type Checks } from "./checks.js";
import type { OnlineBookingSettings } from "./booking-settings.js";
export type { OnlineBookingSettings } from "./booking-settings.js";

const standard = (): OnlineBookingSettings => ({
  enabled: false,
  opens: { kind: "daily", days: 60 },
  lastBookingMinutes: 60,
  lastChangeMinutes: 120,
  lateMinutes: 15,
  message: {},
});

const any = () => true;
const time = (value: unknown) =>
  typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

const OPENS = new Map<unknown, Checks>([
  ["daily", { kind: any, days: whole(1, 365) }],
  // With one week, the days before the opening in its own week would never be open.
  ["weekly", { kind: any, weekday: whole(0, 6), at: time, weeks: whole(2, 52) }],
  ["monthly", { kind: any, day: whole(1, 31), at: time, months: whole(1, 3) }],
]);
const FIELDS: Checks = {
  enabled: (value) => typeof value === "boolean",
  address: any,
  opens: (value) => isRecord(value) && OPENS.has(value.kind),
  lastBookingMinutes: whole(0, 10_080),
  lastChangeMinutes: whole(0, 10_080),
  lateMinutes: whole(5, 120),
  message: any,
};

export const ONLINE_BOOKING_SETTINGS = defineSettingsDocument<
  Record<string, OnlineBookingSettings>
>({
  module: "online_booking",
  version: 1,
  transfers: true,
  defaults: () => ({}),
  parse(input) {
    const addresses = new Set<string>();
    return byDepartment((value): SettingsParse<OnlineBookingSettings> => {
      if (!isRecord(value)) return { ok: false, field: "doc" };
      const doc = value as unknown as OnlineBookingSettings;
      const wrong = wrongField(doc, FIELDS) ?? wrongField(doc.opens, OPENS.get(doc.opens.kind)!);
      if (wrong !== undefined) return { ok: false, field: wrong };
      const message = normalizeOptionalTranslations(doc.message);
      if (message === null || Object.values(message).some((text) => text.length > 500))
        return { ok: false, field: "message" };
      return parseAddress({ ...doc, message }, addresses);
    })(input);
  },
  clearMissing: (doc, held) =>
    Object.fromEntries(Object.entries(doc).filter(([id]) => held("departments", id))),
});

export async function readOnlineBookingSettings(tx: Transaction, departmentId: string) {
  await assertDepartment(tx, departmentId);
  return readRetainedOnlineBookingSettings(tx, departmentId);
}

/** Also answers for a department since deleted: its own settings until the next save drops them, then the standard ones. */
export async function readRetainedOnlineBookingSettings(tx: Transaction, departmentId: string) {
  const { doc, revision } = await readSettings(tx, ONLINE_BOOKING_SETTINGS);
  return { revision, doc: doc[departmentId] ?? standard() };
}

/** Reads the settings once; the answer gives the instant a booking is late from, null unless booked. */
export async function readLateAt(tx: Transaction) {
  const { doc } = await readSettings(tx, ONLINE_BOOKING_SETTINGS);
  const usual = standard().lateMinutes;
  return ({
    status,
    departmentId,
    arrivesAt,
  }: Pick<Booking, "status" | "departmentId" | "arrivesAt">) => {
    if (status !== "booked") return null;
    const minutes = doc[departmentId]?.lateMinutes ?? usual;
    return new Date(Date.parse(arrivesAt) + minutes * 60_000).toISOString();
  };
}

/** Every department's settings, and the departments with an address, also while switched off. */
export async function readAddressed(tx: Transaction) {
  const { doc } = await readSettings(tx, ONLINE_BOOKING_SETTINGS);
  return { doc, known: (await listDepartments(tx)).filter(({ id }) => doc[id]?.address) };
}

/** What a guest's booking keeps to, also in a deleted department. Null when no department has an
 * address. */
export async function guestRules(
  tx: Transaction,
  { departmentId, wantedZoneId }: { departmentId: string; wantedZoneId: string | null },
  now: Date,
) {
  const { doc, known } = await readAddressed(tx);
  const own = known.find(({ id }) => id === departmentId);
  const shown = own ?? known[0];
  if (!shown) return null;
  const { lateMinutes, lastChangeMinutes, opens } = doc[departmentId] ?? standard();
  let canChange = !!own;
  if (own && wantedZoneId !== null) {
    const clock = await readVenueClock(tx);
    const size = await onlineAreaSizes(
      tx,
      departmentId,
      businessDayAt(clock, now),
      openDates(opens, now, clock).furthest,
    );
    canChange = size(wantedZoneId) > 0;
  }
  return {
    address: doc[shown.id]!.address!,
    lateMinutes,
    lastChangeMinutes: canChange ? lastChangeMinutes : null,
  };
}

export async function saveOnlineBookingSettings(
  tx: Transaction,
  departmentId: string,
  change: SettingsChange<Omit<OnlineBookingSettings, "address">>,
) {
  await assertDepartment(tx, departmentId);
  const { doc } = await readSettings(tx, ONLINE_BOOKING_SETTINGS);
  // Deleting a department leaves its entry, which would keep its address taken and count as one on.
  const open = new Set((await listDepartments(tx)).map(({ id }) => id));
  const kept = Object.fromEntries(Object.entries(doc).filter(([id]) => open.has(id)));
  // A new address would break the links and QR codes already published.
  const address = doc[departmentId]?.address;
  const next = address ? { ...change.doc, address } : change.doc;
  const parsed = Object.hasOwn({ ...change.doc }, "address")
    ? { ok: false as const, field: "address" }
    : ONLINE_BOOKING_SETTINGS.parse({ ...kept, [departmentId]: next });
  if (!parsed.ok)
    throw new AppError("settings.invalid", {
      module: ONLINE_BOOKING_SETTINGS.module,
      field: parsed.field,
    });
  await fillAddresses(tx, parsed.doc, 1);
  const saved = await saveSettings(tx, ONLINE_BOOKING_SETTINGS, { ...change, doc: parsed.doc });
  return { revision: saved.revision, doc: saved.doc[departmentId]! };
}

// The Dashboard shares the short link while it opens just one department.
export async function dashboardSettings(
  tx: Transaction,
  settings: { revision: number; doc: OnlineBookingSettings },
) {
  if (!settings.doc.address) return settings;
  const { doc } = await readSettings(tx, ONLINE_BOOKING_SETTINGS);
  if ((await listDepartments(tx)).filter(({ id }) => doc[id]?.enabled).length > 1) return settings;
  return { ...settings, doc: { ...settings.doc, address: undefined } };
}
