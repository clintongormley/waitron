import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import {
  billReopenings,
  CORE_MIGRATIONS,
  nodes,
  returnedSaleBills,
  saleReissues,
  withTransaction,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedPerson, seedVenue } from "@waitron/db/testing/seed.js";
import {
  seedOpenOrder,
  seedSale,
  seedVenueWithSeries,
  seedVoid,
  settleOrder,
  type SeededVenue,
} from "../test/fixtures.js";
import { computeDailyClose } from "./daily-close.js";
import { computeVatSummaryForPeriod } from "./vat-summary.js";
import {
  businessDayOf,
  businessDayRangeWindow,
  businessDayStart,
  businessDayWindow,
  civilDateOf,
  currentBusinessDay,
  resolveVenueClock,
  reversedSalesClause,
  validateBusinessDay,
  validateCutover,
  validateTimeZone,
  validatedRangeWindow,
  venueMomentAt,
} from "./business-day.js";
import type { DailyCloseInput, PeriodVatInput } from "./types.js";

describe("validateTimeZone", () => {
  it("accepts a valid IANA zone", () => {
    expect(() => validateTimeZone("Europe/Madrid")).not.toThrow();
  });
  it("rejects a non-existent zone", () => {
    expect(() => validateTimeZone("Mars/Olympus")).toThrow(/time zone/i);
  });
  it("rejects UTC-offset shorthand (must be a named zone)", () => {
    expect(() => validateTimeZone("+02:00")).toThrow(/time zone/i);
  });
});

describe("validateCutover", () => {
  it("accepts a zero-padded HH:MM", () => {
    expect(() => validateCutover("05:00")).not.toThrow();
    expect(() => validateCutover("00:00")).not.toThrow();
    expect(() => validateCutover("23:59")).not.toThrow();
  });
  it.each(["5:00", "24:00", "23:60", "05:0", "0500", "05:00:00"])("rejects %s", (bad) => {
    expect(() => validateCutover(bad)).toThrow(/cutover/i);
  });
});

describe("venueMomentAt", () => {
  const madrid = { cutoverChanges: [], timeZone: "Europe/Madrid", dayCutover: "06:00" };

  it("gives the venue's weekday, not UTC's, just after local midnight", () => {
    expect(venueMomentAt(new Date("2026-10-02T22:30:00Z"), madrid)).toEqual({
      businessDay: "2026-10-02",
      weekday: 6,
      timeOfDay: "00:30",
    });
  });

  it("starts the business day at the cutover", () => {
    expect(venueMomentAt(new Date("2026-10-03T03:59:00Z"), madrid)?.businessDay).toBe("2026-10-02");
    expect(venueMomentAt(new Date("2026-10-03T04:00:00Z"), madrid)?.businessDay).toBe("2026-10-03");
  });

  it("reads the wall clock across both clock changes", () => {
    expect(venueMomentAt(new Date("2026-03-29T00:59:00Z"), madrid)?.timeOfDay).toBe("01:59");
    expect(venueMomentAt(new Date("2026-03-29T01:00:00Z"), madrid)?.timeOfDay).toBe("03:00");
    expect(venueMomentAt(new Date("2026-10-25T00:30:00Z"), madrid)?.timeOfDay).toBe("02:30");
    expect(venueMomentAt(new Date("2026-10-25T01:30:00Z"), madrid)?.timeOfDay).toBe("02:30");
  });

  it("answers null for a zone or cutover it cannot read", () => {
    expect(
      venueMomentAt(new Date(), { cutoverChanges: [], timeZone: "Mars/Base", dayCutover: "06:00" }),
    ).toBeNull();
    expect(
      venueMomentAt(new Date(), { cutoverChanges: [], timeZone: "+02:00", dayCutover: "06:00" }),
    ).toBeNull();
    expect(
      venueMomentAt(new Date(), {
        cutoverChanges: [],
        timeZone: "Europe/Madrid",
        dayCutover: "6am",
      }),
    ).toBeNull();
  });
});

