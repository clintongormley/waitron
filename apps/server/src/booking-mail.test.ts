import { randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  bookings,
  BOOKINGS_GUEST_SAVES,
  BOOKINGS_PERMISSIONS,
  BOOKINGS_ROUTES,
  bookingTables,
  ONLINE_BOOKING_SETTINGS,
  queueBookingEmail,
} from "@waitron/bookings";
import {
  bookingSlot,
  offerArea,
  paintDay,
  seedBooking,
  sittings,
  type BookingSeed,
} from "@waitron/bookings/testing/booking-slot.js";
import {
  bookingMailKinds,
  departments,
  diningTables,
  floorZones,
  outgoingMail,
  saveSettings,
  withTransaction,
  type BookingMailKind,
  type Transaction,
} from "@waitron/db";
import { seedPerson, seedVenue, seedVenueSettings, seedZone } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { registerModulePermissions, startManagementSession } from "@waitron/identity";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import * as media from "@waitron/media";
import type { CoreServices } from "@waitron/module";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { writeDepartmentReceipt } from "@waitron/venue-service";
import { bookingMails } from "./booking-mail.js";
import { authenticateBookingKey } from "./booking-public/key.js";
import { bookingRoom } from "./booking-room.js";
import type { CloudEmailGrant } from "./cloud-email.js";
import { abandonMailClaims, runMailPass, type MailSenderDeps } from "./mail-sender.js";
import { setMailLogo } from "./testing/mail-logo.js";

vi.mock("@waitron/media", { spy: true });
registerModulePermissions(BOOKINGS_PERMISSIONS);

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
const scoped = <T>(fn: (tx: Transaction) => Promise<T>) => withTransaction(suite.db, fn);
const DAY_MS = 86_400_000;
const NOW = "2027-01-10T12:00:00.000Z";
const PRIVATE = ["laura@example.test", "600 111 222", "Celebrating a divorce", "peanuts"];

let createdBy: string;
let zoneId: string;
let departmentId: string;
let send: ReturnType<typeof vi.fn<NonNullable<MailSenderDeps["send"]>>>;
const log = vi.fn();

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(NOW) });
  log.mockClear();
  send = vi.fn<NonNullable<MailSenderDeps["send"]>>().mockResolvedValue({ status: "sent" });
  await seedVenue(suite.db, {
    name: "Casa Delgado",
    timeZone: "Europe/Madrid",
    dayCutover: "05:00",
    addressLine1: "Calle Mayor 1",
    postalCode: "28013",
    city: "Madrid",
    province: "Madrid",
  });
  createdBy = await seedPerson(suite.db);
  departmentId = randomUUID();
  await suite.db
    .insert(departments)
    .values({ id: departmentId, name: "Dining", tradingName: "Dining", isDefault: true });
  zoneId = (await seedZone(suite.db, { name: "Terrace" }))!.id;
  await scoped((tx) => offerArea(tx, departmentId, zoneId, "2027-01-12"));
  await scoped((tx) => writeDepartmentReceipt(tx, departmentId, { phone: "+34 910 000 000" }));
});
afterEach(() => void vi.useRealTimers());

/** Tuesday 12 January 2027, 21:00 to 23:00 in Madrid, unless `values` says otherwise. */
const book = (values: Partial<BookingSeed> = {}) =>
  scoped(async (tx) =>
    seedBooking(tx, {
      ...(await bookingSlot(tx, "2027-01-12", "20:00:00")),
      partySize: 4,
      contactName: "Laura Vega",
      contactPhone: PRIVATE[1],
      email: PRIVATE[0],
      notes: PRIVATE[2],
      allergens: ["peanuts"],
      language: "en",
      wantedZoneId: zoneId,
      createdBy,
      ...values,
    }),
  );
const queue = (id: string, kind: Exclude<BookingMailKind, "booking_reminder">, message?: string) =>
  scoped((tx) => queueBookingEmail(tx, id, kind, { now: new Date(), message }));
