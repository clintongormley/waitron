import { seedVenueSettings } from "@waitron/db/testing/seed.js";
import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { drawerOpens, invoiceDeliveries, saleLines, sales } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { decimal } from "@waitron/shared";
import {
  inTx,
  provisionBillVenue,
  seatedWith,
  takeCashContribution,
  tendersOfBill,
} from "./testing/bill-venue.js";
import { scanTable } from "./testing/guest-scan.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { startOnlinePayment } from "./online-payment.js";
import "./errors.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

it("cash then online sends one itemised receipt", async () => {
  const db = suite.db;
  const venue = await provisionBillVenue(db);
  const { tableId, tabId: workingOrderId } = await seatedWith(venue, "Octopus");
  await takeCashContribution(venue, workingOrderId, "3.50");
  await inTx(venue, (tx) =>
    seedVenueSettings(tx, { defaultContentLanguage: "es", contentLanguages: ["es", "ca"] }),
  );
  const openings = await db.select().from(drawerOpens);
  const { ring, pass } = await scanTable(db, tableId);
  const request = {
    workingOrderId,
    submissionId: randomUUID(),
    applied: decimal("16.50"),
    tip: decimal("0.00"),
    receiptEmail: "payer@example.org",
    visit: { ring, pass, language: "ca-ES" },
  };
  const paid = { state: "paid" as const, checkoutId: randomUUID(), externalRef: randomUUID() };
  const pay = () =>
    startOnlinePayment(
      {
        db,
        backend: venue.backend,
        clock: venue.clock,
        admission: testTradingAdmission(),
        invoiceEmailAvailable: async () => true,
      },
      venue.cfg,
      request,
      {
        provider: "sumup",
        initiate: async () => paid,
        lookup: async () => paid,
        cancel: async () => "cancelled",
      },
      "https://example.org",
    );
  expect(await pay()).toEqual({ state: "paid" });
  expect(await pay()).toEqual({ state: "paid" });
  const receipts = await db.select().from(invoiceDeliveries);
  expect(receipts).toMatchObject([
    { medium: "email", recipient: request.receiptEmail, personId: null, status: "queued" },
  ]);
  const id = receipts[0]!.saleId;
  expect(await db.select().from(sales)).toMatchObject([
    { id, locale: "ca-ES", source: "customer", operatorId: null, deviceId: null },
  ]);
  expect(await db.select().from(saleLines)).toMatchObject([{ saleId: id, name: "Octopus" }]);
  expect(
    (await tendersOfBill(venue, workingOrderId)).sort((a, b) => a.amount - b.amount),
  ).toMatchObject([
    { method: "cash", amount: 350 },
    { method: "card", amount: 1650 },
  ]);
  expect(await db.select().from(drawerOpens)).toEqual(openings);
});
