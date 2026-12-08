import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { receiptLabelsFor } from "@waitron/country-packs";
import { taxpayer } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readReceiptEmailDocument } from "./invoice-document.js";
import { layoutA4Invoice } from "./invoice-layout.js";
import { printed } from "./testing/advance-bills.js";
import { inTx, seatedWith, send } from "./testing/bill-venue.js";
import { CUSTOMER_TAX_ID, chooseFullInvoice } from "./testing/full-invoice-give-back.js";
import { provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import * as fixture from "./testing/split-after-print-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";
import { printedLines } from "./testing/decode-ticket.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import { formatReceipt } from "./receipt-ticket.js";
import "./errors.js";

let venue: OrderVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionOrderVenue(db);
    await inTx(venue, async (tx) => {
      await offerProducts(tx, { zone: "tables" });
      await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
    });
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
  },
});

const spanish = receiptLabelsFor("es-ES");

/** The one corrective of the bill's printed sale. */
async function correctiveOf(billId: string): Promise<string> {
  const corrections = await fixture.creditsOf(venue, (await fixture.invoiceOf(venue, billId)).id);
  expect(corrections).toHaveLength(1);
  return corrections[0]!.id;
}

/** The 80 mm ticket of `saleId`, one entry per printed row, in the venue's language or `locale`. */
async function roll(saleId: string, locale?: string): Promise<string[]> {
  const ticket = await inTx(venue, (tx) =>
    readTransactionReceipt(venue.backend, tx, venue.cfg, saleId),
  );
  return printed(locale === undefined ? ticket : { ...ticket, locale });
}

/** The dishes' customer-facing names, none of which a one-line document prints. */
const DISHES = /Valencian rice|Chulet/u;

/** The A4 page's texts of `saleId`, each row's cells joined by " | ", top to bottom. */
async function a4(saleId: string): Promise<string[]> {
  const copy = await inTx(venue, (tx) =>
    readReceiptEmailDocument(venue.backend, tx, venue.cfg, saleId),
  );
  const texts = layoutA4Invoice(copy)
    .flatMap((page) => page.elements)
    .flatMap((element) => (element.kind === "text" ? [element] : []));
  const rows = new Map<number, typeof texts>();
  for (const text of texts) rows.set(text.y, [...(rows.get(text.y) ?? []), text]);
  return [...rows.entries()]
    .sort(([one], [other]) => one - other)
    .map(([, row]) =>
      row
        .sort((one, other) => one.x - other.x)
        .map((text) => text.text)
        .join(" | "),
    );
}

it("Reopen bill on a ticket prints its corrective as one restaurant-service line, fully correcting it, on the 80 mm roll and A4", async () => {
  const party = await seatedWith(venue, "Seafood rice", "Steak");
  await fixture.printed(venue, party);
  const reopened = await fixture.split(venue, party.tabId, venue.cookie);
  expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
  const correctiveId = await correctiveOf(party.tabId);

  const lines = await roll(correctiveId);
  const heading = lines.indexOf(spanish.correctsInvoiceInFull);
  expect(heading, JSON.stringify(lines)).not.toBe(-1);
  const item = lines.indexOf(`${spanish.restaurantService} -60,00`);
  expect(lines.slice(item, item + 2), JSON.stringify(lines)).toEqual([
    `${spanish.restaurantService} -60,00`,
    "TOTAL -60,00 €",
  ]);
  expect(lines.join("\n")).not.toMatch(DISHES);

  const page = await a4(correctiveId);
  expect(page.join("\n")).toContain(spanish.correctsInvoiceInFull);
  expect(page).toContain(`${spanish.restaurantService} | -60,00 €`);
  expect(page.join("\n")).not.toMatch(DISHES);
});

it("Cancel with nothing served on a full invoice whose payment was given back prints its R1 as -1 restaurant service at its base, with its rate, under the customer, its words whole on 58 mm", async () => {
  const party = await seatedWith(venue, "Seafood rice", "Steak");
  await chooseFullInvoice(venue, party.tabId);
  // A payment given back in full makes Cancel file a corrective rather than a cancellation.
  const paymentId = await fixture.payInCash(venue, party.tabId, "5.00");
  const givenBack = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${party.tabId}/payments/${paymentId}/refunds`,
    {
      submissionId: randomUUID(),
      appliedAmount: "5.00",
      tipAmount: "0.00",
      reason: "Overcharged",
      override: { personId: venue.adminId, pin: "1234" },
    },
  );
  expect(givenBack.status, JSON.stringify(givenBack.json)).toBe(200);
  const ticket = await fixture.printBill(venue, party, party.tabId, true);
  expect(ticket.status, JSON.stringify(ticket.json)).toBe(200);
  const cancelled = await send(
    venue.app,
    venue.supervisorTill,
    "POST",
    `/api/working-orders/${party.tabId}/cancel`,
    { reason: "Wrong table" },
  );
  expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
  const correctiveId = await correctiveOf(party.tabId);
  const receipt = await inTx(venue, (tx) =>
    readTransactionReceipt(venue.backend, tx, venue.cfg, correctiveId),
  );
  expect(receipt.invoiceType).toBe("R1");

  // In English: the Spanish words wrap in the full invoice roll's narrow item column.
  const lines = await roll(correctiveId, "en-GB");
  const customer = lines.indexOf(`NIF: ${CUSTOMER_TAX_ID}`);
  const item = lines.indexOf("-1 Restaurant service 54.55 -54.55");
  expect(customer, JSON.stringify(lines)).not.toBe(-1);
  expect(item, JSON.stringify(lines)).toBeGreaterThan(customer);
  expect(lines.slice(item, item + 5)).toEqual([
    "-1 Restaurant service 54.55 -54.55",
    "Prices exclude VAT",
    "Taxable base 10% -€54.55",
    "VAT 10% -€5.45",
    "TOTAL -€60.00",
  ]);
  expect(lines).toContain("Fully corrects invoice");
  expect(lines.join("\n")).not.toMatch(DISHES);

  // «restauración» is wider than 58 mm's item column, so the row prints its figures below it.
  const narrow = printedLines(
    formatReceipt({
      result: receipt,
      issuer: receipt.issuer ?? { venueName: "Venue", nif: "B12345678" },
      receipt: {},
      invoiceLocale: receipt.locale,
      printer: { paperWidth: "58mm", resolution: "180dpi" },
    }),
  );
  const narrowItem = narrow.indexOf(` -1 ${spanish.restaurantService}`);
  expect(narrowItem, JSON.stringify(narrow)).not.toBe(-1);
  expect(narrow.slice(narrowItem, narrowItem + 3)).toEqual([
    ` -1 ${spanish.restaurantService}`,
    "                 54,55  -54,55",
    `    ${spanish.pricesExcludeVat}`,
  ]);

  const page = await a4(correctiveId);
  const row = page.findIndex((text) => text.startsWith(spanish.restaurantService));
  expect(page.findIndex((text) => text.includes(CUSTOMER_TAX_ID))).toBeLessThan(row);
  expect(page[row]).toBe(
    `${spanish.restaurantService} | -1 | 54,55 € | -54,55 € | 10\u00a0% | -60,00 €`,
  );
  expect(page.join("\n")).not.toMatch(DISHES);
});