describe("civilDateOf", () => {
  it("gives the venue's calendar date, which turns at midnight and not at the cutover", () => {
    const madrid = { cutoverChanges: [], timeZone: "Europe/Madrid", dayCutover: "06:00" };
    const at = new Date("2026-10-02T22:30:00Z");
    expect(civilDateOf(at, "Europe/Madrid")).toBe("2026-10-03");
    expect(venueMomentAt(at, madrid)?.businessDay).toBe("2026-10-02");
  });

  it("rolls the year in the venue's zone, not in UTC's", () => {
    expect(civilDateOf(new Date("2026-12-31T23:30:00Z"), "Europe/Madrid")).toBe("2027-01-01");
    expect(civilDateOf(new Date("2027-01-01T03:00:00Z"), "America/New_York")).toBe("2026-12-31");
  });
});

describe("formatter reuse", () => {
  it("builds no date formatter when a zone already read is read again", () => {
    const tokyo = { cutoverChanges: [], timeZone: "Asia/Tokyo", dayCutover: "06:00" };
    const at = new Date("2026-10-02T22:30:00Z");
    const Formatter = Intl.DateTimeFormat;
    const built = vi.spyOn(Intl, "DateTimeFormat").mockImplementation(function (locales, options) {
      return new Formatter(locales, options);
    });
    try {
      validateTimeZone("Asia/Tokyo");
      expect(civilDateOf(at, "Asia/Tokyo")).toBe("2026-10-03");
      expect(venueMomentAt(at, tokyo)).toEqual({
        businessDay: "2026-10-03",
        weekday: 6,
        timeOfDay: "07:30",
      });
      expect(built.mock.calls.length).toBeGreaterThan(0);
      built.mockClear();
      validateTimeZone("Asia/Tokyo");
      expect(civilDateOf(at, "Asia/Tokyo")).toBe("2026-10-03");
      expect(venueMomentAt(at, tokyo)).toEqual({
        businessDay: "2026-10-03",
        weekday: 6,
        timeOfDay: "07:30",
      });
      expect(built).not.toHaveBeenCalled();
    } finally {
      built.mockRestore();
    }
  });

  it("refuses an unknown zone on every reading, not only the first", () => {
    for (let reading = 0; reading < 2; reading++) {
      expect(() => validateTimeZone("Mars/Olympus")).toThrow(
        'reporting: invalid IANA time zone: "Mars/Olympus"',
      );
    }
  });

  it("answers each zone with its own date and time at the same instant", () => {
    const at = new Date("2026-10-03T02:00:00Z");
    const clock = (timeZone: string) => ({ cutoverChanges: [], timeZone, dayCutover: "06:00" });
    expect(civilDateOf(at, "Europe/Madrid")).toBe("2026-10-03");
    expect(civilDateOf(at, "America/New_York")).toBe("2026-10-02");
    expect(civilDateOf(at, "Europe/Madrid")).toBe("2026-10-03");
    expect(venueMomentAt(at, clock("Europe/Madrid"))?.timeOfDay).toBe("04:00");
    expect(venueMomentAt(at, clock("America/New_York"))?.timeOfDay).toBe("22:00");
  });
});

describe("validateBusinessDay", () => {
  it("accepts YYYY-MM-DD", () => {
    expect(() => validateBusinessDay("2026-08-04")).not.toThrow();
  });
  it.each(["2026-8-4", "04-08-2026", "2026/08/04", "garbage"])("rejects %s", (bad) => {
    expect(() => validateBusinessDay(bad)).toThrow(/business day/i);
  });
  it.each(["2026-13-45", "2026-02-30", "2026-00-10", "2026-06-31"])(
    "rejects the well-formed but impossible date %s",
    (bad) => {
      expect(() => validateBusinessDay(bad)).toThrow(/not a real calendar date/i);
    },
  );
});

