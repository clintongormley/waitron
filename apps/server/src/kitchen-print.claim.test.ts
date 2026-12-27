import { eq, inArray } from "drizzle-orm";
import { beforeAll, expect, it } from "vitest";
import { diningTables, printJobs, ticketItems } from "@waitron/db";
import { setStationPrinting } from "./testing/station-printing.js";
import { enqueueCorrectionSlips } from "./kitchen-ticket-corrections.js";
import { canResendPrintJob, reportPrintJob, MAX_DELIVERY_ATTEMPTS } from "@waitron/printing";
import { createStation } from "./kitchen.js";
import { attachPrinterToStation } from "./station-printers.js";
import { recentFailedPrintJobs } from "./print-job-move.js";
import { printJobInTrouble } from "./print-job-trouble.js";
import { placeGroups } from "./testing/group-submit-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";
import { setupVenue, useSplitExtrasDb } from "./testing/split-extras-venue.js";
import { openPartyTab, serveLine, splitPartyBill } from "./testing/serve-line.js";
import { cancelLine } from "./testing/cancel-line.js";
import { addPrintAgent, claimJobs, receiptPrinter } from "./testing/venue-printing.js";
import {
  OPERATOR,
  bindKitchenPrintDb,
  useKitchenPrintDb,
  db,
  asApp,
  printJobsFor,
  makeProduct,
} from "./testing/kitchen-print.test-support.js";

const suite = useKitchenPrintDb();
beforeAll(() => {
  bindKitchenPrintDb(suite.db);
  useSplitExtrasDb(db);
});

async function kitchen(two = false) {
  const { cfg } = await setupVenue();
  const agent = await addPrintAgent({ db });
  const first = await receiptPrinter({ db });
  const second = two ? await receiptPrinter({ db }) : undefined;
  const order = await asApp(async (tx) => {
    const station = await createStation(tx, { name: "Kitchen", isDefault: true });
    for (const printer of [first, second])
      if (printer)
        await attachPrinterToStation(tx, { stationId: station.id, printerId: printer.id });
    await setStationPrinting(tx, { printHeldWork: true });
    const steak = await makeProduct(tx, "Ribeye", { stationId: station.id });
    const offers = await offerProducts(tx, { zone: "tables" });
    return async (quantity = "1", hold = false) =>
      asApp(async (write) => {
        const [table] = await write
          .insert(diningTables)
          .values({ label: crypto.randomUUID().slice(0, 6), zoneId: offers.zoneId })
          .returning();
        await write
          .update(diningTables)
          .set({ onFloor: true })
          .where(eq(diningTables.id, table!.id));
        const { tabId, partyId } = await openPartyTab(write, cfg, { tableId: table!.id });
        const lines = [{ menuItemId: offers.offerFor(steak), quantity }];
        await placeGroups(write, cfg, partyId, {
          groups: [{ lines, release: hold ? "hold" : "fire" }],
          operatorId: OPERATOR,
          billId: tabId,
        });
        return tabId;
      });
  });
  const pull = (id = first.id) => claimJobs({ db }, agent, id);
  return { cfg, order, pull, first, second, agent };
}

it("skips served and cancelled tickets and their unseen cancellation in one pull", async () => {
  const { order, cfg, pull } = await kitchen();
  const served = await order();
  const cancelled = await order();
  await asApp(async (tx) => {
    await serveLine(tx, cfg, served, 1);
    await cancelLine(tx, cfg, cancelled, 1);
  });
  const stale = (await asApp(printJobsFor)).map((j) => j.id);
  expect(stale).toHaveLength(3);
  await order();
  const live = (await asApp(printJobsFor)).find((j) => !stale.includes(j.id))!;
  expect((await pull()).map((j) => j.id)).toEqual([live.id]);
  expect(await pull()).toEqual([]);
  await asApp(async (tx) => {
    const skipped = await tx.select().from(printJobs).where(inArray(printJobs.id, stale));
    expect(skipped).toHaveLength(3);
    for (const job of skipped) {
      expect(job).toMatchObject({
        status: "failed",
        claimedAt: null,
        deliveredAt: null,
        nextAttemptAt: null,
      });
      expect(canResendPrintJob(job)).toBe(false);
    }
    expect(await recentFailedPrintJobs(tx)).toEqual([]);
    expect(await tx.select().from(printJobs).where(printJobInTrouble(new Date()))).toEqual([]);
  });
});

it.each(["lost", "refused", "exhausted"] as const)(
  "keeps the cancellation only on the printer handed the ticket (%s)",
  async (outcome) => {
    const { order, cfg, pull, agent, first, second } = await kitchen(true);
    const bill = await order();
    const [original] = await pull();
    const past = "2025-01-01T00:00:00.000Z";
    await asApp(async (tx) => {
      if (outcome !== "lost") {
        if (outcome === "exhausted")
          await tx
            .update(printJobs)
            .set({ attempts: MAX_DELIVERY_ATTEMPTS - 1 })
            .where(eq(printJobs.id, original!.id));
        await reportPrintJob(tx, {
          jobId: original!.id,
          agentId: agent,
          outcome: { status: "failed", error: "print_job.connection_refused" },
        });
      }
      await tx
        .update(printJobs)
        .set(outcome === "lost" ? { claimedAt: past } : { nextAttemptAt: past })
        .where(eq(printJobs.id, original!.id));
      await cancelLine(tx, cfg, bill, 1);
    });
    const jobs = await asApp(printJobsFor);
    expect(jobs).toHaveLength(4);
    const slip = jobs.find((j) => j.printerId === first.id && j.id !== original!.id)!;
    expect((await pull()).map((j) => j.id)).toEqual([slip.id]);
    expect(await pull(second!.id)).toEqual([]);
  },
);

it("keeps the whole ticket while the split portion is still to serve", async () => {
  const { order, cfg, pull } = await kitchen();
  const bill = await order("2");
  const [ticket] = await asApp(printJobsFor);
  await asApp(async (tx) => {
    await splitPartyBill(tx, cfg, bill, [{ lineNo: 2 }]);
    await serveLine(tx, cfg, bill, 1);
  });
  expect((await pull())[0]?.payload).toEqual(ticket!.payload);
});

it.each([true, false])("keeps a recall only with live work (served %s)", async (served) => {
  const { order, cfg, pull } = await kitchen();
  const bill = await order("2");
  await asApp(async (tx) => {
    const items = await tx.select().from(ticketItems);
    expect(items).toHaveLength(2);
    await enqueueCorrectionSlips(
      tx,
      cfg,
      bill,
      items.map((item) => ({
        workingOrderLineId: item.workingOrderLineId,
        stationId: item.stationId!,
        quantity: 1000,
        wasStarted: false,
      })),
      "RECALLED",
    );
    if (served) {
      await serveLine(tx, cfg, bill, 1);
      await serveLine(tx, cfg, bill, 2);
    }
  });
  const jobs = await asApp(printJobsFor);
  expect(jobs).toHaveLength(2);
  expect([...(await pull()), ...(await pull())].map((j) => j.id)).toEqual(
    served ? [] : jobs.map((j) => j.id),
  );
});

it("skips a cancelled HOLD with its unseen ticket", async () => {
  const { order, cfg, pull } = await kitchen();
  const bill = await order("1", true);
  await asApp((tx) => cancelLine(tx, cfg, bill, 1));
  expect(await asApp(printJobsFor)).toHaveLength(2);
  expect(await pull()).toEqual([]);
});
