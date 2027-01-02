import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { printJobs } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { cancelsWhatItCorrects } from "./corrective-to-zero.js";
import { parseTransactionsQuery } from "./find-bill-query.js";
import { readFindTransactions } from "./find-bill-transactions.js";
import { readOrderDetail } from "./orders-detail.js";
import { readPrintJobLabels } from "./print-job-labels.js";
import { addDish } from "./testing/added-dish.js";
import { printed, spanish, type AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send } from "./testing/bill-venue.js";
import { bookedParty } from "./testing/booked-party.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import {
  dayCloseReopenedSteps,
  provisionDayCloseVenue,
} from "./testing/day-close-reopened-steps.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import { chooseFullInvoice } from "./testing/full-invoice-give-back.js";
import { useDepartmentPrinters } from "./testing/venue-printing.js";
import "./errors.js";

let at: AdvanceVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    const provisioned = await provisionDayCloseVenue(db);
    const { venue, offerFor } = provisioned;
    at = {
      ...provisioned,
      offerFor: (name) => (name === BEER ? venue.offerFor(name) : offerFor(name)),
    };
  },
});
const venue = () => at.venue;
const { ok, advances, correctionsOf, nextDayClose, onAdvance, partyOf, receipts, reopen, settled } =
  dayCloseReopenedSteps(() => at);

const BEER = "Small beer";
const CROQUETTES = "Ham croquettes";
const PAELLA = "House paella";

/** A table's 29.70 of beer (3.00), croquettes (7.80) and paella (18.90), with `amount` of it paid by
 * its booking; the paella is on hold when `held`. */
async function booked(amount: string, held = false) {
  const { billId, advanceSaleId } = await bookedParty(at, "Set dinner", {
    dishes: held ? [BEER, CROQUETTES] : [BEER, CROQUETTES, PAELLA],
    amount,
    invoice: "ticket",
  });
  const { app, cookie } = venue();
  if (held)
    await addDish(
      venue(),
      { tabId: billId, partyId: partyOf(billId) },
      at.offerFor(PAELLA),
      "hold",
    );
  ok(
    await send(app, cookie, "POST", `/api/working-orders/${billId}/booking-payments`, {
      submissionId: randomUUID(),
      advanceSaleId,
    }),
  );
  return billId;
}

/** Gives `amount` the bill was overpaid back from its payment by `method`. */
async function giveBack(billId: string, amount: string, method = "outside_waitron") {
  const { payments } = await onAdvance.balance(billId);
  const { id } = payments.find((payment) => payment.method === method)!;
  ok(
    await settled.refund(billId, id, amount, {
      overpaid: true,
      ...(method === "outside_waitron" ? { outside: true } : {}),
    }),
  );
}

/** What each screen calls the bill's newest correction, and whether Bills calls the bill cancelled. */
async function named(billId: string) {
  const { id } = (await correctionsOf(billId)).at(-1)!;
  const receipt = await receipts.ownSale(billId);
  return inTx(venue(), async (tx) => {
    const list = async (type?: string) =>
      (
        await readFindTransactions(
          tx,
          parseTransactionsQuery(new URLSearchParams({ preset: "any", ...(type && { type }) })),
        )
      ).rows;
    const holds = async (type: string) =>
      (await list(type)).some((row) => row.transactionId === `sale:${receipt}`);
    const rows = await list();
    const detail = await readOrderDetail(tx, billId, "all", false);
    const [job] = await tx.select().from(printJobs).where(eq(printJobs.saleId, id));
    return {
      bills: rows.find((row) => row.saleId === id)!.type,
      order: detail.invoices.some((row) => row.saleId === id && row.cancellation === true),
      queue: (await readPrintJobLabels(tx, [job!]))(job!)?.kind,
      till: await cancelsWhatItCorrects(tx, id),
      billCancelled: rows.find((row) => row.transactionId === `sale:${receipt}`)!.cancelled,
      underPaid: await holds("paid"),
      underCancelled: await holds("cancelled"),
    };
  });
}

const CORRECTION = {
  bills: "correction",
  order: false,
  queue: "corrective_receipt",
  till: false,
  billCancelled: undefined,
  underPaid: true,
  underCancelled: false,
};
const CANCELLATION = {
  bills: "cancellation",
  order: true,
  queue: "cancellation_receipt",
  till: true,
  billCancelled: true,
  underPaid: false,
  underCancelled: true,
};

