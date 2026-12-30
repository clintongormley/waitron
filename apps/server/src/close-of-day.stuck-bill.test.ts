// Must load first: otherwise some of the modules this file replaces with vi.mock are not replaced.
import "./bill-balance.js";
import { answerNotPaid } from "./testing/taken-over-box.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { outgoingMail, readVenueClock, saveSettings, settings, taxpayer } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { captureAttempting, failAttempting, insertAttempting } from "@waitron/payments";
import {
  AppError,
  centsToDecimal,
  workingOrderId,
  businessDayAt,
  businessDayBounds,
  type BusinessDayClock,
} from "@waitron/shared";
import { dailyReportMail } from "./daily-report-mail.js";
import { regionalWarnings } from "./testing/i18n/report-mail-expected-words.js";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { closeOfDayJob } from "./close-of-day.js";
import { DAILY_REPORT_MAIL_SETTINGS } from "./daily-report-mail-settings.js";
import { overpaidBillAlertSource } from "./overpaid-bill-alert.js";
import { lineIdOf } from "./testing/adjustment-venue.js";
import { observedBillActionBody } from "./testing/bill-action-fixture.js";
import { seedCashWithTip } from "./testing/bill-payment-fixture.js";
import {
  inTx,
  partyRevisionOf,
  provisionBillVenue,
  seatedWith,
  send,
  strandedPending,
  type BillVenue,
} from "./testing/bill-venue.js";
import { printOrderForTest } from "./testing/issue-order.js";
import {
  closeReopening,
  payInCash,
  reopenInPlace,
  serve,
} from "./testing/split-after-print-fixture.js";
import { takeOver } from "./testing/taken-over.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { serveSent } from "./testing/serve-line.js";
import "./errors.js";

const refused = vi.hoisted(() => new Map<string, Error>());
vi.mock("./till-sale.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("./till-sale.js")>();
  return {
    ...original,
    refuseBillPaymentInFlight: (...args: Parameters<typeof original.refuseBillPaymentInFlight>) => {
      const refusal = refused.get(args[1]);
      return refusal ? Promise.reject(refusal) : original.refuseBillPaymentInFlight(...args);
    },
  };
});

vi.mock("./day-close-reopened.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("./day-close-reopened.js")>();
  return {
    ...original,
    readyForDayClose: (...args: Parameters<typeof original.readyForDayClose>) => {
      const refusal = refused.get(args[2]);
      return refusal ? Promise.reject(refusal) : original.readyForDayClose(...args);
    },
  };
});

let venue: BillVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    await db.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
  },
});

beforeEach(async () => {
  clock = await inTx(venue, readVenueClock);
  noon = Date.parse(`${businessDayAt(clock, new Date())}T12:00:00Z`);
  const { id } = venue.db.get<{ id: string }>(
    sql`select id from persons where email = 'owner@example.test'`,
  )!;
  const doc = { enabled: true, recipientIds: [id] };
  await inTx(venue, (tx) =>
    saveSettings(tx, DAILY_REPORT_MAIL_SETTINGS, { doc, expectedRevision: 0, personId: null }),
  );
});

afterEach(async () => {
  refused.clear();
  await venue.db.delete(settings).where(eq(settings.module, DAILY_REPORT_MAIL_SETTINGS.module));
  await venue.db.delete(outgoingMail).where(eq(outgoingMail.kind, "daily_report"));
  await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
});

let clock: BusinessDayClock;
let noon: number;
/** The name of the business day `n` after today's, and a moment counted from its start. */
const name = (n: number) => new Date(noon + n * 86_400_000).toISOString().slice(0, 10);
const minutesInto = (n: number, minutes: number) =>
  new Date(Date.parse(businessDayBounds(clock, name(n)).startAt) + minutes * 60_000);

