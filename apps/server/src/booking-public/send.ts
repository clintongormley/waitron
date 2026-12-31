import type { KeyRing } from "@waitron/credentials";
import { withTransaction, type Database, type Transaction } from "@waitron/db";
import type {
  BookingAdvanceServices,
  BookingGuestSaves,
  BookingRoom,
  CheckOffer,
} from "@waitron/module";
import { readPrivacyContact } from "@waitron/provisioning";
import type { Logger } from "@waitron/server-kit";
import {
  ALLERGEN_CODES,
  AppError,
  hasCode,
  isCalendarDate,
  isValidEmail,
  isValidGuestCount,
  isValidTelephone,
  type AllergenCode,
} from "@waitron/shared";

import { answer, guestName, refuse, submissionIdOf, trimmed } from "../collection-send.js";
import { readGuestLanguage } from "../guest-line-names.js";
import { only } from "../guest-order.js";
import { invalid, nullOrUuid, object } from "../menu-request-fields.js";
import { runServiceCommand } from "../parties.js";
import { authenticateBookingKey, createBookingKey } from "./key.js";
import "../errors.js";

export interface GuestBookingDeps {
  db: Database;
  ring: KeyRing;
  saves: BookingGuestSaves;
  room: BookingRoom;
  core: Pick<BookingAdvanceServices, "describeAdvances">;
  offer: CheckOffer;
  /** The department that takes bookings at this address. */
  departmentAt: (tx: Transaction, address: string) => Promise<string | null>;
  serving: () => boolean;
  now: () => Date;
  lastChangeMinutes: number;
  log: Logger;
}

const allergenCodes = new Set<unknown>(ALLERGEN_CODES);

function readAllergens(value: unknown): AllergenCode[] {
  if (
    !Array.isArray(value) ||
    new Set(value).size !== value.length ||
    !value.every((code): code is AllergenCode => allergenCodes.has(code))
  )
    invalid("allergens");
  return value;
}

function readAsk({ party, zone, date, time }: Record<string, unknown>) {
  if (!isValidGuestCount(party)) invalid("party");
  const zoneId = nullOrUuid(zone ?? null, "zone");
  if (typeof date !== "string" || !isCalendarDate(date)) invalid("date");
  if (typeof time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) invalid("time");
  return { party, zoneId, date, time };
}

function parse(value: unknown) {
  const body = object(value, "body");
  const { address, party, zone, date, time, language, allergens, note, ...rest } = body;
  const { submissionId, name, phone, email, ...unknown } = rest;
  only(unknown, []);
  const id = submissionIdOf(submissionId);
  if (typeof address !== "string") invalid("address");
  const ask = readAsk({ party, zone, date, time });
  const guest = {
    name: guestName(name),
    phone: trimmed(phone),
    email: trimmed(email),
    allergens: readAllergens(allergens),
    note: trimmed(note) || null,
  };
  if (!guest.name || [...guest.name].length > 100) invalid("name");
  if (guest.phone.length > 40 || !isValidTelephone(guest.phone)) invalid("phone");
  if (guest.email.length > 320 || !isValidEmail(guest.email)) invalid("email");
  if (typeof (note ?? "") !== "string" || [...(guest.note ?? "")].length > 500) invalid("note");
  if (typeof language !== "string") invalid("language");
  return {
    body,
    submissionId: id,
    address,
    ask: { ...ask, guest: { ...guest, language } },
  };
}

/** The refusal of a malformed body, so that one never takes a work place. */
export const bookingShape = (value: unknown) => answer(async () => void parse(value));

function refuseUnlessServing({ serving }: GuestBookingDeps) {
  // The box can step down while this waits for the write lock.
  if (!serving()) refuse(503, "venue.unavailable", {});
}

const readOne = (
  tx: Transaction,
  { saves, core, lastChangeMinutes }: GuestBookingDeps,
  id: string,
  now: Date,
) => saves.read(tx, id, now, { lastChangeMinutes }, core);