const update = (id: string, values: Partial<typeof bookings.$inferInsert>) =>
  suite.db.update(bookings).set(values).where(eq(bookings.id, id));

/** Staff save a booking for the evening of 12 January, with the box's own room. */
async function staffBook(slot: { bookingTime: string; until?: string }) {
  const { token } = await scoped(async (tx) => {
    const [manager] = await seedPersons(tx, { displayName: "The Manager", role: "manager" });
    return startManagementSession(tx, { method: "password", personId: manager!.id });
  });
  const app = new Hono();
  const core = { bookingRoom, bookingTableOffLayout: async () => undefined };
  BOOKINGS_ROUTES.mount(app, { db: suite.db, cfg: {}, core: core as unknown as CoreServices }, log);
  const ask = async (method: string, path: string, body: object, status: number) => {
    const headers = {
      cookie: `${MANAGEMENT_COOKIE}=${token}`,
      "content-type": "application/json",
    };
    const url = `/management-api/bookings${path}`;
    const res = await app.request(url, { method, headers, body: JSON.stringify(body) });
    const text = await res.text();
    expect(res.status, text).toBe(status);
    return text;
  };
  const guest = { bookingDate: "2027-01-12", partySize: 4, contactName: "Laura Vega" };
  const { id } = JSON.parse(await ask("POST", "", { ...guest, ...slot }, 201)) as { id: string };
  await update(id, { email: PRIVATE[0], language: "en" });
  return { id, change: (patch: object) => ask("PATCH", `/${id}`, patch, 204) };
}

const deps = (extra: Partial<MailSenderDeps> = {}): MailSenderDeps => ({
  db: suite.db,
  owners: bookingMails({ db: suite.db, log }),
  signal: new AbortController().signal,
  isPrimary: () => true,
  now: () => new Date(),
  log,
  resolveDelivery: async () => ({
    mode: "smtp",
    smtp: { url: "smtp://mail.test", from: "venue@example.org" },
  }),
  send,
  ...extra,
});
const ring = { current: { version: 1, key: Buffer.alloc(32, 7) } };
const ORIGIN = "https://menu.example.test";
type Links = NonNullable<Parameters<typeof bookingMails>[0]["links"]>;
const linked = (links: Partial<Links> = {}) => ({
  owners: bookingMails({
    db: suite.db,
    log,
    links: { ring, origin: async () => ORIGIN, ...links },
  }),
});
const online = (
  id: string,
  doc: { address?: string; lastChangeMinutes?: number; lateMinutes?: number } = {},
) =>
  scoped((tx) =>
    saveSettings(tx, ONLINE_BOOKING_SETTINGS, {
      personId: null,
      expectedRevision: 0,
      doc: {
        [id]: {
          enabled: true,
          opens: { kind: "daily", days: 60 },
          lastBookingMinutes: 60,
          lastChangeMinutes: 120,
          lateMinutes: 15,
          message: {},
          ...doc,
        },
      },
    }),
  );
const urls = () => sent().map(({ text }) => /https:\S+/.exec(String(text))?.[0]);
const opened = (url: string | undefined) =>
  scoped((tx) => {
    expect(url).toContain(`${ORIGIN}/_book/b/`);
    const key = new URL(url!).pathname.slice("/_book/b/".length);
    return authenticateBookingKey(tx, ring, BOOKINGS_GUEST_SAVES, key, new Date());
  });
/** The sender works through everything due at `at`. */
async function sendAt(at: string, extra?: Partial<MailSenderDeps>) {
  vi.setSystemTime(new Date(at));
  while ((await runMailPass(deps(extra))).processed);
}
const sent = () => send.mock.calls.map(([, message]) => message);
const mails = () =>
  suite.db
    .select({ kind: outgoingMail.kind, status: outgoingMail.status })
    .from(outgoingMail)
    .orderBy(asc(outgoingMail.seq));

