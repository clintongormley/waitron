import { workingOrders } from "@waitron/db";
import { seedDeviceProfiles } from "@waitron/db/testing/seed.js";
import { readBillEditState } from "./bill-editing.js";
import { observedTableActionBody } from "./testing/table-action-fixture.js";
import { observedMoveBillBody } from "./testing/move-bill-fixture.js";
import { observedBillActionBody } from "./testing/bill-action-fixture.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { sales, withTransaction, floorZones } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { loginWithPin } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  createDepartment,
  createServiceZone,
  setProfileServiceAccess,
} from "@waitron/venue-service";
import { DEVICE_COOKIE } from "./device-session.js";
import { issuancePass } from "./issuance-pass.js";
import { VENUE_SERVICE } from "./modules.js";
import { createTable } from "./testing/live-table.js";
import { enrolDeviceForTest } from "./testing/enrol.js";
import {
  inTx,
  provisionBillVenue,
  seatedWith,
  send,
  statusOf,
  type BillVenue,
} from "./testing/bill-venue.js";
import { BASIC_ACTIONS } from "./testing/session-device.js";
import { offerProducts } from "./testing/zone-offers.js";
import { SESSION_COOKIE } from "./till-session.js";
import { priceStoredOrderForIssuance } from "./stored-order-lines.js";
import { assignReceiptPrinter } from "./testing/receipt-printing-till.js";
import "./errors.js";

// A presented bill that moves with its party, or on its own to another table, takes the zone it
// now sits in, so a till limited to that zone may take its payment.
let venue: BillVenue;
/** The tables zone the venue seats at, in its own department. */
let terrace: string;
/** Another tables zone, in a department of its own. */
let indoor: string;
let indoorDepartment: string;
/** Tills whose profiles allow only the one zone. */
let terraceTill: string;
let indoorTill: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
  },
});

beforeAll(async () => {
  terrace = venue.zoneId;
  ({ indoor, indoorDepartment } = await inTx(venue, async (tx) => {
    const department = await createDepartment(tx, {
      name: "Interior",
      orderStart: "table",
    });
    const zone = await createServiceZone(tx, {
      name: "Interior",
      departmentId: department.id,
    });
    await offerProducts(tx, { zone: { zoneId: zone.id }, orderStart: "table" });
    return { indoor: zone.id, indoorDepartment: department.id };
  }));
  terraceTill = await zoneTill(terrace);
  indoorTill = await zoneTill(indoor);
});

async function departmentOf(zoneId: string): Promise<string> {
  const [row] = await inTx(venue, (tx) =>
    tx
      .select({ departmentId: floorZones.departmentId })
      .from(floorZones)
      .where(eq(floorZones.id, zoneId)),
  );
  return row!.departmentId;
}

/** A signed-in till whose profile serves `zoneId` alone and takes cash. */
async function zoneTill(zoneId: string): Promise<string> {
  const departmentId = await departmentOf(zoneId);
  const profileId = await inTx(venue, async (tx) => {
    const [profile] = await seedDeviceProfiles(tx, {
      name: `Solo ${randomUUID()}`,
      formFactor: "pos",
      capabilities: [...BASIC_ACTIONS, "print-receipt", "take-cash"],
    });
    await setProfileServiceAccess(tx, profile!.id, {
      departmentId,
      allowedZoneIds: [zoneId],
      startingZoneId: zoneId,
    });
    return profile!.id;
  });
  const device = await enrolDeviceForTest(venue.db, venue.cfg, {
    name: `Till ${randomUUID()}`,
    profileId,
  });
  await assignReceiptPrinter(venue.db, device.deviceId);
  const session = await withTransaction(venue.db, (tx) =>
    loginWithPin(tx, { deviceId: device.deviceId, personId: venue.operatorId, pin: "5555" }),
  );
  return `${SESSION_COOKIE}=${session.token}; ${DEVICE_COOKIE}=${device.deviceId}.${device.token}`;
}

async function post(path: string, body: unknown, cookie = venue.cookie) {
  const place = /^\/api\/working-orders\/([^/]+)\/place$/.exec(path);
  if (place !== null && body !== null && typeof body === "object")
    body = { expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, place[1]!)), ...body };
  return send(
    venue.app,
    cookie,
    "POST",
    path,
    await observedTableActionBody(venue.db, path, await observedMoveBillBody(venue.db, path, body)),
  );
}

function revisionOf(partyId: string): number {
  return venue.db.all<{ revision: number }>(
    sql`select revision from parties where id = ${partyId}`,
  )[0]!.revision;
}

function partyOf(billId: string): string {
  return venue.db.all<{ party_id: string }>(
    sql`select party_id from working_orders where id = ${billId}`,
  )[0]!.party_id;
}

async function freeTable(zoneId: string): Promise<string> {
  return (
    await inTx(venue, (tx) => createTable(tx, { label: `M-${randomUUID().slice(0, 8)}`, zoneId }))
  ).id;
}

async function contextOf(billId: string) {
  const [row] = await inTx(venue, (tx) =>
    tx
      .select({
        zoneId: workingOrders.zoneId,
        departmentId: workingOrders.departmentId,
        serviceMode: workingOrders.serviceMode,
      })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId)),
  );
  return row;
}

async function indoorContext() {
  const context = await inTx(venue, (tx) => VENUE_SERVICE.resolveZoneContext(tx, indoor));
  return { zoneId: indoor, departmentId: indoorDepartment, serviceMode: context.serviceMode };
}

