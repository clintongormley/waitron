import { asc, eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  bookingMailKinds,
  departments,
  diningTables,
  enqueueMail,
  newId,
  outgoingMail,
  withTransaction,
  type BookingMailKind,
  type OutgoingMailStatus,
  type Transaction,
} from "@waitron/db";
import { seedPerson, seedVenue, seedZone } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { listBookings, readListedBooking } from "../booking-list.js";
import { cancelBooking, updateBooking, type UpdateBookingPatch } from "../bookings.js";
import { bookingSlot, seedBooking, type BookingSeed } from "../testing/booking-slot.js";
import { bookings } from "../schema/bookings.js";
import { BOOKINGS_CUSTOMERS } from "../customer-bookings.js";
import {
  createTestBooking,
  fakeCore,
  UNPAID_CLOSER,
  updateTestBooking,
} from "../testing/fake-core.js";
import { BOOKINGS_TEST_MIGRATIONS } from "../testing/migrations.js";
import { endedBookingMail, queueBookingEmail } from "./guest-mail.js";

const suite = useVenueDb({ migrations: BOOKINGS_TEST_MIGRATIONS, timeoutMs: 60_000 });
const NOW = new Date("2027-01-04T12:00:00.000Z");

const scoped = <T>(fn: (tx: Transaction) => Promise<T>) => withTransaction(suite.db, fn);

let createdBy: string;
beforeEach(async () => {
  await seedVenue(suite.db, { timeZone: "Europe/Madrid", dayCutover: "05:00" });
  createdBy = await seedPerson(suite.db);
});
afterEach(() => vi.useRealTimers());

/** Saturday 9 January 2027 at 20:00Z unless `values` says otherwise. */
const book = (values: Partial<BookingSeed> = {}) =>
  scoped(async (tx) =>
    seedBooking(tx, {
      ...(await bookingSlot(tx, "2027-01-09", "20:00:00")),
      partySize: 2,
      contactName: "Ada",
      email: "ada@example.test",
      createdBy,
      ...values,
    }),
  );

const queue = (
  id: string,
  kind: Parameters<typeof queueBookingEmail>[2],
  now = NOW,
  message?: string,
) => scoped((tx) => queueBookingEmail(tx, id, kind, { now, message }));

const keyOf = (kind: string, id: string) =>
  expect.stringMatching(new RegExp(`^${kind}:${id}:[0-9a-f-]{36}$`));
const mails = () =>
  suite.db
    .select({
      kind: outgoingMail.kind,
      key: outgoingMail.dedupeKey,
      status: outgoingMail.status,
      at: outgoingMail.nextAttemptAt,
      notAfter: outgoingMail.notAfter,
    })
    .from(outgoingMail)
    .orderBy(asc(outgoingMail.seq));
const waiting = async () => (await mails()).filter(({ status }) => status === "pending");
const reminders = async () => (await mails()).filter(({ kind }) => kind === "booking_reminder");