const WHEN = "Tue 12 Jan 2027 21:00\u2060–\u206023:00";
const VENUE = "Address  Calle Mayor 1, 28013 Madrid\nPhone  +34 910 000 000";
const RULES = "If you’re late, we hold your table for 15 minutes.";
const BOOKED = `When  ${WHEN}\nGuests  4\nArea  Terrace\nName  Laura Vega\n${VENUE}`;
const REFUSED = `You\u00a0asked\u00a0for  ${WHEN}\nGuests  4\nPhone  +34 910 000 000`;
const TEXTS: [Exclude<BookingMailKind, "booking_reminder">, string, string, string][] = [
  ["booking_confirmed", "booked", "Your table is booked", `${RULES}\n\n${BOOKED}`],
  ["booking_changed", "booked", "Your booking has changed", `${RULES}\n\n${BOOKED}`],
  [
    "booking_requested",
    "requested",
    "We have your request",
    `It has not been confirmed yet. We will get back to you as soon as possible.\n\nWhen  ${WHEN}\nGuests  4\nName  Laura Vega\nPhone  +34 910 000 000`,
  ],
  ["booking_declined", "declined", "We can’t take your booking", REFUSED],
  ["booking_missed", "missed", "We couldn’t confirm your table", REFUSED],
  ["booking_cancelled", "cancelled", "Your booking is cancelled", BOOKED],
];