/** A box that has not looked before, with the alerts naming a bill it could not close. */
function startedBox() {
  const stuckBills = { current: [] };
  let instant = new Date();
  const job = closeOfDayJob({
    admission: testTradingAdmission(),
    db: venue.db,
    backend: venue.backend,
    clock: { ...venue.clock, now: () => ({ ...venue.clock.now(), instant }) },
    cfg: venue.cfg,
    log: () => {},
    selling: { mode: () => "primary", role: () => "primary", fenced: () => false },
    clockUnconfirmed: () => false,
    clockHoldsBegun: () => 0,
    clockReleasedAt: () => null,
    stuckBills,
  });
  const alerts = async (at: Date) =>
    (await inTx(venue, (tx) => overpaidBillAlertSource(stuckBills).read({ tx, now: at }))).filter(
      ({ code }) => code === "bill.day_close_stuck",
    );
  /** One pass at `at`; the failure it ends with, or null. */
  const look = async (at: Date) => {
    instant = at;
    serveSent(venue);
    const pass = job.pass({ now: at, signal: new AbortController().signal });
    return await pass.then(
      () => null,
      (error: unknown) => error,
    );
  };
  return {
    look,
    alerts,
    named: async (at: Date) => {
      expect(await look(at)).toBeNull();
      return (await alerts(at)).map(({ params }) => params.orderId);
    },
  };
}

const reportRows = () =>
  venue.db
    .select()
    .from(outgoingMail)
    .where(eq(outgoingMail.kind, "daily_report"))
    .orderBy(outgoingMail.seq);
const reportedDays = async () => (await reportRows()).map(({ params }) => params.businessDay);

const billOf = (billId: string) =>
  venue.db.get<{ status: string; sales: number }>(sql`select status,
    (select count(*) from sales where working_order_id = working_orders.id) as sales
    from working_orders where id = ${billId}`)!;

const alertOf = (orderId: string, since: Date) => ({
  key: `bill.day_close_stuck:${orderId}`,
  code: "bill.day_close_stuck",
  params: venue.db.get<{ orderId: string; orderNumber: number }>(
    sql`select id as orderId, order_number as orderNumber from working_orders where id = ${orderId}`,
  ),
  severity: "error",
  since: since.toISOString(),
  screen: "orders",
});

const endMoney = (billId: string) => {
  venue.db.run(sql`update bill_payments set state = 'failed', failed_at = created_at
    where working_order_id = ${billId} and state = 'pending'`);
  venue.db.run(sql`update refunds set state = 'failed', failed_at = created_at
    where bill_payment_id in (select id from bill_payments where working_order_id = ${billId})`);
};

/** A refund waiting on the bill's one cash payment. */
const pendingRefund = (billId: string) =>
  venue.db.run(sql`insert into refunds (id, submission_id, bill_payment_id, node_id, fingerprint,
      applied_amount, reason, authorized_by, requested_by, source, method, state, created_at)
    select ${randomUUID()}, ${randomUUID()}, id, ${venue.cfg.nodeId}, 'stranded',
      100, 'error', requested_by, requested_by, source, method, 'pending', created_at
    from bill_payments where working_order_id = ${billId}`);

const approver = () => ({ personId: venue.adminId, pin: "1234" });

/** A table's bill, its receipt issued, then reopened. */
async function reopenedBill(...names: string[]): Promise<string> {
  const party = await seatedWith(venue, ...names);
  expect((await serve(venue, party, party.tabId)).status).toBe(200);
  const till = { ...venue, admission: testTradingAdmission() };
  await printOrderForTest(till, venue.cfg, party.tabId, venue.operatorId);
  expect((await reopenInPlace(venue, party.tabId, { approver: approver() })).status).toBe(200);
  return party.tabId;
}

