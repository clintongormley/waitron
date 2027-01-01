import { moveDishesToStation } from "./testing/order-writer-fixture.js";
import { mergeBills } from "./testing/bill-action-fixture.js";
import { partyRevisionOfOrder } from "./parties.js";
import { stationOrdersWithPrintProblem } from "./kitchen-ticket-problems.js";
import { reprintOrderTickets } from "./kitchen-ticket-reprint.js";
import { eq, inArray } from "drizzle-orm";
import { beforeAll, expect, it } from "vitest";
import {
  printers,
  kitchenPrintJobs,
  kitchenPrintJobLines,
  diningTables,
  printJobs,
  ticketItems,
} from "@waitron/db";
import { setStationPrinting } from "./testing/station-printing.js";
import {
  enqueueAllergyCorrectionSlips,
  enqueueCorrectionSlips,
} from "./kitchen-ticket-corrections.js";
import {
  endKitchenPaperBefore,
  endMovedPrintJob,
  resendPrintJob,
  canResendPrintJob,
  reportPrintJob,
  MAX_DELIVERY_ATTEMPTS,
} from "@waitron/printing";
import { createStation } from "./kitchen.js";
import { attachPrinterToStation } from "./station-printers.js";
import { detachPrinterFromStation } from "./testing/station-printers.js";
import { recentFailedPrintJobs } from "./print-job-move.js";
import { printJobInTrouble } from "./print-job-trouble.js";
import { placeGroups } from "./testing/group-submit-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";
import { setupVenue, useSplitExtrasDb } from "./testing/split-extras-venue.js";
import { openPartyTab, serveLine, splitPartyBill, unserveLine } from "./testing/serve-line.js";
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
  const deliver = async (id = first.id) => {
    const jobs = await pull(id);
    for (const job of jobs)
      await asApp((tx) =>
        reportPrintJob(tx, { jobId: job.id, agentId: agent, outcome: { status: "done" } }),
      );
    return jobs;
  };
  return { cfg, order, pull, deliver, first, second, agent };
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
        status: "skipped",
        attempts: 0,
        lastError: null,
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

it.each(["live", "served", "missing link", "another station", "one handed out"])(
  "checks both dishes before skipping a folded recall (%s)",
  async (scenario) => {
    const { order, cfg, pull, deliver } = await kitchen();
    const bill = await order("2");
    await asApp(async (tx) => {
      const items = await tx.select().from(ticketItems);
      expect(items).toHaveLength(2);
      const line = eq(kitchenPrintJobLines.workingOrderLineId, items[1]!.workingOrderLineId);
      if (scenario === "missing link") await tx.delete(kitchenPrintJobLines).where(line);
      if (scenario === "another station" || scenario === "one handed out") {
        const [job] = await tx.select().from(printJobs);
        const [link] = await tx.select().from(kitchenPrintJobs);
        const handed = scenario === "one handed out";
        const id = crypto.randomUUID();
        await tx.insert(printJobs).values({
          ...job!,
          id,
          ...(handed && {
            status: "done" as const,
            claimedAt: job!.createdAt,
            deliveredAt: job!.createdAt,
          }),
        });
        const stationId = handed
          ? link!.stationId
          : (await createStation(tx, { name: "Grill" })).id;
        await tx
          .insert(kitchenPrintJobs)
          .values({ ...link!, id: crypto.randomUUID(), printJobId: id, stationId });
        await tx.update(kitchenPrintJobLines).set({ printJobId: id }).where(line);
      }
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
      if (scenario !== "live") {
        await serveLine(tx, cfg, bill, 1);
        await serveLine(tx, cfg, bill, 2);
      }
    });
    const jobs = await asApp(printJobsFor);
    expect(jobs).toHaveLength(
      scenario === "another station" || scenario === "one handed out" ? 3 : 2,
    );
    expect([...(await deliver()), ...(await pull())].map((j) => j.id)).toEqual(
      scenario === "live" ? jobs.map((j) => j.id) : scenario === "served" ? [] : [jobs.at(-1)!.id],
    );
  },
);

it("skips a cancelled HOLD with its unseen ticket", async () => {
  const { order, cfg, pull } = await kitchen();
  const bill = await order("1", true);
  await asApp((tx) => cancelLine(tx, cfg, bill, 1));
  expect(await asApp(printJobsFor)).toHaveLength(2);
  expect(await pull()).toEqual([]);
});

