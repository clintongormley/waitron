import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { incidents, refunds } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { AppError } from "@waitron/shared";
import { readBillBalance } from "./bill-balance.js";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { fiscalRecordCount, inTx, send, statusOf, type Answer } from "./testing/bill-venue.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { billRevisionOf, reopenInPlace } from "./testing/split-after-print-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import "./errors.js";

let advanceVenue: AdvanceVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    advanceVenue = await provisionAdvanceVenue(db);
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
  },
});

const venue = () => advanceVenue.venue;
const close = (billId: string) => pressClose(venue(), venue().cookie, billId);
const steps = settledBillSteps(venue);
const { pay, discountDish } = steps;
const {
  seated,
  advance,
  cardDeposit,
  sweep,
  correctionsOf,
  correctivesAgainst,
  keptAndDeclared,
  readCorrection,
  filedAs,
} = advanceBills(() => advanceVenue);

const ok = (answer: Answer) => expect(answer.status, JSON.stringify(answer.json)).toBe(200);
const balanceOf = (billId: string) =>
  inTx(venue(), (tx) => readBillBalance(tx, billId, { now: new Date() }));
const refundCount = () => venue().db.$count(refunds);

type Way = "cash" | "manual" | "reader";
const advanceBy = (way: Way, billId: string, amount: string) =>
  way === "cash" ? advance(billId, amount) : cardDeposit(billId, amount, way);

async function paymentOf(billId: string, saleId: string) {
  return (await balanceOf(billId)).payments.find((payment) => payment.saleId === saleId)!;
}

/** Refund of the bill's excess from the payment `paymentId`, as the till asks. */
const refund = (
  billId: string,
  paymentId: string,
  amount: string,
  more: Parameters<typeof steps.refund>[3] = {},
) => steps.refund(billId, paymentId, amount, { overpaid: true, ...more });

/** A settled €25.00 bill, €20.00 of it an advance and €5.00 cash, reopened with `cut` off it. */
async function reopenedAfter(cut: string, way: Way = "cash") {
  const billId = await seated("Salad bowl", "Small plate");
  const saleId = await advanceBy(way, billId, "20.00");
  await pay(billId, "cash", "5.00");
  ok(await reopenInPlace(venue(), billId));
  ok(await discountDish(billId, "Salad bowl", cut));
  return { billId, saleId, paymentId: (await paymentOf(billId, saleId)).id };
}

/** The advance's receipt was corrected once, to `left`. */
async function correctedOnce(saleId: string, left: string) {
  expect((await correctionsOf(saleId)).filter((one) => one.state === "filed")).toHaveLength(1);
  const correctives = await correctivesAgainst(saleId);
  expect(correctives).toHaveLength(1);
  expect(await filedAs(correctives[0]!.id)).toMatchObject({ kind: "R5 S", total: left });
}

const refusedFilings = (saleId: string) =>
  venue()
    .db.select({ id: incidents.id, params: incidents.params, handled: incidents.acknowledgedAt })
    .from(incidents)
    .where(
      sql`${eq(incidents.saleId, saleId)} and ${eq(incidents.code, "invoice_correction.filing_refused")}`,
    );

const recover = () => {
  const { db, backend, clock, cfg, pool } = venue();
  return recoverTenderRefunds({
    admission: testTradingAdmission(),
    db,
    backend,
    clock,
    cfg,
    refundProviderFor: (name) => pool.get(name),
  });
};