/** Fails the first `times` reads whose SQL holds `part`: by default, the money moving on a bill. */
function unreadMovingMoney(times: number, part = "from refunds where state = 'pending'") {
  const failure = new Error("moving money unread");
  const all = venue.db.all.bind(venue.db);
  let reads = 0;
  const spy = vi.spyOn(venue.db, "all").mockImplementation(((query: Parameters<typeof all>[0]) => {
    const { queryChunks = [] } = query as unknown as { queryChunks?: unknown[] };
    const text = queryChunks
      .map((chunk) => (chunk as { value?: unknown } | null)?.value)
      .map((value) => (Array.isArray(value) ? value.join("") : ""))
      .join("");
    if (text.includes(part) && ++reads <= times) throw failure;
    return all(query);
  }) as typeof venue.db.all);
  return { failure, reads: () => reads, spy };
}

describe("a bill the day close cannot close", () => {
  it("names the stuck order in both email formats only while it is still open", async () => {
    const { tabId } = await seatedWith(venue, "Octopus");
    await strandedPending(venue, tabId, 3000);
    const at = minutesInto(1, 60);
    const box = startedBox();
    expect(await box.look(minutesInto(1, 1))).toBeNull();
    expect(await box.look(at)).toBeNull();
    const [report] = await reportRows();
    const owner = dailyReportMail({
      venueLanguage: "en",
      nodeId: venue.cfg.nodeId,
      managementOrigin: "https://box.test",
    });
    type Overrides = Partial<Parameters<typeof owner.compose>[0]>;
    const compose = async (row = report!, overrides: Overrides = {}) => {
      const claim = await owner.claim(venue.db, row, at);
      if (!claim || !("prepared" in claim)) throw new Error("Report not claimed");
      return owner.compose({ ...claim.prepared, ...overrides }, row);
    };
    const { orderNumber } = venue.db.get<{ orderNumber: number }>(
      sql`select order_number as orderNumber from working_orders where id = ${tabId}`,
    )!;
    const warning = `The box could not close order ${orderNumber} at the end of the day.`;
    const before = await compose();
    expect(before.staffNotice).toHaveProperty("facts.stuckOrders", {
      numbers: [orderNumber],
      more: 0,
    });
    for (const [stuckOrders, list] of [
      [[44, 42, 43], "42, 43 and 44"],
      [[45, 44, 43, 42], "42, 43, 44 and 45"],
      [[46, 45, 44, 43, 42], "42, 43, 44, 45 and 1 more"],
      [[48, 47, 46, 45, 44, 43, 42], "42, 43, 44, 45 and 3 more"],
    ] as [number[], string][]) {
      const email = await compose(report!, { stuckOrders });
      expect(email.staffNotice).toHaveProperty("facts.stuckOrders", {
        numbers: stuckOrders.length === 3 ? [42, 43, 44] : [42, 43, 44, 45],
        more: Math.max(0, stuckOrders.length - 4),
      });
      expect(email.text).toContain(`could not close orders ${list} at`);
      expect(email.html).toContain("These totals may leave out some or all of them.");
    }
    expect(before.text).toContain(warning);
    expect(before.html).toContain(warning);
    expect(before.text).toContain("These totals may leave out some or all of it.");
    for (const [localLanguage, words] of regionalWarnings) {
      expect((await compose(report!, { localLanguage })).text).toContain(words);
      expect((await compose(report!, { localLanguage, stuckOrders: [1, 2] })).text).toContain(
        words,
      );
    }
    const next = minutesInto(2, 60);
    expect(await box.look(next)).toBeNull();
    expect(await box.alerts(next)).toEqual([alertOf(tabId, minutesInto(1, 0))]);
    const second = await compose((await reportRows())[1]!);
    expect(second.staffNotice).not.toHaveProperty("facts.stuckOrders");
    expect(second.text).not.toContain("totals may leave out");
    expect(second.html).not.toContain(warning);
    endMoney(tabId);
    expect(await box.look(minutesInto(2, 61))).toBeNull();
    const after = await compose();
    expect(after.staffNotice).not.toHaveProperty("facts.stuckOrders");
    expect(after.text).not.toContain(warning);
    expect(after.html).not.toContain(warning);
  });

  it("holds each day's report an hour, is named until it closes, and changes no report sent", async () => {
    const { tabId: billId } = await seatedWith(venue, "Octopus");
    await strandedPending(venue, billId, 1000);
    const alert = alertOf(billId, minutesInto(1, 0));
    const box = startedBox();

    for (const minutes of [1, 59, 60, 61]) {
      const at = minutesInto(1, minutes);
      expect(await box.look(at)).toBeNull();
      expect(await reportedDays()).toEqual(minutes < 60 ? [] : [name(0)]);
      expect(await box.alerts(at)).toEqual(minutes < 61 ? [] : [alert]);
    }
    expect(await box.look(minutesInto(2, 1))).toBeNull();
    expect(await reportedDays()).toEqual([name(0)]);
    expect(await box.alerts(minutesInto(2, 1))).toEqual([alert]);
    expect(await box.look(minutesInto(2, 60))).toBeNull();
    expect(await reportedDays()).toEqual([name(0), name(1)]);

    venue.db.run(sql`update outgoing_mail set status = 'sent', attempts = 1,
      finished_at = queued_at where kind = 'daily_report'`);
    const sent = await reportRows();
    endMoney(billId);
    for (const next of [box, startedBox()]) {
      expect(await next.look(minutesInto(2, 61))).toBeNull();
      expect(await next.alerts(minutesInto(2, 61))).toEqual([]);
    }
    expect(await reportRows()).toEqual(sent);
    expect(billOf(billId)).toEqual({ status: "placed", sales: 1 });
  });

  it("is named again an hour after the box restarts, while its card stays silent or its charge is in no sale", async () => {
    const { tabId: billId } = await seatedWith(venue, "Octopus");
    const { tabId: charged } = await seatedWith(venue, "Octopus");
    await strandedPending(venue, billId, 1000);
    refused.set(charged, new AppError("order.payment_in_flight", { workingOrderId: charged }));
    const restarted = startedBox();
    expect(await restarted.named(minutesInto(1, 480))).toEqual([]);
    expect(await restarted.named(minutesInto(1, 539))).toEqual([]);
    expect(await restarted.named(minutesInto(1, 540))).toEqual([billId, charged]);
  });

  it.each([
    ["a refusal", new AppError("fiscal.taxpayer_domicile_missing", {})],
    ["an error", new TypeError("boom")],
  ])(
    "for %s holds back neither the other bills nor the report, and is named at once by a restarted box",
    async (_, failure) => {
      const bills: string[] = [];
      for (let i = 0; i < 3; i++) bills.push((await seatedWith(venue, "Octopus")).tabId);
      const stuck = bills[1]!;
      refused.set(stuck, failure);
      const box = startedBox();

      expect(await box.look(minutesInto(1, 1))).toBe(failure);
      expect(bills.map((id) => billOf(id).status)).toEqual(["placed", "open", "placed"]);
      expect(await reportedDays()).toEqual([]);
      expect(await box.alerts(minutesInto(1, 1))).toEqual([]);

      const alert = alertOf(stuck, minutesInto(1, 0));
      for (const next of [box, startedBox()]) {
        expect(await next.look(minutesInto(1, 60))).toBe(failure);
        expect(await next.alerts(minutesInto(1, 60))).toEqual([alert]);
      }
      expect(await reportedDays()).toEqual([name(0)]);
    },
  );

  it("is named no more once staff close it", async () => {
    const { tabId: billId } = await seatedWith(venue, "Octopus");
    refused.set(billId, new TypeError("boom"));
    const box = startedBox();
    const at = minutesInto(1, 60);
    await box.look(at);
    expect(await box.alerts(at)).toEqual([alertOf(billId, minutesInto(1, 0))]);

    await payInCash(venue, billId, "20.00");
    expect(billOf(billId).status).toBe("settled");
    expect(await box.alerts(at)).toEqual([]);
  });

  it("is named an hour after the day it was last reopened in, not at once for being opened long before", async () => {
    const billId = await reopenedBill("Octopus");
    closeReopening(venue, billId);
    expect((await reopenInPlace(venue, billId, { approver: approver() })).status).toBe(200);
    venue.db.run(sql`update working_orders
      set trusted_opened_at = ${minutesInto(-3, 600).toISOString()} where id = ${billId}`);
    refused.set(billId, new TypeError("boom"));
    const box = startedBox();

    for (const minutes of [1, 59, 60]) {
      const at = minutesInto(1, minutes);
      expect(await box.look(at)).toBeInstanceOf(TypeError);
      expect(await box.alerts(at)).toEqual(
        minutes < 60 ? [] : [alertOf(billId, minutesInto(1, 0))],
      );
    }
  });

  it("closes the bills after one whose moving money it fails to read, and reads that again the next minute", async () => {
    const billId = await reopenedBill("Octopus");
    const { tabId: later } = await seatedWith(venue, "Octopus");
    await seedCashWithTip(venue.db, billId, venue.operatorId);
    await strandedPending(venue, billId, 1000);
    const box = startedBox();
    const { failure, reads, spy } = unreadMovingMoney(1);
    try {
      expect(await box.look(minutesInto(1, 1))).toBe(failure);
      expect(billOf(later).sales).toBe(1);
      expect(await box.look(minutesInto(1, 2))).toBeNull();
      expect(reads()).toBe(2);
    } finally {
      spy.mockRestore();
    }
  });

  it("is named after the hour, and holds the report no longer, while its moving money still cannot be read", async () => {
    const billId = await reopenedBill("Octopus");
    await seedCashWithTip(venue.db, billId, venue.operatorId);
    await strandedPending(venue, billId, 1000);
    const box = startedBox();
    const { failure, spy } = unreadMovingMoney(Infinity);
    try {
      for (const minutes of [1, 59, 60]) {
        const at = minutesInto(1, minutes);
        expect(await box.look(at)).toBe(failure);
        expect(await reportedDays()).toEqual(minutes < 60 ? [] : [name(0)]);
        expect(await box.alerts(at)).toEqual(
          minutes < 60 ? [] : [alertOf(billId, minutesInto(1, 0))],
        );
      }
    } finally {
      spy.mockRestore();
    }
  });

  it("is left out of the report's email when it is a reopened one, whose receipt the totals count", async () => {
    const reopened = await reopenedBill("Octopus");
    const { tabId: unissued } = await seatedWith(venue, "Octopus");
    for (const id of [reopened, unissued]) refused.set(id, new TypeError("boom"));
    const at = minutesInto(1, 60);
    const box = startedBox();
    await box.look(at);
    expect((await box.alerts(at)).map(({ params }) => params.orderId)).toEqual([
      reopened,
      unissued,
    ]);

    const [report] = await reportRows();
    const claim = await dailyReportMail({
      venueLanguage: "en",
      nodeId: venue.cfg.nodeId,
      managementOrigin: "https://box.test",
    }).claim(venue.db, report!, at);

    expect(report!.params.stuckBills).toBe(`${reopened},${unissued}`);
    expect(claim).toMatchObject({
      prepared: { stuckOrders: [alertOf(unissued, at).params!.orderNumber] },
    });
  });

  it("stays named, and sends no report, at a look the box's unconfirmed time cuts short", async () => {
    const { tabId } = await seatedWith(venue, "Octopus");
    refused.set(tabId, new TypeError("boom"));
    const box = startedBox();
    await box.look(minutesInto(1, 60));
    const reports = await reportRows();
    expect(reports).toHaveLength(1);

    refused.set(tabId, new AppError("clock.unconfirmed", {} as never));
    expect(await box.look(minutesInto(2, 60))).toBeNull();
    expect(await box.alerts(minutesInto(2, 60))).toEqual([alertOf(tabId, minutesInto(1, 0))]);
    expect(await reportRows()).toEqual(reports);
  });
});

