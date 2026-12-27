import { setMadeHere } from "./testing/made-here-fixture.js";
import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import { beforeAll, describe, expect, it } from "vitest";
import {
  kitchenPrintJobLines,
  kitchenPrintJobs,
  printJobs,
  printers,
  ticketItems,
  withTransaction,
  workingOrderLines,
} from "@waitron/db";
import type { Database, Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedDevice, seedDeviceProfiles } from "@waitron/db/testing/seed.js";
import { createProduct, writeContentLanguages } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { createPrinter, updatePrinter } from "@waitron/printing";
import type { OriginConfig } from "./trading-context.js";

import { createStation, updateStation } from "./kitchen.js";
import { createPairingMode } from "./pairing-mode.js";
import { mountPrintApi } from "./print-api.js";
import { sessionHolding } from "./testing/session-holding.js";
import { reprintOrderTickets } from "./kitchen-ticket-reprint.js";
import { enqueueKitchenTickets } from "./kitchen-ticket-enqueue.js";
import { setStationPrinting } from "./testing/station-printing.js";

import { submitGroups } from "./testing/group-submit-fixture.js";
import { seatTable } from "./parties.js";
import { createTable } from "./testing/live-table.js";
import { cancelLine, ensureOperator } from "./testing/cancel-line.js";
import { OPERATOR } from "./testing/party-venue.js";
import { attachPrinterToStation, replaceStationPrinters } from "./station-printers.js";
import { commandNames, opensDrawer, printedLines } from "./testing/decode-ticket.js";
import {
  fireNewOrder,
  setupSplitExtrasVenue,
  setupVenue,
  useSplitExtrasDb,
} from "./testing/split-extras-venue.js";
import { offerProducts, routeProductTo } from "./testing/zone-offers.js";
import "./errors.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
let db: Database;
beforeAll(() => {
  db = suite.db;
  useSplitExtrasDb(db);
});

async function makePrinter(tx: Transaction, name: string): Promise<string> {
  const { id } = await createPrinter(tx, {
    name,
    transport: "cloud_poll",
    pollId: `poll-${randomUUID()}`,
  });
  return id;
}

async function makeDish(tx: Transaction, name: string, stationId: string): Promise<string> {
  const { id } = await createProduct(tx, {
    categoryId: null,
    name,
    pricingUnit: "each",
    unitPrice: "1.50",
  });
  await routeProductTo(tx, id, stationId);
  return id;
}

/**
 * Three stations, named so their name order is X, Y, Z: X (Cold, dish Salad), Y (Grill, dish Steak)
 * and Z (Pastry, dish Tart), each with a printer of its own (PX, PY, PZ).
 */
async function threeStations(tx: Transaction) {
  const x = await createStation(tx, { name: "Cold", isDefault: true });
  const y = await createStation(tx, { name: "Grill" });
  const z = await createStation(tx, { name: "Pastry" });
  const px = await makePrinter(tx, "PX");
  const py = await makePrinter(tx, "PY");
  const pz = await makePrinter(tx, "PZ");
  await attachPrinterToStation(tx, { stationId: x.id, printerId: px });
  await attachPrinterToStation(tx, { stationId: y.id, printerId: py });
  await attachPrinterToStation(tx, { stationId: z.id, printerId: pz });
  const salad = await makeDish(tx, "Salad", x.id);
  const steak = await makeDish(tx, "Steak", y.id);
  const tart = await makeDish(tx, "Tart", z.id);
  return { x: x.id, y: y.id, z: z.id, px, py, pz, salad, steak, tart };
}

const line = (productId: string) => ({ productId, quantity: "1" });

