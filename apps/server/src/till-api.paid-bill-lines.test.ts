import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { expect, it } from "vitest";
import { persons, workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { loginWithPin } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { BillSetMenuState } from "@waitron/shared";
import type { TabLine } from "./stored-order-lines.js";
import { mountTillApi } from "./till-api.js";
import { takeBillPayment } from "./testing/bill-payment-fixture.js";
import { inTx } from "./testing/party-venue.js";
import { sessionCookieForTest } from "./testing/session-device.js";
import {
  serveSpecBill,
  setupSetMenuSpecVenue,
  specBill,
  specDeps,
  type SpecVenue,
} from "./testing/set-menu-spec-fixture.js";

let spec: SpecVenue;
let app: Hono;
let cookie: string;

useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  setup: async (db) => {
    spec = await setupSetMenuSpecVenue(db);
    const { venue } = spec;
    const token = await inTx(venue, async (tx) => {
      const [admin] = await tx
        .select({ id: persons.id })
        .from(persons)
        .where(eq(persons.email, "owner@example.test"));
      const { deviceId } = venue.cfg.origin;
      return (await loginWithPin(tx, { deviceId, personId: admin!.id, pin: "1234" })).token;
    });
    cookie = await sessionCookieForTest(db, token);
    app = new Hono();
    mountTillApi(
      app,
      { ...specDeps(spec), cfg: venue.cfg, venueLocale: "es-ES", secureCookies: false },
      () => {},
    );
  },
});

async function get<T>(path: string) {
  const response = await app.request(path, { headers: { cookie } });
  return { status: response.status, json: (await response.json()) as T };
}

const readLines = (billId: string) =>
  get<{ lines: TabLine[]; revision: number; settled?: true }>(
    `/api/working-orders/${billId}/lines`,
  );

it("lists every dish placed in a set menu once the bill is paid in full, as before it was paid", async () => {
  const { venue } = spec;
  const { partyId, tabId } = await specBill(spec, "fire");
  await serveSpecBill(spec, partyId, tabId);
  const open = await readLines(tabId);
  expect(open.status).toBe(200);
  expect(open.json).not.toHaveProperty("settled");

  await takeBillPayment(
    specDeps(spec),
    venue.cfg,
    tabId,
    {
      submissionId: crypto.randomUUID(),
      kind: "share",
      shareOf: 1,
      applied: "72.00",
      tip: "0.00",
      method: "cash",
      tendered: "72.00",
    },
    venue.operator,
  );

  const bills = await get<
    { workingOrderId: string; status: string; revision: number; setMenus: BillSetMenuState }[]
  >(`/api/parties/${partyId}/bills`);
  const bill = bills.json.find(({ workingOrderId }) => workingOrderId === tabId)!;
  expect(bill.status).toBe("settled");
  expect(bill.setMenus.dishes).toHaveLength(8);

  const paid = await readLines(tabId);
  expect(paid.status).toBe(200);
  expect(paid.json.settled).toBe(true);
  expect(paid.json.revision).toBe(bill.revision);
  const nameOf = new Map(paid.json.lines.map((line) => [line.id, line.name]));
  expect(bill.setMenus.dishes.map(({ lineId }) => nameOf.get(lineId)).sort()).toEqual([
    "Hake",
    "Sea bass",
    "Sirloin",
    "Sirloin",
    "Soup",
    "Soup",
    "Soup",
    "Soup",
  ]);
  expect(paid.json.lines).toEqual(open.json.lines);
});

it("still refuses an abandoned, unknown or malformed bill", async () => {
  const { tabId } = await specBill(spec);
  await inTx(spec.venue, (tx) =>
    tx.update(workingOrders).set({ status: "abandoned" }).where(eq(workingOrders.id, tabId)),
  );
  for (const id of [tabId, crypto.randomUUID(), "not-a-bill"])
    expect(await readLines(id)).toEqual({
      status: 409,
      json: { error: { code: "tab.not_open", params: { tabId: id } } },
    });
});