describe("a bill waiting for staff to say whether it was paid on the old box", () => {
  it("is not named, and holds back no report", async () => {
    const { tabId: billId } = await seatedWith(venue, "Octopus");
    await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
    const box = startedBox();

    expect(await box.named(minutesInto(1, 1))).toEqual([]);
    expect(await reportedDays()).toEqual([name(0)]);
    expect(await box.named(minutesInto(1, 61))).toEqual([]);
    expect(await startedBox().named(minutesInto(2, 90))).toEqual([]);
    expect(billOf(billId)).toEqual({ status: "open", sales: 0 });
  });
});

describe("a bill with money under way", () => {
  it("is not named while its guest pays by card the next day as the box starts", async () => {
    const { tabId: billId } = await seatedWith(venue, "Octopus");
    await strandedPending(venue, billId, 1000);
    const started = startedBox();

    expect(await started.named(minutesInto(1, 480))).toEqual([]);
    expect(billOf(billId)).toEqual({ status: "open", sales: 0 });
    endMoney(billId);
    expect(await started.named(minutesInto(1, 481))).toEqual([]);
    expect(billOf(billId)).toEqual({ status: "placed", sales: 1 });
  });

  it("counts its own hour for each payment, though another bill is stuck since the day before", async () => {
    const { tabId: stuck } = await seatedWith(venue, "Octopus");
    await strandedPending(venue, stuck, 100);
    const box = startedBox();
    expect(await box.named(minutesInto(1, 1))).toEqual([]);
    expect(await box.named(minutesInto(1, 61))).toEqual([stuck]);

    const { tabId: billId } = await seatedWith(venue, "Octopus");
    venue.db.run(sql`update working_orders
      set trusted_opened_at = ${minutesInto(1, 600).toISOString()} where id = ${billId}`);
    await strandedPending(venue, billId, 1000);
    expect(await box.named(minutesInto(2, 1))).toEqual([stuck]);
    endMoney(billId);
    await strandedPending(venue, billId, 1000);
    expect(await box.named(minutesInto(2, 61))).toEqual([stuck]);
    expect(await box.named(minutesInto(2, 120))).toEqual([stuck]);
    expect(await box.named(minutesInto(2, 121))).toEqual([stuck, billId]);
  });

  it.each([
    ["card", (billId: string) => strandedPending(venue, billId, 100)],
    ["refund", pendingRefund],
  ])("gives a %s started just after another its own hour", async (_, start) => {
    const { tabId: billId } = await seatedWith(venue, "Octopus");
    const { tabId: control } = await seatedWith(venue, "Octopus");
    for (const id of [billId, control]) {
      await seedCashWithTip(venue.db, id, venue.operatorId);
      await start(id);
    }
    const box = startedBox();
    for (let minute = 1; minute <= 60; minute++)
      expect(await box.named(minutesInto(1, minute))).toEqual([]);
    endMoney(billId);
    await start(billId);
    expect(await box.named(minutesInto(1, 61))).toEqual([control]);
    expect(await box.named(minutesInto(1, 120))).toEqual([control]);
    expect(await box.named(minutesInto(1, 121))).toEqual([billId, control]);
  });
});