/** The send's print jobs in the order they were queued, each with the stations and lines it links. */
async function sentJobs(tx: Transaction) {
  const jobs = await tx
    .select({ id: printJobs.id, printerId: printJobs.printerId, payload: printJobs.payload })
    .from(printJobs);
  const ids = jobs.map((job) => job.id);
  const links = await tx
    .select({ printJobId: kitchenPrintJobs.printJobId, stationId: kitchenPrintJobs.stationId })
    .from(kitchenPrintJobs)
    .where(inArray(kitchenPrintJobs.printJobId, ids));
  const lines = await tx
    .select({
      printJobId: kitchenPrintJobLines.printJobId,
      lineId: kitchenPrintJobLines.workingOrderLineId,
    })
    .from(kitchenPrintJobLines)
    .where(inArray(kitchenPrintJobLines.printJobId, ids));
  return jobs.map((job) => ({
    ...job,
    printed: printedLines(job.payload),
    stationIds: links
      .filter((link) => link.printJobId === job.id)
      .map((link) => link.stationId)
      .sort(),
    lineCount: lines.filter((row) => row.printJobId === job.id).length,
  }));
}

/**
 * Seats a table on a venue that prints held groups in advance and submits `groups` for it, each a
 * fired or held group of one of each product. Answers the table's bill.
 */
async function seatAndSubmit(
  tx: Transaction,
  cfg: OriginConfig,
  groups: { release: "fire" | "hold"; productIds: string[] }[],
): Promise<string> {
  await ensureOperator(tx, OPERATOR);
  await setStationPrinting(tx, { printHeldWork: true });
  const offers = await offerProducts(tx, { zone: "tables" });
  const { id: tableId } = await createTable(tx, { label: "Table 7", zoneId: offers.zoneId });
  const { partyId, tabId, revision } = await seatTable(tx, cfg, {
    tableId,
    guestCount: 2,
    operatorId: OPERATOR,
  });
  await submitGroups(tx, cfg, partyId, {
    allergy: { party: { answer: "none", guests: [] }, ticks: [] },
    submissionId: randomUUID(),
    expectedPartyRevision: revision,
    operatorId: OPERATOR,
    groups: groups.map(({ release, productIds }) => ({
      release,
      lines: productIds.map((productId) => ({
        menuItemId: offers.offerFor(productId),
        quantity: "1",
      })),
    })),
  });
  return tabId;
}

function onPrinter<T extends { printerId: string }>(jobs: T[], printerId: string): T {
  const own = jobs.filter((job) => job.printerId === printerId);
  expect(own).toHaveLength(1);
  return own[0]!;
}

it.each(["Cold", "Pastry", "both"])(
  "A1378 shared FIRE labels only %s recorded sections",
  async (recorded) => {
    const { cfg } = await setupVenue();
    const result = await withTransaction(db, async (tx) => {
      await writeContentLanguages(tx, { defaultLanguage: "en", languages: ["en", "es"] });
      const venue = await threeStations(tx);
      const shared = await makePrinter(tx, "Shared FIRE");
      for (const id of [venue.x, venue.z])
        await attachPrinterToStation(tx, { stationId: id, printerId: shared });
      const orderId = await fireNewOrder(tx, cfg, [line(venue.salad), line(venue.tart)]);
      const fired = await tx
        .select({
          workingOrderLineId: ticketItems.workingOrderLineId,
          stationId: ticketItems.stationId,
        })
        .from(ticketItems)
        .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
        .where(eq(workingOrderLines.workingOrderId, orderId));
      const before = new Set((await sentJobs(tx)).map((job) => job.id));
      const heldPaper = new Set(
        recorded === "both" ? [venue.x, venue.z] : [recorded === "Cold" ? venue.x : venue.z],
      );
      await enqueueKitchenTickets(
        tx,
        cfg,
        orderId,
        fired.map((item) => ({ ...item, stationId: item.stationId! })),
        { fire: { heldPaper } },
      );
      return { shared, jobs: (await sentJobs(tx)).filter((job) => !before.has(job.id)) };
    });
    const paper = onPrinter(result.jobs, result.shared).printed;
    expect(paper[0]).toMatch(/^Order 1 +\d\d:\d\d$/);
    expect(paper.slice(1)).toEqual([
      "Cold",
      ...(recorded === "Pastry" ? [] : ["*** FIRE ***"]),
      "Salad × 1",
      "Pastry",
      ...(recorded === "Cold" ? [] : ["*** FIRE ***"]),
      "Tart × 1",
      "",
    ]);
  },
);