function refuseZone(error: unknown): never {
  if (
    error instanceof AppError &&
    hasCode(error, "booking.invalid") &&
    "field" in error.params &&
    error.params.field === "zoneId"
  )
    invalid("zone");
  throw error;
}

export function placeBooking(deps: GuestBookingDeps, value: unknown) {
  return answer(async () => {
    const { body, submissionId, address, ask } = parse(value);
    return withTransaction(deps.db, async (tx) => {
      refuseUnlessServing(deps);
      const now = deps.now();
      const { bookingId } = await runServiceCommand(
        tx,
        { kind: "guest" },
        submissionId,
        "guest.booking",
        body,
        async () => {
          const { languages } = await readGuestLanguage(tx, undefined);
          if (!languages.languages.includes(ask.guest.language)) invalid("language");
          // Refused, not dropped: the guest must know that the venue has not been told.
          if (ask.guest.allergens.length && !(await readPrivacyContact(tx))?.privacyNoticeUrl)
            invalid("allergens");
          const departmentId = await deps.departmentAt(tx, address);
          if (departmentId === null) refuse(404, "booking.not_offered", {});
          const saved = await deps.saves
            .book(tx, { ...ask, departmentId }, deps.offer, deps.room, now)
            .catch(refuseZone);
          // Thrown, because whatever this returns is kept as the answer to a repeat.
          if (typeof saved === "string") refuse(409, `booking.${saved}`, {});
          return { bookingId: saved.id };
        },
      );
      const key = await createBookingKey(tx, deps.ring, bookingId);
      // A repeat can come after the link has ended.
      await bookingOf(tx, deps, key, now);
      return { key, booking: await readOne(tx, deps, bookingId, now) };
    });
  });
}

async function bookingOf(tx: Transaction, deps: GuestBookingDeps, key: string, now: Date) {
  const opened = await authenticateBookingKey(tx, deps.ring, deps.saves, key, now);
  if ("error" in opened) refuse(opened.status, opened.error, {});
  return opened.bookingId;
}

export function readBooking(deps: GuestBookingDeps, key: string) {
  return answer(() =>
    deps.db.withReadTransaction(async (tx) => {
      const now = deps.now();
      return readOne(tx, deps, await bookingOf(tx, deps, key, now), now);
    }),
  );
}

export function changeBooking(deps: GuestBookingDeps, key: string, value: unknown) {
  return answer(async () => {
    const body = object(value, "body");
    only(body, ["party", "zone", "date", "time"]);
    const ask = readAsk(body);
    const { db, saves, offer, room, log, lastChangeMinutes } = deps;
    const { id, changed, booking } = await withTransaction(db, async (tx) => {
      refuseUnlessServing(deps);
      const now = deps.now();
      const id = await bookingOf(tx, deps, key, now);
      const saved = await saves
        .change(tx, id, ask, { lastChangeMinutes }, offer, room, now)
        .catch(refuseZone);
      if (typeof saved === "string") refuse(409, `booking.${saved}`, {});
      return { id, changed: saved.changed, booking: await readOne(tx, deps, id, now) };
    });
    if (changed) await saves.arrange(db, room, id, log);
    return booking;
  });
}

export function cancelBooking(deps: GuestBookingDeps, key: string, body: unknown) {
  return answer(async () => {
    only(object(body, "body"), []);
    const { db, saves, room, log } = deps;
    const { id, freed, booking } = await withTransaction(db, async (tx) => {
      refuseUnlessServing(deps);
      const now = deps.now();
      const id = await bookingOf(tx, deps, key, now);
      const cancelled = await saves.cancel(tx, id, now);
      if (typeof cancelled === "string") refuse(409, `booking.${cancelled}`, {});
      return { id, freed: cancelled.freed, booking: await readOne(tx, deps, id, now) };
    });
    if (freed) await saves.arrange(db, room, id, log);
    return booking;
  });
}