describe("a booking guest's emails", () => {
  it.each(TEXTS)("sends %s for a %s booking", async (kind, status, subject, details) => {
    await queue(await book({ status: status as "booked" }), kind);
    await sendAt(NOW);
    expect(sent()).toEqual([
      {
        to: "laura@example.test",
        subject,
        text: `Casa Delgado\n${subject}\n\n${details}`,
        html: expect.stringContaining(`${subject}</`),
      },
    ]);
    for (const secret of PRIVATE) {
      expect(sent()[0]!.text).not.toContain(secret);
      expect(sent()[0]!.html).not.toContain(secret);
    }
    expect(sent()[0]!.html).not.toContain("<a ");
    expect((await mails())[0]).toEqual({ kind, status: "sent" });
  });

  it("sends the reminder at 10:00 the day before, once", async () => {
    await queue(await book(), "booking_confirmed");
    await sendAt("2027-01-11T08:59:59.999Z");
    expect(send).toHaveBeenCalledTimes(1);
    await sendAt("2027-01-11T09:00:00.000Z");
    await sendAt("2027-01-11T10:00:00.000Z");
    expect(sent().slice(1)).toMatchObject([
      {
        to: "laura@example.test",
        subject: "See you tomorrow",
        text: `Casa Delgado\nSee you tomorrow\n\nIf you can’t come, please cancel so somebody else can have the table.\n\n${BOOKED}`,
      },
    ]);
  });

  it.each([60, 600])("holds a reminder %i days off until it is due", async (days) => {
    const arrival = new Date(Date.parse("2027-01-12T20:00:00.000Z") + days * DAY_MS).toISOString();
    await queue(
      await book({ arrivesAt: arrival, businessDay: arrival.slice(0, 10) }),
      "booking_confirmed",
    );
    await sendAt(NOW);
    expect(await mails()).toEqual([
      { kind: "booking_confirmed", status: "sent" },
      { kind: "booking_reminder", status: "pending" },
    ]);
  });

  it.each<[BookingMailKind, Partial<BookingSeed>]>([
    ["booking_confirmed", { status: "seated" }],
    ["booking_changed", { status: "cancelled" }],
    ["booking_requested", { status: "booked" }],
    ["booking_requested", { status: "withdrawn" }],
    ["booking_declined", { status: "requested" }],
    ["booking_missed", { status: "booked" }],
    ["booking_cancelled", { status: "booked" }],
    ["booking_cancelled", { status: "withdrawn" }],
    ["booking_reminder", { status: "no_show" }],
    ["booking_reminder", { email: null }],
    ["booking_reminder", { arrivesAt: "2027-01-12T21:00:00.000Z" }],
  ])("cancels %s unsent when the booking is now %j", async (kind, now) => {
    const id = await book();
    await queue(id, kind === "booking_reminder" ? "booking_confirmed" : kind);
    if (kind === "booking_reminder") await sendAt(NOW);
    send.mockClear();
    await update(id, now);
    await sendAt("2027-01-11T09:00:00.000Z");
    expect(await mails()).toContainEqual({ kind, status: "cancelled" });
    expect(send).not.toHaveBeenCalled();
  });

  it("cancels an email whose booking is no longer there", async () => {
    const id = await book();
    await queue(id, "booking_requested");
    await suite.db.delete(bookings).where(eq(bookings.id, id));
    await sendAt(NOW);
    expect(await mails()).toEqual([{ kind: "booking_requested", status: "cancelled" }]);
  });

  it("shows both dates for 00:15 after Saturday's service, and no end without one", async () => {
    await online(departmentId, { address: "green" });
    await queue(
      await book({
        businessDay: "2027-01-16",
        bookingDate: "2027-01-17",
        bookingTime: "00:15:00",
        arrivesAt: "2027-01-16T23:15:00.000Z",
        untilAt: "2027-01-17T01:15:00.000Z",
        openEnded: true,
      }),
      "booking_confirmed",
    );
    await sendAt(NOW, linked());
    expect(String(sent()[0]!.text).split("\n")).toEqual(
      expect.arrayContaining([
        "You can change this booking until 22:15 on Sat 16 Jan. If you’re late, we hold your table for 15 minutes.",
        "When  Saturday night, 00:15 (Sun\u00a017\u00a0Jan)",
      ]),
    );
  });

  it("shows no end for staff's booking at the last sitting, until they set one", async () => {
    await scoped((tx) =>
      paintDay(tx, departmentId, "2027-01-12", { "19:00-23:00": sittings("19:00", "21:00") }),
    );
    const { id, change } = await staffBook({ bookingTime: "21:00" });
    await queue(id, "booking_confirmed");
    await sendAt(NOW);
    await change({ until: "22:30" });
    await sendAt(NOW);
    expect(sent().map(({ text }) => /^When {2}(.*)$/m.exec(String(text))![1])).toEqual([
      "Tue 12 Jan 2027 21:00",
      "Tue 12 Jan 2027 21:00\u2060–\u206022:30",
    ]);
  });

  it("tells the guest of a new time when the end staff set stays the same", async () => {
    const { id, change } = await staffBook({ bookingTime: "21:00", until: "22:30" });
    const ends = () => suite.db.select({ until: bookings.untilAt }).from(bookings);
    const before = await ends();
    await change({ bookingTime: "21:30" });
    expect(before).toEqual([{ until: "2027-01-12T21:30:00.000Z" }]);
    expect(await ends()).toEqual(before);
    expect(await suite.db.select().from(outgoingMail)).toContainEqual(
      expect.objectContaining({ kind: "booking_changed", subjectId: id, status: "pending" }),
    );
  });

  it("uses the department's own rules, and leaves out a change time that has passed", async () => {
    await online(departmentId, { address: "green", lastChangeMinutes: 1440, lateMinutes: 20 });
    const id = await book();
    await queue(id, "booking_changed");
    await sendAt("2027-01-11T19:59:59.999Z", linked());
    await queue(id, "booking_changed");
    await sendAt("2027-01-11T20:00:00.000Z", linked());
    const rules = sent()
      .filter(({ subject }) => subject === "Your booking has changed")
      .map(({ text }) => String(text).split("\n")[3]);
    expect(rules).toEqual([
      "You can change this booking until 21:00 on Mon 11 Jan. If you’re late, we hold your table for 20 minutes.",
      "If you’re late, we hold your table for 20 minutes.",
    ]);
  });

  it("still emails about a booking in a department since deleted", async () => {
    const id = await book({ status: "cancelled" });
    await queue(id, "booking_cancelled");
    await suite.db
      .update(departments)
      .set({ active: false })
      .where(eq(departments.id, departmentId));
    await sendAt(NOW);
    expect(sent()[0]!.text).toContain(BOOKED);
  });

  it("names the area of the first table the booking has when the email leaves", async () => {
    const id = await book();
    await queue(id, "booking_confirmed");
    await scoped(async (tx) => {
      const other = await seedZone(tx, { name: "Dining room" });
      const tables = [
        { id: randomUUID(), label: "T9", zoneId },
        { id: randomUUID(), label: "D1", zoneId: other!.id },
      ];
      await tx.insert(diningTables).values(tables);
      await tx.insert(bookingTables).values([
        { bookingId: id, tableId: tables[0]!.id, position: 1 },
        { bookingId: id, tableId: tables[1]!.id, position: 0 },
      ]);
    });
    await sendAt(NOW);
    expect(sent()[0]!.text).toContain("Area  Dining room\n");
  });

  it.each([
    ["person", "Guests  4\nArea  Terrace\nName"],
    ["waitron", "Guests  4\nName"],
  ] as const)("a guest who asked for no area, at a table %s chose", async (chosenBy, rows) => {
    const [table] = await suite.db
      .insert(diningTables)
      .values({ id: randomUUID(), label: "T9", zoneId })
      .returning({ id: diningTables.id });
    const id = await book({ wantedZoneId: null, tableId: table!.id, chosenBy });
    await queue(id, "booking_confirmed");
    await sendAt(NOW);
    expect(sent()[0]!.text).toContain(rows);
  });

  it.each(["deleted", "none"])("has no Area row when the zone is %s", async (zone) => {
    await queue(await book(zone === "none" ? { wantedZoneId: null } : {}), "booking_confirmed");
    await suite.db.update(floorZones).set({ active: false }).where(eq(floorZones.id, zoneId));
    await sendAt(NOW);
    expect(sent()[0]!.text).toContain(`Guests  4\nName  Laura Vega\n${VENUE}`);
  });

  it.each([
    ["x".repeat(100), "x".repeat(100)],
    ["x".repeat(99) + "yz", "x".repeat(99) + "y"],
    ["x".repeat(98) + "\u{1f469}\u200d\u{1f373}", "x".repeat(98)],
  ])("cuts the name %s to 100 characters without splitting one", async (contactName, shown) => {
    await queue(await book({ contactName }), "booking_confirmed");
    await sendAt(NOW);
    expect(String(sent()[0]!.text).split("\n")).toContain(`Name  ${shown}`);
  });

  it.each([
    ["es", "en", "es-ES"],
    ["ca-ES", "en", "ca-ES"],
    ["ca-ES-valencia", "en", "ca-ES-valencia"],
    ["fr", "gl", "gl-ES"],
    [null, "es", "es-ES"],
    ["fr", "de", "en-GB"],
  ])("writes to a %s guest of a %s venue in %s", async (language, venue, tag) => {
    await seedVenueSettings(suite.db, {
      contentLanguages: [venue],
      defaultContentLanguage: venue,
    });
    await queue(await book({ language }), "booking_confirmed");
    await sendAt(NOW);
    expect(sent()[0]!.html).toContain(`<html lang="${tag}">`);
    expect(sent()[0]!.subject === "Your table is booked").toBe(tag === "en-GB");
  });

  it("sends the staff's message as text", async () => {
    const message = "Sorry, <b>closed</b> & full.";
    await queue(await book({ status: "declined" }), "booking_declined", message);
    await sendAt(NOW);
    expect(sent()[0]!.text).toContain(`\n\n${message}\n\n`);
    expect(sent()[0]!.html).toContain("Sorry, &lt;b&gt;closed&lt;/b&gt; &amp; full.");
    expect(sent()[0]!.html).not.toContain("<b>");
  });

  it("sends no reminder after the box was off until the arrival had passed", async () => {
    await queue(await book(), "booking_confirmed");
    await sendAt(NOW);
    await sendAt("2027-01-12T20:00:00.000Z");
    expect(send).toHaveBeenCalledTimes(1);
    expect((await mails())[1]).toEqual({ kind: "booking_reminder", status: "expired" });
  });

  it("says today when a refused reminder is tried again after midnight", async () => {
    await queue(await book(), "booking_confirmed");
    await sendAt(NOW);
    send.mockResolvedValueOnce({
      status: "rejected",
      reason: "email.test_timeout",
      serverRefused: false,
    });
    await sendAt("2027-01-11T22:59:30.000Z");
    await sendAt("2027-01-11T23:00:30.000Z");
    expect(sent().map(({ subject }) => subject)).toEqual([
      "Your table is booked",
      "See you tomorrow",
      "See you today",
    ]);
  });

  it("tries a refused confirmation at once when a wrong clock stamped its retry far ahead", async () => {
    await queue(await book(), "booking_confirmed");
    await suite.db
      .update(outgoingMail)
      .set({ status: "rejected", attempts: 1, nextAttemptAt: "2027-01-12T12:00:00.000Z" })
      .where(eq(outgoingMail.kind, "booking_confirmed"));
    await sendAt(NOW);
    expect(sent().map(({ subject }) => subject)).toEqual(["Your table is booked"]);
  });

  it.each(["sent", "refused"])(
    "sends the cancellation last when it comes while a confirmation is being sent, then %s",
    async (outcome) => {
      const id = await book();
      await queue(id, "booking_confirmed");
      send.mockImplementationOnce(async () => {
        await queue(id, "booking_cancelled");
        await update(id, { status: "cancelled" });
        return outcome === "sent"
          ? { status: "sent" }
          : { status: "rejected", reason: "email.test_timeout", serverRefused: false };
      });
      await sendAt(NOW);
      await sendAt("2027-01-10T12:30:00.000Z");
      expect(sent().map(({ subject }) => subject)).toEqual([
        "Your table is booked",
        "Your booking is cancelled",
      ]);
      expect(await mails()).toEqual([
        { kind: "booking_confirmed", status: outcome === "sent" ? "sent" : "cancelled" },
        { kind: "booking_reminder", status: "cancelled" },
        { kind: "booking_cancelled", status: "sent" },
      ]);
    },
  );

  it("does not send again an email whose sending a restart cut off", async () => {
    await queue(await book(), "booking_requested");
    await suite.db.update(outgoingMail).set({
      status: "sending",
      recipient: PRIVATE[0],
      claimToken: randomUUID(),
      claimedAt: NOW,
      attempts: 1,
    });
    expect(await scoped((tx) => abandonMailClaims(tx, deps().owners, new Date()))).toBe(1);
    await sendAt("2027-01-10T12:05:00.000Z");
    expect(send).not.toHaveBeenCalled();
    expect(await mails()).toEqual([{ kind: "booking_requested", status: "unknown" }]);
  });

  it("leaves the booking as it was when the address is refused", async () => {
    const id = await book();
    const read = () => suite.db.select().from(bookings).where(eq(bookings.id, id));
    const before = await read();
    await online(departmentId, { address: "green" });
    await queue(id, "booking_confirmed");
    send.mockResolvedValue({
      status: "rejected",
      reason: "email.test_refused",
      serverRefused: true,
      addressRefused: true,
    });
    for (const minute of ["00", "01", "03", "07", "17"])
      await sendAt(`2027-01-10T12:${minute}:00.000Z`, linked());
    expect(send).toHaveBeenCalledTimes(5);
    expect(
      await suite.db.select().from(outgoingMail).where(eq(outgoingMail.kind, "booking_confirmed")),
    ).toMatchObject([
      {
        status: "rejected",
        failureCode: "mail.address_refused",
        finishedAt: "2027-01-10T12:17:00.000Z",
      },
    ]);
    expect(await read()).toEqual(before);
    const key = new URL(urls()[0]!).pathname.split("/").at(-1)!;
    for (const secret of [...PRIVATE, "Laura", key])
      expect(JSON.stringify(log.mock.calls)).not.toContain(secret);
  });

  it.each(["shown", "unreadable", "not a picture"])("sends with a logo %s", async (logo) => {
    await setMailLogo(suite.db);
    const read = vi.mocked(media.readCurrentImage);
    if (logo === "unreadable") read.mockRejectedValueOnce(new Error("unavailable"));
    if (logo === "not a picture")
      read.mockResolvedValueOnce({ bytes: new Uint8Array([1]), framing: {} } as never);
    await queue(await book(), "booking_confirmed");
    await sendAt(NOW);
    expect(sent()[0]!.html!.toString().includes("cid:logo@waitron")).toBe(logo === "shown");
    expect(sent()[0]!.attachments?.length).toBe(logo === "shown" ? 1 : undefined);
    if (logo !== "shown") expect(log).toHaveBeenCalledWith("warn", "box_email.logo_unavailable");
  });
});