describe("a printer shared by several stations", () => {
  it("prints one ticket per send, with a section for each of its stations in this send", async () => {
    const { cfg } = await setupVenue();
    const result = await withTransaction(db, async (tx) => {
      const venue = await threeStations(tx);
      const p = await makePrinter(tx, "P");
      await attachPrinterToStation(tx, {
        stationId: venue.y,
        printerId: p,
      });
      await attachPrinterToStation(tx, {
        stationId: venue.z,
        printerId: p,
      });
      await fireNewOrder(tx, cfg, [line(venue.salad), line(venue.steak), line(venue.tart)]);
      return { venue, p, jobs: await sentJobs(tx) };
    });
    const { venue, p, jobs } = result;

    expect(jobs).toHaveLength(4);
    const shared = onPrinter(jobs, p);
    expect(shared.printed[0]).toMatch(/^Order 1 +\d\d:\d\d$/);
    const sections = shared.printed.slice(1);
    expect(sections).toEqual(["Grill", "Steak × 1", "Pastry", "Tart × 1", ""]);
    expect(shared.stationIds).toEqual([venue.y, venue.z].sort());
    expect(shared.lineCount).toBe(2);

    expect(onPrinter(jobs, venue.px).printed.join("\n")).toContain("Salad × 1");
    expect(onPrinter(jobs, venue.py).printed[0]).toMatch(/^Order 1 · Grill +\d\d:\d\d$/);
    expect(onPrinter(jobs, venue.py).printed.join("\n")).not.toContain("Tart");
    expect(onPrinter(jobs, venue.pz).printed[0]).toMatch(/^Order 1 · Pastry +\d\d:\d\d$/);
    expect(onPrinter(jobs, venue.pz).printed.join("\n")).not.toContain("Steak");

    const order = jobs.map((job) => job.printerId);
    expect(order.indexOf(venue.px)).toBeLessThan(order.indexOf(p));
    expect(order.indexOf(p)).toBeLessThan(order.indexOf(venue.pz));
  });

  it("prints one ticket with every station's section on a printer every station uses", async () => {
    const { cfg } = await setupVenue();
    const result = await withTransaction(db, async (tx) => {
      const venue = await threeStations(tx);
      const everywhere = await makePrinter(tx, "Everywhere");
      for (const stationId of [venue.x, venue.y, venue.z]) {
        await attachPrinterToStation(tx, {
          stationId,
          printerId: everywhere,
        });
      }
      await fireNewOrder(tx, cfg, [line(venue.salad), line(venue.steak), line(venue.tart)]);
      return { venue, everywhere, jobs: await sentJobs(tx) };
    });
    const { venue, everywhere, jobs } = result;

    expect(jobs).toHaveLength(4);
    const shared = onPrinter(jobs, everywhere);
    expect(shared.printed[0]).toMatch(/^Order 1 +\d\d:\d\d$/);
    expect(shared.printed.slice(1)).toEqual([
      "Cold",
      "Salad × 1",
      "Grill",
      "Steak × 1",
      "Pastry",
      "Tart × 1",
      "",
    ]);
    expect(shared.stationIds).toEqual([venue.x, venue.y, venue.z].sort());
    expect(shared.lineCount).toBe(3);
  });

  it("prints every station's dishes on a printer put on every station through the route", async () => {
    const { cfg } = await setupVenue();
    const { venue, pass } = await withTransaction(db, async (tx) => {
      const venue = await threeStations(tx);
      const pass = await makePrinter(tx, "Pass");
      await attachPrinterToStation(tx, { stationId: venue.x, printerId: pass });
      return { venue, pass };
    });
    const { cookie } = await sessionHolding(db, ["hardware.manage", "venue.configure"]);
    const app = new Hono();
    mountPrintApi(
      app,
      {
        db,
        cfg,
        pairingMode: createPairingMode(),
        readMembership: async () => null,
        readInvoiceDocument: () => Promise.reject(new Error("No invoice is read here")),
        layOutSaleReceipt: () => Promise.reject(new Error("No receipt is laid out here")),
        venueLocale: "es-ES",
      },
      () => {},
    );

    const res = await app.request(`/management-api/printers/${pass}/stations`, {
      method: "POST",
      headers: { cookie },
    });
    expect(res.status).toBe(204);

    const jobs = await withTransaction(db, async (tx) => {
      await fireNewOrder(tx, cfg, [line(venue.salad), line(venue.steak), line(venue.tart)]);
      return sentJobs(tx);
    });
    const ticket = onPrinter(jobs, pass);
    expect(ticket.printed.slice(1)).toEqual([
      "Cold",
      "Salad × 1",
      "Grill",
      "Steak × 1",
      "Pastry",
      "Tart × 1",
      "",
    ]);
    expect(ticket.stationIds).toEqual([venue.x, venue.y, venue.z].sort());
    expect(ticket.lineCount).toBe(3);
  });

  it("prints the plain station ticket when only one of its stations is in the send", async () => {
    const { cfg } = await setupVenue();
    const result = await withTransaction(db, async (tx) => {
      const venue = await threeStations(tx);
      const p = await makePrinter(tx, "P");
      await attachPrinterToStation(tx, {
        stationId: venue.y,
        printerId: p,
      });
      await attachPrinterToStation(tx, {
        stationId: venue.z,
        printerId: p,
      });
      await fireNewOrder(tx, cfg, [line(venue.steak)]);
      return { venue, p, jobs: await sentJobs(tx) };
    });
    const { venue, p, jobs } = result;

    expect(jobs).toHaveLength(2);
    const shared = onPrinter(jobs, p);
    // PY prints Grill's station ticket alone, at the same layout, so equal bytes mean P printed it.
    expect(
      Buffer.from(shared.payload!).equals(Buffer.from(onPrinter(jobs, venue.py).payload!)),
    ).toBe(true);
    expect(shared.printed[0]).toMatch(/^Order 1 · Grill +\d\d:\d\d$/);
    expect(shared.stationIds).toEqual([venue.y]);
  });

  it("prints one ticket on each of two shared printers of different widths", async () => {
    const { cfg } = await setupVenue();
    const result = await withTransaction(db, async (tx) => {
      const venue = await threeStations(tx);
      const wide = await makePrinter(tx, "Wide");
      const narrow = await makePrinter(tx, "Narrow");
      await updatePrinter(tx, narrow, { paperWidth: "58mm" });
      for (const printerId of [wide, narrow]) {
        await attachPrinterToStation(tx, {
          stationId: venue.y,
          printerId,
        });
        await attachPrinterToStation(tx, {
          stationId: venue.z,
          printerId,
        });
      }
      await fireNewOrder(tx, cfg, [line(venue.steak), line(venue.tart)]);
      return { venue, wide, narrow, jobs: await sentJobs(tx) };
    });
    const { venue, wide, narrow, jobs } = result;

    expect(jobs).toHaveLength(4);
    const wideJob = onPrinter(jobs, wide);
    const narrowJob = onPrinter(jobs, narrow);
    expect(Buffer.from(wideJob.payload!).equals(Buffer.from(narrowJob.payload!))).toBe(false);
    for (const job of [wideJob, narrowJob]) {
      expect(job.printed[0]).toMatch(/^Order 1 +\d\d:\d\d$/);
      expect(job.printed.slice(1)).toEqual(["Grill", "Steak × 1", "Pastry", "Tart × 1", ""]);
      expect(job.stationIds).toEqual([venue.y, venue.z].sort());
    }
  });

  it("lists only the dishes of stations not on the ticket when one of its stations shows the rest of the order", async () => {
    const { cfg } = await setupVenue();
    cfg.locale = "en-GB";
    const result = await withTransaction(db, async (tx) => {
      const venue = await threeStations(tx);
      await updateStation(tx, venue.y, { showsRestOfOrder: true });
      const p = await makePrinter(tx, "P");
      await attachPrinterToStation(tx, {
        stationId: venue.y,
        printerId: p,
      });
      await attachPrinterToStation(tx, {
        stationId: venue.z,
        printerId: p,
      });
      await fireNewOrder(tx, cfg, [line(venue.salad), line(venue.steak), line(venue.tart)]);
      return { venue, p, jobs: await sentJobs(tx) };
    });
    const { venue, p, jobs } = result;

    const shared = onPrinter(jobs, p);
    expect(shared.printed.slice(1)).toEqual([
      "Grill",
      "Steak × 1",
      "Pastry",
      "Tart × 1",
      "-- Also on this order --",
      "Salad × 1 — Cold",
      "",
    ]);
    // Grill's own printer still lists every other station's dish, Pastry's lists none.
    const grillText = onPrinter(jobs, venue.py).printed.join("\n");
    expect(grillText).toContain("Salad × 1 — Cold");
    expect(grillText).toContain("Tart × 1 — Pastry");
    expect(onPrinter(jobs, venue.pz).printed.join("\n")).not.toContain("Also on this order");
  });
});