describe("businessDayRangeWindow", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS], timeoutMs: 60_000 });

  const TZ = "Europe/Madrid";
  const CUTOVER = "05:00";

  it("a single-day range (from == to) matches the = businessDay form at a boundary instant", async () => {
    // 2026-08-04 05:00 Madrid = 2026-08-04T03:00Z is exactly the cutover; a millisecond earlier
    // belongs to the prior business day. Both clauses must agree, both directions, at that boundary.
    // Only the clock and the day(s) are read, hence the minimal cast objects.
    for (const [instant, day, expected] of [
      ["2026-08-04T03:00:00.000Z", "2026-08-04", true],
      ["2026-08-04T02:59:59.999Z", "2026-08-04", false],
    ] as const) {
      // Written the way a stored stamp is written: a timestamp column is TEXT in `toISOString()`'s
      // spelling.
      const column = sql`${instant}`;
      const dayInput = {
        cutoverChanges: [],
        businessDay: day,
        timeZone: TZ,
        dayCutover: CUTOVER,
      } as DailyCloseInput;
      const rangeInput = {
        cutoverChanges: [],
        fromBusinessDay: day,
        toBusinessDay: day,
        timeZone: TZ,
        dayCutover: CUTOVER,
      } as PeriodVatInput;
      // A RAW select reaches no column mapping, so a predicate comes back as the engine's 1/0.
      const { rows } = await suite.db.execute<{ eq: 0 | 1; range: 0 | 1 }>(
        sql`select ${businessDayWindow(dayInput)(column)} as eq, ${businessDayRangeWindow(rangeInput)(column)} as range`,
      );
      expect(rows[0]!.range).toBe(rows[0]!.eq);
      expect(rows[0]!.range).toBe(expected ? 1 : 0);
    }
  });
});

describe("resolveVenueClock", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS], timeoutMs: 60_000 });

  it("reads the venue's clock for a node the database holds", async () => {
    await seedVenue(suite.db, {
      name: "Sala",
      invoiceLocales: ["es"],
      timeZone: "Atlantic/Canary",
      dayCutover: "04:30:00",
    });
    const [node] = await suite.db.insert(nodes).values({ name: "Box" }).returning({ id: nodes.id });

    expect(await withTransaction(suite.db, (tx) => resolveVenueClock(tx, node!.id))).toEqual({
      cutoverChanges: [],
      timeZone: "Atlantic/Canary",
      dayCutover: "04:30",
    });
  });

  it("refuses a node the database does not hold", async () => {
    const missing = randomUUID();
    await expect(withTransaction(suite.db, (tx) => resolveVenueClock(tx, missing))).rejects.toThrow(
      `reporting: no node ${missing}`,
    );
  });
});

describe("validatedRangeWindow", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS], timeoutMs: 60_000 });
  const input = {
    cutoverChanges: [],
    fromBusinessDay: "2026-08-04",
    toBusinessDay: "2026-08-05",
    timeZone: "Europe/Madrid",
    dayCutover: "05:00",
  };

  it.each([
    ["time zone", { timeZone: "Mars/Olympus" }, /time zone/],
    ["cutover", { dayCutover: "5:00" }, /cutover/],
    ["business day", { toBusinessDay: "2026-02-30" }, /not a real calendar date/],
    ["range", { fromBusinessDay: "2026-08-06" }, /on or before/],
  ])("refuses a bad %s before building a window", (_what, change, message) => {
    expect(() => validatedRangeWindow({ ...input, ...change })).toThrow(message);
  });

  it("builds the range's window: its first cutover in, the cutover after its last day out", async () => {
    const window = validatedRangeWindow(input);
    const { rows } = await suite.db.execute<{
      first: 0 | 1;
      before: 0 | 1;
      last: 0 | 1;
      after: 0 | 1;
    }>(
      sql`select ${window(sql`${"2026-08-04T03:00:00.000Z"}`)} as first,
        ${window(sql`${"2026-08-04T02:59:59.999Z"}`)} as before,
        ${window(sql`${"2026-08-06T02:59:59.999Z"}`)} as last,
        ${window(sql`${"2026-08-06T03:00:00.000Z"}`)} as after`,
    );
    expect(rows[0]).toEqual({ first: 1, before: 0, last: 1, after: 0 });
  });
});