describe("queueBookingEmail", () => {
  it.each([null, ""])("queues nothing for a booking whose email is %j", async (email) => {
    await queue(await book({ email }), "booking_confirmed");
    expect(await mails()).toEqual([]);
  });

  it("queues the confirmation now and the reminder for 10:00 at the venue the day before", async () => {
    const id = await book();
    await queue(id, "booking_confirmed");
    expect(await mails()).toEqual([
      {
        kind: "booking_confirmed",
        key: keyOf("booking_confirmed", id),
        status: "pending",
        at: "2027-01-04T12:00:00.000Z",
        notAfter: "2027-01-09T20:00:00.000Z",
      },
      {
        kind: "booking_reminder",
        key: `booking_reminder:${id}:2027-01-09T20:00:00.000Z`,
        status: "pending",
        at: "2027-01-08T09:00:00.000Z",
        notAfter: "2027-01-09T20:00:00.000Z",
      },
    ]);
    expect(await suite.db.select().from(outgoingMail)).toEqual([
      expect.objectContaining({ subjectId: id, personId: null, recipient: null, params: {} }),
      expect.objectContaining({ subjectId: id, personId: null, recipient: null, params: {} }),
    ]);
  });

  it.each`
    kind                   | arrivesAt                     | notAfter
    ${"booking_requested"} | ${"2027-01-09T20:00:00.000Z"} | ${"2027-01-09T20:00:00.000Z"}
    ${"booking_declined"}  | ${"2027-01-09T20:00:00.000Z"} | ${"2027-01-09T20:00:00.000Z"}
    ${"booking_declined"}  | ${"2027-01-04T20:00:00.000Z"} | ${"2027-01-05T12:00:00.000Z"}
    ${"booking_missed"}    | ${"2027-01-04T11:59:00.000Z"} | ${"2027-01-05T12:00:00.000Z"}
    ${"booking_cancelled"} | ${"2027-01-09T20:00:00.000Z"} | ${"2027-01-10T04:00:00.000Z"}
  `(
    "queues one $kind, without a reminder, that expires at $notAfter for $arrivesAt",
    async ({ kind, arrivesAt, notAfter }) => {
      const id = await book({ arrivesAt });
      await queue(id, kind);
      expect(await mails()).toEqual([
        {
          kind,
          key: keyOf(kind, id),
          status: "pending",
          at: "2027-01-04T12:00:00.000Z",
          notAfter,
        },
      ]);
    },
  );

  it.each(["booking_confirmed", "booking_changed", "booking_requested"] as const)(
    "queues no %s once the arrival has come",
    async (kind) => {
      await queue(await book({ arrivesAt: NOW.toISOString() }), kind);
      expect(await mails()).toEqual([]);
    },
  );

  it.each`
    what                                         | businessDay     | arrivesAt                     | at
    ${"the day after the reminder goes forward"} | ${"2027-03-28"} | ${"2027-03-28T12:00:00.000Z"} | ${"2027-03-27T09:00:00.000Z"}
    ${"the reminder's own day goes forward"}     | ${"2027-03-29"} | ${"2027-03-29T12:00:00.000Z"} | ${"2027-03-28T08:00:00.000Z"}
    ${"the reminder's own day goes back"}        | ${"2027-11-01"} | ${"2027-11-01T13:00:00.000Z"} | ${"2027-10-31T09:00:00.000Z"}
    ${"arrival at 00:15 the night of 9 January"} | ${"2027-01-09"} | ${"2027-01-09T23:15:00.000Z"} | ${"2027-01-08T09:00:00.000Z"}
  `("reminds at 10:00 before the business day: $what", async ({ businessDay, arrivesAt, at }) => {
    await queue(await book({ businessDay, arrivesAt }), "booking_confirmed");
    expect(await reminders()).toMatchObject([{ at, notAfter: arrivesAt }]);
  });

  it.each([
    ["2027-01-08T08:59:59.999Z", 1],
    ["2027-01-08T09:00:00.000Z", 0],
  ])("a booking made at %s gets %i reminders", async (now, count) => {
    await queue(await book(), "booking_confirmed", new Date(now));
    expect(await reminders()).toHaveLength(count);
  });

  // The arrival's business day, 9 January, ends at 05:00 on the 10th in Madrid.
  it.each([
    ["2027-01-10T03:59:59.999Z", ["booking_cancelled"]],
    ["2027-01-10T04:00:00.000Z", []],
  ])("a late party cancelled at %s is told %j", async (now, kinds) => {
    await queue(await book(), "booking_cancelled", new Date(now));
    expect((await mails()).map(({ kind }) => kind)).toEqual(kinds);
  });

  it("replaces a waiting email of another kind, and leaves another booking's alone", async () => {
    const other = await book();
    const id = await book();
    await queue(other, "booking_requested");
    await queue(id, "booking_requested");
    await queue(id, "booking_declined");
    expect((await waiting()).map(({ key }) => key)).toEqual([
      keyOf("booking_requested", other),
      keyOf("booking_declined", id),
    ]);
  });

  it("leaves one confirmation waiting when it is queued twice", async () => {
    const id = await book();
    await queue(id, "booking_confirmed");
    await queue(id, "booking_confirmed");
    expect((await waiting()).map(({ kind }) => kind).sort()).toEqual([
      "booking_confirmed",
      "booking_reminder",
    ]);
  });

  it("replaces an email waiting to be tried again", async () => {
    const id = await book();
    await queue(id, "booking_requested");
    await suite.db.update(outgoingMail).set({ status: "rejected", attempts: 1 });
    await queue(id, "booking_confirmed");
    expect((await mails())[0]).toMatchObject({ kind: "booking_requested", status: "cancelled" });
  });

  it("carries the staff's message with a decline", async () => {
    await queue(await book(), "booking_declined", NOW, "We are <b>closed</b> that night.");
    expect(await suite.db.select().from(outgoingMail)).toMatchObject([
      { kind: "booking_declined", params: { message: "We are <b>closed</b> that night." } },
    ]);
  });

  it.each([
    [" \n ", {}],
    [" Closed. \n", { message: "Closed." }],
  ])("trims the message %j to %j", async (message, params) => {
    await queue(await book(), "booking_declined", NOW, message);
    expect((await suite.db.select().from(outgoingMail))[0]!.params).toEqual(params);
  });
});