describe("a printer shared by several stations, on the rest of the order", () => {
  it("prints the rest of the order when only the ticket's second station shows it", async () => {
    const { cfg } = await setupVenue();
    cfg.locale = "en-GB";
    const result = await withTransaction(db, async (tx) => {
      const venue = await threeStations(tx);
      await updateStation(tx, venue.z, { showsRestOfOrder: true });
      const p = await makePrinter(tx, "P");
      await attachPrinterToStation(tx, {
        stationId: venue.y,
        printerId: p,
      });
      await attachPrinterToStation(tx, {
        stationId: venue.z,
        printerId: p,
      });
      await fireNewOrder(tx, cfg, [line(venue.salad), line(venue.steak), line(venue.tart)]);
      return { venue, p, jobs: await sentJobs(tx) };
    });
    const { venue, p, jobs } = result;

    expect(onPrinter(jobs, p).printed.slice(1)).toEqual([
      "Grill",
      "Steak × 1",
      "Pastry",
      "Tart × 1",
      "-- Also on this order --",
      "Salad × 1 — Cold",
      "",
    ]);
    expect(onPrinter(jobs, venue.py).printed.join("\n")).not.toContain("Also on this order");
  });

  // The reprint's HOLD part leaves the rest of the order to the fired part. Z is fired, Y is not, and
  // only Y shows the rest of the order: Y's own HOLD ticket prints it, the combined one does not.
  it("leaves the rest of the order off a combined HOLD reprint when any of its stations has fired work", async () => {
    const { cfg } = await setupVenue();
    cfg.locale = "en-GB";
    const result = await withTransaction(db, async (tx) => {
      const venue = await threeStations(tx);
      await updateStation(tx, venue.y, { showsRestOfOrder: true });
      const p = await makePrinter(tx, "P");
      await attachPrinterToStation(tx, {
        stationId: venue.y,
        printerId: p,
      });
      await attachPrinterToStation(tx, {
        stationId: venue.z,
        printerId: p,
      });
      const tabId = await seatAndSubmit(tx, cfg, [
        { release: "fire", productIds: [venue.salad, venue.tart] },
        { release: "hold", productIds: [venue.steak, venue.tart] },
      ]);
      const before = (await sentJobs(tx)).length;
      await reprintOrderTickets(tx, cfg, tabId);
      return { venue, p, reprints: (await sentJobs(tx)).slice(before) };
    });
    const { venue, p, reprints } = result;

    const shared = onPrinter(reprints, p).printed;
    expect(shared).toContain("*** HOLD ***");
    expect(shared.join("\n")).toContain("Steak");
    expect(shared.join("\n")).not.toContain("Also on this order");
    const grill = onPrinter(reprints, venue.py).printed;
    expect(grill).toContain("*** HOLD ***");
    expect(grill.join("\n")).toContain("Also on this order");
  });
});