describe("a new bill that waits for money moving on the reopened bill its dish came from", () => {
  /** Moves the bill's second dish to a new bill of its table; the new bill's id. */
  async function moveToNewBill(billId: string): Promise<string> {
    const path = `/api/bills/${billId}/move-dishes`;
    const body = await observedBillActionBody(venue.db, path, {
      lineIds: [await lineIdOf(venue, billId, 2)],
      toBillId: null,
      expectedPartyRevision: await partyRevisionOf(venue, billId),
    });
    const moved = await send(venue.app, venue.cookie, "POST", path, body);
    expect(moved.status).toBe(200);
    return moved.json.billId as string;
  }

  it.each([
    ["card", (billId: string) => strandedPending(venue, billId, 100)],
    ["refund", pendingRefund],
  ])("gives a %s started there just after another its own hour", async (_, start) => {
    const source = await reopenedBill("Octopus", "Croquettes");
    const waiting = await moveToNewBill(source);
    const { tabId: control } = await seatedWith(venue, "Octopus");
    for (const id of [source, control]) {
      await seedCashWithTip(venue.db, id, venue.operatorId);
      await start(id);
    }
    const box = startedBox();
    for (const minute of [1, 60]) expect(await box.named(minutesInto(1, minute))).toEqual([]);
    endMoney(source);
    await start(source);
    expect(await box.named(minutesInto(1, 61))).toEqual([control]);
    expect(await box.named(minutesInto(1, 120))).toEqual([control]);
    expect(await box.named(minutesInto(1, 121))).toEqual([source, waiting, control]);
  });
});

