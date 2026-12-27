import { ticketItemsWithBill } from "./testing/ticket-items-with-bill.js";
import { readVenueLocale } from "./venue-locale.js";
import { addPortionRound } from "./testing/portion-bill.js";
import { kitchenNotices, setRoutingCell } from "@waitron/venue-service";
import { VENUE_SERVICE } from "./modules.js";
import { addTabRound } from "./testing/order-writer-fixture.js";
import { nameParty, OPERATOR } from "./testing/party-venue.js";
import { placeGroups } from "./testing/group-submit-fixture.js";
import * as kitchenLanguage from "./kitchen-language.js";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createOpenOrder } from "./working-order-open.js";
import { fireLines, fireableLineColumns } from "./working-order-kitchen-fire.js";
import { sql, eq } from "drizzle-orm";
import {
  kitchenPrintJobs,
  printers,
  printJobs,
  withTransaction,
  workingOrders,
  workingOrderLines,
  products,
  taxpayer,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { writeContentLanguages } from "@waitron/menu";
import {
  setupSplitExtrasVenue,
  useSplitExtrasDb,
  fireNewOrder,
  fireGroupedOrder,
  createOfferedOrder,
} from "./testing/split-extras-venue.js";
import { updateStation } from "./kitchen.js";
import { reprintOrderTickets } from "./kitchen-ticket-reprint.js";
import { enqueueMovedSlips } from "./kitchen-ticket-moves.js";
import { readSentWork } from "./kitchen-ticket-paper.js";
import {
  enqueueCorrectionSlips,
  enqueueOrderKitchenNoteChange,
  enqueueStationMoved,
} from "./kitchen-ticket-corrections.js";
import { enqueueKitchenTickets } from "./kitchen-ticket-enqueue.js";
import { printedLines } from "./testing/decode-ticket.js";
import { kitchenTicketWords } from "./i18n/kitchen-ticket.js";
import "./errors.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
beforeAll(() => useSplitExtrasDb(suite.db));
afterEach(() => vi.restoreAllMocks());
const jobs = () => suite.db.select().from(printJobs);

it("uses the saved venue zone for every new paper and keeps already queued bytes", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-07-17T23:30:00Z"));
  try {
    const v = await setupSplitExtrasVenue();
    const id = await withTransaction(suite.db, async (tx) => {
      await tx.run(
        sql`update settings set doc = json_set(doc, '$.timeZone', ${"Atlantic/Canary"}) where module = 'business_day'`,
      );
      return fireNewOrder(tx, v.cfg, [{ productId: v.products.burger, quantity: "2" }]);
    });
    const original = await jobs();
    expect(original).toHaveLength(2);
    for (const job of original) expect(printedLines(job.payload)[0]).toMatch(/ 00:30$/);
    const [fired] = await ticketItemsWithBill(suite.db).where(
      eq(workingOrderLines.workingOrderId, id),
    );
    await withTransaction(suite.db, async (tx) => {
      await tx.run(
        sql`update settings set doc = json_set(doc, '$.timeZone', ${"Asia/Tokyo"}) where module = 'business_day'`,
      );
      await enqueueCorrectionSlips(
        tx,
        v.cfg,
        id,
        [
          {
            workingOrderLineId: fired!.workingOrderLineId,
            stationId: fired!.stationId!,
            quantity: 1000,
            wasStarted: false,
          },
        ],
        "VOID",
      );
      await enqueueOrderKitchenNoteChange(tx, v.cfg, [id], { before: "Together", after: null });
      const sent = (await readSentWork(tx, id))!;
      await enqueueMovedSlips(
        tx,
        v.cfg,
        { ...sent, places: { ...sent.places, orderNumber: sent.places.orderNumber + 1 } },
        id,
      );
      await reprintOrderTickets(tx, v.cfg, id);
    });
    const all = await jobs();
    const papers = all
      .filter((job) => !original.some((old) => old.id === job.id))
      .map((job) => printedLines(job.payload));
    expect(papers).toHaveLength(8);
    for (const heading of ["*** CANCELLED ***", "*** STATION NOTE REMOVED ***", "*** MOVED ***"])
      expect(papers.filter((paper) => paper[0] === heading)).toHaveLength(2);
    for (const paper of papers) expect(paper[1]).toMatch(/ 08:30$/);
    expect(papers.filter((paper) => paper[0] === "*** REPRINT 08:30 ***")).toHaveLength(2);
    for (const old of original)
      expect(all.find((job) => job.id === old.id)?.payload).toEqual(old.payload);
  } finally {
    vi.useRealTimers();
  }
});