it("hands out the requested reprint after the bills rejoin and both dishes are served", async () => {
  const { order, cfg, pull } = await kitchen();
  const bill = await order("2");
  const copy = await asApp(async (tx) => {
    await reprintOrderTickets(tx, cfg, bill);
    const [, reprint] = await printJobsFor(tx);
    const { billId } = await splitPartyBill(tx, cfg, bill, [{ lineNo: 2 }]);
    await mergeBills(tx, cfg, bill, billId, {
      expectedPartyRevision: (await partyRevisionOfOrder(tx, bill))!.revision,
      operatorId: OPERATOR,
    });
    await serveLine(tx, cfg, bill, 1);
    await serveLine(tx, cfg, bill, 2);
    return reprint!.id;
  });
  const jobs = await pull();
  expect(
    await asApp(async (tx) => (await printJobsFor(tx)).find((j) => j.id === copy)?.status),
  ).toBe("printing");
  expect(jobs.map((job) => job.id)).toEqual([copy]);
});

it("ends finished tickets in the same batch even behind live work", async () => {
  const { order, cfg, pull } = await kitchen();
  await order();
  const served = await order();
  await asApp((tx) => serveLine(tx, cfg, served, 1));
  const [live, finished] = await asApp(printJobsFor);
  expect((await pull()).map((j) => j.id)).toEqual([live!.id]);
  expect((await asApp(printJobsFor)).find((j) => j.id === finished!.id)?.status).toBe("skipped");
});

it("keeps a live allergy correction after Undo Served even if the original was skipped", async () => {
  const { order, cfg, pull } = await kitchen();
  const bill = await order();
  await asApp((tx) => serveLine(tx, cfg, bill, 1));
  expect(await pull()).toEqual([]);
  await asApp(async (tx) => {
    await unserveLine(tx, cfg, bill, 1);
    const [item] = await tx.select().from(ticketItems);
    await enqueueAllergyCorrectionSlips(tx, cfg, bill, [
      {
        workingOrderLineId: item!.workingOrderLineId,
        stationId: item!.stationId!,
        quantity: 1000,
        wasStarted: false,
        allergyBlock: null,
      },
    ]);
  });
  const [, correction] = await asApp(printJobsFor);
  expect((await pull()).map((j) => j.id)).toEqual([correction!.id]);
});

it("hands out a staff resend even after service", async () => {
  const { order, cfg, pull, agent } = await kitchen();
  const bill = await order();
  const [ticket] = await pull();
  const resend = await asApp(async (tx) => {
    await reportPrintJob(tx, { jobId: ticket!.id, agentId: agent, outcome: { status: "done" } });
    await serveLine(tx, cfg, bill, 1);
    return resendPrintJob(tx, ticket!.id);
  });
  expect((await pull()).map((job) => job.id)).toEqual([resend.jobId]);
});

it.each([false, true])(
  "keeps a cancellation when this printer printed the previous station’s dish (resent %s)",
  async (resent) => {
    const { order, cfg, pull, deliver, agent, first } = await kitchen();
    const bill = await order();
    const [ticket] = await pull();
    await asApp(async (tx) => {
      await reportPrintJob(tx, { jobId: ticket!.id, agentId: agent, outcome: { status: "done" } });
    });
    const target = resent ? await receiptPrinter({ db }) : first;
    if (resent) {
      const copy = await asApp((tx) =>
        resendPrintJob(tx, ticket!.id, { printerId: target.id, payload: ticket!.payload }),
      );
      expect((await pull(target.id)).map((job) => job.id)).toEqual([copy.jobId]);
      await asApp((tx) =>
        reportPrintJob(tx, { jobId: copy.jobId, agentId: agent, outcome: { status: "done" } }),
      );
    }
    await asApp(async (tx) => {
      const grill = await createStation(tx, { name: "Grill" });
      await attachPrinterToStation(tx, { stationId: grill.id, printerId: target.id });
      const [item] = await tx.select().from(ticketItems);
      await moveDishesToStation(
        tx,
        cfg,
        bill,
        {
          submissionId: crypto.randomUUID(),
          lineIds: [item!.workingOrderLineId],
          stationId: grill.id,
        },
        { deviceId: cfg.origin.deviceId, personId: OPERATOR },
      );
      await cancelLine(tx, cfg, bill, 1);
    });
    const jobs = await asApp(printJobsFor);
    expect(jobs).toHaveLength(resent ? 5 : 4);
    expect([...(await deliver(target.id)), ...(await pull(target.id))].map((j) => j.id)).toContain(
      jobs.at(-1)!.id,
    );
  },
);

