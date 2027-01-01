import {
  defineSettingsDocument,
  readSettings,
  readVenueClock,
  saveSettings,
  type Transaction,
} from "@waitron/db";
import { businessDayAt } from "@waitron/shared";
import { byDepartment, isLocalDate, isRecord, listDepartments } from "@waitron/venue-service";
import { wrongField, type Checks } from "./checks.js";
import { ONLINE_BOOKING_SETTINGS, readOnlineBookingSettings } from "./settings.js";

/** The business day a department's online booking is paused for; it ends with that day. */
type Pause = { businessDay: string };

const FIELDS: Checks = {
  businessDay: (value) => typeof value === "string" && isLocalDate(value),
};

export const ONLINE_BOOKING_PAUSE = defineSettingsDocument<Record<string, Pause>>({
  module: "online_booking_pause",
  version: 1,
  transfers: false,
  defaults: () => ({}),
  parse: byDepartment<Pause>((value) => {
    if (!isRecord(value)) return { ok: false, field: "doc" };
    const wrong = wrongField(value, FIELDS);
    return wrong === undefined ? { ok: true, doc: value as Pause } : { ok: false, field: wrong };
  }),
});

async function readPauses(tx: Transaction, now: Date) {
  const today = businessDayAt(await readVenueClock(tx), now);
  return { today, ...(await readSettings(tx, ONLINE_BOOKING_PAUSE)) };
}

/** `today`, the current business day, when the department's online booking is paused for it. */
export async function pausedDay(
  tx: Transaction,
  departmentId: string,
  today: string,
): Promise<string | null> {
  const { doc } = await readSettings(tx, ONLINE_BOOKING_PAUSE);
  return doc[departmentId]?.businessDay === today ? today : null;
}

/** Every department that takes online bookings, and whether they are paused now. */
export async function listPauses(tx: Transaction, now: Date) {
  const { today, doc } = await readPauses(tx, now);
  const settings = (await readSettings(tx, ONLINE_BOOKING_SETTINGS)).doc;
  return (await listDepartments(tx))
    .filter(({ id }) => settings[id]?.enabled)
    .map(({ id, name }) => ({
      departmentId: id,
      department: name,
      paused: doc[id]?.businessDay === today,
    }));
}

/** Pauses nothing while online booking is off, or the pause would start when it is switched on. */
export async function setPause(
  tx: Transaction,
  departmentId: string,
  paused: boolean,
  { now, personId }: { now: Date; personId: string },
): Promise<{ enabled: boolean; paused: boolean }> {
  const { enabled } = (await readOnlineBookingSettings(tx, departmentId)).doc;
  const pauses = paused && enabled;
  const { today, doc, revision } = await readPauses(tx, now);
  // Days that are over go too, so a deleted department's entry does not stay.
  const others = Object.entries(doc).filter(
    ([id, { businessDay }]) => id !== departmentId && businessDay === today,
  );
  const next = Object.fromEntries(others);
  if (pauses) next[departmentId] = { businessDay: today };
  await saveSettings(tx, ONLINE_BOOKING_PAUSE, { doc: next, expectedRevision: revision, personId });
  return { enabled, paused: pauses };
}
