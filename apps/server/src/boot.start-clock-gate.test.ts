import { bookingSlot, seedBooking } from "@waitron/bookings/testing/booking-slot.js";
import { bookingRoom } from "./booking-room.js";
import { TORTE } from "./testing/venue-dessert.js";
import { seedModuleSettings } from "../test/module-settings.js";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { eq, sql } from "drizzle-orm";
import { jobOrigin } from "@waitron/shared";
import { WorkforceBackend } from "@waitron/workforce";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { deleteCredential, loadKeyRing } from "@waitron/credentials";
import { invoiceDeliveries, taxpayer, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { startManagementSession } from "@waitron/identity";
import { emptyDrainResult } from "@waitron/fiscal";
import { remedyRequestBody } from "@waitron/fiscal-verifactu/test/remedy-request.js";
import { refusedWithCaseOpen } from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import {
  chainHeads,
  refuseSaleAsFutureDated,
} from "@waitron/fiscal-verifactu/test/drain-fixtures.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { StartedServer } from "./boot.js";
import type { BoxHostClient } from "./box-host-client.js";
import type { cardFollowUpJob } from "./card-follow-up.js";
import type { clockCorrection } from "./clock-correction.js";
import type { ClockWatch } from "./clock-watch.js";
import type { StartClockState } from "./start-clock-check.js";
import {
  copyMigrationsRoot,
  TRADING_BOOT_KEY_ENV,
  tradingBootEnv,
} from "./testing/boot-trading-fixture.js";
import {
  capturedPendingPayment,
  fiscalRecordCount,
  paymentRows,
  provisionBillVenue,
  statusOf,
  type BillVenue,
} from "./testing/bill-venue.js";
import { ephemeralServerFixture } from "./testing/ephemeral-server-fixture.js";
import {
  closeRequest,
  closeRevision,
  filedOf,
  sentCounterOrder,
  storeCash,
} from "./testing/exactly-paid-fixture.js";
import { freePorts } from "./testing/free-ports.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import { fullInvoice, markDelivered, setReceiptContact } from "./testing/full-invoice-give-back.js";
import { closeBillOnNextDay } from "./testing/later-sale-date-fixture.js";
import { saveSmtpForTest } from "./testing/saved-smtp.js";
import { listener } from "./testing/ephemeral-listener.js";
import { clockServiceAnswer, synchronisedBoxHost } from "./testing/synchronised-box-host.js";
import { offerProducts, type ZoneOffers } from "./testing/zone-offers.js";

vi.mock("@hono/node-server", async () => {
  const { ephemeralHttpMock } = await import("./testing/ephemeral-listener.js");
  return ephemeralHttpMock();
});

// The real drain would skip a sale on this venue's missing AEAT credentials.
vi.mock("@waitron/module", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@waitron/module")>();
  return {
    ...actual,
    fiscalSlot: (...args: Parameters<typeof actual.fiscalSlot>) => ({
      ...actual.fiscalSlot(...args),
      drain: async () => emptyDrainResult(),
    }),
  };
});

/** The start's clock state and the clock correction boot builds, so a case can confirm the start by
 * devices and make a set itself. */
const built = vi.hoisted(() => ({
  start: undefined as StartClockState | undefined,
  correction: undefined as ReturnType<typeof clockCorrection> | undefined,
  watch: undefined as ClockWatch | undefined,
  wallOffset: 0,
}));
vi.mock("./clock-watch.js", async (original) => {
  const actual = await original<typeof import("./clock-watch.js")>();
  return {
    ...actual,
    createClockWatch: (...args: Parameters<typeof actual.createClockWatch>) =>
      (built.watch = actual.createClockWatch({
        ...args[0],
        wall: () => (args[0].wall ?? Date.now)() + built.wallOffset,
      })),
  };
});
vi.mock("./start-clock-check.js", async (original) => {
  const actual = await original<typeof import("./start-clock-check.js")>();
  return {
    ...actual,
    startClockState: (...args: Parameters<typeof actual.startClockState>) =>
      (built.start = actual.startClockState(...args)),
  };
});
vi.mock("./clock-correction.js", async (original) => {
  const actual = await original<typeof import("./clock-correction.js")>();
  return {
    ...actual,
    clockCorrection: (...args: Parameters<typeof actual.clockCorrection>) =>
      (built.correction = actual.clockCorrection(...args)),
  };
});