describe("a second refund of the same advance on a reopened bill", () => {
  it.each(["cash", "manual", "reader"] as const)(
    "corrects the advance once for both, after a second dish is cut (%s)",
    async (way) => {
      const { billId, saleId, paymentId } = await reopenedAfter("9.00", way);
      const filed = fiscalRecordCount(venue());
      const press = async (amount: string) => {
        const request = { submissionId: randomUUID(), manualConfirmed: way === "manual" };
        const before = await refundCount();
        const first = await refund(billId, paymentId, amount, request);
        ok(first);
        const again = await refund(billId, paymentId, amount, request);
        ok(again);
        expect(again.json.refund).toEqual(first.json.refund);
        expect(await refundCount()).toBe(before + 1);
      };

      await press("4.00");
      await sweep();
      expect(await statusOf(venue(), billId)).toBe("open");
      expect(fiscalRecordCount(venue())).toBe(filed);
      expect(await refusedFilings(saleId)).toEqual([]);
      expect(await balanceOf(billId)).toMatchObject({ overpaid: "5.00" });

      ok(await discountDish(billId, "Small plate", "3.00"));
      expect(await balanceOf(billId)).toMatchObject({ overpaid: "8.00" });
      await press("8.00");

      expect(await statusOf(venue(), billId)).toBe("open");
      ok(await close(billId));
      expect(await statusOf(venue(), billId)).toBe("settled");
      expect(await balanceOf(billId)).toMatchObject({ overpaid: "0.00", outstanding: "0.00" });
      await correctedOnce(saleId, "8.00");
      expect(keptAndDeclared(billId)).toEqual({ kept: 1300, declared: 1300 });
    },
  );

  it("corrects each of two advances once for its own two refunds", async () => {
    const billId = await seated("Salad bowl", "Small plate");
    const sales = [await advance(billId, "10.00"), await advance(billId, "10.00")];
    await pay(billId, "cash", "5.00");
    ok(await reopenInPlace(venue(), billId));
    ok(await discountDish(billId, "Salad bowl", "9.00"));
    const [a, b] = await Promise.all(sales.map(async (id) => (await paymentOf(billId, id)).id));

    for (const [paymentId, amount] of [
      [a, "3.00"],
      [b, "1.00"],
      [a, "3.00"],
      [b, "2.00"],
    ] as const)
      ok(await refund(billId, paymentId!, amount));

    expect(await statusOf(venue(), billId)).toBe("open");
    ok(await close(billId));
    expect(await statusOf(venue(), billId)).toBe("settled");
    await correctedOnce(sales[0]!, "4.00");
    await correctedOnce(sales[1]!, "7.00");
    expect(keptAndDeclared(billId)).toEqual({ kept: 1600, declared: 1600 });
  });

  it("gives the whole advance back in two refunds", async () => {
    const { billId, saleId, paymentId } = await reopenedAfter("20.00");

    ok(await refund(billId, paymentId, "12.00"));
    ok(await refund(billId, paymentId, "8.00"));

    expect(await statusOf(venue(), billId)).toBe("open");
    ok(await close(billId));
    expect(await statusOf(venue(), billId)).toBe("settled");
    expect(await correctivesAgainst(saleId)).toHaveLength(1);
    expect(keptAndDeclared(billId)).toEqual({ kept: 500, declared: 500 });
  });

  it("keeps the first refund when the second is declined, then gives it back in cash", async () => {
    const { billId, saleId, paymentId } = await reopenedAfter("9.00", "reader");
    ok(await refund(billId, paymentId, "3.00"));
    venue().card.scriptNextRefund({
      made: false,
      answer: { kind: "refused", httpStatus: 400, documented: true },
    });

    expect(await refund(billId, paymentId, "6.00")).toMatchObject({
      status: 200,
      json: { refund: { state: "failed" } },
    });
    expect(await correctionsOf(saleId)).toMatchObject([{ state: "open" }]);
    expect(await balanceOf(billId)).toMatchObject({ overpaid: "6.00" });

    ok(await refund(billId, paymentId, "6.00", { cashInstead: true }));
    expect(await statusOf(venue(), billId)).toBe("open");
    ok(await close(billId));
    expect(await statusOf(venue(), billId)).toBe("settled");
    await correctedOnce(saleId, "11.00");
    expect(keptAndDeclared(billId)).toEqual({ kept: 1600, declared: 1600 });
  });

  it("waits for the second refund's late answer, then files once", async () => {
    const { billId, saleId, paymentId } = await reopenedAfter("9.00", "reader");
    ok(await refund(billId, paymentId, "3.00"));
    const filed = fiscalRecordCount(venue());
    venue().card.scriptNextRefund({
      made: "completed",
      answer: { kind: "uncertain", reason: "timeout" },
    });
    expect(await refund(billId, paymentId, "6.00")).toMatchObject({
      status: 200,
      json: { refund: { state: "pending" } },
    });

    expect(await balanceOf(billId)).toMatchObject({ overpaid: "6.00" });
    const [correction] = await correctionsOf(saleId);
    expect((await readCorrection(correction!.id)).json).toMatchObject({
      gross: "9.00",
      moneyBack: "3.00",
      pending: "6.00",
      left: "0.00",
    });
    expect(await refund(billId, paymentId, "1.00")).toMatchObject({
      status: 409,
      json: { code: "bill.refund_in_progress" },
    });
    expect(
      await send(
        venue().app,
        venue().cookie,
        "POST",
        `/api/working-orders/${billId}/close-reopened`,
        { how: "print", expectedRevision: await billRevisionOf(venue(), billId) },
      ),
    ).toMatchObject({
      status: 409,
      json: { code: "bill.refund_in_progress", params: { workingOrderId: billId } },
    });
    await sweep();
    expect(fiscalRecordCount(venue())).toBe(filed);

    await recover();
    expect(await statusOf(venue(), billId)).toBe("open");
    ok(await close(billId));
    expect(await statusOf(venue(), billId)).toBe("settled");
    await correctedOnce(saleId, "11.00");
    expect(keptAndDeclared(billId)).toEqual({ kept: 1600, declared: 1600 });
  });

  it("takes another refund after a late answer that left some excess, then files once", async () => {
    const { billId, saleId, paymentId } = await reopenedAfter("9.00", "reader");
    ok(await refund(billId, paymentId, "3.00"));
    venue().card.scriptNextRefund({
      made: "completed",
      answer: { kind: "uncertain", reason: "timeout" },
    });
    ok(await refund(billId, paymentId, "5.00"));
    await recover();
    expect(await statusOf(venue(), billId)).toBe("open");
    ok(await refund(billId, paymentId, "1.00"));
    expect(await statusOf(venue(), billId)).toBe("open");
    ok(await close(billId));
    expect(await statusOf(venue(), billId)).toBe("settled");
    await correctedOnce(saleId, "11.00");
    expect(keptAndDeclared(billId)).toEqual({ kept: 1600, declared: 1600 });
  });

  it("names both refunds when the close is refused, then files once", async () => {
    const { billId, saleId, paymentId } = await reopenedAfter("9.00");
    ok(await refund(billId, paymentId, "3.00"));
    const refusal = vi
      .spyOn(venue().backend, "recordCorrection")
      .mockRejectedValueOnce(new AppError("clock.unconfirmed", {}));
    try {
      ok(await refund(billId, paymentId, "6.00"));
      expect(await close(billId)).toMatchObject({ json: { code: "clock.unconfirmed" } });
    } finally {
      refusal.mockRestore();
    }
    expect(await statusOf(venue(), billId)).toBe("open");
    expect(await refusedFilings(saleId)).toMatchObject([
      { params: { moneyBack: "9.00", refusal: "clock.unconfirmed" }, handled: null },
    ]);

    await sweep();
    expect(await statusOf(venue(), billId)).toBe("open");
    ok(await close(billId));
    expect(await statusOf(venue(), billId)).toBe("settled");
    await correctedOnce(saleId, "11.00");
    expect(await refusedFilings(saleId)).toMatchObject([{ handled: expect.any(String) }]);
  });

  it("names the new sum when more is given back after a refused close, then files once", async () => {
    const { billId, saleId, paymentId } = await reopenedAfter("9.00");
    const refusal = vi
      .spyOn(venue().backend, "recordCorrection")
      .mockRejectedValue(new AppError("clock.unconfirmed", {}));
    const open = async () => (await refusedFilings(saleId)).filter((one) => one.handled === null);
    try {
      ok(await refund(billId, paymentId, "9.00"));
      expect(await close(billId)).toMatchObject({ json: { code: "clock.unconfirmed" } });
      expect(await open()).toMatchObject([{ params: { moneyBack: "9.00" } }]);

      ok(await discountDish(billId, "Small plate", "3.00"));
      ok(await refund(billId, paymentId, "3.00"));
      expect(await close(billId)).toMatchObject({ json: { code: "clock.unconfirmed" } });
      const named = await open();
      expect(named).toMatchObject([{ params: { moneyBack: "12.00" } }]);

      refusal.mockRejectedValue(new AppError("sale.correction_breakdown_invalid", {}));
      const asked = refusal.mock.calls.length;
      await sweep();
      expect(refusal.mock.calls.length).toBe(asked);
      expect(await close(billId)).toMatchObject({
        json: { code: "sale.correction_breakdown_invalid" },
      });
      expect(refusal.mock.calls.length).toBeGreaterThan(asked);
      expect(await open()).toEqual(named);
    } finally {
      refusal.mockRestore();
    }
    expect(await refusedFilings(saleId)).toHaveLength(2);

    await sweep();
    expect(await statusOf(venue(), billId)).toBe("open");
    ok(await close(billId));
    expect(await statusOf(venue(), billId)).toBe("settled");
    await correctedOnce(saleId, "8.00");
    expect(keptAndDeclared(billId)).toEqual({ kept: 1300, declared: 1300 });
    expect(await open()).toEqual([]);
  });

  it("refuses more than the bill's excess, and more than the advance holds", async () => {
    const billId = await seated("Salad bowl", "Small plate");
    const saleId = await advance(billId, "10.00");
    await pay(billId, "cash", "15.00");
    ok(await reopenInPlace(venue(), billId));
    ok(await discountDish(billId, "Salad bowl", "12.00"));
    const { id } = await paymentOf(billId, saleId);
    ok(await refund(billId, id, "6.00"));
    const before = await refundCount();

    expect(await refund(billId, id, "6.01")).toMatchObject({
      status: 409,
      json: { code: "bill.overpaid_changed", params: { overpaid: "6.00" } },
    });
    expect(await refund(billId, id, "5.00")).toMatchObject({
      status: 409,
      json: { code: "sale.correction_amount_invalid" },
    });
    expect(await refundCount()).toBe(before);
  });

  it("gives nothing more back once the advance's receipt can no longer be corrected", async () => {
    const { billId, paymentId } = await reopenedAfter("9.00");
    ok(await refund(billId, paymentId, "3.00"));
    const before = await refundCount();
    const admission = vi
      .spyOn(venue().backend, "correctionAdmissionFor")
      .mockResolvedValue({ eligible: false, reason: "voided" });
    try {
      expect(await refund(billId, paymentId, "6.00")).toMatchObject({
        status: 409,
        json: { code: "sale.correction_not_admitted", params: { reason: "voided" } },
      });
    } finally {
      admission.mockRestore();
    }
    expect(await refundCount()).toBe(before);
  });
});