async function presentedSplit(...names: string[]) {
  const anna = await seatedWith(venue, "Small beer", ...names);
  const split = await post(
    `/api/bills/${anna.tabId}/move-dishes`,
    await observedBillActionBody(venue.db, `/api/bills/${anna.tabId}/move-dishes`, {
      lineIds: venue.db
        .all<{ id: string }>(
          sql`select id from working_order_lines where working_order_id = ${anna.tabId}
              order by line_no`,
        )
        .slice(1)
        .map((row) => row.id),
      toBillId: null,
      expectedPartyRevision: anna.revision,
    }),
  );
  expect(split.status).toBe(200);
  const presented = split.json.billId as string;
  const placed = await post(`/api/working-orders/${presented}/place`, {});
  expect(placed).toMatchObject({ status: 200, json: { status: "placed" } });
  return { anna, presented };
}

function moveParty(partyId: string, toTableId: string) {
  return post(`/api/parties/${partyId}/move`, {
    toTableId,
    expectedPartyRevision: revisionOf(partyId),
    otherPartyId: null,
  });
}

function moveBill(billId: string, tableId: string) {
  const from = partyOf(billId);
  const holder = venue.db.all<{ party_id: string }>(
    sql`select party_id from party_tables where table_id = ${tableId} and left_at is null`,
  )[0]?.party_id;
  return post(`/api/bills/${billId}/move`, {
    to: { tableId },
    expectedPartyRevision: revisionOf(from),
    ...(holder === undefined
      ? { otherPartyId: null }
      : { otherPartyId: holder, expectedOtherPartyRevision: revisionOf(holder) }),
  });
}

function payInCash(billId: string, amount: string, cookie = venue.cookie) {
  return post(
    `/api/working-orders/${billId}/payments`,
    {
      submissionId: randomUUID(),
      kind: "share",
      shareOf: 1,
      method: "cash",
      tendered: amount,
      applied: amount,
      tip: "0.00",
    },
    cookie,
  );
}

const notAllowed = (zoneId: string) => ({
  status: 403,
  json: { code: "service_zone.not_allowed", params: { zoneId } },
});

describe("a presented bill moving with its party", () => {
  it("takes the new zone, its department and its service mode, so the new zone's till takes its payment and the old one's is refused", async () => {
    const { anna, presented } = await presentedSplit("Tarta");
    expect(await contextOf(presented)).toMatchObject({ zoneId: terrace });

    const moved = await moveParty(anna.partyId, await freeTable(indoor));

    expect(moved.status).toBe(200);
    expect(await contextOf(presented)).toEqual(await indoorContext());
    expect(await statusOf(venue, presented)).toBe("placed");
    expect(await payInCash(presented, "18.00", terraceTill)).toMatchObject(notAllowed(indoor));
    expect(await payInCash(presented, "18.00", indoorTill)).toMatchObject({ status: 200 });
    expect(await statusOf(venue, presented)).toBe("settled");
  });

  it("moves the open bill made at seating with it, while a settled bill keeps the zone it was paid in", async () => {
    const { anna, presented } = await presentedSplit("Tarta");
    expect((await payInCash(presented, "18.00")).status).toBe(200);
    expect(await statusOf(venue, presented)).toBe("settled");

    const moved = await moveParty(anna.partyId, await freeTable(indoor));

    expect(moved.status).toBe(200);
    expect(await contextOf(anna.tabId)).toEqual(await indoorContext());
    expect(await contextOf(presented)).toMatchObject({
      zoneId: terrace,
      departmentId: await departmentOf(terrace),
    });
  });

  it("files the same lines, total and VAT after the move as an unmoved presented bill", async () => {
    const { anna, presented } = await presentedSplit("Tarta", "Octopus");
    const control = await presentedSplit("Tarta", "Octopus");
    const priced = () =>
      inTx(venue, async (tx) =>
        issuancePass(tx, presented, await priceStoredOrderForIssuance(tx, presented)),
      );
    const before = await priced();

    expect((await moveParty(anna.partyId, await freeTable(indoor))).status).toBe(200);

    expect(await contextOf(presented)).toMatchObject({ zoneId: indoor });
    expect(await priced()).toEqual(before);
    expect((await payInCash(presented, "38.00", indoorTill)).status).toBe(200);
    expect((await payInCash(control.presented, "38.00")).status).toBe(200);
    const filed = async (billId: string) => {
      const [sale] = await inTx(venue, (tx) =>
        tx
          .select({ total: sales.total, vatBreakdown: sales.vatBreakdown })
          .from(sales)
          .where(eq(sales.workingOrderId, billId)),
      );
      return sale;
    };
    expect(await filed(presented)).toEqual(await filed(control.presented));
    expect((await filed(presented))!.total).toBe(3800);
    expect((await filed(presented))!.vatBreakdown).toHaveLength(1);
  });
});

describe("a presented bill moved on its own", () => {
  it("takes the zone of another party's table it joins", async () => {
    const { presented } = await presentedSplit("Tarta");
    const lewisTable = await freeTable(indoor);
    expect((await post(`/api/tables/${lewisTable}/seat`, {})).status).toBe(200);

    const moved = await moveBill(presented, lewisTable);

    expect(moved.status).toBe(200);
    expect(await statusOf(venue, presented)).toBe("placed");
    expect(await contextOf(presented)).toEqual(await indoorContext());
    expect(await payInCash(presented, "18.00", indoorTill)).toMatchObject({ status: 200 });
  });

  it("takes the zone of a free table it opens a party at", async () => {
    const { presented } = await presentedSplit("Tarta");

    const moved = await moveBill(presented, await freeTable(indoor));

    expect(moved.status).toBe(200);
    expect(await statusOf(venue, presented)).toBe("placed");
    expect(await contextOf(presented)).toEqual(await indoorContext());
    expect(await payInCash(presented, "18.00", terraceTill)).toMatchObject(notAllowed(indoor));
  });
});