/** The `clockUnconfirmed` boot last handed `mountTillApi` and `mountPaymentsApi`. */
const mounted = vi.hoisted(() => ({
  till: undefined as (() => boolean) | undefined,
  tillClock: undefined as unknown,
  /** Every set of deps boot handed `mountMenuApi`. */
  menu: [] as { clock: unknown; clockUnconfirmed: () => boolean }[],
  payments: undefined as (() => boolean) | undefined,
  /** The gate on the trading context boot handed `mountTillApi`, which opening a bill reads. */
  tillContext: undefined as (() => boolean) | undefined,
  /** The invoice email check boot handed each path that can close a reopened bill. */
  email: {} as { till?: unknown; payments?: unknown; cardPass?: unknown },
  closeOfDayEmail: undefined as unknown,
  cardFollowUp: undefined as Parameters<typeof cardFollowUpJob>[0] | undefined,
}));
vi.mock("./bill-payments-loop.js", async (original) => {
  const actual = await original<typeof import("./bill-payments-loop.js")>();
  return {
    ...actual,
    settlePendingBillPayments: (...args: Parameters<typeof actual.settlePendingBillPayments>) => {
      mounted.email.cardPass = args[0].invoiceEmailAvailable;
      return actual.settlePendingBillPayments(...args);
    },
  };
});
vi.mock("./card-follow-up.js", async (original) => {
  const actual = await original<typeof import("./card-follow-up.js")>();
  return {
    ...actual,
    cardFollowUpJob: (...args: Parameters<typeof actual.cardFollowUpJob>) => {
      mounted.cardFollowUp = args[0];
      return actual.cardFollowUpJob(...args);
    },
  };
});
vi.mock("./close-of-day.js", async (original) => {
  const actual = await original<typeof import("./close-of-day.js")>();
  return {
    ...actual,
    closeOfDayJob: (...args: Parameters<typeof actual.closeOfDayJob>) => {
      mounted.closeOfDayEmail = args[0].invoiceEmailAvailable;
      return actual.closeOfDayJob(...args);
    },
  };
});
vi.mock("./till-api.js", async (original) => {
  const actual = await original<typeof import("./till-api.js")>();
  return {
    ...actual,
    mountTillApi: (...args: Parameters<typeof actual.mountTillApi>) => {
      mounted.till = args[1].clockUnconfirmed;
      mounted.tillClock = args[1].clock;
      mounted.tillContext = args[1].cfg.clockUnconfirmed;
      mounted.email.till = args[1].invoiceEmailAvailable;
      actual.mountTillApi(...args);
    },
  };
});
vi.mock("./menu-api.js", async (original) => {
  const actual = await original<typeof import("./menu-api.js")>();
  return {
    ...actual,
    mountMenuApi: (...args: Parameters<typeof actual.mountMenuApi>) => {
      mounted.menu.push(args[1]);
      actual.mountMenuApi(...args);
    },
  };
});
vi.mock("./payments-api.js", async (original) => {
  const actual = await original<typeof import("./payments-api.js")>();
  return {
    ...actual,
    mountPaymentsApi: (...args: Parameters<typeof actual.mountPaymentsApi>) => {
      mounted.payments = args[1].clockUnconfirmed;
      mounted.email.payments = args[1].invoiceEmailAvailable;
      actual.mountPaymentsApi(...args);
    },
  };
});

/** The start check boot last handed `mountBoxHealthApi`. */
const boxHealth = vi.hoisted(() => ({ start: undefined as unknown }));
vi.mock("./box-health-api.js", async (original) => {
  const actual = await original<typeof import("./box-health-api.js")>();
  return {
    ...actual,
    mountBoxHealthApi: (...args: Parameters<typeof actual.mountBoxHealthApi>) => {
      boxHealth.start = args[1].clockSet.start?.state;
      actual.mountBoxHealthApi(...args);
    },
  };
});