describe("a saved booking's emails", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });
  const change = (id: string, patch: UpdateBookingPatch) =>
    scoped((tx) => updateTestBooking(tx, id, patch));

  it.each<[string, UpdateBookingPatch]>([
    ["date", { bookingDate: "2027-01-10" }],
    ["time", { bookingTime: "21:00" }],
    ["guests", { partySize: 3 }],
    ["end", { until: "21:15" }],
  ])("tells the guest when the %s changes", async (_what, patch) => {
    await change(await book(), patch);
    expect((await waiting()).map(({ kind }) => kind)).toEqual([
      "booking_changed",
      "booking_reminder",
    ]);
  });

  it.each<[string, string | undefined, string[]]>([
    ["an email", "ada@example.test", ["booking_confirmed", "booking_reminder"]],
    ["no email", undefined, []],
  ])("staff saving a new booking with %s queue the right emails", async (_what, email, kinds) => {
    await scoped(async (tx) =>
      createTestBooking(tx, {
        ...(await bookingSlot(tx, "2027-01-09", "20:00:00")),
        partySize: 2,
        contactName: "Ada",
        email,
        language: email && "es",
        createdBy,
      }),
    );
    expect((await mails()).map(({ kind }) => kind)).toEqual(kinds);
  });

  const OLD = "ada@example.test";
  const NEW = "ada.l@example.test";
  it.each<[string, string | null, UpdateBookingPatch, string[]]>([
    ["added", null, { email: NEW }, ["booking_confirmed"]],
    ["corrected", OLD, { email: NEW }, ["booking_confirmed"]],
    ["corrected with the guests", OLD, { email: NEW, partySize: 3 }, ["booking_confirmed"]],
    ["sent again unchanged", OLD, { email: OLD }, []],
    ["sent unchanged with the guests", OLD, { email: OLD, partySize: 3 }, ["booking_changed"]],
    ["removed", OLD, { email: null }, []],
    ["removed with the guests", OLD, { email: null, partySize: 3 }, []],
  ])("an email %s queues the right email", async (_what, email, patch, kinds) => {
    await change(await book({ email, language: "en" }), patch);
    expect((await mails()).map(({ kind }) => kind)).toEqual(
      kinds.length ? [...kinds, "booking_reminder"] : [],
    );
  });

  it("tells the guest when the zone changes", async () => {
    const id = await book();
    const zone = await seedZone(suite.db, { name: "Terrace" });
    await change(id, { zoneId: zone!.id });
    expect((await waiting())[0]).toMatchObject({ kind: "booking_changed" });
  });

  it("tells the guest when the department changes", async () => {
    await suite.db
      .insert(departments)
      .values({ id: "terrace", name: "Terrace", tradingName: "Terrace" });
    await change(await book(), { departmentId: "terrace" });
    expect((await waiting())[0]).toMatchObject({ kind: "booking_changed" });
  });

  it("keeps a request's email when the floor map moves it to another department", async () => {
    await suite.db
      .insert(departments)
      .values({ id: "terrace", name: "Terrace", tradingName: "Terrace" });
    const zone = await seedZone(suite.db, { name: "Terrace", departmentId: "terrace" });
    const [table] = await suite.db
      .insert(diningTables)
      .values({ label: "T1", zoneId: zone!.id, onFloor: true })
      .returning();
    const id = await book({ status: "requested" });
    await queue(id, "booking_requested");
    await scoped((tx) => updateBooking(tx, id, { tableId: table!.id, move: true }));
    expect(await suite.db.select().from(bookings)).toMatchObject([{ departmentId: "terrace" }]);
    expect(await mails()).toMatchObject([{ kind: "booking_requested", status: "pending" }]);
  });

  it("tells the guest nothing about notes, phone, name, table or a value saved unchanged", async () => {
    const id = await book();
    await change(id, { notes: "Window", contactPhone: "600000000", contactName: "Ada L" });
    await change(id, { tables: [] });
    await change(id, {
      bookingDate: "2027-01-09",
      bookingTime: "20:00",
      partySize: 2,
      zoneId: null,
      until: "22:00",
    });
    expect(await mails()).toEqual([]);
  });

  it("keeps only the latest of two waiting changes, and queues another once one was sent", async () => {
    const id = await book();
    const changes = async () =>
      (await mails()).filter(({ kind }) => kind === "booking_changed").map((mail) => mail.status);
    await change(id, { partySize: 3 });
    await change(id, { partySize: 4 });
    expect(await changes()).toEqual(["cancelled", "pending"]);
    await suite.db
      .update(outgoingMail)
      .set({ status: "sent", finishedAt: NOW.toISOString() })
      .where(eq(outgoingMail.status, "pending"));
    await change(id, { partySize: 5 });
    expect(await changes()).toEqual(["cancelled", "sent", "pending"]);
  });

  it("moves the reminder with the booking, and back again to one waiting reminder", async () => {
    const id = await book();
    await queue(id, "booking_confirmed");
    await change(id, { bookingDate: "2027-01-16" });
    expect(await reminders()).toMatchObject([
      { status: "cancelled", at: "2027-01-08T09:00:00.000Z" },
      {
        status: "pending",
        at: "2027-01-15T09:00:00.000Z",
        notAfter: "2027-01-16T20:00:00.000Z",
      },
    ]);
    await change(id, { bookingDate: "2027-01-09" });
    expect(await reminders()).toMatchObject([
      {
        status: "pending",
        at: "2027-01-08T09:00:00.000Z",
        notAfter: "2027-01-09T20:00:00.000Z",
      },
      { status: "cancelled", at: "2027-01-15T09:00:00.000Z" },
    ]);
  });

  it.each([
    ["before", "2027-01-08T08:55:00.000Z"],
    ["after", "2027-01-08T09:05:00.000Z"],
  ])("keeps the waiting reminder when the guests change %s 10:00", async (_when, now) => {
    const id = await book();
    await queue(id, "booking_confirmed");
    const before = await reminders();
    vi.setSystemTime(new Date(now));
    await change(id, { partySize: 3 });
    expect(await reminders()).toEqual(before);
    expect(before).toMatchObject([{ status: "pending" }]);
  });

  it("adds no reminder when the guests change after 10:00 and none was waiting", async () => {
    const id = await book();
    vi.setSystemTime(new Date("2027-01-08T09:05:00.000Z"));
    await change(id, { partySize: 3 });
    expect((await mails()).map(({ kind }) => kind)).toEqual(["booking_changed"]);
  });

  it("reminds again when a booking already reminded moves a week later", async () => {
    const id = await book();
    await queue(id, "booking_confirmed");
    await suite.db
      .update(outgoingMail)
      .set({ status: "sent", finishedAt: "2027-01-08T09:00:01.000Z" })
      .where(eq(outgoingMail.kind, "booking_reminder"));
    vi.setSystemTime(new Date("2027-01-08T10:00:00.000Z"));
    await change(id, { bookingDate: "2027-01-16" });
    expect(await reminders()).toMatchObject([
      { status: "sent" },
      { status: "pending", at: "2027-01-15T09:00:00.000Z" },
    ]);
  });

  const { bookingAdvances: core } = fakeCore({ nodeId: newId() });
  it.each<[string, (tx: Transaction, id: string) => Promise<unknown>]>([
    ["Bookings", (tx, id) => cancelBooking(tx, id, UNPAID_CLOSER)],
    ["Find a customer", (tx, id) => BOOKINGS_CUSTOMERS.cancel(tx, id, core)],
  ])("cancelling in %s tells the guest and cancels the waiting reminder", async (_in, cancel) => {
    const id = await book();
    await queue(id, "booking_confirmed");
    await scoped((tx) => cancel(tx, id));
    expect(await mails()).toMatchObject([
      { kind: "booking_confirmed", status: "cancelled" },
      { kind: "booking_reminder", status: "cancelled" },
      { kind: "booking_cancelled", status: "pending", notAfter: "2027-01-10T04:00:00.000Z" },
    ]);
  });

  it.each([
    ["the party was already seated", { status: "seated" }],
    [
      "its business day has ended",
      { businessDay: "2027-01-03", arrivesAt: "2027-01-03T20:00:00.000Z" },
    ],
  ] as const)("cancelling only withdraws the waiting emails when %s", async (_why, values) => {
    const id = await book(values);
    await queue(id, "booking_confirmed", new Date("2027-01-03T11:00:00.000Z"));
    await scoped((tx) => cancelBooking(tx, id, UNPAID_CLOSER));
    const left = await mails();
    expect(left[0]).toMatchObject({ kind: "booking_confirmed" });
    expect(left.filter(({ status }) => status !== "cancelled")).toEqual([]);
    expect(left.map(({ kind }) => kind)).not.toContain("booking_cancelled");
  });

  it("leaves no email when the save is rolled back", async () => {
    const id = await book();
    await expect(
      scoped(async (tx) => {
        await updateTestBooking(tx, id, { partySize: 3 });
        expect(await tx.select().from(outgoingMail)).toHaveLength(2);
        throw new Error("later refusal");
      }),
    ).rejects.toThrow("later refusal");
    expect(await mails()).toEqual([]);
  });
});