/** A table's bill with a card payment the box has no answer for. */
async function waiting() {
  const { tabId } = await seatedWith(venue, "Octopus");
  const id = await strandedPending(venue, tabId, 1000);
  const key = { provider: "sumup", paymentRef: randomUUID() };
  await inTx(venue, (tx) =>
    insertAttempting(tx, {
      ...key,
      origin: venue.cfg.origin,
      nodeId: venue.cfg.nodeId,
      workingOrderId: workingOrderId(tabId),
      billPaymentId: id,
      amount: centsToDecimal(1000),
    }),
  );
  return { tabId, key };
}

it("names switched cards after an hour of day-end checks without delaying reports or closing copied bills", async () => {
  const restored = await waiting();
  await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
  const before = startedBox();
  expect(await before.named(minutesInto(1, 1))).toEqual([]);
  expect(await before.named(minutesInto(1, 61))).toEqual([]);
  await venue.db.delete(outgoingMail).where(eq(outgoingMail.kind, "daily_report"));
  const switched = await waiting();
  const other = await seatedWith(venue, "Octopus");
  await takeOver(venue, { scenario: "emergency", series: "N", standard: true });
  await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
  const box = startedBox();
  expect(await box.named(minutesInto(1, 1))).toEqual([]);
  expect(await reportedDays()).toEqual([name(0)]);
  expect(await box.named(minutesInto(1, 60))).toEqual([]);
  for (const at of [minutesInto(1, 61), minutesInto(2, 1)]) {
    expect(await box.named(at)).toEqual([restored.tabId, switched.tabId]);
  }
  expect(await reportedDays()).toEqual([name(0), name(1)]);
  await inTx(venue, (tx) => failAttempting(tx, restored.key));
  await answerNotPaid({ venue, offerFor: venue.offerFor }, other.tabId);
  expect.soft(await box.named(minutesInto(2, 2))).toEqual([restored.tabId, switched.tabId]);
  expect.soft(billOf(other.tabId)).toEqual({ status: "open", sales: 0 });
  endMoney(restored.tabId);
  expect(await box.named(minutesInto(2, 2))).toEqual([switched.tabId]);
  await inTx(venue, (tx) =>
    captureAttempting(tx, {
      ...switched.key,
      settledAt: minutesInto(2, 3),
      externalRef: randomUUID(),
    }),
  );
  expect(await box.named(minutesInto(2, 3))).toEqual([]);
  for (const { tabId } of [restored, switched])
    expect(billOf(tabId)).toEqual({ status: "open", sales: 0 });
});

it("closes no bill staff returned to service after a failed look at only the switched cards", async () => {
  const { tabId: switched } = await waiting();
  const other = await seatedWith(venue, "Octopus");
  await takeOver(venue, { scenario: "emergency", series: "N", standard: true });
  await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
  const box = startedBox();
  expect(await box.look(minutesInto(1, 1))).toBeNull();
  await answerNotPaid({ venue, offerFor: venue.offerFor }, other.tabId);
  const { failure, spy } = unreadMovingMoney(1, "a.scenario = 'emergency'");
  expect(await box.look(minutesInto(1, 2))).toBe(failure);
  spy.mockRestore();
  expect(await box.named(minutesInto(1, 61))).toEqual([switched]);
  expect(billOf(other.tabId)).toEqual({ status: "open", sales: 0 });
});
