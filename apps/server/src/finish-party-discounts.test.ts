import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { storedOrderTotal } from "./stored-order-lines.js";
import { eq } from "drizzle-orm";
import { sales, ticketItems, workingOrderLines } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillEditState } from "./bill-editing.js";
import { readCancellationContext } from "./line-cancel-context.js";
import { readOrderRevision } from "./working-order-context.js";
import { markServed } from "./working-order-serving.js";
import { takeBillPayment } from "./testing/bill-payment-fixture.js";
import { cancelRefundShare, toScale } from "@waitron/shared";
import { REASONS } from "./testing/adjustment-venue.js";
import { reasonIdOf, cancelReasonId, cancelItemHttp } from "./testing/cancel-line.js";
import { commandFor, inTx, seatWithNoAllergies } from "./testing/party-venue.js";
import { saveSetMenuDraft } from "./testing/set-menu-bill-fixture.js";
import {
  addSpecDishesToFullMenu,
  sendSpecDraft,
  setupSetMenuSpecVenue,
  specDeps,
  specRows,
} from "./testing/set-menu-spec-fixture.js";
import { specTillApp } from "./testing/spec-till-app.js";

const dbOf = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

async function paidDaily(
  daily: number,
  bill: string | number,
  paid: string,
  dish: string | number,
  waters: string,
) {
  const spec = await setupSetMenuSpecVenue(dbOf.db);
  const { venue } = spec;
  const { app, cookie } = await specTillApp(spec);
  const ordinary = await addSpecDishesToFullMenu(spec);
  const table = await seatWithNoAllergies(venue, await venue.table(randomUUID()));
  const { partyId, tabId } = table;
  const draft = await saveSetMenuDraft(
    venue,
    table,
    ...[ordinary.Soup, ordinary.Sirloin, venue.item("Water")].map((menuItemId) => ({
      menuItemId,
      quantity: "1",
    })),
  );
  await sendSpecDraft(spec, partyId, draft.id, "fire");
  const rows = await specRows(spec, tabId);
  const water = rows.find((row) => row.productId === venue.productId("Water"))!;
  // Sending two Waters splits them. Keep both on one line to exercise a partial cancellation.
  if (waters === "2")
    await inTx(venue, async (tx) => {
      await tx
        .update(workingOrderLines)
        .set({ quantity: 2000, lineTotal: 400 })
        .where(eq(workingOrderLines.id, water.id));
      await tx
        .update(ticketItems)
        .set({ quantity: 2000 })
        .where(eq(ticketItems.workingOrderLineId, water.id));
    });
  const headers = { "content-type": "application/json", cookie };
  const discount = async (lineId: string | null, value: string | number) => {
    const response = await app.request(`/api/working-orders/${tabId}/adjustments`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, tabId)),
        submissionId: randomUUID(),
        expectedRevision: await inTx(venue, (tx) => readOrderRevision(tx, tabId)),
        lineId,
        reasonId: await inTx(venue, (tx) => reasonIdOf(tx, REASONS.house)),
        ...(typeof value === "string"
          ? { action: "discount_amount", amount: value }
          : { action: "discount_percent", percentBp: value }),
        note: null,
      }),
    });
    expect(response.ok, await response.text()).toBe(true);
  };
  if (daily) await discount(rows.find((row) => row.setMenuRole === "set_menu")!.id, daily);
  if (bill) await discount(null, bill);
  if (dish) await discount(water.id, dish);
  const command = await commandFor(venue, partyId);
  await inTx(venue, (tx) =>
    markServed(
      tx,
      venue.cfg,
      partyId,
      rows
        .filter(
          (row) =>
            row.productId && (waters === "2" || row.id !== water.id) && row.parentLineId === null,
        )
        .map((row) => ({ lineId: row.id, quantity: "1" })),
      { ...command, submissionId: randomUUID() },
    ),
  );
  await takeBillPayment(
    specDeps(spec),
    venue.cfg,
    tabId,
    {
      submissionId: randomUUID(),
      kind: "share",
      shareOf: 1,
      applied: paid,
      tip: "0.00",
      method: "cash",
      tendered: paid,
    },
    venue.operator,
  );
  return { venue, app, cookie, headers, water, partyId, tabId };
}