it("keeps eight tickets in order across a lost claim and a connection retry", async () => {
  const { order, pull, agent, first } = await kitchen();
  const other = await addPrintAgent({ db });
  const next = () => claimJobs({ db }, other, first.id);
  for (let n = 0; n < 8; n++) await order();
  const tickets = await asApp(printJobsFor);
  expect(tickets).toHaveLength(8);
  const id = tickets[0]!.id;
  expect((await pull())[0]?.id).toBe(id);
  expect(await next()).toEqual([]);
  const past = new Date(Date.now() - 600_000).toISOString();
  await asApp((tx) => tx.update(printJobs).set({ claimedAt: past }).where(eq(printJobs.id, id)));
  expect((await next())[0]?.id).toBe(id);
  await asApp((tx) =>
    reportPrintJob(tx, {
      agentId: other,
      jobId: id,
      outcome: { status: "failed", error: "print_job.connection_refused" },
    }),
  );
  expect(await pull()).toEqual([]);
  await asApp((tx) =>
    tx.update(printJobs).set({ nextAttemptAt: past }).where(eq(printJobs.id, id)),
  );
  for (const ticket of tickets) {
    const [job] = await pull();
    expect(job?.id).toBe(ticket.id);
    expect(job?.payload).toEqual(ticket.payload);
    await asApp((tx) =>
      reportPrintJob(tx, {
        agentId: agent,
        jobId: ticket.id,
        outcome: { status: "done" },
      }),
    );
  }
  expect(await next()).toEqual([]);
});

it.each(["failed", "lost"])("honours Reprint during a %s connection attempt", async (result) => {
  const { order, cfg, pull, agent } = await kitchen();
  const bill = await order();
  const id = (await pull())[0]!.id;
  await asApp((tx) => reprintOrderTickets(tx, cfg, bill));
  expect(await pull()).toEqual([]);
  const past = "2025-01-01T00:00:00.000Z";
  await asApp(async (tx) => {
    if (result === "failed")
      expect(
        await reportPrintJob(tx, {
          jobId: id,
          agentId: agent,
          outcome: { status: "failed", error: "print_job.could_not_connect" },
        }),
      ).toEqual({ updated: true });
    await tx
      .update(printJobs)
      .set({ createdAt: past, claimedAt: past, nextAttemptAt: past })
      .where(eq(printJobs.id, id));
  });
  const [, copy] = await asApp(printJobsFor);
  const [link] = await asApp((tx) => tx.select().from(kitchenPrintJobs));
  const warnings = () =>
    asApp(async (tx) =>
      (await stationOrdersWithPrintProblem(tx, [link!.stationId], [bill], new Date())).get(
        link!.stationId,
      )!,
    );
  expect(await warnings()).toContain(bill);
  expect((await pull()).map((job) => job.id)).toEqual([copy!.id]);
  expect(await warnings()).toContain(bill);
  await asApp((tx) =>
    reportPrintJob(tx, { jobId: copy!.id, agentId: agent, outcome: { status: "done" } }),
  );
  expect(await warnings()).not.toContain(bill);
  expect(await pull()).toEqual([]);
});

it.each(["waiting", "claimed", "removed"])(
  "Reprint covers each station printer separately (%s)",
  async (state) => {
    const { order, cfg, pull, deliver, second } = await kitchen(true);
    const bill = await order();
    const printerId = second!.id;
    const original = (await asApp(printJobsFor)).find((j) => j.printerId === printerId)!;
    if (state === "claimed") expect((await pull(printerId))[0]?.id).toBe(original.id);
    await asApp(async (tx) => {
      if (state === "removed") {
        const [link] = await tx
          .select()
          .from(kitchenPrintJobs)
          .where(eq(kitchenPrintJobs.printJobId, original.id));
        await detachPrinterFromStation(tx, { printerId, stationId: link!.stationId });
      }
      await tx.update(printers).set({ active: false }).where(eq(printers.id, printerId));
      await reprintOrderTickets(tx, cfg, bill);
      await tx.update(printers).set({ active: true }).where(eq(printers.id, printerId));
      if (state === "claimed")
        await tx
          .update(printJobs)
          .set({ claimedAt: "2025-01-01T00:00:00.000Z" })
          .where(eq(printJobs.id, original.id));
    });
    const jobs = await asApp(printJobsFor);
    expect(jobs).toHaveLength(3);
    expect((await deliver()).map((j) => j.id)).toEqual([jobs[2]!.id]);
    expect((await deliver(printerId)).map((j) => j.id)).toEqual(
      state === "removed" ? [] : [original.id],
    );
  },
);