describe("A964 venue language", () => {
  it("prints an English other-station list using the supported regional locale", async () => {
    const v = await setupSplitExtrasVenue();
    await withTransaction(suite.db, async (tx) => {
      await writeContentLanguages(tx, { defaultLanguage: "en", languages: ["en", "es"] });
      await updateStation(tx, v.stations.kitchen, { name: "Pastry" });
      for (const id of [v.stations.grill, v.stations.fryer, v.stations.kitchen])
        await updateStation(tx, id, { waitsForPass: true });
      await updateStation(tx, v.stations.bar, { waitsForPass: false });
      await setRoutingCell(
        tx,
        { row: { kind: "product", productId: v.products.water }, zoneId: null },
        { kind: "station", stationId: v.stations.bar },
      );
      await placeGroups(tx, v.cfg, v.party.partyId, {
        billId: v.party.tabId,
        operatorId: OPERATOR,
        groups: [
          {
            release: "fire",
            lines: v.tables.toOfferLines(
              [v.products.burger, v.products.chips, v.products.cheese, v.products.water].map(
                (productId) => ({ productId, quantity: "1" }),
              ),
            ),
          },
        ],
      });
    });
    const bar = (await jobs()).find((job) => job.printerId === v.printers.bar)!;
    const printed = printedLines(bar.payload);
    expect(printed, printed.join("\n")).toContain("Goes with Fryer, Grill and Pastry");
  });

  it.each(["en", "es"])(
    "prints new work from content %s despite German formatting and Spanish receipts",
    async (language) => {
      const v = await setupSplitExtrasVenue();
      const cfg = { ...v.cfg, locale: "de-DE" };
      await withTransaction(suite.db, async (tx) => {
        await writeContentLanguages(tx, { defaultLanguage: language, languages: ["en", "es"] });
        await updateStation(tx, v.stations.grill, { showsRestOfOrder: true });
        await fireNewOrder(tx, cfg, [
          {
            productId: v.products.burger,
            quantity: "2",
            extras: [
              { listId: v.lists.burger, picks: [{ productId: v.products.chips, quantity: 1 }] },
            ],
          },
          { productId: v.products.water, quantity: "1" },
        ]);
      });
      const w = kitchenTicketWords(language);
      const papers = (await jobs()).map((j) => printedLines(j.payload));
      expect(papers).toHaveLength(3);
      const grill = papers.find((p) => p[0]?.includes(" · Grill "))!;
      expect(grill).toContain(`-- ${w.alsoOnOrder} --`);
      expect(grill.some((line) => line.startsWith(`  > ${w.withRef.split("{name}")[0]}`))).toBe(
        true,
      );
      expect(grill.some((line) => line.includes("BURG"))).toBe(true);
      expect(new Set((await jobs()).map((j) => j.printerId))).toEqual(
        new Set([v.printers.grill, v.printers.fryer, v.printers.pass]),
      );
      expect((await suite.db.select().from(kitchenPrintJobs)).length).toBeGreaterThan(0);
    },
  );
  it("uses English without a saved setting even with a Spanish formatter", async () => {
    const v = await setupSplitExtrasVenue();
    await withTransaction(suite.db, async (tx) => {
      await tx.run(
        "update settings set doc = json_set(doc, '$.contentLanguages', null, '$.defaultContentLanguage', null) where module = 'venue'",
      );
      await fireNewOrder(tx, v.cfg, [{ productId: v.products.burger, quantity: "1" }]);
    });
    const id = (await ticketItemsWithBill(suite.db))[0]!.workingOrderId;
    await withTransaction(suite.db, (tx) => reprintOrderTickets(tx, v.cfg, id));
    expect(
      (await jobs())
        .map((j) => printedLines(j.payload))
        .filter((p) => p[0]?.startsWith("*** REPRINT")),
    ).toHaveLength(2);
  });
  it("refreshes every correction, reroute, moved slip and reprint without changing queued bytes", async () => {
    const v = await setupSplitExtrasVenue();
    const cfg = { ...v.cfg, locale: "de-DE" };
    const id = await withTransaction(suite.db, async (tx) => {
      await writeContentLanguages(tx, { defaultLanguage: "en", languages: ["en", "es"] });
      return fireNewOrder(tx, cfg, [{ productId: v.products.burger, quantity: "2" }]);
    });
    const original = await jobs();
    await withTransaction(suite.db, (tx) =>
      VENUE_SERVICE.writeKitchenNote(tx, { workingOrderId: id }, 0, "Recorded order note"),
    );
    const [fired] = await ticketItemsWithBill(suite.db).where(
      eq(workingOrderLines.workingOrderId, id),
    );
    const target = {
      workingOrderLineId: fired!.workingOrderLineId,
      stationId: fired!.stationId!,
      quantity: 1000,
      wasStarted: false,
    };
    for (const language of ["en", "es"] as const) {
      await withTransaction(suite.db, (tx) =>
        writeContentLanguages(tx, { defaultLanguage: language, languages: ["en", "es"] }),
      );
      const before = new Set((await jobs()).map((j) => j.id));
      await withTransaction(suite.db, async (tx) => {
        await enqueueCorrectionSlips(tx, cfg, id, [target], "VOID");
        await enqueueStationMoved(tx, cfg, id, [target], "Fryer");
        await enqueueOrderKitchenNoteChange(tx, cfg, [id], { before: "Together", after: null });
        const sent = (await readSentWork(tx, id))!;
        await enqueueMovedSlips(
          tx,
          cfg,
          { ...sent, places: { ...sent.places, orderNumber: sent.places.orderNumber + 1 } },
          id,
        );
        await reprintOrderTickets(tx, cfg, id);
      });
      const papers = (await jobs())
        .filter((j) => !before.has(j.id))
        .map((j) => printedLines(j.payload));
      const w = kitchenTicketWords(language);
      for (const heading of [w.void, `${w.movedTo} FRYER`, w.noteRemoved, w.moved])
        expect(
          papers.some((p) => p[0] === `*** ${heading} ***`),
          heading,
        ).toBe(true);
      expect(
        papers.filter((p) => p[0]?.startsWith(`*** ${w.reprint.split("{time}")[0]}`)),
      ).toHaveLength(2);
      expect(papers.flat()).toContain("BURG × 1");
      for (const heading of [w.void, `${w.movedTo} FRYER`, w.moved]) {
        const paper = papers.find((p) => p[0] === `*** ${heading} ***`)!;
        expect(paper).toContain(`${w.forKitchen}Recorded order note`);
      }
      const moved = papers.find((p) => p[0] === `*** ${w.moved} ***`)!;
      expect(moved).toContain(`${w.fromPlace}${w.counter} · ${w.toPlace.trim()} ${w.counter}`);
    }
    const after = await jobs();
    for (const j of original) expect(after.find((p) => p.id === j.id)?.payload).toEqual(j.payload);
  });
});

