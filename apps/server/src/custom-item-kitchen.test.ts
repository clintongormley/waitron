import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { asc, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { kitchenStations, printJobs, products, workingOrderLines } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { setBuiltInRoleForTest } from "@waitron/identity/test/person-rows.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { createPrinter } from "@waitron/printing";
import { departments, setDepartmentSalePolicyField, setRoutingCell } from "@waitron/venue-service";
import { readBillEditState } from "./bill-editing.js";
import { createStation } from "./kitchen.js";
import { createLogger } from "./logger.js";
import { deleteStation } from "./station-delete.js";
import { attachPrinterToStation } from "./station-printers.js";
import {
  cashPayment,
  inTx,
  provisionBillVenue,
  send,
  type BillVenue,
} from "./testing/bill-venue.js";
import { printedLines } from "./testing/decode-ticket.js";
import { createTable } from "./testing/live-table.js";
import { offerProducts } from "./testing/zone-offers.js";
import { heldNoRouteLines, routingOnce } from "./working-order-kitchen-fire.js";
import "./errors.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

interface Venue {
  venue: BillVenue;
  zoneId: string;
  tarta: string;
  barId: string;
  barPrinterId: string;
  defaultId: string;
  defaultPrinterId: string;
}

async function printingStation(tx: Parameters<Parameters<typeof inTx>[1]>[0], stationId: string) {
  const printer = await createPrinter(tx, {
    name: `Paper ${randomUUID().slice(0, 8)}`,
    transport: "cloud_poll",
    pollId: `paper-${randomUUID()}`,
  });
  await attachPrinterToStation(tx, { stationId, printerId: printer.id });
  return printer.id;
}

/** A Counter with a printing Bar and a printing default station; the operator is a supervisor. */
async function counterVenue(): Promise<Venue> {
  const venue = await provisionBillVenue(suite.db);
  const made = await inTx(venue, async (tx) => {
    for (const { id } of await tx.select({ id: departments.id }).from(departments))
      await setDepartmentSalePolicyField(tx, id, "dining", "till_choice");
    const [tarta] = await tx
      .select({ id: products.id })
      .from(products)
      .where(eq(products.name, TORTE));
    const counter = await offerProducts(tx);
    const bar = await createStation(tx, { name: "Bar" });
    const [fallback] = await tx
      .select({ id: kitchenStations.id })
      .from(kitchenStations)
      .where(eq(kitchenStations.isDefault, true));
    await setBuiltInRoleForTest(tx, venue.operatorId, "supervisor");
    return {
      zoneId: counter.zoneId,
      tarta: counter.offerFor(tarta!.id),
      barId: bar.id,
      barPrinterId: await printingStation(tx, bar.id),
      defaultId: fallback!.id,
      defaultPrinterId: await printingStation(tx, fallback!.id),
    };
  });
  return { venue, ...made };
}

const custom = (makeAt: string | null = null, name = "Bottle of Albarino") => ({
  custom: { name, unitPriceGross: "24.50", takeawayRateBp: null },
  quantity: "1",
  makeAt,
});

async function park(v: Venue, lines: unknown[]) {
  const id = randomUUID();
  const answer = await send(v.venue.app, v.venue.cookie, "POST", "/api/working-orders", {
    id,
    dining: "eat_in",
    zoneId: v.zoneId,
    lines,
  });
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return id;
}

function linesOf(v: Venue, orderId: string) {
  return v.venue.db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, orderId))
    .orderBy(asc(workingOrderLines.lineNo));
}

/** The ticket items and kitchen print jobs of an order's lines. */
function kitchenOf(v: Venue, orderId: string) {
  return {
    items: v.venue.db.all<{ line_id: string; station_id: string }>(
      sql`select ti.working_order_line_id as line_id, ti.station_id from ticket_items ti
          join working_order_lines l on l.id = ti.working_order_line_id
          where l.working_order_id = ${orderId} order by l.line_no`,
    ),
    jobs: v.venue.db.all<{ print_job_id: string }>(
      sql`select kj.print_job_id from kitchen_print_job_lines kj
          join working_order_lines l on l.id = kj.working_order_line_id
          where l.working_order_id = ${orderId}`,
    ),
  };
}