const REPRINTED = /^\*\*\* REPRINT \d\d:\d\d \*\*\*$/;

describe("a reprint on a printer shared by several stations", () => {
  it("prints the order once on the shared printer, linked to each of its stations", async () => {
    const { cfg } = await setupVenue();
    const result = await withTransaction(db, async (tx) => {
      const venue = await threeStations(tx);
      const p = await makePrinter(tx, "P");
      await attachPrinterToStation(tx, {
        stationId: venue.y,
        printerId: p,
      });
      await attachPrinterToStation(tx, {
        stationId: venue.z,
        printerId: p,
      });
      const orderId = await fireNewOrder(tx, cfg, [
        line(venue.salad),
        line(venue.steak),
        line(venue.tart),
      ]);
      const before = (await sentJobs(tx)).length;
      await reprintOrderTickets(tx, cfg, orderId);
      return { venue, p, reprints: (await sentJobs(tx)).slice(before) };
    });
    const { venue, p, reprints } = result;

    expect(reprints).toHaveLength(4);
    const shared = onPrinter(reprints, p);
    expect(shared.printed.slice(0, 2)).toEqual([
      expect.stringMatching(/^\*\*\* REPRINT \d\d:\d\d \*\*\*$/),
      expect.stringMatching(/^Order 1 +\d\d:\d\d$/),
    ]);
    expect(shared.printed.slice(2)).toEqual(["Grill", "Steak × 1", "Pastry", "Tart × 1", ""]);
    expect(shared.stationIds).toEqual([venue.y, venue.z].sort());
    expect(shared.lineCount).toBe(2);
  });

  it.each([
    { fired: ["steak", "tart"], held: ["steak"] },
    { fired: ["steak", "tart"], held: ["tart"] },
    { fired: ["steak"], held: ["tart"] },
    { fired: ["tart"], held: ["steak"] },
  ] as const)(
    "merges fired $fired and held $held work into one job on the shared printer",
    async ({ fired, held }) => {
      const { cfg } = await setupVenue();
      const result = await withTransaction(db, async (tx) => {
        const venue = await threeStations(tx);
        const p = await makePrinter(tx, "P");
        await attachPrinterToStation(tx, {
          stationId: venue.y,
          printerId: p,
        });
        await attachPrinterToStation(tx, {
          stationId: venue.z,
          printerId: p,
        });
        const tabId = await seatAndSubmit(tx, cfg, [
          { release: "fire", productIds: fired.map((dish) => venue[dish]) },
          { release: "hold", productIds: held.map((dish) => venue[dish]) },
        ]);
        const before = (await sentJobs(tx)).length;
        await reprintOrderTickets(tx, cfg, tabId);
        return { venue, p, reprints: (await sentJobs(tx)).slice(before) };
      });
      const { venue, p, reprints } = result;

      const shared = onPrinter(reprints, p);
      expect(shared.printed.filter((text) => REPRINTED.test(text))).toHaveLength(2);
      expect(shared.printed.filter((text) => text === "*** HOLD ***")).toHaveLength(1);
      const heldAt =
        shared.printed.length -
        1 -
        [...shared.printed].reverse().findIndex((text) => REPRINTED.test(text));
      const firedPart = shared.printed.slice(0, heldAt);
      const heldPart = shared.printed.slice(heldAt);
      const names = { steak: "Grill", tart: "Pastry" } as const;
      const kitchenName = { steak: "Steak", tart: "Tart" } as const;
      const stations = (part: string[]) =>
        part.flatMap((line) =>
          line
            .split(" · ")
            .map((field) => field.trim().split(" ")[0])
            .filter((name) => name === "Grill" || name === "Pastry"),
        );
      expect(stations(firedPart)).toEqual(fired.map((dish) => names[dish]));
      expect(firedPart.filter((text) => text.endsWith(" × 1"))).toEqual(
        fired.map((dish) => `${kitchenName[dish]} × 1`),
      );
      expect(heldPart[1]).toBe("*** HOLD ***");
      expect(stations(heldPart)).toEqual(held.map((dish) => names[dish]));
      expect(heldPart.filter((text) => text.endsWith(" × 1"))).toEqual(
        held.map((dish) => `${kitchenName[dish]} × 1`),
      );
      expect(shared.stationIds).toEqual([venue.y, venue.z].sort());
      expect(shared.lineCount).toBe(fired.length + held.length);
      const commands = commandNames(shared.payload);
      expect(commands.filter((name) => name === "GS V")).toHaveLength(1);
      expect(commands.filter((name) => name === "ESC d")).toHaveLength(1);
      expect(commands.filter((name) => name === "ESC @")).toHaveLength(1);
      expect(commands.slice(-2)).toEqual(["ESC d", "GS V"]);
    },
  );
});