it("A964 venue language reads once per rendering root, outside printer loops", async () => {
  const v = await setupSplitExtrasVenue();
  const id = await withTransaction(suite.db, (tx) =>
    fireNewOrder(tx, v.cfg, [{ productId: v.products.burger, quantity: "2" }]),
  );
  const [fired] = await ticketItemsWithBill(suite.db).where(
    eq(workingOrderLines.workingOrderId, id),
  );
  const item = {
    workingOrderLineId: fired!.workingOrderLineId,
    stationId: fired!.stationId!,
    quantity: 1000,
    wasStarted: false,
  };
  const reader = vi.spyOn(kitchenLanguage, "readKitchenLanguage");
  await withTransaction(suite.db, async (tx) => {
    await enqueueKitchenTickets(tx, v.cfg, id, []);
    expect(reader).not.toHaveBeenCalled();
    await enqueueKitchenTickets(tx, v.cfg, id, [item]);
    expect(reader).toHaveBeenCalledExactlyOnceWith(tx);
    reader.mockClear();
    await enqueueCorrectionSlips(tx, v.cfg, id, [item], "VOID");
    expect(reader).toHaveBeenCalledExactlyOnceWith(tx);
    reader.mockClear();
    const sent = (await readSentWork(tx, id))!;
    await enqueueMovedSlips(
      tx,
      v.cfg,
      { ...sent, places: { ...sent.places, orderNumber: sent.places.orderNumber + 1 } },
      id,
    );
    expect(reader).toHaveBeenCalledExactlyOnceWith(tx);
    reader.mockClear();
    await reprintOrderTickets(tx, v.cfg, id);
    expect(reader).toHaveBeenCalledExactlyOnceWith(tx);
  });
  expect((await jobs()).length).toBeGreaterThan(2);
});

