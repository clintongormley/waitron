import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { taxpayer } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { refusedByAeat } from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { createProduct } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillEditState } from "./bill-editing.js";
import { inTx, seatedWith, send, statusOf, type Answer } from "./testing/bill-venue.js";
import { COMP_BILL_REASON, reasonIdOf } from "./testing/cancel-line.js";
import { replaceRefused } from "./testing/customer-fix.js";
import {
  adminTillCookie,
  ask,
  chooseFullInvoice,
  giveBackBody,
  makeFullInvoice,
  saleOf,
} from "./testing/full-invoice-give-back.js";
import { provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import * as fixture from "./testing/split-after-print-fixture.js";
import { offerProducts, type ZoneOffers } from "./testing/zone-offers.js";
import "./errors.js";

/** Each dish's price; a bill holds three Beers in one row and one of each other, 29.95. */
const PRICES = { Beer: "2.50", Soup: "6.00", Tart: "15.00", Coffee: "1.45" } as const;
type Dish = keyof typeof PRICES;
type Document = "receipt" | "full invoice";
type Party = { partyId: string; tabId: string };

let venue: OrderVenue;
let offers: ZoneOffers;
const productIds = {} as Record<Dish, string>;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionOrderVenue(db);
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
    await inTx(venue, async (tx) => {
      for (const [name, unitPrice] of Object.entries(PRICES) as [Dish, string][]) {
        const { id } = await createProduct(tx, {
          categoryId: null,
          name,
          pricingUnit: "each",
          unitPrice,
        });
        productIds[name] = id;
      }
      offers = await offerProducts(tx, { zone: "tables" });
      await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, 28001 Madrid" });
    });
  },
});

const post = (path: string, body: unknown): Promise<Answer> =>
  send(venue.app, venue.cookie, "POST", path, body);
const editOf = (billId: string) => inTx(venue, (tx) => readBillEditState(tx, billId));
const ok = (answer: Answer) => expect(answer.status, JSON.stringify(answer.json)).toBe(200);

async function order(party: Party, lines: [Dish, string][]): Promise<void> {
  ok(
    await post(`/api/parties/${party.partyId}/groups`, {
      expectedEdit: await editOf(party.tabId),
      submissionId: randomUUID(),
      expectedPartyRevision: fixture.revisionOf(venue, party.partyId),
      groups: [
        {
          lines: lines.map(([name, quantity]) => ({
            menuItemId: offers.offerFor(productIds[name]),
            quantity,
          })),
          release: "fire",
        },
      ],
    }),
  );
}

async function tenOff(party: Party): Promise<void> {
  ok(
    await post(`/api/working-orders/${party.tabId}/adjustments`, {
      submissionId: randomUUID(),
      action: "discount_percent",
      percentBp: 1000,
      lineId: null,
      reasonId: await inTx(venue, (tx) => reasonIdOf(tx, COMP_BILL_REASON)),
      note: null,
      expectedRevision: await fixture.billRevisionOf(venue, party.tabId),
      expectedEdit: await editOf(party.tabId),
      approver: { personId: venue.adminId, pin: "1234" },
    }),
  );
}

/** A bill of three Beers and one of each other dish, printed as `document`. */
async function printedAs(document: Document, discounted = false): Promise<Party> {
  const party = await seatedWith(venue);
  await order(party, [
    ["Beer", "3"],
    ["Soup", "1"],
    ["Tart", "1"],
    ["Coffee", "1"],
  ]);
  if (discounted) await tenOff(party);
  if (document === "full invoice") await chooseFullInvoice(venue, party.tabId);
  return fixture.printed(venue, party);
}

/** Pay for items of the bill's row of `dish`, or `quantity` of it. */
async function payFor(
  party: Party,
  dish: Dish,
  method: "cash" | "reader" = "cash",
  quantity?: string,
): Promise<Answer> {
  const line = (await fixture.dishesOf(venue, party.tabId)).find(({ name }) => name === dish)!;
  const picks = [{ lineId: line.id, ...(quantity === undefined ? {} : { quantity }) }];
  const card = method === "reader";
  const preview = await post(`/api/working-orders/${party.tabId}/item-payments/preview`, {
    picks,
    ...(card ? { method: "card", entry: "reader" } : { method, tendered: "50.00" }),
  });
  ok(preview);
  const { total } = preview.json as { total: string };
  return post(`/api/working-orders/${party.tabId}/item-payments`, {
    submissionId: randomUUID(),
    picks,
    partyId: party.partyId,
    expectedPartyRevision: fixture.revisionOf(venue, party.partyId),
    expectedEdits: [await editOf(party.tabId)],
    applied: total,
    tip: "0.00",
    ...(card ? { method: "card", entry: "reader" } : { method, tendered: total }),
  });
}

/** AEAT refuses the bill's first document, which is replaced; the replacement. */
async function replaced(party: Party, document: Document): Promise<string> {
  return replaceRefused(
    venue,
    await saleOf(venue, party.tabId),
    document === "receipt" ? "corrective" : "full_corrective",
  );
}

/** Each correction filed against `saleId`: its total, and its lines' names, quantities in
 * thousandths and grosses. */
function correctionsOf(saleId: string) {
  return venue.db
    .all<{
      id: string;
      total: number;
    }>(sql`select id, total from sales where corrects_sale_id = ${saleId} order by rowid`)
    .map(({ id, total }) => ({
      total,
      lines: venue.db
        .all<{ name: string; quantity: number; gross: number }>(
          sql`select name, quantity, line_gross as gross from sale_lines
            where sale_id = ${id} order by line_no`,
        )
        .map(({ name, quantity, gross }) => [name, quantity, gross]),
    }));
}