describe("the link in a booking guest's email", () => {
  /** Sends `kind` last, with `links`, and answers its booking. */
  const sendKind = async (kind: BookingMailKind, links = linked(), language?: string | null) => {
    const reminder = kind === "booking_reminder";
    const status = TEXTS.find((row) => row[0] === kind)?.[1] ?? "booked";
    const id = await book({
      status: status as "booked",
      ...(language !== undefined && { language }),
    });
    await queue(id, reminder ? "booking_confirmed" : kind);
    if (reminder) await sendAt(NOW);
    send.mockClear();
    await sendAt(reminder ? "2027-01-11T09:00:00.000Z" : NOW, links);
    return id;
  };

  it.each([
    ["booking_confirmed", "View booking"],
    ["booking_changed", "View booking"],
    ["booking_requested", "View request"],
    ["booking_reminder", "View booking"],
  ] as const)("opens the guest's own booking from %s", async (kind, label) => {
    await online(departmentId, { address: "green" });
    const id = await sendKind(kind);
    expect(await opened(urls()[0])).toEqual({ bookingId: id });
    expect(sent()[0]!.html).toContain(`href="${urls()[0]}"`);
    expect(sent()[0]!.html).toContain(label);
  });

  it.each([
    ["ca-ES-valencia", "ca-ES-valencia", "ca-ES-valencia"],
    ["fr", "es", "es-ES"],
    [null, "es", "es-ES"],
  ])("opens it in the email's language when the booking's is %s", async (language, used, tag) => {
    await online(departmentId, { address: "green" });
    await sendKind("booking_confirmed", linked(), language);
    expect(sent()[0]!.html).toContain(`<html lang="${tag}">`);
    expect(new URL(urls()[0]!).search).toBe(`?lang=${used}`);
    expect(sent()[0]!.html).toContain(`href="${urls()[0]}"`);
  });

  it.each(["booking_cancelled", "booking_declined"] as const)(
    "opens the booking page from %s, which needs no key",
    async (kind) => {
      await online(departmentId, { address: "green" });
      await sendKind(kind, linked({ ring: { current: { version: 1, key: Buffer.alloc(1) } } }));
      expect(urls()).toEqual([`${ORIGIN}/_book/green`]);
      expect(sent()[0]!.html).toContain("Book a table");
    },
  );

  it("uses another department's address, with no time to change until", async () => {
    const other = randomUUID();
    await suite.db
      .insert(departments)
      .values({ id: other, name: "Bar", tradingName: "Bar", isDefault: false });
    await online(other, { address: "bar" });
    const id = await sendKind("booking_confirmed");
    expect(await opened(urls()[0])).toEqual({ bookingId: id });
    expect(sent()[0]!.text).not.toContain("You can change");
    await sendKind("booking_cancelled");
    expect(urls()).toEqual([`${ORIGIN}/_book/bar`]);
  });

  const unavailable = [["warn", "booking.link_unavailable"]];
  it.each<[string, string | undefined, Partial<Links>, unknown[]]>([
    ["no department has an address", undefined, {}, []],
    [
      "the venue has no public address",
      "green",
      {
        origin: async () => undefined,
        ring: { current: { version: 1, key: Buffer.alloc(1) } },
      },
      [],
    ],
    [
      "the public address cannot be read",
      "green",
      { origin: () => Promise.reject(new Error("private detail")) },
      unavailable,
    ],
    [
      "the key cannot be made",
      "green",
      { ring: { current: { version: 1, key: Buffer.alloc(1) } } },
      unavailable,
    ],
  ])("is left out when %s, and the email still goes", async (_, address, links, logged) => {
    await online(departmentId, address ? { address } : {});
    await sendKind("booking_confirmed", linked(links));
    expect(sent()).toHaveLength(1);
    expect(sent()[0]!.text).toContain(`\n\n${RULES}\n\n`);
    expect(sent()[0]!.html).not.toContain("<a ");
    expect(log.mock.calls).toEqual(logged);
  });
});