const { startServer, httpPort } = ephemeralServerFixture();
const migrations = migrationOptionsFor(manifestSets(), null);
let venue: BillVenue;
let counter: ZoneOffers;
const suite = useVenueDb({
  resetPerTest: false,
  migrations,
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    counter = await offerProducts(db, { zone: "counter", orderStart: "counter" });
  },
});

const scratches: string[] = [];
afterEach(async () => {
  built.wallOffset = 0;
  await Promise.all(scratches.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

/** A host whose time service is not synchronised; it notes whether the listener was open at each
 * read, and every set it is asked for. */
function unsynchronisedHost() {
  const listeningAtRead: boolean[] = [];
  const sets: unknown[] = [];
  const host: BoxHostClient = {
    clockStatus: async () => {
      listeningAtRead.push(listener.current !== undefined);
      return clockServiceAnswer(false);
    },
    setClock: async (input) => {
      sets.push(input);
      return { available: false, reason: "missing" };
    },
  };
  return { host, listeningAtRead, sets };
}

async function tradingEnv(): Promise<Record<string, string>> {
  const scratch = await mkdtemp(join(tmpdir(), "waitron-boot-start-clock-gate-"));
  scratches.push(scratch);
  const migrationsRoot = join(scratch, "migrations");
  await copyMigrationsRoot(migrationsRoot);
  await seedModuleSettings(suite.db, { "fiscal-none": false });
  const trading = tradingBootEnv(suite.db, scratch, venue.cfg.nodeId, migrationsRoot);
  const [port] = await freePorts(1);
  return {
    ...trading,
    WAITRON_HTTP_PORT: String(port),
    WAITRON_FISCAL_TEST_SUBMISSIONS: "enabled",
  };
}

function productIdOf(name: string): string {
  return venue.db.all<{ id: string }>(sql`select id from products where name = ${name}`)[0]!.id;
}

function post(path: string, body: unknown) {
  return fetch(`http://127.0.0.1:${httpPort()}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: venue.cookie },
    body: JSON.stringify(body),
  });
}

async function sell() {
  const workingOrderId = randomUUID();
  const answer = await post(`/api/working-orders/${workingOrderId}/payments`, {
    submissionId: randomUUID(),
    kind: "share",
    shareOf: 1,
    method: "cash",
    tendered: "20.00",
    dining: "eat_in",
    basket: {
      zoneId: counter.zoneId,
      lines: [{ menuItemId: counter.offerFor(productIdOf(TORTE)), quantity: "1" }],
    },
  });
  return { status: answer.status, body: await answer.text(), workingOrderId };
}

/** Starts the server, runs `during`, and closes it. */
async function serving<T>(
  boxHost: BoxHostClient,
  during: (server: StartedServer) => Promise<T>,
): Promise<T> {
  const env = await tradingEnv();
  let server: StartedServer | undefined;
  try {
    // The tests' requests come from this machine, which the clock routes refuse as the box's own.
    server = await startServer(env, env, { boxHost, requestFromBox: () => false });
    return await during(server);
  } finally {
    if (server !== undefined) await server.close();
  }
}

/** Starts the server, sells once, and runs `after` before it closes. */
function sellOnce(boxHost: BoxHostClient, after?: () => Promise<void>) {
  return serving(boxHost, async () => {
    const sale = await sell();
    await after?.();
    return sale;
  });
}

vi.mock("./job-runner.js", async (original) => ({
  ...(await original<typeof import("./job-runner.js")>()),
  START_QUIET_MS: 0,
}));

describe("the start clock gate as boot wires it", () => {
  it("keeps a booking request waiting while the start cannot confirm its clock", async () => {
    const id = await seedBooking(suite.db, {
      ...(await bookingSlot(suite.db, "2026-01-02", "19:00", bookingRoom)),
      contactName: "Lee",
      partySize: 2,
      source: "online",
      status: "requested",
    });
    await serving(unsynchronisedHost().host, async (server) => {
      await vi.waitFor(
        () =>
          expect(server.health.readJobs?.()["booking.missed_requests"]?.lastOkAt).toEqual(
            expect.any(String),
          ),
        { timeout: 5000 },
      );
      expect(built.start!.unconfirmed()).toBe(true);
      expect(venue.db.all(sql`select status from bookings where id = ${id}`)).toEqual([
        { status: "requested" },
      ]);
    });
  });

  it("freezes due hours after the box confirms its clock and the watch checks a jump", async () => {
    const today = new Date();
    const month = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 2, 1))
      .toISOString()
      .slice(0, 10);
    const backend = new WorkforceBackend();
    const [person] = await seedPersons(suite.db, { displayName: "Monthly close worker" });
    await withTransaction(suite.db, async (tx) => {
      const event = {
        personId: person!.id,
        nodeId: venue.cfg.nodeId,
        offsetMinutes: 60,
        origin: jobOrigin("dashboard"),
      };
      await backend.clockIn(tx, { ...event, at: `${month}T09:00:00Z` });
      await backend.clockOut(tx, { ...event, at: `${month}T17:00:00Z` });
    });
    const closed = () =>
      venue.db.all(sql`select period_start from pay_period_closures where period_start = ${month}`);
    let synchronised = false;
    const { host } = unsynchronisedHost();
    host.clockStatus = async () => clockServiceAnswer(synchronised);
    await serving(host, async (server) => {
      const job = () => server.health.readJobs?.()["attendance.end_of_day"];
      await vi.waitFor(() => expect(job()?.lastOkAt).toEqual(expect.any(String)));
      const waitingAt = job()!.lastOkAt;
      expect(built.start!.unconfirmed()).toBe(true);
      expect(closed()).toEqual([]);

      built.wallOffset = 120_000;
      built.start!.confirm("by_devices", {});
      await vi.waitFor(() => expect(job()?.lastOkAt).not.toBe(waitingAt), { timeout: 5_000 });
      expect(closed()).toEqual([]);

      synchronised = true;
      await built.watch!.check();
      expect(built.start!.unconfirmed()).toBe(false);
      await vi.waitFor(() => expect(closed()).toEqual([{ period_start: month }]), {
        timeout: 5_000,
      });
    });
  });

  it("asks the time service before the listener opens and, not synchronised, sets nothing and refuses a sale with 409 clock.unconfirmed", async () => {
    const records = fiscalRecordCount(venue);
    const { host, listeningAtRead, sets } = unsynchronisedHost();

    const sale = await sellOnce(host, async () => {
      expect(sets).toEqual([]);
      // Control: a till's "This device" two days out reaches the same fake as a set.
      const asked = (await (await post("/api/box-clock/challenge", {})).json()) as {
        challengeId: string;
      };
      await post("/api/box-clock/confirm", {
        challengeId: asked.challengeId,
        deviceAt: Date.now() + 2 * 24 * 3_600_000,
      });
      expect(sets).toHaveLength(1);
    });

    expect(listeningAtRead[0]).toBe(false);
    expect(sale.status, sale.body).toBe(409);
    expect(JSON.parse(sale.body)).toEqual({
      error: { code: "clock.unconfirmed", params: {} },
    });
    expect(fiscalRecordCount(venue)).toBe(records);
  });

  it("hands the till and payments mounts a clockUnconfirmed that holds while the start waits and lets go once it is confirmed", async () => {
    mounted.till = mounted.payments = undefined;
    const seen = await serving(unsynchronisedHost().host, async () => {
      const waiting = [mounted.till?.(), mounted.payments?.()];
      built.start!.confirm("by_devices", {});
      return { waiting, confirmed: [mounted.till?.(), mounted.payments?.()] };
    });

    expect(seen).toEqual({ waiting: [true, true], confirmed: [false, false] });
  });

  it.each(["the button", "the day close"])(
    "leaves a sent Counter order with nothing to pay open through the start and the confirmed time, for %s to close, and fetches a late card answer",
    async (closer) => {
      const paid = await sentCounterOrder(venue, counter.zoneId, [TORTE]);
      await storeCash(venue, paid, "18.00");
      const late = await sentCounterOrder(venue, counter.zoneId, [TORTE]);
      await capturedPendingPayment(venue, late, 1800);
      const records = fiscalRecordCount(venue);
      const pressed = async () => {
        const answer = await post(
          `/api/working-orders/${paid}/payments`,
          closeRequest({ ...closeRevision(venue, paid), expectedEdit: null }),
        );
        expect(answer.status, await answer.text()).toBe(200);
      };

      await serving(unsynchronisedHost().host, async (server) => {
        const job = () => server.health.readJobs?.()["card.follow_up"];
        await vi.waitFor(() => expect(job()?.lastOkAt).toEqual(expect.any(String)));
        expect(await paymentRows(venue, late)).toMatchObject([{ state: "pending" }]);
        expect(fiscalRecordCount(venue)).toBe(records);

        built.start!.confirm("by_devices", {});
        await vi.waitFor(async () => expect(await statusOf(venue, late)).toBe("settled"), {
          timeout: 12_000,
        });
        expect(await paymentRows(venue, late)).toMatchObject([{ state: "received" }]);
        expect(fiscalRecordCount(venue, late)).toBe(1);

        const settledAt = job()!.lastOkAt;
        built.start!.backToWaiting("clock_jumped");
        built.start!.confirm("by_devices", {});
        await vi.waitFor(() => expect(job()!.lastOkAt).not.toBe(settledAt), { timeout: 12_000 });
        expect(await statusOf(venue, paid)).toBe("placed");
        expect(fiscalRecordCount(venue, paid)).toBe(0);
        if (closer === "the button") await pressed();
      });

      if (closer === "the day close")
        expect((await closeBillOnNextDay(venue, paid)).outcome).toMatchObject({ kind: "issued" });
      expect(await statusOf(venue, paid)).toBe("settled");
      expect(filedOf(venue, paid)).toMatchObject([{ total: 1800, tendered: 1800 }]);
      expect(fiscalRecordCount(venue)).toBe(records + 2);
    },
    40_000,
  );

  it("hands the card-payment pass and the dashboard's payments the till's invoice email check, so either emails a reopened bill's corrected receipt", async () => {
    mounted.email = {};
    await serving(unsynchronisedHost().host, () =>
      mounted.cardFollowUp!.settle(new AbortController().signal),
    );

    const { till } = mounted.email;
    expect(till).toBeTypeOf("function");
    expect(mounted.email).toEqual({ till, payments: till, cardPass: till });
  });

  it("hands the day close the till's invoice email check, so it can email a reopened bill's corrected receipt", async () => {
    mounted.email = {};
    mounted.closeOfDayEmail = undefined;
    await serving(unsynchronisedHost().host, () => Promise.resolve());

    expect(mounted.email.till).toBeTypeOf("function");
    expect(mounted.closeOfDayEmail).toBe(mounted.email.till);
  });

  it("hands the menu API the till's clock and the start's clock hold, which a takeaway-rate edit is dated and refused by", async () => {
    mounted.till = mounted.tillClock = undefined;
    mounted.menu = [];
    const seen = await serving(unsynchronisedHost().host, async () => {
      const menu = mounted.menu[0];
      const waiting = menu?.clockUnconfirmed();
      built.start!.confirm("by_devices", {});
      return {
        mounts: mounted.menu.length,
        sameClock: menu !== undefined && menu.clock === mounted.tillClock,
        sameGate: menu !== undefined && menu.clockUnconfirmed === mounted.till,
        waiting,
        confirmed: menu?.clockUnconfirmed(),
      };
    });

    expect(seen).toEqual({
      mounts: 1,
      sameClock: true,
      sameGate: true,
      waiting: true,
      confirmed: false,
    });
  });

  it("hands the till's trading context, which opening a bill reads, the same gate as the till", async () => {
    mounted.till = mounted.tillContext = undefined;
    const seen = await serving(unsynchronisedHost().host, async () => {
      const waiting = mounted.tillContext?.();
      built.start!.confirm("by_devices", {});
      return {
        same: mounted.tillContext === mounted.till,
        waiting,
        confirmed: mounted.tillContext?.(),
      };
    });

    expect(seen).toEqual({ same: true, waiting: true, confirmed: false });
  });

  it("gives a bill opened while the start waited its trusted opening time as soon as the time is confirmed", async () => {
    const billId = randomUUID();
    venue.db.run(sql`
      insert into working_orders (id, source, node_id, order_number, status, opened_at, dining)
      values (${billId}, 'dashboard', ${venue.cfg.nodeId},
        (select coalesce(max(order_number), 0) + 1 from working_orders), 'open',
        ${new Date().toISOString()}, 'eat_in')
    `);
    const trusted = () =>
      venue.db.all<{ at: string | null }>(
        sql`select trusted_opened_at as at from working_orders where id = ${billId}`,
      )[0]!.at;

    const seen = await serving(unsynchronisedHost().host, async () => {
      const waiting = trusted();
      built.start!.confirm("by_devices", {});
      // The job's own next look is a minute away.
      await vi.waitFor(() => expect(trusted()).not.toBeNull(), { timeout: 10_000 });
      return { waiting, confirmed: trusted() };
    });

    expect(seen).toEqual({ waiting: null, confirmed: expect.any(String) });
  });

  it("gives a bill opened while a clock set was with the host its trusted opening time as soon as the set ends, and never an earlier hold's end", async () => {
    let reached!: () => void;
    const asked = new Promise<void>((resolve) => (reached = resolve));
    let release!: () => void;
    const answered = new Promise<void>((resolve) => (release = resolve));
    const host: BoxHostClient = {
      clockStatus: async () => clockServiceAnswer(false),
      setClock: async () => {
        reached();
        await answered;
        return { available: false, reason: "refused", refusal: "set_failed" };
      },
    };
    const openBill = () => {
      const id = randomUUID();
      venue.db.run(sql`
        insert into working_orders (id, source, node_id, order_number, status, opened_at, dining)
        values (${id}, 'dashboard', ${venue.cfg.nodeId},
          (select coalesce(max(order_number), 0) + 1 from working_orders), 'open',
          ${new Date().toISOString()}, 'eat_in')
      `);
      return id;
    };
    const trusted = (id: string) =>
      venue.db.all<{ at: string | null }>(
        sql`select trusted_opened_at as at from working_orders where id = ${id}`,
      )[0]!.at;
    const openedAt = (id: string) =>
      venue.db.all<{ at: string }>(
        sql`select opened_at as at from working_orders where id = ${id}`,
      )[0]!.at;

    const seen = await serving(host, async () => {
      const correction = built.correction!;
      // Once this bill is stamped, the pass the confirmation woke has run.
      const waited = openBill();
      const confirming = new Date().toISOString();
      built.start!.confirm("by_devices", {});
      const confirmed = new Date().toISOString();
      // The woken pass cannot run until this turn ends, so it reads the clock at least 20 ms on.
      const until = Date.now() + 20;
      while (Date.now() < until);
      await vi.waitFor(() => expect(trusted(waited)).not.toBeNull(), { timeout: 10_000 });
      const atConfirmation = trusted(waited)!;
      const set = correction.set({
        reason: "start",
        source: "staff",
        offsetMs: 2 * 24 * 3_600_000,
        measuredAt: { wallMs: Date.now(), monoMs: performance.now() },
        stepsSeen: correction.steps(),
        witnesses: [],
        requester: { source: "staff", person: null, device: null },
      });
      await asked;
      const billId = openBill();
      release();
      expect(await set).toEqual({ set: false, reason: "refused" });
      const held = trusted(billId);
      // The job's own next look is a minute away.
      await vi.waitFor(() => expect(trusted(billId)).not.toBeNull(), { timeout: 10_000 });
      return {
        status: built.start!.status,
        held,
        confirmationStamp: atConfirmation >= confirming && atConfirmation <= confirmed,
        setStampNotBeforeOpening: trusted(billId)! >= openedAt(billId),
      };
    });

    expect(seen).toEqual({
      status: "by_devices",
      held: null,
      confirmationStamp: true,
      setStampNotBeforeOpening: true,
    });
  });

  it("hands the box-health routes the start check it builds", async () => {
    boxHealth.start = undefined;
    await serving(unsynchronisedHost().host, async () => {});

    expect(boxHealth.start).toBeDefined();
    expect(boxHealth.start).toBe(built.start);
  });

  it("hands the clock watch this box's chain: a future-date refusal of a sale recorded since a person confirmed the time sends the box back to waiting, and one recorded before does not", async () => {
    const seen = await serving(unsynchronisedHost().host, async () => {
      const start = built.start!;
      start.confirm("by_person", await chainHeads(venue.db));
      const earlier = await sell();
      start.confirm("by_person", await chainHeads(venue.db));
      const later = await sell();
      await refuseSaleAsFutureDated(venue.db, earlier.workingOrderId);
      await built.watch!.check();
      const afterEarlier = start.status;
      await refuseSaleAsFutureDated(venue.db, later.workingOrderId);
      await built.watch!.check();
      return {
        sold: [earlier.status, later.status],
        afterEarlier,
        start,
        held: mounted.payments?.(),
      };
    });

    expect(seen.sold).toEqual([200, 200]);
    expect(seen.afterEarlier).toBe("by_person");
    expect(seen.start.status).toBe("waiting");
    expect(seen.start.cause).toBe("future_date_refused");
    expect(seen.held).toBe(true);
  });

  it("sells and writes one record when the host's time service is synchronised", async () => {
    const sale = await sellOnce(synchronisedBoxHost());

    expect(sale.status, sale.body).toBe(200);
    expect(fiscalRecordCount(venue, sale.workingOrderId)).toBe(1);
  });

  it("refuses a sale with 409 clock.unconfirmed while a clock set is with the host on a start confirmed by devices, and sells once the host has answered", async () => {
    const records = fiscalRecordCount(venue);
    let reached!: () => void;
    const asked = new Promise<void>((resolve) => (reached = resolve));
    let release!: () => void;
    const answered = new Promise<void>((resolve) => (release = resolve));
    const host: BoxHostClient = {
      clockStatus: async () => clockServiceAnswer(false),
      setClock: async () => {
        reached();
        await answered;
        return { available: false, reason: "refused", refusal: "set_failed" };
      },
    };

    const { during, after } = await serving(host, async () => {
      const start = built.start!;
      const correction = built.correction!;
      start.confirm("by_devices", {});
      const set = correction.set({
        reason: "start",
        source: "staff",
        offsetMs: 2 * 24 * 3_600_000,
        measuredAt: { wallMs: Date.now(), monoMs: performance.now() },
        stepsSeen: correction.steps(),
        witnesses: [],
        requester: { source: "staff", person: null, device: null },
      });
      await asked;
      const during = await sell();
      release();
      expect(await set).toEqual({ set: false, reason: "refused" });
      expect(start.status).toBe("by_devices");
      return { during, after: await sell() };
    });

    expect(during.status, during.body).toBe(409);
    expect(JSON.parse(during.body)).toEqual({
      error: { code: "clock.unconfirmed", params: {} },
    });
    expect(fiscalRecordCount(venue, during.workingOrderId)).toBe(0);
    expect(after.status, after.body).toBe(200);
    expect(fiscalRecordCount(venue, after.workingOrderId)).toBe(1);
    expect(fiscalRecordCount(venue)).toBe(records + 1);
  });

  it("refuses a record correction with 409 clock.unconfirmed while the start waits, and writes no record", async () => {
    const records = fiscalRecordCount(venue);
    const [admin] = await seedPersons(suite.db, {
      displayName: "Remedy administrator",
      role: "admin",
      status: "active",
    });
    const session = await withTransaction(suite.db, (tx) =>
      startManagementSession(tx, { method: "password", personId: admin!.id }),
    );
    await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, session.token));
    const correct = async () => {
      const origin = `http://127.0.0.1:${httpPort()}`;
      const answer = await fetch(`${origin}/management-api/fiscal-records/remedy`, {
        method: "POST",
        headers: {
          origin,
          "content-type": "application/json",
          cookie: `waitron_management_session=${session.token}`,
        },
        body: JSON.stringify(
          remedyRequestBody({
            kind: "record-correction",
            caseRecordId: randomUUID(),
            recordId: randomUUID(),
            actionKey: "correct-facts",
            reason: "Correct the stored record facts",
            facts: { description: "Corrected restaurant service" },
          }),
        ),
      });
      return { status: answer.status, body: await answer.text() };
    };

    const { waiting, confirmed } = await serving(unsynchronisedHost().host, async () => {
      const waiting = await correct();
      built.start!.confirm("by_devices", {});
      return { waiting, confirmed: await correct() };
    });

    expect(waiting.status, waiting.body).toBe(409);
    expect(JSON.parse(waiting.body)).toEqual({ error: { code: "clock.unconfirmed", params: {} } });
    // Control: once confirmed, the same request reaches the remedy, which finds no such case.
    expect(confirmed.status, confirmed.body).toBe(400);
    expect(JSON.parse(confirmed.body)).toMatchObject({ error: { code: "fiscal.remedy_invalid" } });
    expect(fiscalRecordCount(venue)).toBe(records);
  });
});