describe("the email that did not reach the guest", () => {
  const { bookingAdvances: core } = fakeCore({ nodeId: newId() });
  type Ended = [OutgoingMailStatus, number | null, BookingMailKind?];
  /** Each email in queue order, with the minute it finished and the address the sender keeps. */
  const ended = (subjectId: string, emails: Ended[]) =>
    scoped(async (tx) => {
      const [booking] = await tx.select().from(bookings).where(eq(bookings.id, subjectId));
      for (const [status, minute, kind = "booking_changed"] of emails) {
        const dedupeKey = newId();
        const notAfter = new Date("2027-01-09T20:00:00.000Z");
        await enqueueMail(tx, {
          kind,
          dedupeKey,
          subjectId,
          notAfter,
          now: NOW,
        });
        const finishedAt =
          minute === null ? null : new Date(NOW.getTime() + minute * 60_000).toISOString();
        const claimed = minute !== null && ["rejected", "sent", "unknown"].includes(status);
        await tx
          .update(outgoingMail)
          .set({ status, finishedAt, recipient: claimed ? booking!.email : null })
          .where(eq(outgoingMail.dedupeKey, dedupeKey));
      }
    });
  const failed = (id: string) =>
    scoped(async (tx) => {
      const listed = await listBookings(tx, { date: "2027-01-09" }, core);
      const row = listed.find((booking) => booking.id === id)!;
      expect(await readListedBooking(tx, id, core)).toEqual(row);
      return row.emailFailed;
    });

  it.each<[string, Ended[], true | undefined]>([
    ["refused for good", [["rejected", 1]], true],
    ["refused and still being retried", [["rejected", null]], undefined],
    ["expired", [["expired", 1]], true],
    ["perhaps sent", [["unknown", 1]], undefined],
    [
      "refused, then a later one sent",
      [
        ["rejected", 1],
        ["sent", 2],
      ],
      undefined,
    ],
    [
      "refused, then a later one cancelled",
      [
        ["rejected", 1],
        ["cancelled", 2],
      ],
      true,
    ],
    [
      "sent, while an earlier one was refused last",
      [
        ["rejected", 2],
        ["sent", 1],
      ],
      true,
    ],
    [
      "refused, then the next one sent at the same time",
      [
        ["rejected", 1],
        ["sent", 1],
      ],
      undefined,
    ],
    [
      "sent, then the reminder expired",
      [
        ["sent", 1, "booking_confirmed"],
        ["expired", 2, "booking_reminder"],
      ],
      undefined,
    ],
    [
      "refused, then the reminder expired",
      [
        ["rejected", 1, "booking_confirmed"],
        ["expired", 2, "booking_reminder"],
      ],
      true,
    ],
    [
      "sent, then the reminder refused for good",
      [
        ["sent", 1, "booking_confirmed"],
        ["rejected", 2, "booking_reminder"],
      ],
      true,
    ],
  ])("%s", async (_what, emails, shown) => {
    const id = await book();
    const other = await book();
    await ended(id, emails);
    await ended(other, [[shown ? "sent" : "rejected", 5]]);
    expect(await failed(id)).toBe(shown);
    expect(await failed(other)).toBe(shown ? undefined : true);
  });

  it.each([null, ""])("shows nothing once the booking's email is %j", async (email) => {
    const id = await book({ email });
    await ended(id, [["expired", 1]]);
    expect(await failed(id)).toBeUndefined();
  });

  it("counts a refusal only at the address the booking has now", async () => {
    const id = await book({ email: "adda@example.test" });
    await ended(id, [["rejected", 1]]);
    expect(await failed(id)).toBe(true);
    await suite.db.update(bookings).set({ email: "ada@example.test" }).where(eq(bookings.id, id));
    await ended(id, [["pending", null]]);
    expect(await failed(id)).toBeUndefined();
    await ended(id, [["rejected", 2]]);
    expect(await failed(id)).toBe(true);
  });

  it("still counts an email sent to the booking's earlier address", async () => {
    const id = await book({ email: "adda@example.test" });
    await ended(id, [
      ["expired", 1],
      ["sent", 2],
    ]);
    await suite.db.update(bookings).set({ email: "ada@example.test" }).where(eq(bookings.id, id));
    expect(await failed(id)).toBeUndefined();
  });

  it("finds the emails by the booking index, which needs the kinds written out", async () => {
    const planOf = (text: string, params: unknown[]) =>
      scoped(async (tx) => {
        const parts = text.split("?");
        const statement = sql.raw(`explain query plan ${parts[0]}`);
        params.forEach((param, i) => {
          statement.append(sql`${param}`);
          statement.append(sql.raw(parts[i + 1]!));
        });
        const plan = await tx.execute<{ detail: string }>(statement);
        return plan.rows.map((row) => row.detail).join("\n");
      });
    const emitted = await scoped(async (tx) => endedBookingMail(tx, [newId(), newId()]).toSQL());
    const plan = await planOf(emitted.sql, emitted.params);
    expect(plan).toContain("USING INDEX outgoing_mail_booking_idx");
    expect(plan).not.toContain("SCAN outgoing_mail");

    const kinds = bookingMailKinds.map((kind) => `'${kind}'`).join(", ");
    const [before, after] = emitted.sql.split(kinds);
    expect(before).not.toContain("?");
    const bound = `${before}${bookingMailKinds.map(() => "?").join(", ")}${after}`;
    expect(await planOf(bound, [...bookingMailKinds, ...emitted.params])).not.toContain(
      "outgoing_mail_booking_idx",
    );
  });
});