it("A964 language boundaries keep weighted units and all recorded presentation names independent of frame language", async () => {
  const v = await setupSplitExtrasVenue();
  const cfg = { ...v.cfg, locale: "de-DE" };
  const id = await withTransaction(suite.db, async (tx) => {
    await writeContentLanguages(tx, { defaultLanguage: "en", languages: ["en", "es"] });
    const id = crypto.randomUUID();
    const { lineRows } = await createOfferedOrder(tx, cfg, id, [
      { productId: v.products.burger, quantity: "1" },
    ]);
    const lineId = lineRows[0]!.id!;
    await tx
      .update(workingOrderLines)
      .set({
        name: "Staff roast",
        descriptions: { [v.cfg.locale]: "Diner roast" },
        kitchenName: "Pass roast",
        variantName: "Staff size",
        variantKitchenName: "Pass size",
        variantDescriptions: { [v.cfg.locale]: "Diner size" },
        unitName: { "de-DE": "DE-unit", en: "EN-unit" },
        optionSnapshots: [
          {
            listName: { en: "Staff list" },
            listCustomerName: { en: "Diner list" },
            listKitchenName: "Pass list",
            labelName: { en: "Staff choice" },
            labelCustomerName: { en: "Diner choice" },
            labelKitchenName: "Pass choice",
          },
        ],
      })
      .where(eq(workingOrderLines.id, lineId));
    await tx.execute(sql`update working_order_lines set sold_in_each = 0 where id = ${lineId}`);
    const lines = await tx
      .select(fireableLineColumns)
      .from(workingOrderLines)
      .where(eq(workingOrderLines.id, lineId));
    await fireLines(tx, cfg, id, lines);
    return id;
  });
  const before = await jobs();
  expect(before).toHaveLength(2);
  for (const j of before) {
    expect(printedLines(j.payload)).toContain("Pass roast (Pass size) 1 DE-unit");
    expect(printedLines(j.payload)).toContain("  + Pass list: Pass choice");
  }
  await withTransaction(suite.db, async (tx) => {
    await tx
      .update(products)
      .set({ name: "New roast", kitchenName: "New pass" })
      .where(eq(products.id, v.products.burger));
    await writeContentLanguages(tx, { defaultLanguage: "es", languages: ["es"] });
  });
  await withTransaction(suite.db, (tx) => reprintOrderTickets(tx, cfg, id));
  const added = (await jobs()).filter((j) => !before.some((old) => old.id === j.id));
  expect(added).toHaveLength(2);
  for (const j of added) {
    const lines = printedLines(j.payload);
    expect(lines[0]).toContain(kitchenTicketWords("es").reprint.split("{time}")[0]);
    expect(lines).toContain("Pass roast (Pass size) 1 DE-unit");
    expect(lines).toContain("  + Pass list: Pass choice");
    for (const word of [
      "Staff roast",
      "Diner roast",
      "Staff size",
      "Diner size",
      "Staff list",
      "Diner list",
      "Staff choice",
      "Diner choice",
      "EN-unit",
      "New pass",
    ])
      expect(lines.join("\n")).not.toContain(word);
  }
});