describe("a correction slip on a printer shared by several stations", () => {
  it("prints a voided dish's slip once on the shared printer and once on its station's own", async () => {
    const { cfg } = await setupVenue();
    const result = await withTransaction(db, async (tx) => {
      const venue = await threeStations(tx);
      const p = await makePrinter(tx, "P");
      await attachPrinterToStation(tx, {
        stationId: venue.y,
        printerId: p,
      });
      await attachPrinterToStation(tx, {
        stationId: venue.z,
        printerId: p,
      });
      const tabId = await seatAndSubmit(tx, cfg, [
        { release: "fire", productIds: [venue.salad, venue.steak, venue.tart] },
      ]);
      const [steak] = await tx
        .select({ lineNo: workingOrderLines.lineNo })
        .from(workingOrderLines)
        .where(
          and(eq(workingOrderLines.workingOrderId, tabId), eq(workingOrderLines.name, "Steak")),
        );
      const before = (await sentJobs(tx)).length;
      await cancelLine(tx, cfg, tabId, steak!.lineNo);
      return { venue, p, slips: (await sentJobs(tx)).slice(before) };
    });
    const { venue, p, slips } = result;

    expect(slips.map((slip) => slip.printerId).sort()).toEqual([p, venue.py].sort());
    for (const slip of slips) {
      expect(slip.printed[0]).toBe("*** CANCELLED ***");
      expect(slip.printed.join("\n")).toContain("Steak");
      expect(slip.printed.join("\n")).not.toContain("Tart");
      expect(slip.stationIds).toEqual([venue.y]);
      expect(slip.lineCount).toBe(0);
    }
  });
});