/** What the bill still owes, as the till reads it. */
async function owedOn(party: Party): Promise<string> {
  const balance = await fixture.balanceOf(venue, party.tabId);
  ok(balance);
  return (balance.json as { outstanding: string }).outstanding;
}

async function closeUnchanged(party: Party): Promise<Answer> {
  return post(`/api/working-orders/${party.tabId}/close-reopened`, {
    how: "unchanged",
    expectedRevision: await fixture.billRevisionOf(venue, party.tabId),
  });
}

const SOUP_ALONE = [{ total: -600, lines: [["Soup", -1000, -600]] }];

describe.each<Document>(["receipt", "full invoice"])(
  "a %s corrected, then replaced after AEAT refused it",
  (document) => {
    it.each<["cash" | "reader", Dish, string | undefined, string]>([
      ["cash", "Beer", "1", "21.45"],
      ["reader", "Beer", "1", "21.45"],
      ["cash", "Tart", undefined, "8.95"],
      ["reader", "Tart", undefined, "8.95"],
    ])(
      "by %s: takes off the Soup alone, once a %s (%s) had left",
      async (method, first, quantity, owed) => {
        const party = await printedAs(document);
        ok(await payFor(party, first, "cash", quantity));
        const replacementId = await replaced(party, document);

        const paid = await payFor(party, "Soup", method);

        ok(paid);
        expect(await statusOf(venue, paid.json.billId as string)).toBe("settled");
        expect(correctionsOf(replacementId)).toEqual(SOUP_ALONE);
        expect(await owedOn(party)).toBe(owed);
      },
    );

    it("takes off the Soup alone from a bill with 10% off, once the Tart had left", async () => {
      const party = await printedAs(document, true);
      ok(await payFor(party, "Tart"));
      const replacementId = await replaced(party, document);

      ok(await payFor(party, "Soup"));

      expect(correctionsOf(replacementId)).toEqual([
        { total: -540, lines: [["Soup", -1000, -540]] },
      ]);
    });

    it("files a 10% discount given at an earlier reopening once", async () => {
      const party = await printedAs(document);
      ok(await fixture.reopenInPlace(venue, party.tabId));
      await tenOff(party);
      ok(await fixture.printReopened(venue, party.tabId));
      const replacementId = await replaced(party, document);

      ok(await fixture.reopenInPlace(venue, party.tabId));
      ok(await closeUnchanged(party));

      expect(correctionsOf(replacementId)).toEqual([]);
    });

    it("files a dish added at an earlier reopening once, and takes it off when it leaves", async () => {
      const party = await printedAs(document);
      ok(await fixture.reopenInPlace(venue, party.tabId));
      await order(party, [["Tart", "1"]]);
      ok(await fixture.printReopened(venue, party.tabId));
      const replacementId = await replaced(party, document);

      ok(await fixture.reopenInPlace(venue, party.tabId));
      ok(await closeUnchanged(party));
      expect(correctionsOf(replacementId)).toEqual([]);

      ok(await payFor(party, "Tart"));
      expect(correctionsOf(replacementId)).toEqual([
        { total: -1500, lines: [["Tart", -1000, -1500]] },
      ]);
    });

    it("takes off the Soup alone, AEAT having refused the earlier correction too", async () => {
      const party = await printedAs(document);
      ok(await payFor(party, "Beer", "cash", "1"));
      const [{ id }] = venue.db.all<{ id: string }>(
        sql`select id from sales where corrects_sale_id = ${await saleOf(venue, party.tabId)}`,
      ) as [{ id: string }];
      await refusedByAeat(venue.db, id);
      const replacementId = await replaced(party, document);

      ok(await payFor(party, "Soup"));

      expect(correctionsOf(replacementId)).toEqual(SOUP_ALONE);
      expect(await owedOn(party)).toBe("21.45");
    });

    it("takes off each dish once when both left after the replacement", async () => {
      const party = await printedAs(document);
      const replacementId = await replaced(party, document);

      ok(await payFor(party, "Beer", "cash", "1"));
      ok(await payFor(party, "Soup"));

      expect(correctionsOf(replacementId)).toEqual([
        { total: -250, lines: [["Beer", -3000, -250]] },
        ...SOUP_ALONE,
      ]);
      expect(await owedOn(party)).toBe("21.45");
    });
  },
);

it("a receipt corrected, replaced and then made a full invoice: takes off the Soup alone", async () => {
  const party = await printedAs("receipt");
  ok(await payFor(party, "Beer", "cash", "1"));
  await replaced(party, "receipt");
  const { invoiceSaleId } = await makeFullInvoice(
    venue.app,
    venue.cookie,
    await saleOf(venue, party.tabId),
  );

  ok(await payFor(party, "Soup"));

  expect(correctionsOf(invoiceSaleId)).toEqual(SOUP_ALONE);
  expect(await owedOn(party)).toBe("21.45");
});

it("a paid receipt given 5.00 back, then replaced: reopened and closed unchanged, it files nothing", async () => {
  const party = await printedAs("receipt");
  await fixture.payInCash(venue, party.tabId, "29.95");
  const receiptId = await saleOf(venue, party.tabId);
  const [cookie, [reason]] = await inTx(venue, async (tx) => [
    await adminTillCookie(tx, venue),
    await listAdjustmentReasons(tx),
  ]);
  const given = await giveBackBody(venue, cookie, receiptId, ask("goodwill", "5.00"), reason!.id);
  ok(await send(venue.app, cookie, "POST", `/api/transactions/${receiptId}/give-back`, given));
  expect(correctionsOf(receiptId).map(({ total }) => total)).toEqual([-500]);
  const replacementId = await replaced(party, "receipt");
  ok(await fixture.reopenInPlace(venue, party.tabId));

  ok(await closeUnchanged(party));

  expect(correctionsOf(replacementId)).toEqual([]);
});
