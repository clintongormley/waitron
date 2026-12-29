import { beforeEach, describe, expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, statusOf } from "./testing/bill-venue.js";
import {
  adminTillCookie,
  chooseFullInvoice,
  makeFullInvoice,
} from "./testing/full-invoice-give-back.js";
import { moveTo } from "./testing/moved-deferred-invoice.js";
import { reopenedAdvanceSteps } from "./testing/reopened-advance-steps.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import "./errors.js";

let current: AdvanceVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    current = await provisionAdvanceVenue(db);
  },
});

const bills = advanceBills(() => current);
const steps = reopenedAdvanceSteps(() => current);

const adminCookie = () => inTx(current.venue, (tx) => adminTillCookie(tx, current.venue));

describe.each([
  "a receipt made a full invoice after part of its advance was given back",
  "a full invoice moved to another customer before part of its advance was given back",
] as const)("%s", (document) => {
  const moves = document.startsWith("a full invoice");
  let billId: string;
  let advanceId: string;
  let cashId: string;
  let invoiceId: string;

  /** €45.00 taken away: €35.00 at 10% and a €10.00 Wine at 21%, with a €20.00 advance and €25.00
   * in cash; the €9.00 soup is then cancelled for €5.00 of the cash and €4.00 of the advance. */
  beforeEach(async () => {
    billId = await bills.seatedTakeaway("Salad bowl", "Side", "Soup bowl", "Wine");
    advanceId = await bills.advance(billId, "20.00");
    if (moves) await chooseFullInvoice(current.venue, billId);
    steps.ok(await bills.cash(billId, "25.00"));
    cashId = (await steps.balance(billId)).payments.find((row) => !row.saleId)!.id;
    const receiptId = await bills.restId(billId);
    if (moves) invoiceId = await moveTo(current, receiptId);

    await steps.reopen(billId);
    await steps.cancel(billId, "Soup bowl");
    steps.ok(await steps.refund(billId, cashId, "5.00", { overpaid: true }));
    steps.ok(await steps.refundAdvance(billId, advanceId, "4.00"));
    steps.ok(await pressClose(current.venue, current.venue.cookie, billId));
    expect(await statusOf(current.venue, billId)).toBe("settled");

    if (!moves) {
      const made = await makeFullInvoice(current.venue.app, await adminCookie(), receiptId);
      invoiceId = made.invoiceSaleId;
    }
  });

  it("files nothing when it is reopened and closed unchanged", async () => {
    const before = steps.correctionsAgainst(invoiceId);
    await steps.reopen(billId);
    steps.ok(await steps.close(billId, "unchanged"));

    expect(steps.correctionsAgainst(advanceId)).toEqual([{ change: -400, leaves: 1600 }]);
    expect(steps.correctionsAgainst(invoiceId)).toEqual(before);
    expect(steps.filedByRate(billId)).toEqual({ "10.00": 2600, "21.00": 1000 });
  });

  it("counts the advance once when it is reopened, changed and refunded again", async () => {
    await steps.reopen(billId);
    await steps.cancel(billId, "Side");
    steps.ok(await steps.refundAdvance(billId, advanceId, "6.00"));

    steps.ok(await pressClose(current.venue, current.venue.cookie, billId));
    expect(await statusOf(current.venue, billId)).toBe("settled");
    expect(steps.correctionsAgainst(advanceId)).toEqual([
      { change: -400, leaves: 1600 },
      { change: -600, leaves: 1000 },
    ]);
    // €30.00 of dishes less the €10.00 the advance still holds.
    expect(steps.correctionsAgainst(invoiceId).at(-1)!.leaves).toBe(2000);
    expect(steps.filedByRate(billId)).toEqual({ "10.00": 2000, "21.00": 1000 });

    await steps.reopen(billId);
    await steps.discount(billId, "Salad bowl", "2.00");
    steps.ok(await steps.refund(billId, cashId, "2.00", { overpaid: true }));

    steps.ok(await pressClose(current.venue, current.venue.cookie, billId));
    expect(steps.correctionsAgainst(advanceId)).toHaveLength(2);
    expect(steps.correctionsAgainst(invoiceId).at(-1)).toEqual({ change: -200, leaves: 1800 });
    expect(steps.filedByRate(billId)).toEqual({ "10.00": 1800, "21.00": 1000 });
    expect(await bills.integrityIssues()).toEqual([]);
  });
});
