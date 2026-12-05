import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { deviceProfiles, withTransaction, workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { startManagementSession } from "@waitron/identity";
import { validateCapabilities } from "@waitron/layouts";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { venueFiscalSelection } from "@waitron/provisioning";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { ALL_MODULES } from "./modules.js";
import { mountVenueSettingsApi } from "./venue-settings-api.js";
import { readOrderRevision } from "./working-order-context.js";
import { inTx, partyRevisionOf, seatedWith, send } from "./testing/bill-venue.js";
import { RECIPIENT, deferredCloseVenue } from "./testing/deferred-close-fixture.js";
import { printOrderForTest } from "./testing/issue-order.js";
import { setOrderInvoiceChoice } from "./testing/order-writer-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import type { readDeferredCloseFacts } from "./deferred-close.js";
import "./errors.js";

type CloseFacts = NonNullable<Awaited<ReturnType<typeof readDeferredCloseFacts>>>;

const store = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

type Kit = Awaited<ReturnType<typeof deferredCloseVenue>>;

async function allowCloseDeferred(t: Kit): Promise<void> {
  await inTx(t.venue, async (tx) => {
    for (const profile of await tx.select().from(deviceProfiles))
      await tx
        .update(deviceProfiles)
        .set({ capabilities: [...validateCapabilities(profile.capabilities), "close-deferred"] })
        .where(eq(deviceProfiles.id, profile.id));
  });
}

/** A full invoice, delivered by email, whose guests left without paying. */
async function leftUnpaidFullInvoice(t: Kit): Promise<string> {
  const party = await seatedWith(t.venue, "House salad");
  await setOrderInvoiceChoice(t.venue.db, t.venue.backend, t.venue.cfg, party.tabId, {
    revision: await inTx(t.venue, (tx) => readOrderRevision(tx, party.tabId)),
    invoiceType: "F1",
    recipient: RECIPIENT,
  });
  await inTx(t.venue, (tx) =>
    tx
      .update(workingOrders)
      .set({
        invoiceDelivery: {
          medium: "email",
          recipient: "customer@example.com",
          personId: t.venue.operatorId,
        },
      })
      .where(eq(workingOrders.id, party.tabId)),
  );
  const partyRevision = await partyRevisionOf(t.venue, party.tabId);
  const departed = await send(
    t.venue.app,
    t.venue.cookie,
    "POST",
    `/api/parties/${party.partyId}/unpaid-departure`,
    {
      billId: party.tabId,
      expectedPartyRevision: partyRevision,
      reason: "Se marcharon",
      override: { personId: t.venue.adminId, pin: "1234" },
    },
  );
  expect(departed.status, JSON.stringify(departed.json)).toBe(200);
  return party.tabId;
}

describe("GET /api/bills/:id's close facts", () => {
  it("are read only by a device whose profile may close the bill as deferred", async () => {
    const t = await deferredCloseVenue(store.db);
    const billId = await leftUnpaidFullInvoice(t);

    const without = await send(t.venue.app, t.venue.cookie, "GET", `/api/bills/${billId}`);
    expect(without.status).toBe(200);
    expect(without.json).toMatchObject({
      workingOrderId: billId,
      collectionStatus: "left_without_paying",
      close: null,
    });

    await allowCloseDeferred(t);
    const withIt = await send(t.venue.app, t.venue.cookie, "GET", `/api/bills/${billId}`);
    expect(withIt.status).toBe(200);
    expect(withIt.json.close).toMatchObject({
      total: "12.00",
      invoiceType: "F1",
      recipient: { taxId: RECIPIENT.taxId, address: RECIPIENT.address },
      invoiceDelivery: { medium: "email", recipient: "customer@example.com" },
    });
  });

  it("are null for an issued bill whose guests have not left", async () => {
    const t = await deferredCloseVenue(store.db);
    await allowCloseDeferred(t);
    const party = await seatedWith(t.venue, "House salad");
    await printOrderForTest(
      {
        db: t.venue.db,
        backend: t.venue.backend,
        clock: t.venue.clock,
        admission: testTradingAdmission(),
      },
      t.venue.cfg,
      party.tabId,
      t.venue.operatorId,
    );

    const read = await send(t.venue.app, t.venue.cookie, "GET", `/api/bills/${party.tabId}`);
    expect(read.status).toBe(200);
    expect(read.json).toMatchObject({ collectionStatus: "waiting_for_payment", close: null });
  });
});

describe("GET /api/bills/:id, then close-deferred from what it read", () => {
  it("closes a left-unpaid full invoice from the read's values after the venue's language changed", async () => {
    const t = await deferredCloseVenue(store.db);
    await allowCloseDeferred(t);
    const billId = await leftUnpaidFullInvoice(t);
    const [stored] = t.venue.db.all<{ locale: string }>(
      sql`select locale from sales where working_order_id = ${billId}`,
    );
    expect(stored!.locale).toBe(t.venue.cfg.locale);
    expect(stored!.locale).not.toBe("gl-ES");

    const settings = new Hono();
    mountVenueSettingsApi(
      settings,
      { db: t.venue.db, fiscal: venueFiscalSelection(ALL_MODULES, "ES-common").contribution! },
      () => {},
    );
    const session = await withTransaction(t.venue.db, (tx) =>
      startManagementSession(tx, { method: "password", personId: t.venue.adminId }),
    );
    const changed = await send(
      settings,
      `${MANAGEMENT_COOKIE}=${session.token}`,
      "PUT",
      "/management-api/venue-languages",
      { receiptLanguage: { expected: stored!.locale, value: "gl-ES" } },
    );
    expect(changed.status, JSON.stringify(changed.json)).toBe(200);
    const read = await send(t.venue.app, t.venue.cookie, "GET", `/api/bills/${billId}`);
    expect(read.status).toBe(200);
    const facts = read.json.close as CloseFacts;
    expect(facts.receiptLanguage).toBe(stored!.locale);

    const answer = await send(
      t.venue.app,
      t.venue.cookie,
      "POST",
      `/api/working-orders/${billId}/close-deferred`,
      {
        submissionId: randomUUID(),
        expectedRevision: facts.revision,
        expectedEdit: read.json.edit,
        expectedTotal: facts.total,
        invoiceType: facts.invoiceType,
        recipient: facts.recipient,
        receiptLanguage: facts.receiptLanguage,
        delivery: facts.invoiceDelivery ?? null,
        partyFinish: null,
      },
    );

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({
      classification: "deferred_payment",
      workingOrderId: billId,
      total: "12.00",
    });
  });
});