it.each([
  [1000, 0, "19.10", "2.00", 1710, 0, "1"],
  [0, 700, "19.53", "1.86", 1767, 0, "1"],
  [0, "3.33", "17.67", "1.68", 1599, 0, "1"],
  [1000, 700, "17.76", "1.86", 1590, 0, "1"],
  [0, 0, "20.80", "1.80", 1900, 1000, "1"],
  [0, 0, "20.80", "1.80", 1900, "0.20", "1"],
  [1000, 0, "21.10", "2.00", 1910, 0, "2"],
  [0, 700, "21.39", "1.86", 1953, 0, "2"],
] as const)(
  "Finish keeps the paid prices with Daily %i, bill %s, paid %s, Water share %s, restated cents %i and Water discount %s",
  async (daily, bill, paid, overpaid, restatedTotal, dish, waters) => {
    const { venue, app, headers, water, partyId, tabId } = await paidDaily(
      daily,
      bill,
      paid,
      dish,
      waters,
    );
    const quote = await app.request(
      `/api/parties/${partyId}/lines/${water.id}/cancellation?finish=true`,
      { headers },
    );
    expect(quote.status).toBe(200);
    const { refundValue } = (await quote.json()) as {
      refundValue: { quantity: string; gross: string };
    };
    expect(toScale(cancelRefundShare(refundValue, "0.000", "1.000"), 2)).toBe(overpaid);
    const [original] = await venue.db.select().from(sales).where(eq(sales.workingOrderId, tabId));
    const response = await app.request(`/api/parties/${partyId}/finish`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        expectedPartyRevision: (await commandFor(venue, partyId)).expectedPartyRevision,
        expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, tabId))],
        submissionId: randomUUID(),
        cancellations: [
          {
            lineId: water.id,
            quantity: "1.000",
            preparationStarted: false,
            refundHandoff: true,
            reasonId: await inTx(venue, cancelReasonId),
            expectedBillRevision: await inTx(venue, (tx) => readOrderRevision(tx, tabId)),
            expectedContext: await readCancellationContext(venue.db, partyId, water.id),
          },
        ],
      }),
    });
    const result = await response.text();
    expect(response.status, result).toBe(200);
    expect
      .soft(JSON.parse(result))
      .toEqual({ state: "closed", refunds: [{ billId: tabId, overpaid }] });
    expect(
      await venue.db
        .select({ restatedTotal: sales.restatedTotal })
        .from(sales)
        .where(eq(sales.correctsSaleId, original!.id)),
    ).toEqual([{ restatedTotal }]);
  },
);

it("previews the same reduction it records when cancelling Water after reopening", async () => {
  const { venue, app, cookie, headers, water, tabId } = await paidDaily(1000, 0, "19.10", 0, "1");
  const post = async (suffix: string, body: object) => {
    const r = await app.request(`/api/working-orders/${tabId}/${suffix}`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        ...body,
        expectedRevision: await inTx(venue, (tx) => readOrderRevision(tx, tabId)),
      }),
    });
    const result = await r.text();
    expect(r.status, result).toBe(200);
    return JSON.parse(result) as unknown;
  };
  await post("reopen", {});
  const reasonId = await inTx(venue, cancelReasonId);
  const preview = await post("adjustments/preview", {
    submissionId: randomUUID(),
    expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, tabId)),
    lineId: water.id,
    reasonId,
    action: "cancel",
    note: null,
  });
  expect.soft(preview).toMatchObject({ reduction: "2.00" });
  const saved = await cancelItemHttp(venue.db, app, cookie, tabId, water.lineNo, undefined, {
    reasonId,
    preparationStarted: false,
  });

  expect(saved.status, JSON.stringify(saved.json)).toBe(200);
  expect(toScale(await inTx(venue, (tx) => storedOrderTotal(tx, tabId)), 2)).toBe("17.10");
});