describe("the rest of the order on a reprint that joins fired and held work on one printer", () => {
  // P carries the fired part and the HOLD part of one reprint as one job, so it prints one "Also on
  // this order" block between them, listing only dishes at stations not on either part.
  it.each([
    { fired: ["salad", "tart"], held: ["steak"], showing: ["y"] },
    { fired: ["salad", "tart"], held: ["steak"], showing: ["y", "z"] },
    { fired: ["salad", "steak"], held: ["tart"], showing: ["y"] },
  ] as const)(
    "prints one block naming no dish the paper carries: fired $fired, held $held, shown by $showing",
    async ({ fired, held, showing }) => {
      const { cfg } = await setupVenue();
      cfg.locale = "en-GB";
      const result = await withTransaction(db, async (tx) => {
        const venue = await threeStations(tx);
        for (const station of showing) {
          await updateStation(tx, venue[station], { showsRestOfOrder: true });
        }
        const p = await makePrinter(tx, "P");
        await attachPrinterToStation(tx, {
          stationId: venue.y,
          printerId: p,
        });
        await attachPrinterToStation(tx, {
          stationId: venue.z,
          printerId: p,
        });
        const tabId = await seatAndSubmit(tx, cfg, [
          { release: "fire", productIds: fired.map((dish) => venue[dish]) },
          { release: "hold", productIds: held.map((dish) => venue[dish]) },
        ]);
        const before = (await sentJobs(tx)).length;
        await reprintOrderTickets(tx, cfg, tabId);
        return { p, reprints: (await sentJobs(tx)).slice(before) };
      });
      const { p, reprints } = result;

      const { printed, payload } = onPrinter(reprints, p);
      expect(printed.filter((text) => text.startsWith("-- Also on this order"))).toHaveLength(1);
      expect(commandNames(payload).filter((name) => name === "GS V")).toHaveLength(1);
      expect(printed.filter((text) => text.includes(" — "))).toEqual(["Salad × 1 — Cold"]);
    },
  );
});

