import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import { expect, it, vi } from "vitest";
import { listAdjustmentReasons } from "@waitron/adjustments";
import {
  billSetMenuCopies,
  orderDraftLines,
  orderDrafts,
  printJobs,
  subscribeToChanges,
  ticketItems,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { addProducts, createProduct, requireMenuRoot } from "@waitron/menu";
import { startManagementSession } from "@waitron/identity";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { listZoneOffers } from "@waitron/venue-service";
import { getBillBalance } from "./bill-balance.js";
import { mountMenuApi } from "./menu-api.js";
import { createTable } from "./testing/live-table.js";
import { inTx, provisionBillVenue, send, type BillVenue } from "./testing/bill-venue.js";
import { holdDiscount } from "./testing/bill-discounts.js";
import { observedDraftCommandBody } from "./testing/draft-command-fixture.js";
import { seedBillSetMenu, setMenuOnFullMenu } from "./testing/set-menu-bill-fixture.js";
import { addExtraList } from "./testing/working-order.test-support.js";
import { systemClock } from "./till-backend.js";

let venue: BillVenue;
let daily: Awaited<ReturnType<typeof setMenuOnFullMenu>>;
useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    daily = await inTx(venue, async (tx) => {
      const offer = await listZoneOffers(tx, venue.zoneId);
      const { id } = await createProduct(tx, {
        name: "Soup",
        categoryId: null,
        pricingUnit: "each",
        unitPrice: "5.00",
      });
      return setMenuOnFullMenu(tx, offer.menus.find(({ isDefault }) => isDefault)!.id, id);
    });
  },
});

async function request(method: string, path: string, body: unknown) {
  return send(
    venue.app,
    venue.cookie,
    method,
    path,
    await observedDraftCommandBody(venue.db, method, path, body),
  );
}

function quote({ partyId, tabId }: { partyId: string; tabId: string }) {
  return request("GET", `/api/parties/${partyId}/bills/${tabId}/draft-preview`, undefined);
}

async function draft(
  seeded: boolean,
  lines: unknown[] = [
    {
      setMenuId: daily.menuId,
      menuVersionId: daily.versionId,
      menuItemId: daily.menuItemId,
      quantity: "1",
    },
  ],
) {
  const table = await inTx(venue, (tx) =>
    createTable(tx, { zoneId: venue.zoneId, label: crypto.randomUUID() }),
  );
  const seated = await request("POST", `/api/tables/${table.id}/seat`, {});
  expect(seated.status).toBe(200);
  const { partyId, tabId, revision } = seated.json as {
    partyId: string;
    tabId: string;
    revision: number;
  };
  if (seeded) await inTx(venue, (tx) => seedBillSetMenu(tx, tabId, daily, 1));
  const saved = await request("PUT", `/api/parties/${partyId}/drafts`, {
    billId: tabId,
    draftId: null,
    revision: 0,
    lines,
  });
  expect(saved.status).toBe(200);
  const value = saved.json.draft as { id: string; revision: number; lines: { id: string }[] };
  return {
    partyId,
    tabId,
    draft: value,
    path: `/api/parties/${partyId}/drafts/${value.id}/submit`,
    body: {
      dining: "eat_in",
      submissionId: crypto.randomUUID(),
      draftRevision: value.revision,
      expectedPartyRevision: revision,
      allergy: { party: { answer: "none", guests: [] }, ticks: [] },
      groups: [{ lineIds: value.lines.map(({ id }) => id), release: "fire" }],
    },
  };
}