it.each(["en", "es"] as const)(
  "A964 venue language keeps named-table and delivered-counter labels with %s frames",
  async (language) => {
    const v = await setupSplitExtrasVenue();
    const cfg = { ...v.cfg, locale: "de-DE" };
    await nameParty({ db: suite.db }, v.party.partyId, "Alex");
    const ids = await withTransaction(suite.db, async (tx) => {
      await writeContentLanguages(tx, { defaultLanguage: language, languages: ["en", "es"] });
      await addTabRound(
        tx,
        cfg,
        v.party.tabId,
        v.tables.toOfferLines([{ productId: v.products.burger, quantity: "1" }]),
      );
      const [named] = await tx
        .select()
        .from(workingOrders)
        .where(eq(workingOrders.id, v.party.tabId));
      const counter = crypto.randomUUID();
      await createOpenOrder(
        tx,
        cfg,
        counter,
        v.counter.toOfferLines([{ productId: v.products.burger, quantity: "1" }]),
        null,
        { zoneId: v.counter.zoneId, deliveryTableId: v.party.tableId },
      );
      const [delivered] = await tx
        .select()
        .from(workingOrders)
        .where(eq(workingOrders.id, counter));
      for (const id of [counter]) {
        const lines = await tx
          .select(fireableLineColumns)
          .from(workingOrderLines)
          .where(eq(workingOrderLines.workingOrderId, id));
        await fireLines(tx, cfg, id, lines);
      }
      return { named: named!.orderNumber, delivered: delivered!.orderNumber };
    });
    const papers = (await jobs()).map((j) => printedLines(j.payload));
    expect(papers).toHaveLength(4);
    expect(
      papers.filter((p) =>
        p[0]?.includes(`${kitchenTicketWords(language).order} ${ids.named} · Alex`),
      ),
    ).toHaveLength(2);
    expect(
      papers.filter((p) =>
        p[0]?.includes(`${kitchenTicketWords(language).order} ${ids.delivered}`),
      ),
    ).toHaveLength(2);
    for (const paper of papers) {
      expect(paper[0]).toMatch(/^Split extras · /);
      expect(paper).toContain("BURG × 1");
    }
  },
);

// `grouped`: a counter line written before portions, which no no-printer path reads the language
// for. `portions`: folding identical dishes (`foldPortionNotices`) reads it once, as on a table's
// portions, and gets the venue's language, never the frame's.
it.each(["grouped", "portions"] as const)(
  "A964 venue language leaves no-printer reads and counter notices independent of the frame fallback (%s)",
  async (shape) => {
    const v = await setupSplitExtrasVenue();
    const cfg = { ...v.cfg, locale: "de-DE" };
    const fire = shape === "grouped" ? fireGroupedOrder : fireNewOrder;
    const id = await withTransaction(suite.db, (tx) =>
      fire(tx, cfg, [{ productId: v.products.burger, quantity: "1" }]),
    );
    const [fired] = await ticketItemsWithBill(suite.db).where(
      eq(workingOrderLines.workingOrderId, id),
    );
    const target = {
      workingOrderLineId: fired!.workingOrderLineId,
      stationId: fired!.stationId!,
      quantity: 1000,
      wasStarted: false,
    };
    const beforeJobs = await jobs();
    await withTransaction(suite.db, (tx) => tx.update(printers).set({ active: false }));
    const reader = vi.spyOn(kitchenLanguage, "readKitchenLanguage");
    for (const [language, expectedLocale] of [
      ["en", "en-GB"],
      ["es", "es-ES"],
    ] as const) {
      reader.mockClear();
      await withTransaction(suite.db, async (tx) => {
        await writeContentLanguages(tx, { defaultLanguage: language, languages: ["en", "es"] });
        await enqueueKitchenTickets(tx, cfg, id, [target]);
        await enqueueCorrectionSlips(tx, cfg, id, [target], "VOID");
        const sent = (await readSentWork(tx, id))!;
        await enqueueMovedSlips(
          tx,
          cfg,
          { ...sent, places: { ...sent.places, orderNumber: sent.places.orderNumber + 1 } },
          id,
        );
      });
      if (shape === "grouped") expect(reader).not.toHaveBeenCalled();
      else {
        expect(reader).toHaveBeenCalledTimes(1);
        expect(await reader.mock.results[0]!.value).toBe(expectedLocale);
      }
      const notices = await suite.db
        .select({ kind: kitchenNotices.kind, movedTo: kitchenNotices.movedTo })
        .from(kitchenNotices)
        .where(eq(kitchenNotices.workingOrderId, id));
      expect(notices.slice(-2)).toEqual([
        { kind: "void", movedTo: null },
        { kind: "moved", movedTo: null },
      ]);
      expect(await jobs()).toEqual(beforeJobs);
    }
  },
);