describe("businessDayStart", () => {
  it.each([
    // 05:30 local (CET, UTC+1), before a 06:00 cutover: the day began yesterday at 06:00 local.
    ["2026-03-01T04:30:00.000Z", "2026-02-28T05:00:00.000Z"],
    // 12:00 local (CEST, UTC+2): the day began this morning at 06:00 local.
    ["2026-08-04T10:00:00.000Z", "2026-08-04T04:00:00.000Z"],
    // The cutover itself begins a day.
    ["2026-08-04T04:00:00.000Z", "2026-08-04T04:00:00.000Z"],
  ])("puts %s in the business day that began at %s", (instant, expected) => {
    expect(
      businessDayStart(new Date(instant), {
        cutoverChanges: [],
        timeZone: "Europe/Madrid",
        dayCutover: "06:00",
      }),
    ).toBe(expected);
  });

  // Madrid's clocks jump 02:00 → 03:00 at 2026-03-29T01:00Z and fall 03:00 → 02:00 at
  // 2026-10-25T01:00Z. A 02:30 cutover does not exist on the first day and happens twice on the
  // second; a 06:00 cutover is clear of both changes and is the control.
  describe("on the two clock-change days", () => {
    const suite = useVenueDb({ migrations: [CORE_MIGRATIONS], timeoutMs: 60_000 });

    it.each([
      // 03:10 summer time, after the jump: the day that starts at the missing 02:30 has not begun.
      ["02:30", "2026-03-29T01:10:00.000Z", "2026-03-28T01:30:00.000Z"],
      // 03:40 summer time: the day that began at 01:30Z, half an hour after the jump.
      ["02:30", "2026-03-29T01:40:00.000Z", "2026-03-29T01:30:00.000Z"],
      // 02:45 summer time, before the fall back: 02:30 is still to come a second time.
      ["02:30", "2026-10-25T00:45:00.000Z", "2026-10-24T00:30:00.000Z"],
      // 02:40 winter time, after the second 02:30.
      ["02:30", "2026-10-25T01:40:00.000Z", "2026-10-25T01:30:00.000Z"],
      // The last instant of each clock-change date, with a day start late that evening.
      ["23:59", "2026-03-29T21:59:59.999Z", "2026-03-29T21:59:00.000Z"],
      ["23:59", "2026-10-25T22:59:59.999Z", "2026-10-25T22:59:00.000Z"],
      ["06:00", "2026-03-29T01:10:00.000Z", "2026-03-28T05:00:00.000Z"],
      ["06:00", "2026-03-29T05:00:00.000Z", "2026-03-29T04:00:00.000Z"],
      ["06:00", "2026-10-25T00:45:00.000Z", "2026-10-24T04:00:00.000Z"],
      ["06:00", "2026-10-25T05:00:00.000Z", "2026-10-25T05:00:00.000Z"],
    ])(
      "with a %s cutover, %s is in the day the daily close starts at %s",
      async (dayCutover, instant, expected) => {
        const clock = { cutoverChanges: [], timeZone: "Europe/Madrid", dayCutover };
        const start = businessDayStart(new Date(instant), clock);
        expect(start).toBe(expected);
        expect(start <= instant).toBe(true);
        // The daily close's window for the day that start opens holds the instant and the start,
        // and not the millisecond before the start.
        const window = businessDayWindow({
          businessDay: expected.slice(0, 10),
          ...clock,
        } as DailyCloseInput);
        const before = new Date(new Date(start).getTime() - 1).toISOString();
        const { rows } = await suite.db.execute<{ instant: 0 | 1; start: 0 | 1; before: 0 | 1 }>(
          sql`select ${window(sql`${instant}`)} as instant, ${window(sql`${start}`)} as start, ${window(sql`${before}`)} as before`,
        );
        expect(rows[0]).toEqual({ instant: 1, start: 1, before: 0 });
      },
    );
  });

  // Havana's clocks jump 00:00 → 01:00 at 2027-03-14T05:00Z, so 00:30 does not exist that day.
  it("starts a day the evening before when clocks go forward over midnight", () => {
    expect(
      businessDayStart(new Date("2027-03-15T03:59:59.999Z"), {
        cutoverChanges: [],
        timeZone: "America/Havana",
        dayCutover: "00:30",
      }),
    ).toBe("2027-03-14T04:30:00.000Z");
  });

  it("validates the clock before computing (caller precondition, plain Error)", () => {
    expect(() =>
      businessDayStart(new Date(), {
        cutoverChanges: [],
        timeZone: "Mars/Olympus",
        dayCutover: "06:00",
      }),
    ).toThrow(/time zone/i);
    expect(() =>
      businessDayStart(new Date(), {
        cutoverChanges: [],
        timeZone: "Europe/Madrid",
        dayCutover: "6:00",
      }),
    ).toThrow(/cutover/i);
  });
});

