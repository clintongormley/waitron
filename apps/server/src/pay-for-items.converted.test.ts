import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { taxpayer } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { createProduct } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { departments, setDepartmentSalePolicyField } from "@waitron/venue-service";
import { readBillEditState } from "./bill-editing.js";
import { inTx, seatedWith, send, statusOf, type Answer } from "./testing/bill-venue.js";
import { makeFullInvoice, saleOf } from "./testing/full-invoice-give-back.js";
import { provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import * as fixture from "./testing/split-after-print-fixture.js";
import { offerProducts, type ZoneOffers } from "./testing/zone-offers.js";
import "./errors.js";

/** Each dish's price; the Lemonade alone is charged 21% taken away, 10% eaten in. */
const PRICES = { Lemonade: "3.50", Soup: "6.00", Coffee: "1.45" } as const;
type Dish = keyof typeof PRICES;
type Dining = "takeaway" | "eat_in";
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
          takeawayVatRate: name === "Lemonade" ? "21.00" : "10.00",
        });
        productIds[name] = id;
      }
      offers = await offerProducts(tx, { zone: "tables" });
      await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, 28001 Madrid" });
      for (const { id } of await tx.select({ id: departments.id }).from(departments))
        await setDepartmentSalePolicyField(tx, id, "dining", "till_choice");
    });
  },
});

const post = (path: string, body: unknown, method = "POST"): Promise<Answer> =>
  send(venue.app, venue.cookie, method, path, body);

const editOf = (billId: string) => inTx(venue, (tx) => readBillEditState(tx, billId));

const ok = (answer: Answer) => expect(answer.status, JSON.stringify(answer.json)).toBe(200);

/** Pay for items of the bill's one `dish`. */
async function payFor(party: Party, dish: Dish, method: "cash" | "reader"): Promise<Answer> {
  const line = (await fixture.dishesOf(venue, party.tabId)).find(({ name }) => name === dish)!;
  const price = PRICES[dish];
  return post(`/api/working-orders/${party.tabId}/item-payments`, {
    submissionId: randomUUID(),
    picks: [{ lineId: line.id }],
    partyId: party.partyId,
    expectedPartyRevision: fixture.revisionOf(venue, party.partyId),
    expectedEdits: [await editOf(party.tabId)],
    applied: price,
    tip: "0.00",
    ...(method === "cash" ? { method, tendered: price } : { method: "card", entry: "reader" }),
  });
}

/** A printed bill of every dish whose Lemonade was then paid for by itself, its corrected receipt
 * since made a full invoice. */
async function madeFullAfterTheLemonadeLeft(dining: Dining) {
  const party = await seatedWith(venue);
  if (dining === "takeaway")
    ok(
      await post(
        `/api/working-orders/${party.tabId}/dining`,
        {
          dining,
          revision: await fixture.billRevisionOf(venue, party.tabId),
          expectedEdit: await editOf(party.tabId),
        },
        "PUT",
      ),
    );
  ok(
    await post(`/api/parties/${party.partyId}/groups`, {
      expectedEdit: await editOf(party.tabId),
      submissionId: randomUUID(),
      expectedPartyRevision: fixture.revisionOf(venue, party.partyId),
      groups: [
        {
          lines: Object.values(productIds).map((id) => ({
            menuItemId: offers.offerFor(id),
            quantity: "1",
          })),
          release: "fire",
        },
      ],
    }),
  );
  await fixture.printed(venue, party);
  ok(await payFor(party, "Lemonade", "cash"));
  const { invoiceSaleId } = await makeFullInvoice(
    venue.app,
    venue.cookie,
    await saleOf(venue, party.tabId),
  );
  return { party, invoiceId: invoiceSaleId };
}

/** Each correction filed against `invoiceId`: its total and VAT, and its lines. */
function correctionsOf(invoiceId: string) {
  return venue.db
    .all<{ id: string; total: number; vat: string }>(
      sql`select id, total, vat_breakdown as vat from sales
        where corrects_sale_id = ${invoiceId} order by rowid`,
    )
    .map(({ id, total, vat }) => ({
      total,
      vat: JSON.parse(vat) as unknown,
      lines: venue.db
        .all<{ name: string; quantity: number; gross: number }>(
          sql`select name, quantity, line_gross as gross from sale_lines
            where sale_id = ${id} order by line_no`,
        )
        .map(({ name, quantity, gross }) => [name, quantity, gross]),
    }));
}

const SOUP_ALONE = [
  {
    total: -600,
    vat: [{ rate: "10.00", base: "-5.45", tax: "-0.55" }],
    lines: [["Soup", -1000, -600]],
  },
];

describe("a receipt made a full invoice after one of its dishes left the bill", () => {
  it.each<[Dining, "cash" | "reader"]>([
    ["takeaway", "cash"],
    ["takeaway", "reader"],
    ["eat_in", "cash"],
  ])("%s, by %s: Pay for items names only the dish leaving now", async (dining, method) => {
    const { party, invoiceId } = await madeFullAfterTheLemonadeLeft(dining);

    const paid = await payFor(party, "Soup", method);

    ok(paid);
    expect(await statusOf(venue, paid.json.billId as string)).toBe("settled");
    expect(correctionsOf(invoiceId)).toEqual(SOUP_ALONE);
  });

  it.each<Dining>(["takeaway", "eat_in"])(
    "%s: reopened and closed unchanged, it files nothing",
    async (dining) => {
      const { party, invoiceId } = await madeFullAfterTheLemonadeLeft(dining);
      ok(await fixture.reopenInPlace(venue, party.tabId));
      const before = fixture.lastSaleRowid(venue);

      ok(
        await post(`/api/working-orders/${party.tabId}/close-reopened`, {
          how: "unchanged",
          expectedRevision: await fixture.billRevisionOf(venue, party.tabId),
        }),
      );

      expect(fixture.lastSaleRowid(venue)).toBe(before);
      expect(correctionsOf(invoiceId)).toEqual([]);
    },
  );
});
