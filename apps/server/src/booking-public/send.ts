import { createHash } from "node:crypto";

import type { KeyRing } from "@waitron/credentials";
import { withTransaction, type Database, type Transaction } from "@waitron/db";
import type {
  AsksStaff,
  BookingAdvanceServices,
  BookingGuestSaves,
  BookingRoom,
  CheckOffer,
  GuestTimeAsk,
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

import { answer, guestName, refuse, trimmed } from "../collection-send.js";
import { readGuestLanguage } from "../guest-line-names.js";
import { only } from "../guest-order.js";
import { invalid, nullOrUuid, object } from "../menu-request-fields.js";
import { runServiceCommand } from "../parties.js";
import { authenticateBookingKey, createBookingKey } from "./key.js";
import { guestVenue } from "./venue.js";
import { publicBooking, publicTime, publicZone } from "./view.js";
import "../errors.js";

export interface GuestBookingDeps {
  db: Database;
  ring: KeyRing;
  saves: BookingGuestSaves;
  room: BookingRoom;
  core: Pick<BookingAdvanceServices, "describeAdvances">;
  offer: CheckOffer;
  serving: () => boolean;
  now: () => Date;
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

/** Random, not only an id: whoever sends it again is given the booking's key. */
const RANDOM_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function submissionOf(value: unknown): string {
  const { submissionId } = object(value, "body");
  if (typeof submissionId !== "string" || !RANDOM_ID.test(submissionId)) invalid("submissionId");
  return submissionId;
}

const kindOf = (kind: unknown): "booking" | "request" =>
  kind === "booking" || kind === "request" ? kind : invalid("kind");

function parse(value: unknown) {
  const { address, party, zone, date, time, language, allergens, note, ...rest } = object(
    value,
    "body",
  );
  const { kind, name, phone, email, ...unknown } = rest;
  only(unknown, ["submissionId"]);
  const wanted = kindOf(kind);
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
  return { address, ask: { ...ask, kind: wanted, guest: { ...guest, language } } };
}

/** The refusal of a body that can be no repeat, so that one never takes a work place. */
export const bookingShape = (value: unknown) => answer(async () => void submissionOf(value));

function parseChange(value: unknown) {
  const body = object(value, "body");
  only(body, ["party", "zone", "date", "time"]);
  return readAsk(body);
}
export const changeShape = (value: unknown) => answer(async () => void parseChange(value));

const parseCancel = (value: unknown) => only(object(value, "body"), []);
export const cancelShape = (value: unknown) => answer(async () => parseCancel(value));

function refuseUnlessServing({ serving }: GuestBookingDeps) {
  // The box can step down while this waits for the write lock.
  if (!serving()) refuse(503, "venue.unavailable", {});
}

async function readOne(tx: Transaction, { saves, core }: GuestBookingDeps, id: string, now: Date) {
  const read = await saves.read(tx, id, now, core);
  if (!read) refuse(404, "booking.not_offered", {});
  const { departmentId } = read;
  return { departmentId, booking: publicBooking(read, await guestVenue(tx, departmentId)) };
}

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

class Full extends Error {
  constructor(readonly ask: GuestTimeAsk) {
    super("booking.full");
  }
}

/** Reads what else is free only once the save is undone, so that no sale waits for it. */
async function orWhatElseIsFree<T>({ db, saves, room, now }: GuestBookingDeps, save: () => T) {
  try {
    return await save();
  } catch (error) {
    if (!(error instanceof Full)) throw error;
    const { times, zones } = await db.withReadTransaction(
      (tx) => saves.alternatives(tx, room, error.ask, now()),
      "guest",
    );
    refuse(409, "booking.full", { times: times.map(publicTime), zones: zones.map(publicZone) });
  }
}

function refuseUnsaved<T extends object>(
  saved: T | AsksStaff | string,
  ask: GuestTimeAsk,
): asserts saved is T {
  if (saved === "full") throw new Full(ask);
  if (typeof saved === "string") refuse(409, `booking.${saved}`, {});
  if ("asksStaff" in saved) refuse(409, "booking.asks_staff", saved.asksStaff);
}

export function placeBooking(deps: GuestBookingDeps, value: unknown) {
  return answer(async () => {
    // Only its hash is stored, as the id itself gives the booking's key.
    const submission = createHash("sha256").update(submissionOf(value)).digest("hex");
    const save = async (tx: Transaction) => {
      refuseUnlessServing(deps);
      const now = deps.now();
      const { bookingId } = await runServiceCommand(
        tx,
        { kind: "guest" },
        // An order sent from a menu keeps its bare id in the same scope.
        `booking:${submission}`,
        "guest.booking",
        // Not the body: a repeat is answered whatever else it holds, so it is read only once new.
        {},
        async () => {
          const { address, ask } = parse(value);
          const { languages } = await readGuestLanguage(tx, undefined);
          if (!languages.languages.includes(ask.guest.language)) invalid("language");
          // Refused, not dropped: the guest must know that the venue has not been told.
          if (ask.guest.allergens.length && !(await readPrivacyContact(tx))?.privacyNoticeUrl)
            invalid("allergens");
          const departmentId = await deps.saves.departmentAt(tx, address);
          if (departmentId === null) refuse(404, "booking.not_offered", {});
          const saved = await deps.saves
            .book(tx, { ...ask, departmentId }, deps.offer, deps.room, now)
            .catch(refuseZone);
          // Thrown, because whatever this returns is kept as the answer to a repeat.
          const { party, zoneId, date, time } = ask;
          refuseUnsaved(saved, { departmentId, party, zoneId, date, time });
          return { bookingId: saved.id };
        },
      );
      const key = await createBookingKey(tx, deps.ring, bookingId);
      // A repeat can come after the link has ended.
      await bookingOf(tx, deps, key, now);
      return { key, booking: (await readOne(tx, deps, bookingId, now)).booking };
    };
    return orWhatElseIsFree(deps, () => withTransaction(deps.db, save));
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
      return (await readOne(tx, deps, await bookingOf(tx, deps, key, now), now)).booking;
    }, "guest"),
  );
}

export function changeBooking(deps: GuestBookingDeps, key: string, value: unknown) {
  return answer(async () => {
    const ask = parseChange(value);
    const { db, saves, offer, room, log } = deps;
    const save = async (tx: Transaction) => {
      refuseUnlessServing(deps);
      const now = deps.now();
      const id = await bookingOf(tx, deps, key, now);
      const saved = await saves.change(tx, id, ask, offer, room, now).catch(refuseZone);
      // First, so that a venue without an address answers 404 and not why the save was refused.
      const { departmentId, booking } = await readOne(tx, deps, id, now);
      refuseUnsaved(saved, { ...ask, departmentId, changing: id });
      return { id, changed: saved.changed, booking };
    };
    const { id, changed, booking } = await orWhatElseIsFree(deps, () => withTransaction(db, save));
    if (changed) await saves.arrange(db, room, id, log);
    return booking;
  });
}

export function cancelBooking(deps: GuestBookingDeps, key: string, body: unknown) {
  return answer(async () => {
    parseCancel(body);
    const { db, saves, room, log } = deps;
    const { id, freed, booking } = await withTransaction(db, async (tx) => {
      refuseUnlessServing(deps);
      const now = deps.now();
      const id = await bookingOf(tx, deps, key, now);
      const cancelled = await saves.cancel(tx, id, now);
      const { booking } = await readOne(tx, deps, id, now);
      if (typeof cancelled === "string") refuse(409, `booking.${cancelled}`, {});
      return { id, freed: cancelled.freed, booking };
    });
    if (freed) await saves.arrange(db, room, id, log);
    return booking;
  });
}