it.each(["Reprint", "move", "printed", "printed elsewhere"])(
  "after service, only a deliberate copy of printed paper survives a failed connection (%s)",
  async (kind) => {
    const { order, cfg, pull, agent, deliver } = await kitchen();
    const bill = await order();
    if (kind === "printed") await deliver();
    if (kind === "printed elsewhere") {
      const [original] = await asApp(printJobsFor);
      const other = await receiptPrinter({ db });
      await asApp(async (tx) => {
        await endMovedPrintJob(tx, original!.id);
        await resendPrintJob(tx, original!.id, { printerId: other.id, payload: original!.payload });
      });
      expect(await deliver(other.id)).toHaveLength(1);
    }
    await asApp(async (tx) => {
      if (kind === "Reprint") return reprintOrderTickets(tx, cfg, bill);
      const [original] = await printJobsFor(tx);
      if (kind === "move") await endMovedPrintJob(tx, original!.id);
      await resendPrintJob(tx, original!.id);
    });
    const copy = (await asApp(printJobsFor)).at(-1);
    expect((await pull()).map((job) => job.id)).toEqual([copy!.id]);
    await asApp(async (tx) => {
      await reportPrintJob(tx, {
        jobId: copy!.id,
        agentId: agent,
        outcome: { status: "failed", error: "print_job.connection_refused" },
      });
      await serveLine(tx, cfg, bill, 1);
      await tx.update(printJobs).set({ nextAttemptAt: null }).where(eq(printJobs.id, copy!.id));
    });
    expect((await pull()).map((j) => j.id)).toEqual(kind.startsWith("printed") ? [copy!.id] : []);
  },
);

it.each(["could_not_connect", "stopped_answering", "lost"])(
  "Reprint of three portions reduced to two keeps the void only if paper may have printed (%s then refused)",
  async (first) => {
    const { order, cfg, pull, agent, deliver } = await kitchen();
    const bill = await order("3");
    const id = (await pull())[0]!.id;
    const past = "2025-01-01T00:00:00.000Z";
    for (const error of [first, "connection_refused"]) {
      await asApp(async (tx) => {
        if (error !== "lost")
          expect(
            await reportPrintJob(tx, {
              jobId: id,
              agentId: agent,
              outcome: { status: "failed", error: `print_job.${error}` },
            }),
          ).toEqual({ updated: true });
        await tx
          .update(printJobs)
          .set({ claimedAt: past, nextAttemptAt: past })
          .where(eq(printJobs.id, id));
      });
      if (error === first) expect((await pull())[0]?.id).toBe(id);
    }
    await asApp(async (tx) => {
      await cancelLine(tx, cfg, bill, 1);
      await reprintOrderTickets(tx, cfg, bill);
    });
    const [, slip, copy] = await asApp(printJobsFor);
    if (first !== "could_not_connect")
      expect((await deliver()).map((j) => j.id)).toEqual([slip!.id]);
    expect((await deliver()).map((j) => j.id)).toEqual([copy!.id]);
    expect(await pull()).toEqual([]);
  },
);

it.each([false, true])(
  "Reprint replaces a resend only if it covers the remaining dishes (served %s)",
  async (served) => {
    const { order, cfg, deliver } = await kitchen();
    const bill = await order("2");
    const [original] = await asApp(printJobsFor);
    const resend = await asApp(async (tx) => {
      await endMovedPrintJob(tx, original!.id);
      const copy = await resendPrintJob(tx, original!.id);
      const { billId } = await splitPartyBill(tx, cfg, bill, [{ lineNo: 2 }]);
      if (served) await serveLine(tx, cfg, bill, 1);
      await reprintOrderTickets(tx, cfg, billId);
      return copy.jobId;
    });
    const jobs = await asApp(printJobsFor);
    expect(jobs).toHaveLength(4);
    const paper = [...(await deliver()), ...(await deliver()), ...(await deliver())];
    expect(paper.map((j) => j.id)).toEqual([...(served ? [] : [resend]), jobs[2]!.id, jobs[3]!.id]);
  },
);

it.each([true, false])(
  "a split ticket needs both station matches before replacement (match %s)",
  async (match) => {
    const { order, cfg } = await kitchen();
    const bill = await order("2");
    const [original] = await asApp(printJobsFor);
    await asApp(async (tx) => {
      const { billId } = await splitPartyBill(tx, cfg, bill, [{ lineNo: 2 }]);
      await reprintOrderTickets(tx, cfg, billId);
      if (!match) {
        const grill = await createStation(tx, { name: "Grill" });
        await tx
          .update(kitchenPrintJobs)
          .set({ stationId: grill.id })
          .where(eq(kitchenPrintJobs.reprint, true));
      }
      await reprintOrderTickets(tx, cfg, bill);
    });
    const jobs = await asApp(printJobsFor);
    expect(jobs.find((j) => j.id === original!.id)?.status).toBe(match ? "skipped" : "queued");
  },
);

it.each(["ticket", "dish", "neither"])(
  "day close keeps old paper linked to an open bill by %s",
  async (link) => {
    const { order } = await kitchen();
    await order();
    await asApp(async (tx) => {
      if (link !== "dish") await tx.delete(kitchenPrintJobLines);
      if (link !== "ticket") await tx.delete(kitchenPrintJobs);
      endKitchenPaperBefore(tx, new Date(Date.now() + 86400000));
    });
    const [ticket] = await asApp(printJobsFor);
    expect(ticket!.status).toBe(link === "neither" ? "failed" : "queued");
  },
);
