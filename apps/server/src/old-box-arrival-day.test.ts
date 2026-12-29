import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readHistoryNodes, readVenueClock } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { computeVatReturn } from "@waitron/reporting";
import { formatMoney } from "@waitron/shared";
import { listAccountantExport } from "./accountant-export.js";
import { readDailySalesFigures } from "./daily-sales-figures.js";
import { renderDailyReportText } from "./daily-report-text.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, refundAsManager, seatedWith, takeContribution } from "./testing/bill-venue.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { voidInvoice, type OrderVenue } from "./testing/order-venue.js";
import { setTipsForTest } from "./testing/payment-settings.js";
import { serveSent } from "./testing/serve-line.js";
import { printBill } from "./testing/split-after-print-fixture.js";
import { provisionOldBox, returnedTo, takeOverOnCopy } from "./testing/taken-over-box.js";

const main = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 120_000,
});
type Step = (box: AdvanceVenue, id: string) => Promise<unknown>;
const on = (box: AdvanceVenue) => dayCloseReopenedSteps(() => box);
const pay =
  (amount: string, more = {}): Step =>
  ({ venue }, id) =>
    takeContribution(venue, id, amount, more);
const card = pay("30.00", { method: "card", tip: "2.00" });
const print: Step = async (box, id) => {
  const printed = await printBill(box.venue, { partyId: on(box).partyOf(id) } as never, id, true);
  expect(printed.status).toBe(200);
};
const cancel: Step = ({ venue }, id) => voidInvoice(venue as unknown as OrderVenue, id);
const tipBack: Step = async (box, id) => {
  const { payments } = await on(box).onAdvance.balance(id);
  const given = await refundAsManager(box.venue, id, payments.at(-1)!.id, "0.00", { tip: "2.00" });
  expect(given.status).toBe(200);
};

const [ISSUED, NEXT, BACK, LATER] = ["2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"];
beforeEach(() => vi.setSystemTime(new Date(`${ISSUED}T19:00:00.000Z`)));
afterEach(() => void vi.useRealTimers());

const day = (box: AdvanceVenue, businessDay: string) =>
  inTx(box.venue, async (tx) => {
    const nodeIds = await readHistoryNodes(tx, box.venue.cfg.nodeId);
    const input = { ...(await readVenueClock(tx)), nodeIds, businessDay };
    const figures = await readDailySalesFigures(tx, input);
    const { close, closureSummary, cash, topSellers } = figures;
    return {
      gross: close.vat.grossTotal,
      received: closureSummary.received,
      tips: cash.tipTotal,
      bills: closureSummary.billsClosed.total,
      voids: close.counts.voids,
      sold: topSellers.map((row) => row.name).sort(),
      text: (await renderDailyReportText(tx, input, figures, "en"))
        .split("\n")
        .filter((line) => line.endsWith("synced from the old box")),
    };
  });
const nothing = { gross: "0.00", received: "0.00", tips: "0.00", bills: "0.00", voids: 0 };
const came = { ...nothing, sold: [], text: [] };
const dishes = ["Croquettes", "Octopus"];
const line = (...amounts: string[]) =>
  amounts.map((amount) => {
    const what = Number(amount) < 0 ? "changes" : "sales";
    return `Includes older ${what} of ${formatMoney(amount, "en")} synced from the old box`;
  });

it.each<[string, Step | undefined, Step, object, Step?, object?]>([
  [
    "a cash receipt",
    undefined,
    pay("30.00"),
    {
      gross: "30.00",
      received: "30.00",
      bills: "30.00",
      sold: dishes,
      text: line("30.00", "30.00"),
    },
  ],
  [
    "a card receipt, and its tip given back after the first return",
    undefined,
    card,
    { gross: "30.00", received: "32.00", tips: "2.00", bills: "30.00", sold: dishes },
    tipBack,
    { received: "-2.00", tips: "-2.00", text: line("-2.00") },
  ],
  [
    "the payment of a bill printed before the copy",
    print,
    pay("30.00"),
    { received: "30.00", bills: "30.00", text: line("30.00") },
  ],
  [
    "the cancelling of a receipt already here",
    print,
    cancel,
    { gross: "-30.00", voids: 1, text: line("-30.00") },
  ],
])("counts %s on the day it comes back", async (_what, before, there, first, after, second) => {
  const old = await provisionOldBox(main.db);
  setTipsForTest(old.venue.db, true as never);
  const id = (await seatedWith(old.venue, "Octopus", "Croquettes")).tabId;
  serveSent(old.venue);
  await before?.(old, id);
  const now = await takeOverOnCopy(old);
  await there(old, id);
  vi.setSystemTime(new Date(`${BACK}T12:00:00.000Z`));
  const past = [await day(now, ISSUED), await day(now, NEXT)];

  await returnedTo(now, old);
  await returnedTo(now, old);

  expect([await day(now, ISSUED), await day(now, NEXT)]).toEqual(past);
  const arrived = await day(now, BACK);
  expect(arrived).toMatchObject({ ...nothing, ...first });
  if (!after) return;
  vi.setSystemTime(new Date(`${LATER}T12:00:00.000Z`));
  await after(old, id);
  await returnedTo(now, old);
  expect(await day(now, BACK)).toEqual(arrived);
  expect(await day(now, LATER)).toEqual({ ...came, ...second });
});

it("keeps a receipt of 31 December that comes back on 2 January in last quarter's VAT return and December's workbook", async () => {
  const old = await provisionOldBox(main.db);
  const id = (await seatedWith(old.venue, "Octopus", "Croquettes")).tabId;
  serveSent(old.venue);
  const now = await takeOverOnCopy(old);
  await pay("30.00")(old, id);
  vi.setSystemTime(new Date(`${BACK}T12:00:00.000Z`));
  await returnedTo(now, old);

  const vat = (year: number, quarter: 1 | 4) =>
    inTx(now.venue, async (tx) => {
      const period = { kind: "quarter", quarter } as never;
      return (await computeVatReturn(tx, { year, period })).taxTotal;
    });
  const invoices = (from: string, to: string) =>
    inTx(now.venue, async (tx) => (await listAccountantExport(tx, { from, to })).invoices.length);
  expect([await vat(2026, 4), await vat(2027, 1)]).toEqual(["2.73", "0.00"]);
  expect(await invoices("2026-12-01", "2026-12-31")).toBe(1);
  expect(await invoices("2027-01-01", "2027-01-31")).toBe(0);
  expect((await day(now, ISSUED)).gross).toBe("0.00");
  expect((await day(now, BACK)).gross).toBe("30.00");
});