it.each(["en", "es"] as const)(
  "A964 portion corrections keep cached cross-references in content %s and fold identical dishes",
  async (language) => {
    const v = await setupSplitExtrasVenue();
    const cfg = { ...v.cfg, locale: "de-DE" };
    await withTransaction(suite.db, async (tx) => {
      await writeContentLanguages(tx, { defaultLanguage: language, languages: ["en", "es"] });
      await addPortionRound(
        tx,
        cfg,
        v.party.tabId,
        v.tables.toOfferLines([
          {
            productId: v.products.burger,
            quantity: "2",
            extras: [
              { listId: v.lists.burger, picks: [{ productId: v.products.chips, quantity: 1 }] },
            ],
          },
        ]),
        { fire: true },
      );
    });
    const fired = (await ticketItemsWithBill(suite.db)).filter(
      (item) => item.workingOrderId === v.party.tabId && item.stationId === v.stations.grill,
    );
    expect(fired).toHaveLength(2);
    const before = new Set((await jobs()).map((job) => job.id));
    const reader = vi.spyOn(kitchenLanguage, "readKitchenLanguage");
    await withTransaction(suite.db, (tx) =>
      enqueueCorrectionSlips(
        tx,
        cfg,
        v.party.tabId,
        fired.map((item) => ({
          workingOrderLineId: item.workingOrderLineId,
          stationId: item.stationId!,
          quantity: 1000,
          wasStarted: false,
        })),
        "VOID",
      ),
    );
    const added = (await jobs()).filter((job) => !before.has(job.id));
    expect(new Set(added.map((job) => job.printerId))).toEqual(
      new Set([v.printers.grill, v.printers.pass]),
    );
    expect(added).toHaveLength(2);
    for (const job of added) {
      const paper = printedLines(job.payload);
      expect(paper[0]).toBe(`*** ${kitchenTicketWords(language).void} ***`);
      expect(paper.filter((line) => line.includes("BURG × "))).toEqual(["BURG × 2"]);
      expect(paper).toContain(
        "  > " +
          kitchenTicketWords(language)
            .withRef.replace("{name}", "CHIPS")
            .replace("{station}", "Fryer"),
      );
    }
    expect(reader).toHaveBeenCalledTimes(1);
    const notices = await suite.db
      .select()
      .from(kitchenNotices)
      .where(eq(kitchenNotices.workingOrderId, v.party.tabId));
    expect(
      notices.filter((notice) => notice.kind === "void").map((notice) => notice.quantity),
    ).toEqual([2000]);
  },
);

it.each([
  ["GB", "EN-unit"],
  ["ES", "ES-unit"],
] as const)(
  "a %s venue's kitchen ticket picks the unit in the venue's display language",
  async (country, unit) => {
    const v = await setupSplitExtrasVenue();
    await suite.db.update(taxpayer).set({ country });
    const cfg = { ...v.cfg, locale: await readVenueLocale(suite.db) };
    await withTransaction(suite.db, async (tx) => {
      const id = crypto.randomUUID();
      const { lineRows } = await createOfferedOrder(tx, cfg, id, [
        { productId: v.products.burger, quantity: "1" },
      ]);
      const lineId = lineRows[0]!.id!;
      await tx
        .update(workingOrderLines)
        .set({
          unitName:
            country === "GB" ? { es: "ES-unit", en: "EN-unit" } : { en: "EN-unit", es: "ES-unit" },
        })
        .where(eq(workingOrderLines.id, lineId));
      await tx.execute(sql`update working_order_lines set sold_in_each = 0 where id = ${lineId}`);
      const lines = await tx
        .select(fireableLineColumns)
        .from(workingOrderLines)
        .where(eq(workingOrderLines.id, lineId));
      await fireLines(tx, cfg, id, lines);
    });
    const printed = await jobs();
    expect(printed).toHaveLength(2);
    for (const job of printed)
      expect(printedLines(job.payload).join("\n")).toContain(`BURG 1 ${unit}`);
  },
);