it("quotes a new set menu and its paid extra at the price Send places on the bill", async () => {
  const { copy, menuItemId, extra } = await inTx(venue, async (tx) => {
    const fullMenuId = daily.fullMenuId;
    const { id } = await createProduct(tx, {
      name: "Hake",
      categoryId: null,
      pricingUnit: "each",
      unitPrice: "20.00",
    });
    const extra = await addExtraList(tx, id, "Sauce", { price: "2.00" });
    await addProducts(tx, await requireMenuRoot(tx, fullMenuId), [id]);
    const copy = await setMenuOnFullMenu(tx, fullMenuId, id, "Hake menu");
    const { offers } = await listZoneOffers(tx, venue.zoneId);
    return {
      copy,
      extra,
      menuItemId: offers.find((offer) => offer.productId === id && offer.menuId === fullMenuId)!.id,
    };
  });
  const saved = await draft(false, [
    {
      menuItemId,
      menuVersionId: copy.versionId,
      quantity: "1",
      extras: [{ listId: extra.listId, picks: [{ productId: extra.productId, quantity: 1 }] }],
    },
  ]);
  const snapshot = async () => ({
    orders: await venue.db.select().from(workingOrders).where(eq(workingOrders.id, saved.tabId)),
    drafts: await venue.db.select().from(orderDrafts).where(eq(orderDrafts.id, saved.draft.id)),
    draftLines: await venue.db
      .select()
      .from(orderDraftLines)
      .where(eq(orderDraftLines.draftId, saved.draft.id)),
    lines: await venue.db
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, saved.tabId)),
    copies: await venue.db
      .select()
      .from(billSetMenuCopies)
      .where(eq(billSetMenuCopies.workingOrderId, saved.tabId)),
    changes: venue.db.execute(sql`select * from change_log`).rows,
    print: await venue.db.select().from(printJobs),
    kitchen: await venue.db.select().from(ticketItems),
  });
  const before = await snapshot();
  expect(before.lines).toEqual([]);
  expect(before.copies).toEqual([]);
  const changes = vi.fn();
  const unsubscribe = subscribeToChanges(changes);
  try {
    const result = await quote(saved);
    expect(result.status, JSON.stringify(result.json)).toBe(200);
    expect(result.json).toMatchObject({
      billId: saved.tabId,
      billRevision: before.orders[0]!.revision,
      draftId: saved.draft.id,
      draftRevision: saved.draft.revision,
      total: "16.00",
      exact: true,
      menus: [
        {
          key: expect.any(String),
          setMenuId: copy.menuId,
          menuVersionId: copy.versionId,
          charge: "14.00",
        },
      ],
      copies: [
        {
          setMenuId: copy.menuId,
          versionId: copy.versionId,
          name: "Hake menu",
          terms: { lines: [expect.any(Object)] },
        },
      ],
      lines: [
        {
          draftLineId: saved.draft.lines[0]!.id,
          portion: 0,
          charge: "0.00",
          extras: [{ charge: "2.00" }],
          setMenu: { key: expect.any(String), place: expect.any(Number) },
        },
      ],
    });
    expect(await snapshot()).toEqual(before);
    expect(changes).not.toHaveBeenCalled();
    const [menu] = result.json.menus as { key: string }[];
    expect(result.json.lines).toMatchObject([{ setMenu: { key: menu!.key, place: 0 } }]);
  } finally {
    unsubscribe();
  }

  const submitted = await request("POST", saved.path, saved.body);
  expect(submitted.status, JSON.stringify(submitted.json)).toBe(200);
  expect((await getBillBalance(venue, saved.tabId, { now: new Date() })).total).toBe("16.00");
  expect((await snapshot()).copies).toMatchObject([
    { setMenuId: copy.menuId, menuVersionId: copy.versionId },
  ]);
  const after = await quote(saved);
  expect(after.status, JSON.stringify(after.json)).toBe(200);
  const [menu] = after.json.menus as { key: string }[];
  expect(after.json).toMatchObject({
    draftId: null,
    draftRevision: null,
    total: "16.00",
    lines: [
      {
        lineId: expect.any(String),
        charge: "0.00",
        setMenu: { key: menu!.key, place: 0 },
        extras: [{ lineId: expect.any(String), charge: "2.00" }],
      },
    ],
  });
});

it("applies a held whole-bill discount to the two separately drafted portions", async () => {
  const saved = await draft(false, [
    {
      menuItemId: venue.offerFor("Small beer"),
      quantity: "1",
      slot: 1,
    },
    {
      menuItemId: venue.offerFor("Small beer"),
      quantity: "1",
      slot: 2,
    },
  ]);
  const id = await inTx(venue, async (tx) => {
    const [reason] = await listAdjustmentReasons(tx);
    return holdDiscount(
      tx,
      { reasonId: { complaint: reason!.id }, staffId: venue.operatorId },
      {
        workingOrderId: saved.tabId,
      },
    );
  });
  const result = await quote(saved);
  expect(result.status, JSON.stringify(result.json)).toBe(200);
  expect(result.json).toMatchObject({
    total: "5.40",
    discounts: [{ id, deduction: "0.60" }],
    lines: saved.draft.lines.map(({ id: draftLineId }) => ({
      draftLineId,
      portion: 0,
      charge: "3.00",
    })),
  });
  const sent = await request("POST", saved.path, saved.body);
  expect(sent.status, JSON.stringify(sent.json)).toBe(200);
  expect((await getBillBalance(venue, saved.tabId, { now: new Date() })).total).toBe("5.40");
});

it("refuses to quote a bill of a different party", async () => {
  const first = await draft(false, [{ menuItemId: venue.offerFor("Small beer"), quantity: "1" }]);
  const other = await draft(false, [{ menuItemId: venue.offerFor("Small beer"), quantity: "1" }]);
  const answer = await quote({ partyId: first.partyId, tabId: other.tabId });
  expect(answer).toMatchObject({ status: 409, json: { code: "bill.other_party" } });
});

it("accepts a saved set-menu dish and reports a placed group", async () => {
  const { path, body } = await draft(true);
  const result = await request("POST", path, body);
  expect(result.status).toBe(200);
  expect(result.json).toMatchObject({ draft: null, groups: [{ lineIds: [expect.any(String)] }] });
});

it("refuses to send a set-menu-only dish after the dashboard marks it sold out", async () => {
  const saved = await draft(true);
  const manager = await inTx(venue, async (tx) => {
    const [person] = await seedPersons(tx, { displayName: "Menu Manager", role: "manager" });
    return startManagementSession(tx, { personId: person!.id, method: "password" });
  });
  const dashboard = new Hono();
  mountMenuApi(
    dashboard,
    { clock: systemClock(), clockUnconfirmed: () => false, db: venue.db },
    () => {},
  );
  const changeAvailability = (available: boolean) =>
    dashboard.request("/management-api/products/availability", {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        cookie: `${MANAGEMENT_COOKIE}=${manager.token}`,
      },
      body: JSON.stringify({ productIds: [daily.productId], available }),
    });
  expect((await changeAvailability(false)).status).toBe(204);
  try {
    const result = await request("POST", saved.path, saved.body);
    expect(result.status).toBe(409);
    expect(result.json).toMatchObject({
      code: "product.unavailable",
      params: { productId: daily.productId },
    });
    expect(await quote(saved)).toEqual(result);
  } finally {
    expect((await changeAvailability(true)).status).toBe(204);
  }
});