describe("a printer shared by several stations, and dishes made at the till", () => {
  it("leaves a made-here extra off the station ticket and the shared printer's on a normal send", async () => {
    const venue = await setupSplitExtrasVenue();
    const { cfg, products, lists, printers: venuePrinters, stations } = venue;
    const result = await withTransaction(db, async (tx) => {
      const [profile] = await seedDeviceProfiles(tx, {
        name: "Fryer till",
        formFactor: "pos",
        capabilities: [],
      });
      const { deviceId } = await seedDevice(tx, { profileId: profile!.id, label: "Fryer till" });
      await setMadeHere(tx, deviceId, [stations.fryer]);
      const orderId = await fireNewOrder(tx, { ...cfg, sendingDeviceId: deviceId }, [
        {
          productId: products.burger,
          quantity: "1",
          extras: [{ listId: lists.burger, picks: [{ productId: products.chips, quantity: 1 }] }],
        },
      ]);
      return {
        jobs: await tx.select().from(printJobs),
        items: await tx
          .select({ stationId: ticketItems.stationId, madeHere: ticketItems.madeHere })
          .from(ticketItems)
          .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
          .where(eq(workingOrderLines.workingOrderId, orderId)),
      };
    });
    expect(result.items).toContainEqual({ stationId: stations.fryer, madeHere: true });
    expect(result.jobs.map((job) => job.printerId).sort()).toEqual(
      [venuePrinters.grill, venuePrinters.pass].sort(),
    );
    for (const printerId of [venuePrinters.grill, venuePrinters.pass]) {
      const lines = printedLines(result.jobs.find((job) => job.printerId === printerId)!.payload);
      expect(lines).toContain("BURG × 1");
      expect(lines.filter((line) => line.includes("CHIPS × "))).toEqual([]);
    }
  });
});

it("fires and reprints through a replaced station printer set with no drawer pulse", async () => {
  const { cfg } = await setupVenue();
  const result = await withTransaction(db, async (tx) => {
    const station = await createStation(tx, { name: "Kitchen", isDefault: true });
    const other = await createStation(tx, { name: "Bar" });
    const ids: string[] = [];
    for (const name of ["Old", "New", "Shared"]) {
      const id = await makePrinter(tx, name);
      await tx.update(printers).set({ hasCashDrawer: true }).where(eq(printers.id, id));
      ids.push(id);
    }
    const [old, next, shared] = ids as [string, string, string];
    await attachPrinterToStation(tx, {
      stationId: station.id,
      printerId: old,
    });
    await attachPrinterToStation(tx, {
      stationId: other.id,
      printerId: shared,
    });
    const { id: productId } = await createProduct(tx, {
      categoryId: null,
      name: "Staff stew",
      customerName: { "es-ES": "Diner stew" },
      kitchenName: "Kitchen stew",
      pricingUnit: "each",
      unitPrice: "3.50",
    });
    await routeProductTo(tx, productId, station.id);
    await replaceStationPrinters(tx, station.id, [next, shared]);
    const orderId = await fireNewOrder(tx, cfg, [{ productId, quantity: "1" }]);
    const fired = await tx.select().from(printJobs);
    const beforeReprint = new Set(fired.map((job) => job.id));
    await replaceStationPrinters(tx, station.id, [shared]);
    await reprintOrderTickets(tx, cfg, orderId);
    const reprinted = (await tx.select().from(printJobs)).filter(
      (job) => !beforeReprint.has(job.id),
    );
    return { next, shared, fired, reprinted };
  });
  expect(result.fired.map((job) => job.printerId).sort()).toEqual(
    [result.next, result.shared].sort(),
  );
  expect(result.reprinted.map((job) => job.printerId)).toEqual([result.shared]);
  for (const job of [...result.fired, ...result.reprinted]) {
    expect(job.kind).toBe("document");
    expect(printedLines(job.payload)).toContain("Kitchen stew × 1");
    expect(opensDrawer(job.payload)).toBe(false);
  }
});