// Here, not in boot.invoice-delivery.test.ts, whose box files no Spanish records: Fix needs one.
describe("Fix's Send the replacement as boot wires it", () => {
  it("emails a full invoice's replacement the way the invoice went, on a box that can send invoice email", async () => {
    await withTransaction(suite.db, async (tx) => {
      await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
      await setReceiptContact(tx, "dining@example.test");
      await saveSmtpForTest(tx, loadKeyRing(TRADING_BOOT_KEY_ENV), {
        url: "smtp://127.0.0.1:1",
        from: "dining@example.test",
      });
    });
    onTestFinished(async () => {
      await withTransaction(suite.db, (tx) =>
        deleteCredential(tx, { personId: null, purpose: "email.smtp" }),
      );
    });
    const { saleId } = await fullInvoice(venue, { cash: "37.00" });
    await markDelivered(venue, saleId, { medium: "email", recipient: "accounts@harbour.example" });
    const { record, cookie } = await withTransaction(suite.db, async (tx) => {
      const { token } = await startManagementSession(tx, {
        method: "password",
        personId: venue.adminId,
      });
      await setFreshManagementSignIn(tx, token);
      return {
        record: await refusedWithCaseOpen(tx, saleId, new Date()),
        cookie: `waitron_management_session=${token}`,
      };
    });

    const answer = await serving(synchronisedBoxHost(), async () => {
      const origin = `http://127.0.0.1:${httpPort()}`;
      const response = await fetch(`${origin}/management-api/fiscal-records/remedy`, {
        method: "POST",
        headers: { origin, "content-type": "application/json", cookie },
        body: JSON.stringify({
          ...remedyRequestBody({
            kind: "replacement-invoice",
            caseRecordId: record.recordId,
            recordId: record.recordId,
            actionKey: randomUUID(),
            reason: "AEAT refused the invoice for a future date",
          }),
          operationDate: record.issuedOn,
        }),
      });
      return { status: response.status, body: await response.text() };
    });

    expect(answer.status, answer.body).toBe(200);
    const { saleId: replacementId, sent } = JSON.parse(answer.body) as {
      saleId: string;
      sent: unknown;
    };
    expect(sent).toBe("email");
    expect(
      await suite.db
        .select({
          requestKey: invoiceDeliveries.requestKey,
          medium: invoiceDeliveries.medium,
          recipient: invoiceDeliveries.recipient,
        })
        .from(invoiceDeliveries)
        .where(eq(invoiceDeliveries.saleId, replacementId)),
    ).toEqual([
      {
        requestKey: `replacement:${replacementId}`,
        medium: "email",
        recipient: "accounts@harbour.example",
      },
    ]);
  });
});