/** What each document's correction shows: its names, and the lines its paper prints. */
const TICKET = {
  correction: CORRECTION,
  cancellation: CANCELLATION,
  paellaOff: `${PAELLA} (customer) × -1 -18,90`,
};
const FULL_INVOICE = {
  correction: { ...CORRECTION, bills: "full-correction", queue: "corrective_invoice" },
  cancellation: { ...CANCELLATION, bills: "full-cancellation", queue: "cancellation_invoice" },
  paellaOff: `-1 ${PAELLA} (customer) 17,18 -17,18`,
};

async function paperOf(billId: string) {
  return printed(await advances.readTicket((await correctionsOf(billId)).at(-1)!.id));
}

async function expectNamesThePaella(billId: string, { correction, paellaOff } = TICKET) {
  const paper = await paperOf(billId);
  expect(paper).toContain(spanish.correctsInvoice);
  expect(paper).not.toContain(spanish.correctsInvoiceInFull);
  expect(paper).toContain(paellaOff);
  // A full invoice wraps the service's name, so only its first words are on one line.
  expect(paper.join("\n")).not.toContain("Servicio de");
  expect(paper).toContain("TOTAL 0,00 €");
  expect(await named(billId)).toEqual(correction);
}

async function expectCancelled(billId: string, serviceOff: string, { cancellation } = TICKET) {
  const paper = await paperOf(billId);
  expect(paper).toContain(spanish.correctsInvoiceInFull);
  expect(paper).toContain(serviceOff);
  expect(paper).toContain("TOTAL 0,00 €");
  expect(await named(billId)).toEqual(cancellation);
}

it.each([
  { document: "ticket", names: TICKET, serviceOff: `${spanish.restaurantService} -10,80` },
  // The paper wraps the service's name onto a second line.
  { document: "full invoice", names: FULL_INVOICE, serviceOff: "-1 Servicio de 9,82 -9,82" },
])(
  "names the dish staff take off a meal its booking paid whole, and then the rest a cancellation: $document",
  async ({ names, serviceOff }) => {
    const billId = await booked("29.70");
    if (names === FULL_INVOICE) await chooseFullInvoice(venue(), billId);
    ok(await pressClose(venue(), venue().cookie, billId));
    await reopen(billId);
    await onAdvance.cancel(billId, PAELLA);
    await giveBack(billId, "18.90");
    ok(await onAdvance.close(billId));
    await expectNamesThePaella(billId, names);

    await reopen(billId);
    for (const dish of [BEER, CROQUETTES]) await onAdvance.cancel(billId, dish);
    await giveBack(billId, "10.80");
    ok(await onAdvance.close(billId));
    await expectCancelled(billId, serviceOff, names);
  },
);

it("names the dish the day close takes off a meal its booking paid whole", async () => {
  await useDepartmentPrinters(venue());
  const billId = await booked("29.70", true);
  ok(await pressClose(venue(), venue().cookie, billId));
  expect(await newDayCloseJob(venue(), { at: (await nextDayClose()).at }).pass()).toBeNull();
  await expectNamesThePaella(billId);
});

it("names every dish off and the booking's payment given back a cancellation", async () => {
  const billId = await booked("29.70");
  ok(await pressClose(venue(), venue().cookie, billId));
  await reopen(billId);
  for (const dish of [BEER, CROQUETTES, PAELLA]) await onAdvance.cancel(billId, dish);
  await giveBack(billId, "29.70");
  ok(await onAdvance.close(billId));
  await expectCancelled(billId, `${spanish.restaurantService} -29,70`);
});

it("names the dish that brings a part-covered receipt to 0.00 with a meal still standing", async () => {
  const billId = await booked("10.80");
  await settled.pay(billId, "cash", "18.90");
  await reopen(billId);
  await onAdvance.cancel(billId, PAELLA);
  await giveBack(billId, "18.90", "cash");
  ok(await onAdvance.close(billId));

  const paper = await paperOf(billId);
  expect(paper).toContain(spanish.correctsInvoice);
  expect(paper).toContain(TICKET.paellaOff);
  expect(paper).toContain("TOTAL -18,90 €");
  expect(await named(billId)).toEqual(CORRECTION);
});