describe("currentBusinessDay / businessDayOf", () => {
  it("shifts a pre-cutover instant to the PREVIOUS business day (deterministic literal clock)", () => {
    // 2026-03-01 04:30 UTC = 05:30 Madrid (CET, UTC+1 in winter). With a 06:00 cutover, 05:30 local
    // still belongs to the PREVIOUS business day; without the cutover shift it would be 2026-03-01.
    const day = businessDayOf(new Date("2026-03-01T04:30:00.000Z"), {
      cutoverChanges: [],
      timeZone: "Europe/Madrid",
      dayCutover: "06:00",
    });
    expect(day).toBe("2026-02-28");
  });

  // A venue WEST of UTC, both sides of its DST change: every other case here uses Europe/Madrid, so
  // none reaches a negative offset. The local times below were read off macOS's
  // `TZ=America/New_York date -r <epoch seconds>` on 2026-10-02, not worked out by hand.
  it.each([
    ["2026-08-04T07:59:59.999Z", "2026-08-03"], // 03:59 local, EDT (UTC-4): before the cutover
    ["2026-08-04T08:00:00.000Z", "2026-08-04"], // 04:00 local: the cutover itself
    ["2026-01-15T08:59:59.999Z", "2026-01-14"], // 03:59 local, EST (UTC-5): before the cutover
    ["2026-01-15T09:00:00.000Z", "2026-01-15"], // 04:00 local
  ])("reads a venue west of UTC: %s is business day %s", (instant, expected) => {
    expect(
      businessDayOf(new Date(instant), {
        cutoverChanges: [],
        timeZone: "America/New_York",
        dayCutover: "04:00",
      }),
    ).toBe(expected);
  });

  it("returns a valid YYYY-MM-DD business day against the real clock", () => {
    const day = currentBusinessDay({
      cutoverChanges: [],
      timeZone: "Europe/Madrid",
      dayCutover: "06:00",
    });
    expect(() => validateBusinessDay(day)).not.toThrow();
  });

  it("validates the time zone before computing (caller precondition, plain Error)", () => {
    expect(() =>
      currentBusinessDay({ cutoverChanges: [], timeZone: "Mars/Olympus", dayCutover: "06:00" }),
    ).toThrow(/time zone/i);
  });

  it("validates the cutover before computing (caller precondition, plain Error)", () => {
    expect(() =>
      currentBusinessDay({ cutoverChanges: [], timeZone: "Europe/Madrid", dayCutover: "6:00" }),
    ).toThrow(/cutover/i);
  });
});