describe("through Cloud", () => {
  const cloud = (sendCloudEmail: NonNullable<MailSenderDeps["sendCloudEmail"]>) => ({
    resolveDelivery: async () => ({ mode: "unconfigured" as const }),
    paidRelayAllowed: async () => true,
    resolveAccountRelay: async () =>
      ({ id: randomUUID(), revision: 1, enabled: true, paid: true }) as CloudEmailGrant,
    sendCloudEmail,
  });

  it.each(bookingMailKinds)("hands over %s with only the agreed facts", async (kind) => {
    const sendCloudEmail = vi
      .fn<NonNullable<MailSenderDeps["sendCloudEmail"]>>()
      .mockResolvedValue({ status: "sent" });
    const reminder = kind === "booking_reminder";
    const status = TEXTS.find((row) => row[0] === kind)?.[1] ?? "booked";
    await online(departmentId, { address: "green" });
    const id = await book({ status: status as "booked", language: "ca-ES" });
    const message = kind === "booking_declined" ? "Sorry & thanks" : undefined;
    await queue(id, reminder ? "booking_confirmed" : kind, message);
    await sendAt(reminder ? "2027-01-11T09:00:00.000Z" : NOW, {
      ...cloud(sendCloudEmail),
      ...linked(),
    });
    const again = kind === "booking_cancelled" || kind === "booking_declined";
    const own = !again && kind !== "booking_missed";
    expect(send).not.toHaveBeenCalled();
    expect(sendCloudEmail.mock.calls.at(-1)![2]).toEqual({
      class: kind,
      recipient: "laura@example.test",
      displayName: "Casa Delgado",
      locale: "ca",
      timeZone: "Europe/Madrid",
      expiresAt:
        kind === "booking_cancelled" ? "2027-01-13T04:00:00.000Z" : "2027-01-12T20:00:00.000Z",
      facts: {
        businessDay: "2027-01-12",
        arrival: "2027-01-12T20:00:00.000Z",
        until: "2027-01-12T22:00:00.000Z",
        party: 4,
        holdMinutes: 15,
        guestName: "Laura Vega",
        area: "Terrace",
        venueAddress: "Calle Mayor 1, 28013 Madrid",
        venuePhone: "+34 910 000 000",
        ...(own && {
          bookingUrl: expect.stringMatching(/^https:\/\/menu\.example\.test\/_book\/b\/[\w.-]+$/),
        }),
        ...(own && kind !== "booking_requested" && { changeUntil: "2027-01-12T18:00:00.000Z" }),
        ...(again && { bookAgainUrl: `${ORIGIN}/_book/green` }),
        ...(message && { message }),
      },
    });
  });
});
