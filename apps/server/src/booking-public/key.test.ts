import { randomUUID } from "node:crypto";
import { bookings, BOOKINGS_GUEST_SAVES as saves } from "@waitron/bookings";
import { bookingSlot, seedBooking } from "@waitron/bookings/testing/booking-slot.js";
import { deployment, stampDeployment, withTransaction } from "@waitron/db";
import { seedVenue } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { beforeEach, expect, it } from "vitest";
import { createOrderKey } from "../collection-key.js";
import { orderingSecret, signPass } from "../guest-visit.js";
import { authenticateBookingKey, createBookingKey } from "./key.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const ring = { current: { version: 1, key: Buffer.alloc(32, 7) } };
const now = new Date("2027-01-08T12:00:00Z");
const invalid = { status: 401, error: "pass.invalid" };
const ended = { status: 410, error: "booking.link_ended" };

beforeEach(() => seedVenue(suite.db, { timeZone: "Europe/Madrid", dayCutover: "06:00" }));

const book = (date = "2027-01-08", time = "21:00") =>
  withTransaction(suite.db, async (tx) =>
    seedBooking(tx, {
      ...(await bookingSlot(tx, date, time)),
      businessDay: "2027-01-08",
      source: "online",
      partySize: 2,
      contactName: "Laura Vega",
      email: "laura@example.com",
      chosenBy: "waitron",
    }),
  );
const create = (id: string) => withTransaction(suite.db, (tx) => createBookingKey(tx, ring, id));
const open = (key: string, at = now) =>
  withTransaction(suite.db, (tx) => authenticateBookingKey(tx, ring, saves, key, at));

it("opens its own booking with the same key every time", async () => {
  const [id, other] = [await book(), await book()];
  const key = await create(id);
  expect(await create(id)).toBe(key);
  expect(await open(key)).toEqual({ bookingId: id });
  expect(await open(await create(other))).toEqual({ bookingId: other });
});

it("refuses a changed key, a key of another kind and one that names no booking", async () => {
  const id = await book();
  const key = await create(id);
  const [body, mac] = key.split(".") as [string, string];
  const [otherBody] = (await create(await book())).split(".");
  const signed = (kind: Parameters<typeof signPass>[2], text: string) =>
    withTransaction(suite.db, async (tx) =>
      signPass(tx, await orderingSecret(tx, ring), kind, text),
    );
  for (const [name, bad] of Object.entries({
    "another booking's body": otherBody + "." + mac,
    "a changed signature": body + "." + (mac.startsWith("A") ? "B" : "A") + mac.slice(1),
    "no signature": body,
    "an order key": await withTransaction(suite.db, (tx) => createOrderKey(tx, ring, id)),
    "a bill link": await signed("bill-link", body),
    "a signed body that is no id": await signed("booking-key", "!"),
    "no such booking": await create(randomUUID()),
  }))
    expect(await open(bad), name).toEqual(invalid);
});

it.each([
  ["in the evening", "2027-01-08", "21:00"],
  ["after midnight", "2027-01-09", "00:15"],
])("ends with the day after the visit for an arrival %s", async (_, date, time) => {
  const id = await book(date, time);
  const key = await create(id);
  expect(await open(key, new Date("2027-01-10T04:59:59.999Z"))).toEqual({ bookingId: id });
  expect(await open(key, new Date("2027-01-10T05:00:00.000Z"))).toEqual(ended);
});

it("ends once the guest's details are erased", async () => {
  const key = await create(await book());
  await suite.db.update(bookings).set({ email: null });
  expect(await open(key)).toEqual(ended);
});

it("refuses a key signed in practice on live", async () => {
  await stampDeployment(suite.db, "preproduction");
  const id = await book();
  const practice = await create(id);
  expect(await open(practice)).toEqual({ bookingId: id });
  await suite.db.update(deployment).set({ environment: "production" });
  expect(await open(practice)).toEqual(invalid);
});