async function pay(v: Venue, orderId: string) {
  const paid = await cashPayment(v.venue, v.venue.cookie, orderId, "100.00");
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
}

async function moveToTable(v: Venue, id: string): Promise<string> {
  const { id: tableId } = await inTx(v.venue, (tx) =>
    createTable(tx, { label: `Table ${randomUUID().slice(0, 8)}`, zoneId: v.venue.zoneId }),
  );
  const moved = await send(v.venue.app, v.venue.cookie, "POST", `/api/bills/${id}/move`, {
    to: { tableId },
    partyId: null,
    otherPartyId: null,
    expectedEdits: [await inTx(v.venue, (tx) => readBillEditState(tx, id))],
    submissionId: randomUUID(),
    allergy: { party: { answer: "none", guests: [] }, ticks: [] },
  });
  expect(moved.status, JSON.stringify(moved.json)).toBe(200);
  return (moved.json.billId as string | undefined) ?? id;
}

describe("a custom item in the kitchen", () => {
  it("Nowhere prints no ticket", async () => {
    const v = await counterVenue();
    const id = await park(v, [custom()]);
    await pay(v, id);
    const [line] = await linesOf(v, id);
    expect(line!.sentAt).not.toBeNull();
    expect(kitchenOf(v, id)).toEqual({ items: [], jobs: [] });
    const printers = (await v.venue.db.select().from(printJobs)).map((job) => job.printerId);
    expect(printers).not.toContain(v.defaultPrinterId);
    expect(printers).not.toContain(v.barPrinterId);
  });

  it("Nowhere prints no ticket and is not refused on a venue with no default station", async () => {
    const v = await counterVenue();
    await inTx(v.venue, (tx) => tx.update(kitchenStations).set({ isDefault: false }));
    const id = await park(v, [custom()]);
    await pay(v, id);
    const [line] = await linesOf(v, id);
    expect(line!.sentAt).not.toBeNull();
    expect(kitchenOf(v, id)).toEqual({ items: [], jobs: [] });
  });

  it("sent to the bar goes to the bar, under the typed name", async () => {
    const v = await counterVenue();
    const id = await park(v, [custom(v.barId, "Jug of sangria")]);
    await pay(v, id);
    const [line] = await linesOf(v, id);
    expect(kitchenOf(v, id).items).toEqual([{ line_id: line!.id, station_id: v.barId }]);
    const ticket = (await v.venue.db.select().from(printJobs))
      .filter((job) => job.printerId === v.barPrinterId)
      .flatMap((job) => printedLines(job.payload));
    expect(ticket, ticket.join("\n")).toContain("Jug of sangria × 1");
  });

  it("a deleted bar: its unsent custom line fires by normal routing, its menu line as today", async () => {
    const v = await counterVenue();
    const id = await park(v, [
      custom(v.barId),
      { menuItemId: v.tarta, quantity: "1", makeAt: v.barId },
    ]);
    await inTx(v.venue, (tx) => deleteStation(tx, v.barId));
    const [kept, tarta] = await linesOf(v, id);
    expect(kept!.makeAtStationId).toBe(v.barId);
    expect(tarta!.makeAtStationId).toBeNull();
    await pay(v, id);
    expect(kitchenOf(v, id).items).toEqual([
      { line_id: kept!.id, station_id: v.defaultId },
      { line_id: tarta!.id, station_id: v.defaultId },
    ]);
  });

  it("a custom line sent with no station to make it is named in the refusal, masked in the log", async () => {
    const v = await counterVenue();
    const id = await park(v, [custom(v.barId, "Cake for Mary Peterson")]);
    await inTx(v.venue, async (tx) => {
      await deleteStation(tx, v.barId);
      await tx.update(kitchenStations).set({ isDefault: false });
    });
    const logged: string[] = [];
    const app = v.venue.appWith({
      log: createLogger(
        (line) => logged.push(line),
        () => new Date(),
        () => "debug",
      ),
    });
    const { id: tableId } = await inTx(v.venue, (tx) =>
      createTable(tx, { label: `Table ${randomUUID().slice(0, 8)}`, zoneId: v.venue.zoneId }),
    );
    const refused = await send(app, v.venue.cookie, "POST", `/api/bills/${id}/move`, {
      to: { tableId },
      partyId: null,
      otherPartyId: null,
      expectedEdits: [await inTx(v.venue, (tx) => readBillEditState(tx, id))],
      submissionId: randomUUID(),
      allergy: { party: { answer: "none", guests: [] }, ticks: [] },
    });
    expect([refused.status, refused.json]).toEqual([
      409,
      { code: "station.no_default", params: { dishes: "Cake for Mary Peterson" } },
    ]);
    const line = logged.find((text) => text.includes('"event":"station.no_default"'));
    expect(line).toBeDefined();
    expect(line).not.toMatch(/Mary|Peterson/);
  });

  it("a Nowhere line on an order moved to a table is stamped sent, and its bill can be paid", async () => {
    const v = await counterVenue();
    const id = await park(v, [custom()]);
    const billId = await moveToTable(v, id);
    const [line] = await linesOf(v, billId);
    expect(line!.sentAt).not.toBeNull();
    expect(kitchenOf(v, billId)).toEqual({ items: [], jobs: [] });
    await pay(v, billId);
  });

  it("the Counter's payment of a basket whose only line is Nowhere files it, with no default station", async () => {
    const v = await counterVenue();
    await inTx(v.venue, (tx) => tx.update(kitchenStations).set({ isDefault: false }));
    const id = randomUUID();
    const paid = await send(
      v.venue.app,
      v.venue.cookie,
      "POST",
      `/api/working-orders/${id}/payments`,
      {
        submissionId: randomUUID(),
        kind: "share",
        shareOf: 1,
        method: "cash",
        tendered: "50.00",
        dining: "eat_in",
        basket: { zoneId: v.zoneId, lines: [custom()] },
      },
    );
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const [line] = await linesOf(v, id);
    expect(line!.sentAt).not.toBeNull();
    expect(kitchenOf(v, id)).toEqual({ items: [], jobs: [] });
    expect(
      v.venue.db.all<{ name: string; line_gross: number }>(
        sql`select sl.name, sl.line_gross from sale_lines sl
            join sales s on s.id = sl.sale_id where s.working_order_id = ${id}`,
      ),
    ).toEqual([{ name: "Bottle of Albarino", line_gross: 2450 }]);
    expect(
      v.venue.db.all<{ n: number }>(
        sql`select count(*) as n from verifactu_records r
            join sales s on s.id = r.sale_id where s.working_order_id = ${id}`,
      ),
    ).toEqual([{ n: 1 }]);
  });

  it("an unsent Nowhere line is a no-preparation line a send releases", async () => {
    const v = await counterVenue();
    const id = await park(v, [custom(), custom(v.barId, "Cava")]);
    const [nowhere] = await linesOf(v, id);
    const held = await inTx(v.venue, (tx) =>
      heldNoRouteLines(tx, id, "all", routingOnce(tx, new Date())),
    );
    expect(held.lines).toEqual([{ id: nowhere!.id, courseId: null }]);
  });

  it("a custom line held at an active station is not released when its product's route makes nothing", async () => {
    const v = await counterVenue();
    const id = await park(v, [custom(v.barId, "Cava")]);
    await inTx(v.venue, (tx) =>
      setRoutingCell(tx, { row: { kind: "all" }, zoneId: v.zoneId }, { kind: "no_preparation" }),
    );
    const held = await inTx(v.venue, (tx) =>
      heldNoRouteLines(tx, id, "all", routingOnce(tx, new Date())),
    );
    expect(held.lines).toEqual([]);
  });

  it("a menu dish held at an active station is not released when its route makes nothing; one with no station is", async () => {
    const v = await counterVenue();
    const id = await park(v, [
      { menuItemId: v.tarta, quantity: "1", makeAt: v.barId },
      { menuItemId: v.tarta, quantity: "1" },
    ]);
    const [, unchosen] = await linesOf(v, id);
    await inTx(v.venue, (tx) =>
      setRoutingCell(tx, { row: { kind: "all" }, zoneId: v.zoneId }, { kind: "no_preparation" }),
    );
    const held = await inTx(v.venue, (tx) =>
      heldNoRouteLines(tx, id, "all", routingOnce(tx, new Date())),
    );
    expect(held.lines).toEqual([{ id: unchosen!.id, courseId: null }]);
  });
});