describe("the trading day of a reported sale", () => {
  const suite = useVenueDb({ migrations: [CORE_MIGRATIONS], timeoutMs: 60_000 });
  const monday = "2026-11-16";
  const tuesday = "2026-11-17";
  const thursday = "2026-11-19";
  let venue: SeededVenue;

  beforeEach(async () => {
    venue = await seedVenueWithSeries(suite.db);
  });

  async function sale(issuedAt: string, source?: "business_day_close") {
    const { orderId } = await seedOpenOrder(suite.db, venue, 1);
    await suite.db
      .update(workingOrders)
      .set({ openedAt: "2026-11-16T21:00:00.000Z", trustedOpenedAt: "2026-11-16T21:00:00.000Z" })
      .where(eq(workingOrders.id, orderId));
    return seedSale(suite.db, venue, {
      invoiceNumber: 1,
      source,
      issuedAt,
      total: "22.00",
      lines: [{ vatRate: "10.00", lineTotal: "20.00" }],
      workingOrderId: orderId,
    });
  }

  async function figures(businessDay: string) {
    const close = await withTransaction(suite.db, (tx) =>
      computeDailyClose(tx, {
        nodeIds: [venue.nodeId],
        businessDay,
        cutoverChanges: [],
        timeZone: "Europe/Madrid",
        dayCutover: "03:00",
      }),
    );
    return { sales: close.counts.sales, voids: close.counts.voids, gross: close.vat.grossTotal };
  }

  it("counts a Monday bill issued by Thursday's catch-up against Monday", async () => {
    await sale("2026-11-19T08:00:00.000Z", "business_day_close");

    expect(await figures(monday)).toEqual({ sales: 1, voids: 0, gross: "22.00" });
    expect(await figures(thursday)).toEqual({ sales: 0, voids: 0, gross: "0.00" });
  });

  it("counts a Tuesday 04:00 staff sale on Tuesday even when its bill was opened on Monday", async () => {
    await sale("2026-11-17T03:00:00.000Z");

    expect(await figures(tuesday)).toEqual({ sales: 1, voids: 0, gross: "22.00" });
    expect(await figures(monday)).toEqual({ sales: 0, voids: 0, gross: "0.00" });
  });

  it("reverses a Monday automatic close bill in the Tuesday report when voided on Tuesday", async () => {
    const saleId = await sale("2026-11-17T02:00:00.000Z", "business_day_close");
    await seedVoid(suite.db, { saleId }, "2026-11-17T08:00:00.000Z");

    expect(await figures(tuesday)).toEqual({ sales: 0, voids: 1, gross: "-22.00" });
    expect(await figures(monday)).toEqual({ sales: 1, voids: 0, gross: "22.00" });
  });

  describe("of a correction filed when a reopened bill closed", () => {
    const wednesday = "2026-11-18";
    const paidAt = "2026-11-16T21:30:00.000Z";
    const clock = { cutoverChanges: [], timeZone: "Europe/Madrid", dayCutover: "03:00" };
    let billId: string;
    let receiptId: Awaited<ReturnType<typeof sale>>;
    let person: string;

    /** A 22.00 bill, issued and paid on Monday evening. */
    beforeEach(async () => {
      ({ orderId: billId } = await seedOpenOrder(suite.db, venue, 1));
      receiptId = await seedSale(suite.db, venue, {
        invoiceNumber: 1,
        issuedAt: paidAt,
        total: "22.00",
        lines: [{ vatRate: "10.00", lineTotal: "20.00" }],
        workingOrderId: billId,
      });
      await settleOrder(suite.db, billId, paidAt);
      person = await seedPerson(suite.db);
    });

    /** Reopens the bill and closes it with a correction of -1.10; a person closes it with Print, the
     * day close with the others. */
    async function reopenAndClose(
      reopenedAt: string,
      closedAt: string,
      closedHow: "day_close" | "printed" | "split",
      reopenedBy: string | null = person,
    ) {
      await suite.db.insert(billReopenings).values({
        workingOrderId: billId,
        reopenedBy,
        reopenedByClose: reopenedBy === null,
        reopenedAt,
        reopenedVersionId: receiptId,
        statusBefore: "settled",
        settledAtBefore: paidAt,
      });
      const byPerson = closedHow === "printed";
      const correctiveSaleId = await seedSale(suite.db, venue, {
        invoiceNumber: 2,
        source: byPerson ? undefined : "business_day_close",
        issuedAt: closedAt,
        total: "-1.10",
        lines: [{ vatRate: "10.00", lineTotal: "-1.00" }],
        correctsSaleId: receiptId,
      });
      await suite.db
        .update(billReopenings)
        .set({ closedAt, closedBy: byPerson ? person : null, closedHow, correctiveSaleId })
        .where(eq(billReopenings.workingOrderId, billId));
    }

    const correctionsOn = async (businessDay: string) => {
      const close = await withTransaction(suite.db, (tx) =>
        computeDailyClose(tx, { ...clock, nodeIds: [venue.nodeId], businessDay }),
      );
      return {
        sales: close.counts.sales,
        corrections: close.counts.corrections,
        gross: close.vat.grossTotal,
      };
    };

    const none = { sales: 0, corrections: 0, gross: "0.00" };

    it.each(["day_close", "split"] as const)(
      "counts one the day close filed (%s) on the day the bill was reopened, and once in the week",
      async (how) => {
        await reopenAndClose("2026-11-17T21:00:00.000Z", "2026-11-18T04:01:00.000Z", how);

        expect(await correctionsOn(monday)).toEqual({ sales: 1, corrections: 0, gross: "22.00" });
        expect(await correctionsOn(tuesday)).toEqual({ sales: 0, corrections: 1, gross: "-1.10" });
        expect(await correctionsOn(wednesday)).toEqual(none);
        const week = await withTransaction(suite.db, (tx) =>
          computeVatSummaryForPeriod(tx, {
            ...clock,
            nodeIds: [venue.nodeId],
            fromBusinessDay: monday,
            toBusinessDay: "2026-11-22",
          }),
        );
        expect(week.grossTotal).toBe("20.90");
      },
    );

    it("counts one of a bill the day close reopened on its receipt's day", async () => {
      const at = "2026-11-18T04:01:00.000Z";
      await reopenAndClose(at, at, "day_close", null);

      expect(await correctionsOn(monday)).toEqual({ sales: 1, corrections: 1, gross: "20.90" });
      expect(await correctionsOn(wednesday)).toEqual(none);
    });

    it.each([
      "on its receipt's day",
      "on its receipt's day, though made a full invoice the next day",
      "on its receipt's day, though replaced the next day",
      "on its issue day when the day close there issued the receipt too",
    ])("counts one the day close filed on another box %s", async (later) => {
      const seed = (invoiceNumber: number, sold: Partial<Parameters<typeof seedSale>[2]>) =>
        seedSale(suite.db, venue, {
          ...{ invoiceNumber, issuedAt: "2026-11-17T09:00:00.000Z", total: "22.00", lines: [] },
          ...{ vatBreakdown: [{ rate: "10.00", base: "20.00", tax: "2.00" }], ...sold },
        });
      let correctsSaleId = receiptId;
      if (later.includes("full invoice")) {
        const vatBreakdown = [{ rate: "10.00", base: "-20.00", tax: "-2.00" }];
        const credit = { total: "-22.00", vatBreakdown, creditsSaleId: receiptId };
        const creditSaleId = await seed(3, credit);
        const customer = { counterpartyTaxId: "B12345674", counterpartyLegalName: "Acme SL" };
        correctsSaleId = await seed(4, customer);
        await suite.db
          .insert(saleReissues)
          .values({ originalSaleId: receiptId, creditSaleId, invoiceSaleId: correctsSaleId });
      } else if (later.includes("replaced")) {
        correctsSaleId = await seed(3, { correctsSaleId: receiptId, replacesOriginal: true });
      } else if (later.includes("issue day")) {
        correctsSaleId = await seed(3, { source: "business_day_close" });
        await suite.db
          .insert(returnedSaleBills)
          .values({ saleId: correctsSaleId, workingOrderId: billId });
      }
      // The day close's -1.10, then -2.20 a person gave back.
      for (const [n, source] of [[1, "business_day_close"], [2]] as const) {
        const vatBreakdown = [{ rate: "10.00", base: `-${n}.00`, tax: `-0.${n}0` }];
        const issuedAt = "2026-11-18T04:01:00.000Z";
        const correction = { source, issuedAt, total: `-${n}.${n}0`, vatBreakdown };
        await seed(4 + n, { ...correction, correctsSaleId });
      }

      const changed = later.includes("issue day") ? {} : { corrections: 1, gross: "20.90" };
      expect(await correctionsOn(monday)).toEqual({
        ...none,
        sales: 1,
        gross: "22.00",
        ...changed,
      });
      const automatic = later.includes("issue day");
      expect(await correctionsOn(tuesday)).toEqual(
        automatic ? { sales: 1, corrections: 1, gross: "20.90" } : none,
      );
      if (automatic) {
        const period = await withTransaction(suite.db, (tx) =>
          computeVatSummaryForPeriod(tx, {
            ...clock,
            fromBusinessDay: tuesday,
            toBusinessDay: wednesday,
          }),
        );
        expect(period.grossTotal).toBe("18.70");
      }
      expect(await correctionsOn(wednesday)).toEqual({ ...none, corrections: 1, gross: "-2.20" });
    });

    it.each(["staff", "day close"])(
      "dates a returned correction by the %s receipt's issue day with an earlier copied bill",
      async (issuer) => {
        const { orderId } = await seedOpenOrder(suite.db, venue, 2);
        await suite.db
          .update(workingOrders)
          .set({ openedAt: paidAt, trustedOpenedAt: paidAt })
          .where(eq(workingOrders.id, orderId));
        const correctsSaleId = await seedSale(suite.db, venue, {
          invoiceNumber: 2,
          source: issuer === "staff" ? undefined : "business_day_close",
          issuedAt: "2026-11-17T09:00:00.000Z",
          total: "22.00",
          lines: [{ vatRate: "10.00", lineTotal: "20.00" }],
        });
        const saleId = await seedSale(suite.db, venue, {
          invoiceNumber: 3,
          issuedAt: "2026-11-18T04:01:00.000Z",
          source: "business_day_close",
          correctsSaleId,
          total: "-1.10",
          lines: [{ vatRate: "10.00", lineTotal: "-1.00" }],
        });
        await suite.db.insert(returnedSaleBills).values([
          { saleId, workingOrderId: orderId },
          { saleId: correctsSaleId, workingOrderId: orderId },
        ]);
        if (issuer === "staff") {
          expect(await correctionsOn(monday)).toEqual({ ...none, sales: 1, gross: "22.00" });
          expect(await correctionsOn(tuesday)).toEqual({
            sales: 1,
            corrections: 1,
            gross: "20.90",
          });
        } else {
          expect(await correctionsOn(monday)).toEqual({ ...none, sales: 2, gross: "44.00" });
          expect(await correctionsOn(tuesday)).toEqual({ ...none, corrections: 1, gross: "-1.10" });
        }
        expect(await correctionsOn(wednesday)).toEqual(none);
      },
    );

    it("finds one from another box through its receipt, beside cancelled sales too", () => {
      const cancelled = reversedSalesClause(businessDayWindow({ ...clock, businessDay: monday }));
      const plan = suite.db.all<{ detail: string }>(sql`explain query plan
        select 1 from sale_voids sv join sales s on s.id = sv.sale_id where ${cancelled}`);
      const read = plan.map(({ detail }) => detail).filter((detail) => / back\b/.test(detail));
      const through = "SEARCH back USING INDEX sales_corrects_idx (corrects_sale_id=?)";
      expect(new Set(read)).toEqual(new Set([through]));
    });

    it("counts one a person filed on the day it was filed", async () => {
      await reopenAndClose("2026-11-17T01:30:00.000Z", "2026-11-17T03:00:00.000Z", "printed");

      expect(await correctionsOn(monday)).toEqual({ sales: 1, corrections: 0, gross: "22.00" });
      expect(await correctionsOn(tuesday)).toEqual({ sales: 0, corrections: 1, gross: "-1.10" });
    });
  });
});
