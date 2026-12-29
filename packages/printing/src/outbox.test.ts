import { randomUUID } from "node:crypto";
import net from "node:net";
import { eq, inArray } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CORE_MIGRATIONS,
  invoiceDeliveries,
  invoiceSeries,
  printJobs,
  printers,
  sales,
  withTransaction,
} from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  seedCashSale,
  seedCompletedCashRefund,
  seedDevice,
  seedNode,
  seedPerson,
  seedVenue,
} from "@waitron/db/testing/seed.js";
import { createPrinter, updatePrinter } from "./printers.js";
import {
  PRINT_JOB_MOVED,
  canResendPrintJob,
  endMovedPrintJob,
  enqueueA4PrintJob,
  enqueuePrintJob,
  resendPrintJob,
} from "./outbox.js";
import { MAX_DELIVERY_ATTEMPTS } from "./runtime.js";
import { PRINTER_DELETED } from "./printer-delete-jobs.js";
import "./errors.js";

// The central assertion is the NEVER-BLOCK invariant (CLAUDE.md §5): enqueue opens NO socket.
// `node:sqlite` reaches the venue file in-process, so the database work inside the spy's window
// opens no socket of its own.
const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

afterEach(() => {
  vi.restoreAllMocks();
});

async function setup(): Promise<void> {
  await seedVenue(suite.db, {
    name: "Bar",
    invoiceLocales: ["es-ES"],
  });
}

async function jobRow(
  tx: Transaction,
  jobId: string,
): Promise<{ status: string; payload: Uint8Array }> {
  const [row] = await tx
    .select({ status: printJobs.status, payload: printJobs.payload })
    .from(printJobs)
    .where(eq(printJobs.id, jobId));
  return { ...row!, payload: row!.payload! };
}

/**
 * Spy the SINGLE chokepoint every outbound TCP open funnels through. `net.connect` and
 * `net.createConnection` each construct a `net.Socket` and call `.connect()` on it, so one spy on
 * `Socket.prototype.connect` covers all three entry points a network_tcp transport could use.
 */
function spyOnNoSocketOpened() {
  // `Socket.prototype.connect` is overloaded, which `vi.spyOn` cannot type directly.
  return vi.spyOn(
    net.Socket.prototype as unknown as { connect: (...args: unknown[]) => unknown },
    "connect",
  );
}

describe("enqueuePrintJob (never-block outbox)", () => {
  it("queues an office job only for an active office printer", async () => {
    await setup();
    const { saleId } = await seedCashSale(suite.db);
    await withTransaction(suite.db, async (tx) => {
      const receipt = await createPrinter(tx, {
        name: "Receipt",
        transport: "usb",
        localKey: "receipt",
      });
      const stopped = await insertA4Printer(tx, { active: false });
      const office = await insertA4Printer(tx, { host: "10.255.0.5" });
      const at = "2026-11-19T00:00:00.000Z";
      for (const printerId of [receipt.id, stopped]) {
        await expect(enqueueA4PrintJob(tx, printerId, saleId, at)).rejects.toMatchObject({
          code: "printer.not_found",
        });
      }
      const { jobId } = await enqueueA4PrintJob(tx, office, saleId, at);
      expect(await tx.select().from(printJobs)).toMatchObject([
        {
          id: jobId,
          printerId: office,
          saleId,
          kind: "a4",
          pageDocument: "invoice",
          payload: null,
          createdAt: at,
          status: "queued",
        },
      ]);
    });
  });

  it("enqueues a job after reading only the printer", async () => {
    await setup();
    await withTransaction(suite.db, async (tx) => {
      const p = await createPrinter(tx, { name: "Bar", transport: "usb", localKey: "SER-ONCE" });
      const selects = vi.spyOn(suite.db, "select");
      const { jobId } = await enqueuePrintJob(tx, p.id, new Uint8Array([1]), null);
      expect(selects).toHaveBeenCalledTimes(1);
      selects.mockRestore();
      const [row] = await tx
        .select({ printerId: printJobs.printerId })
        .from(printJobs)
        .where(eq(printJobs.id, jobId));
      expect(row).toEqual({ printerId: p.id });
    });
  });

  it("enqueues a queued job with no socket I/O", async () => {
    await setup();
    await withTransaction(suite.db, async (tx) => {
      const p = await createPrinter(tx, {
        name: "Kitchen",
        transport: "network_tcp",
        host: "10.0.0.9",
        port: 9100,
      });
      const noNet = spyOnNoSocketOpened();
      const { jobId } = await enqueuePrintJob(tx, p.id, new Uint8Array([1, 2, 3]), null);

      const row = await jobRow(tx, jobId);
      expect(row.status).toBe("queued");
      expect([...row.payload]).toEqual([1, 2, 3]);
      expect(noNet).not.toHaveBeenCalled(); // the never-block invariant
    });
  });

  it.each(["document", "drawer"] as const)(
    "refuses a %s job on an office printer",
    async (kind) => {
      await setup();
      const printerId = await withTransaction(suite.db, insertA4Printer);
      await expect(
        withTransaction(suite.db, (tx) =>
          enqueuePrintJob(tx, printerId, new Uint8Array([1]), null, { kind: kind }),
        ),
      ).rejects.toMatchObject({ code: "printer.not_found" });
      expect(await suite.db.select({ id: printJobs.id }).from(printJobs)).toEqual([]);
    },
  );

  it("queues on a switched-off receipt printer only when asked to, and never on a deleted one", async () => {
    await setup();
    const enqueue = (printerId: string, whileSwitchedOff?: boolean) =>
      withTransaction(suite.db, (tx) =>
        enqueuePrintJob(tx, printerId, new Uint8Array([1]), null, {
          ...(whileSwitchedOff === undefined ? {} : { whileSwitchedOff }),
        }),
      );
    const [off, deleted] = await withTransaction(suite.db, async (tx) => {
      const ids = [];
      for (const name of ["Off", "Deleted"]) {
        const { id } = await createPrinter(tx, { name, transport: "usb", localKey: name });
        await updatePrinter(tx, id, { active: false });
        ids.push(id);
      }
      await tx
        .update(printers)
        .set({ deletedAt: "2026-11-19T00:00:00.000Z" })
        .where(eq(printers.id, ids[1]!));
      return ids as [string, string];
    });
    for (const attempt of [() => enqueue(off), () => enqueue(off, false)])
      await expect(attempt()).rejects.toMatchObject({ code: "printer.not_found" });
    await expect(enqueue(deleted, true)).rejects.toMatchObject({ code: "printer.not_found" });
    const { jobId } = await enqueue(off, true);
    expect(
      await suite.db
        .select({ id: printJobs.id, printerId: printJobs.printerId, status: printJobs.status })
        .from(printJobs),
    ).toEqual([{ id: jobId, printerId: off, status: "queued" }]);
  });

  it("throws printer.not_found for an absent printer, still opening no socket", async () => {
    await setup();
    const noNet = spyOnNoSocketOpened();
    const code = await withTransaction(suite.db, async (tx) => {
      try {
        await enqueuePrintJob(tx, randomUUID(), new Uint8Array([9]), null);
        return undefined;
      } catch (error) {
        return (error as { code?: string }).code;
      }
    });
    expect(code).toBe("printer.not_found");
    expect(noNet).not.toHaveBeenCalled();
  });

  it("throws printer.not_found for a DEACTIVATED printer (disabled, not merely soft-hidden)", async () => {
    // The active-printer enqueue in the same block is the control: the ONLY difference between the
    // two calls is the `active` flag.
    await setup();
    const code = await withTransaction(suite.db, async (tx) => {
      const p = await createPrinter(tx, {
        name: "Kitchen",
        transport: "network_tcp",
        host: "10.0.0.9",
      });
      const { jobId } = await enqueuePrintJob(tx, p.id, new Uint8Array([1]), null);
      expect((await jobRow(tx, jobId)).status).toBe("queued");

      await updatePrinter(tx, p.id, { active: false });
      try {
        await enqueuePrintJob(tx, p.id, new Uint8Array([2]), null);
        return undefined;
      } catch (error) {
        return (error as { code?: string }).code;
      }
    });
    expect(code).toBe("printer.not_found");
  });
});

describe("resendPrintJob", () => {
  it("refuses a receipt resend whose original job names an office printer", async () => {
    await setup();
    const { printerId, jobId } = await withTransaction(suite.db, async (tx) => {
      const printerId = await insertA4Printer(tx);
      const [job] = await tx
        .insert(printJobs)
        .values({
          printerId,
          payload: new Uint8Array([1]),
          status: "failed",
          attempts: MAX_DELIVERY_ATTEMPTS,
        })
        .returning({ id: printJobs.id });
      return { printerId, jobId: job!.id };
    });
    await expect(
      withTransaction(suite.db, (tx) => resendPrintJob(tx, jobId)),
    ).rejects.toMatchObject({ code: "printer.not_found", params: { id: printerId } });
  });

  it.each(["done", "failed"] as const)("refuses a terminal %s drawer command", async (status) => {
    await setup();
    await withTransaction(suite.db, async (tx) => {
      const printer = await createPrinter(tx, {
        name: "Drawer",
        transport: "network_tcp",
        host: "printer.local",
      });
      const original = await enqueuePrintJob(
        tx,
        printer.id,
        new Uint8Array([27, 112, 0, 25, 250]),
        null,
        { kind: "drawer" },
      );
      await tx
        .update(printJobs)
        .set({ status, attempts: 5 })
        .where(eq(printJobs.id, original.jobId));
      await expect(resendPrintJob(tx, original.jobId)).rejects.toMatchObject({
        code: "print_job.not_resendable",
      });
      const jobs = await tx.select().from(printJobs).where(eq(printJobs.printerId, printer.id));
      expect(jobs).toHaveLength(1);
      expect(jobs[0]!.kind).toBe("drawer");
      expect(canResendPrintJob(jobs[0]!)).toBe(false);
    });
  });

  it.each(["done", "failed"] as const)(
    "copies a terminal %s job byte-for-byte into a new queue entry",
    async (status) => {
      await setup();
      await withTransaction(suite.db, async (tx) => {
        const printer = await createPrinter(tx, {
          name: "Resend",
          transport: "network_tcp",
          host: "printer.local",
        });
        const payload = new Uint8Array([0, 27, 64, 255, 29, 86, 0]);
        const original = await enqueuePrintJob(tx, printer.id, payload, "sample_receipt");
        await tx
          .update(printJobs)
          .set({
            status,
            attempts: 5,
            lastError: "paper",
            deliveredAt: status === "done" ? new Date().toISOString() : null,
          })
          .where(eq(printJobs.id, original.jobId));
        const [before] = await tx.select().from(printJobs).where(eq(printJobs.id, original.jobId));
        const result = await resendPrintJob(tx, original.jobId);
        expect(result.jobId).not.toBe(original.jobId);
        const [copy] = await tx.select().from(printJobs).where(eq(printJobs.id, result.jobId));
        expect(copy).toMatchObject({
          kind: "document",
          printerId: printer.id,
          status: "queued",
          attempts: 0,
          lastError: null,
          deliveredAt: null,
          claimedAt: null,
          claimedBy: null,
          printoutKind: "sample_receipt",
        });
        expect([...copy!.payload!]).toEqual([...payload]);
        expect(
          (await tx.select().from(printJobs).where(eq(printJobs.id, original.jobId)))[0],
        ).toEqual(before);
      });
    },
  );

  it("names the original job a resend copies, and a resend of that resend names the same original", async () => {
    await setup();
    await withTransaction(suite.db, async (tx) => {
      const printer = await createPrinter(tx, {
        name: "Resend",
        transport: "network_tcp",
        host: "printer.local",
      });
      const original = await enqueuePrintJob(tx, printer.id, new Uint8Array([1]), null);
      const exhausted = { status: "failed", attempts: 5 } as const;
      await tx.update(printJobs).set(exhausted).where(eq(printJobs.id, original.jobId));
      const first = await resendPrintJob(tx, original.jobId);
      await tx.update(printJobs).set(exhausted).where(eq(printJobs.id, first.jobId));
      const second = await resendPrintJob(tx, first.jobId);

      const resendOf = async (jobId: string) =>
        (await tx.select().from(printJobs).where(eq(printJobs.id, jobId)))[0]!.resendOf;
      expect(await resendOf(original.jobId)).toBeNull();
      expect(await resendOf(first.jobId)).toBe(original.jobId);
      expect(await resendOf(second.jobId)).toBe(original.jobId);
    });
  });

  it.each([false, true, null] as const)(
    "preserves receiptCopy=%s across two queue resends",
    async (receiptCopy) => {
      await setup();
      await withTransaction(suite.db, async (tx) => {
        const printer = await createPrinter(tx, {
          name: "Receipts",
          transport: "network_tcp",
          host: "printer.local",
        });
        const payload = new Uint8Array([27, 64, 29, 86, 0]);
        const first = await enqueuePrintJob(tx, printer.id, payload, null, {
          receiptCopy,
        });
        const exhausted = { status: "failed", attempts: 5 } as const;
        await tx.update(printJobs).set(exhausted).where(eq(printJobs.id, first.jobId));
        const second = await resendPrintJob(tx, first.jobId);
        await tx.update(printJobs).set(exhausted).where(eq(printJobs.id, second.jobId));
        const third = await resendPrintJob(tx, second.jobId);
        for (const { jobId } of [first, second, third]) {
          const [row] = await tx.select().from(printJobs).where(eq(printJobs.id, jobId));
          expect(row!.receiptCopy).toBe(receiptCopy);
          expect([...row!.payload!]).toEqual([...payload]);
        }
        const unrelated = await enqueuePrintJob(tx, printer.id, new Uint8Array([1]), null);
        const [row] = await tx.select().from(printJobs).where(eq(printJobs.id, unrelated.jobId));
        expect(row!.receiptCopy).toBeNull();
      });
    },
  );

  const HALFWAY = "print_job.stopped_answering";
  const NO_CONNECTION = "print_job.could_not_connect";
  const NUMBERED = { version: 1, builder: "collection_ticket" };
  const MARK = { mayHavePrinted: true };
  it.each([
    ["an original stopped halfway", false, true, HALFWAY, null, MARK],
    [
      "a numbered original stopped halfway",
      false,
      true,
      HALFWAY,
      NUMBERED,
      { ...NUMBERED, ...MARK },
    ],
    ["an original taken and never reported", false, true, null, null, MARK],
    ["an original that never connected", false, true, NO_CONNECTION, null, null],
    ["an original refused", false, true, "print_job.connection_refused", null, null],
    ["an original already marked", false, true, NO_CONNECTION, MARK, MARK],
    ["an original no agent took", false, false, null, null, null],
    ["a copy stopped halfway", true, true, HALFWAY, null, null],
    ["another printout stopped halfway", null, true, HALFWAY, NUMBERED, NUMBERED],
  ] as const)(
    "marks as possibly printed the resend of %s only when paper may be out",
    async (_name, receiptCopy, taken, failure, before, after) => {
      await setup();
      await withTransaction(suite.db, async (tx) => {
        const printer = await createPrinter(tx, {
          name: "Receipts",
          transport: "network_tcp",
          host: "printer.local",
        });
        const { jobId } = await enqueuePrintJob(tx, printer.id, new Uint8Array([1]), null, {
          receiptCopy,
          saleId: receiptCopy === false ? (await seedCashSale(tx)).saleId : null,
          reprintDocument: before,
        });
        const at = new Date().toISOString();
        await tx
          .update(printJobs)
          .set({
            status: "failed",
            attempts: MAX_DELIVERY_ATTEMPTS,
            claimedAt: taken ? at : null,
            lastDeliveryFailure: failure,
            lastDeliveryFailureAt: failure && at,
          })
          .where(eq(printJobs.id, jobId));
        const resent = await resendPrintJob(tx, jobId);
        const [row] = await tx.select().from(printJobs).where(eq(printJobs.id, resent.jobId));
        expect(row!.reprintDocument).toEqual(after);
      });
    },
  );

  it("stores the sale a job is enqueued with, and every resend in its chain carries it", async () => {
    await setup();
    const nodeId = await seedNode(suite.db);
    const { deviceId } = await seedDevice(suite.db);
    await withTransaction(suite.db, async (tx) => {
      const [series] = await tx
        .insert(invoiceSeries)
        .values({ nodeId, code: "A" })
        .returning({ id: invoiceSeries.id });
      const [sale] = await tx
        .insert(sales)
        .values({
          source: "device",
          deviceId,
          nodeId,
          seriesId: series!.id,
          invoiceNumber: 1,
          issuedAt: "2026-10-01T12:00:00.000Z",
          issuedOffsetMinutes: 120,
          total: 1000,
          vatBreakdown: [],
          locale: "es",
          invoiceLocales: ["es"],
          fiscalBackend: "fake",
          fiscalState: "not_applicable",
        })
        .returning({ id: sales.id });
      const printer = await createPrinter(tx, {
        name: "Receipts",
        transport: "network_tcp",
        host: "printer.local",
      });
      const receipt = await enqueuePrintJob(tx, printer.id, new Uint8Array([1]), null, {
        saleId: sale!.id,
      });
      const unlinked = await enqueuePrintJob(tx, printer.id, new Uint8Array([2]), null);
      const exhausted = { status: "failed", attempts: 5 } as const;
      await tx.update(printJobs).set(exhausted).where(eq(printJobs.id, receipt.jobId));
      const first = await resendPrintJob(tx, receipt.jobId);
      await tx.update(printJobs).set(exhausted).where(eq(printJobs.id, first.jobId));
      const second = await resendPrintJob(tx, first.jobId);

      const saleId = async (jobId: string) =>
        (await tx.select().from(printJobs).where(eq(printJobs.id, jobId)))[0]!.saleId;
      expect(await saleId(receipt.jobId)).toBe(sale!.id);
      expect(await saleId(first.jobId)).toBe(sale!.id);
      expect(await saleId(second.jobId)).toBe(sale!.id);
      expect(await saleId(unlinked.jobId)).toBeNull();
    });
  });

  it.each([
    ["marks an original queued after another print of its sale stopped halfway", HALFWAY, null],
    ["marks an original after a halfway stop and then no power", NO_CONNECTION, MARK],
    ["marks an original while a second try after no power is printing", NO_CONNECTION, null, true],
    ["leaves an original unmarked after another print never connected", NO_CONNECTION, null],
  ] as const)(
    "%s",
    async (_name, lastDeliveryFailure, reprintDocument, printing: boolean = false) => {
      await setup();
      const { saleId } = await seedCashSale(suite.db);
      await withTransaction(suite.db, async (tx) => {
        const { id } = await createPrinter(tx, { name: "Bar", transport: "usb", localKey: "BAR" });
        const queue = async (receiptCopy: boolean) => {
          const about = { saleId, receiptCopy };
          const { jobId } = await enqueuePrintJob(tx, id, new Uint8Array([1]), null, about);
          return (await tx.select().from(printJobs).where(eq(printJobs.id, jobId)))[0]!;
        };
        const first = await queue(false);
        const at = new Date().toISOString();
        await tx
          .update(printJobs)
          .set({
            status: printing ? "printing" : "failed",
            claimedAt: at,
            lastDeliveryFailure,
            lastDeliveryFailureAt: at,
            reprintDocument,
          })
          .where(eq(printJobs.id, first.id));
        const marked = printing || lastDeliveryFailure === HALFWAY || reprintDocument !== null;
        expect((await queue(false)).reprintDocument).toEqual(marked ? MARK : null);
        expect((await queue(true)).reprintDocument).toBeNull();
      });
    },
  );

  it.each([
    ["marks an original after an office page with an unknown outcome", "unknown", null, MARK],
    ["marks an original after a paper that timed out", "failed", "timeout", MARK],
    ["leaves an original unmarked after a refused office page", "failed", "printer_refused", null],
  ] as const)("%s", async (_name, status, failureCode, expected) => {
    await setup();
    const { saleId } = await seedCashSale(suite.db);
    const personId = await seedPerson(suite.db);
    await withTransaction(suite.db, async (tx) => {
      await tx.insert(invoiceDeliveries).values({
        saleId,
        personId,
        requestKey: "page",
        medium: "a4",
        designation: "original",
        generation: 1,
        status,
        failureCode,
      });
      const { id } = await createPrinter(tx, { name: "Bar", transport: "usb", localKey: "BAR" });
      const { jobId } = await enqueuePrintJob(tx, id, new Uint8Array([1]), null, {
        saleId,
        receiptCopy: false,
      });
      const [row] = await tx.select().from(printJobs).where(eq(printJobs.id, jobId));
      expect(row!.reprintDocument).toEqual(expected);
    });
  });

  it("stores a receipt's chosen language and copies it to a resend on either printer", async () => {
    await setup();
    await withTransaction(suite.db, async (tx) => {
      const { saleId } = await seedCashSale(tx);
      const printer = await createPrinter(tx, {
        name: "Receipts",
        transport: "network_tcp",
        host: "printer.local",
      });
      const other = await createPrinter(tx, {
        name: "Bar receipts",
        transport: "network_tcp",
        host: "bar.local",
      });
      const chosen = await enqueuePrintJob(tx, printer.id, Uint8Array.of(1), null, {
        saleId,
        receiptCopy: true,
        pageLanguage: "es",
      });
      const own = await enqueuePrintJob(tx, printer.id, Uint8Array.of(2), null, {
        saleId,
        receiptCopy: true,
      });
      const exhausted = { status: "failed", attempts: 5 } as const;
      await tx
        .update(printJobs)
        .set(exhausted)
        .where(inArray(printJobs.id, [chosen.jobId, own.jobId]));
      const same = await resendPrintJob(tx, chosen.jobId);
      const moved = await resendPrintJob(tx, chosen.jobId, {
        printerId: other.id,
        payload: Uint8Array.of(3),
      });
      const ownResend = await resendPrintJob(tx, own.jobId);

      const language = async (jobId: string) =>
        (await tx.select().from(printJobs).where(eq(printJobs.id, jobId)))[0]!.pageLanguage;
      expect(await language(chosen.jobId)).toBe("es");
      expect(await language(same.jobId)).toBe("es");
      expect(await language(moved.jobId)).toBe("es");
      expect(await language(own.jobId)).toBeNull();
      expect(await language(ownResend.jobId)).toBeNull();
    });
  });

  it("carries the refund id when resending the original job and its retry", async () => {
    await setup();
    await withTransaction(suite.db, async (tx) => {
      const sale = await seedCashSale(tx);
      const personId = await seedPerson(tx);
      const tenderRefundId = await seedCompletedCashRefund(tx, { ...sale, personId });
      const printer = await createPrinter(tx, {
        name: "Receipts",
        transport: "network_tcp",
        host: "printer.local",
      });
      const original = await enqueuePrintJob(tx, printer.id, Uint8Array.of(1), null, {
        tenderRefundId,
      });
      const resend = async (jobId: string) => {
        await tx.update(printJobs).set({ status: "done" }).where(eq(printJobs.id, jobId));
        return resendPrintJob(tx, jobId);
      };
      const first = await resend(original.jobId);
      const second = await resend(first.jobId);
      const retries = await tx
        .select()
        .from(printJobs)
        .where(inArray(printJobs.id, [first.jobId, second.jobId]));
      expect(retries).toMatchObject([{ tenderRefundId }, { tenderRefundId }]);
    });
  });

  it.each([
    ["queued", 0],
    ["printing", 0],
    ["failed", 4],
  ] as const)("refuses a %s job that can still print automatically", async (status, attempts) => {
    await setup();
    await withTransaction(suite.db, async (tx) => {
      const printer = await createPrinter(tx, {
        name: "Pending",
        transport: "network_tcp",
        host: "printer.local",
      });
      const original = await enqueuePrintJob(tx, printer.id, new Uint8Array([1]), null);
      await tx.update(printJobs).set({ status, attempts }).where(eq(printJobs.id, original.jobId));
      await expect(resendPrintJob(tx, original.jobId)).rejects.toMatchObject({
        code: "print_job.not_resendable",
      });
      expect(
        await tx.select().from(printJobs).where(eq(printJobs.printerId, printer.id)),
      ).toHaveLength(1);
    });
  });

  it("resends to another printer with the bytes it is given, in the same chain, sale and marking", async () => {
    await setup();
    const nodeId = await seedNode(suite.db);
    await withTransaction(suite.db, async (tx) => {
      const [series] = await tx.insert(invoiceSeries).values({ nodeId, code: "A" }).returning();
      const [sale] = await tx
        .insert(sales)
        .values({
          source: "operator_script",
          nodeId,
          seriesId: series!.id,
          invoiceNumber: 1,
          issuedAt: "2026-10-22T12:00:00.000Z",
          issuedOffsetMinutes: 0,
          total: 100,
          vatBreakdown: [],
          locale: "en-GB",
          invoiceLocales: ["en-GB"],
          fiscalBackend: "fake",
          fiscalState: "not_applicable",
        })
        .returning();
      const narrow = await createPrinter(tx, {
        name: "Narrow",
        transport: "network_tcp",
        host: "narrow.local",
      });
      const wide = await createPrinter(tx, {
        name: "Wide",
        transport: "network_tcp",
        host: "wide.local",
      });
      const original = await enqueuePrintJob(tx, narrow.id, new Uint8Array([1]), null, {
        saleId: sale!.id,
        receiptCopy: true,
      });
      const exhausted = { status: "failed", attempts: 5 } as const;
      await tx.update(printJobs).set(exhausted).where(eq(printJobs.id, original.jobId));
      const first = await resendPrintJob(tx, original.jobId);
      await tx.update(printJobs).set(exhausted).where(eq(printJobs.id, first.jobId));

      const moved = await resendPrintJob(tx, first.jobId, {
        printerId: wide.id,
        payload: new Uint8Array([2, 3]),
      });

      const [row] = await tx.select().from(printJobs).where(eq(printJobs.id, moved.jobId));
      expect(row).toMatchObject({
        printerId: wide.id,
        payload: new Uint8Array([2, 3]),
        kind: "document",
        status: "queued",
        resendOf: original.jobId,
        saleId: sale!.id,
        receiptCopy: true,
      });
    });
  });

  it("refuses a drawer command sent to another printer, as it does on its own", async () => {
    await setup();
    await withTransaction(suite.db, async (tx) => {
      const drawer = await createPrinter(tx, {
        name: "Drawer",
        transport: "network_tcp",
        host: "printer.local",
      });
      const other = await createPrinter(tx, {
        name: "Other",
        transport: "network_tcp",
        host: "other.local",
      });
      const original = await enqueuePrintJob(
        tx,
        drawer.id,
        new Uint8Array([27, 112, 0, 25, 250]),
        null,
        { kind: "drawer" },
      );
      await tx
        .update(printJobs)
        .set({ status: "failed", attempts: 5 })
        .where(eq(printJobs.id, original.jobId));
      await expect(
        resendPrintJob(tx, original.jobId, {
          printerId: other.id,
          payload: new Uint8Array([27, 112, 0, 25, 250]),
        }),
      ).rejects.toMatchObject({ code: "print_job.not_resendable" });
      expect(await tx.select().from(printJobs)).toHaveLength(1);
    });
  });

  it("refuses unknown jobs and disabled printers", async () => {
    await setup();
    await withTransaction(suite.db, async (tx) => {
      const printer = await createPrinter(tx, {
        name: "Disabled",
        transport: "network_tcp",
        host: "printer.local",
      });
      const original = await enqueuePrintJob(tx, printer.id, new Uint8Array([1]), null);
      await tx.update(printJobs).set({ status: "done" }).where(eq(printJobs.id, original.jobId));
      await expect(resendPrintJob(tx, randomUUID())).rejects.toMatchObject({
        code: "print_job.not_found",
      });
      await updatePrinter(tx, printer.id, { active: false });
      await expect(resendPrintJob(tx, original.jobId)).rejects.toMatchObject({
        code: "printer.not_found",
      });
    });
  });
});

describe("a deleted printer's jobs", () => {
  async function deletedPrinterWithJobs() {
    return withTransaction(suite.db, async (tx) => {
      const printer = await createPrinter(tx, {
        name: "Deleted",
        transport: "network_tcp",
        host: "printer.local",
      });
      const done = await enqueuePrintJob(tx, printer.id, new Uint8Array([1]), null);
      const ended = await enqueuePrintJob(tx, printer.id, new Uint8Array([2]), null);
      await tx.update(printJobs).set({ status: "done" }).where(eq(printJobs.id, done.jobId));
      await tx
        .update(printJobs)
        .set({ status: "failed", attempts: 5, lastError: PRINTER_DELETED })
        .where(eq(printJobs.id, ended.jobId));
      await tx
        .update(printers)
        .set({ active: false, deletedAt: "2026-10-10T09:00:00.000Z" })
        .where(eq(printers.id, printer.id));
      return { printerId: printer.id, done: done.jobId, ended: ended.jobId };
    });
  }

  it("cannot be resent once a delete ended them, whatever the kind, status and attempts say", () => {
    const exhausted = { kind: "document", status: "failed", attempts: 5 } as const;
    expect(canResendPrintJob({ ...exhausted, lastError: PRINTER_DELETED })).toBe(false);
    expect(canResendPrintJob({ ...exhausted, lastError: "paper" })).toBe(true);
    expect(canResendPrintJob({ ...exhausted, lastError: null })).toBe(true);
    expect(canResendPrintJob(exhausted)).toBe(true);
  });

  it("answers printer.not_found to a resend of any of them, before its eligibility, and adds no job", async () => {
    await setup();
    const { printerId, done, ended } = await deletedPrinterWithJobs();
    const before = await suite.db.select().from(printJobs);

    for (const jobId of [done, ended]) {
      await expect(
        withTransaction(suite.db, (tx) => resendPrintJob(tx, jobId)),
      ).rejects.toMatchObject({ code: "printer.not_found", params: { id: printerId } });
    }
    expect(await suite.db.select().from(printJobs)).toEqual(before);
  });

  it("answers printer.not_found to a new job for a deleted printer", async () => {
    await setup();
    const { printerId } = await deletedPrinterWithJobs();
    const before = await suite.db.select().from(printJobs);

    await expect(
      withTransaction(suite.db, (tx) => enqueuePrintJob(tx, printerId, new Uint8Array([3]), null)),
    ).rejects.toMatchObject({ code: "printer.not_found", params: { id: printerId } });
    expect(await suite.db.select().from(printJobs)).toEqual(before);
  });
});

describe("completed invoice receipt resends", () => {
  it.each([false, true, null] as const)(
    "resends completed documents only when receiptCopy=%s is not an original",
    async (receiptCopy) => {
      await setup();
      const job = await withTransaction(suite.db, async (tx) => {
        const printer = await createPrinter(tx, {
          name: "Receipt",
          transport: "network_tcp",
          host: "printer.test",
        });
        const job = await enqueuePrintJob(tx, printer.id, new Uint8Array([1, 2]), null, {
          receiptCopy,
        });
        await tx.update(printJobs).set({ status: "done" }).where(eq(printJobs.id, job.jobId));
        return job;
      });
      const before = await suite.db.select().from(printJobs);
      expect(canResendPrintJob(before[0]!)).toBe(receiptCopy !== false);
      if (receiptCopy === false) {
        await expect(
          withTransaction(suite.db, (tx) => resendPrintJob(tx, job.jobId)),
        ).rejects.toMatchObject({ code: "print_job.not_resendable" });
        expect(await suite.db.select().from(printJobs)).toEqual(before);
      } else {
        const next = await withTransaction(suite.db, (tx) => resendPrintJob(tx, job.jobId));
        const [row] = await suite.db.select().from(printJobs).where(eq(printJobs.id, next.jobId));
        expect(row).toMatchObject({
          resendOf: job.jobId,
          receiptCopy,
          status: "queued",
          payload: new Uint8Array([1, 2]),
        });
      }
    },
  );
});

it.each(["same original", "same copy", "other original"] as const)(
  "permits an exhausted original retry unless a completed %s belongs to it",
  async (completedKind) => {
    await setup();
    const nodeId = await seedNode(suite.db);
    const saleId = randomUUID();
    const first = await withTransaction(suite.db, async (tx) => {
      const [series] = await tx.insert(invoiceSeries).values({ nodeId, code: "A" }).returning();
      const invoice = {
        source: "operator_script" as const,
        issuedOffsetMinutes: 0,
        fiscalBackend: "fake",
        fiscalState: "not_applicable" as const,
        nodeId,
        seriesId: series!.id,
        issuedAt: "2026-10-22T12:00:00.000Z",
        locale: "en-GB",
        invoiceLocales: ["en-GB"],
        total: 100,
        vatBreakdown: [],
      };
      const otherSaleId = randomUUID();
      await tx.insert(sales).values([
        { ...invoice, id: saleId, invoiceNumber: 1 },
        { ...invoice, id: otherSaleId, invoiceNumber: 2 },
      ]);
      const printer = await createPrinter(tx, {
        name: "Receipt",
        transport: "network_tcp",
        host: "printer.test",
      });
      const first = await enqueuePrintJob(tx, printer.id, new Uint8Array([1]), null, {
        saleId,
        receiptCopy: false,
      });
      await tx
        .update(printJobs)
        .set({ status: "failed", attempts: 5 })
        .where(eq(printJobs.id, first.jobId));
      const completed =
        completedKind === "same original"
          ? await resendPrintJob(tx, first.jobId)
          : await enqueuePrintJob(tx, printer.id, new Uint8Array([2]), null, {
              saleId: completedKind === "other original" ? otherSaleId : saleId,
              receiptCopy: completedKind === "same copy",
            });
      await tx.update(printJobs).set({ status: "done" }).where(eq(printJobs.id, completed.jobId));
      return first;
    });
    const before = await suite.db.select().from(printJobs);
    if (completedKind === "same original") {
      await expect(
        withTransaction(suite.db, (tx) => resendPrintJob(tx, first.jobId)),
      ).rejects.toMatchObject({ code: "print_job.not_resendable" });
      expect(await suite.db.select().from(printJobs)).toEqual(before);
    } else {
      const retry = await withTransaction(suite.db, (tx) => resendPrintJob(tx, first.jobId));
      const [row] = await suite.db.select().from(printJobs).where(eq(printJobs.id, retry.jobId));
      expect(row).toMatchObject({
        saleId,
        receiptCopy: false,
        status: "queued",
        resendOf: first.jobId,
        payload: new Uint8Array([1]),
      });
    }
  },
);

it.each(["queued", "printing", "failed"] as const)(
  "admits only one retry while the original's successor is %s",
  async (status) => {
    await setup();
    const nodeId = await seedNode(suite.db);
    const original = await withTransaction(suite.db, async (tx) => {
      const [series] = await tx.insert(invoiceSeries).values({ nodeId, code: "A" }).returning();
      const [sale] = await tx
        .insert(sales)
        .values({
          source: "operator_script",
          nodeId,
          seriesId: series!.id,
          invoiceNumber: 1,
          issuedAt: "2026-10-22T12:00:00.000Z",
          issuedOffsetMinutes: 0,
          total: 100,
          vatBreakdown: [],
          locale: "en-GB",
          invoiceLocales: ["en-GB"],
          fiscalBackend: "fake",
          fiscalState: "not_applicable",
        })
        .returning();
      const printer = await createPrinter(tx, {
        name: "Receipt",
        transport: "network_tcp",
        host: "printer.test",
      });
      const job = await enqueuePrintJob(tx, printer.id, new Uint8Array([1]), null, {
        saleId: sale!.id,
        receiptCopy: false,
      });
      await tx
        .update(printJobs)
        .set({ status: "failed", attempts: 5 })
        .where(eq(printJobs.id, job.jobId));
      return job;
    });
    const first = await withTransaction(suite.db, (tx) => resendPrintJob(tx, original.jobId));
    await withTransaction(suite.db, (tx) =>
      tx
        .update(printJobs)
        .set({ status, attempts: status === "failed" ? 1 : 0 })
        .where(eq(printJobs.id, first.jobId)),
    );
    const before = await suite.db.select().from(printJobs);
    const attempts = await Promise.allSettled([
      withTransaction(suite.db, (tx) => resendPrintJob(tx, original.jobId)),
      withTransaction(suite.db, (tx) => resendPrintJob(tx, original.jobId)),
    ]);
    for (const attempt of attempts) {
      expect(attempt.status).toBe("rejected");
      if (attempt.status === "rejected")
        expect(attempt.reason).toMatchObject({ code: "print_job.not_resendable" });
    }
    expect(await suite.db.select().from(printJobs)).toEqual(before);
  },
);

describe("endMovedPrintJob", () => {
  it("ends a waiting document job where it was stuck, and leaves any other job as it was", async () => {
    await setup();
    await withTransaction(suite.db, async (tx) => {
      const printer = await createPrinter(tx, {
        name: "Stuck",
        transport: "network_tcp",
        host: "printer.local",
      });
      const job = async (
        values: Partial<typeof printJobs.$inferInsert>,
        kind: "document" | "drawer" = "document",
      ) => {
        const { jobId } = await enqueuePrintJob(tx, printer.id, new Uint8Array([1]), null, {
          kind: kind,
        });
        await tx.update(printJobs).set(values).where(eq(printJobs.id, jobId));
        return jobId;
      };
      const ended = [
        await job({ status: "queued" }),
        await job({ status: "failed", attempts: MAX_DELIVERY_ATTEMPTS - 1, lastError: "paper" }),
      ];
      const kept = [
        await job({ status: "printing" }),
        await job({ status: "done" }),
        await job({ status: "failed", attempts: MAX_DELIVERY_ATTEMPTS, lastError: "paper" }),
        await job({ status: "queued" }, "drawer"),
      ];
      const before = await tx.select().from(printJobs).where(inArray(printJobs.id, kept));

      for (const id of ended) expect(await endMovedPrintJob(tx, id)).toBe(true);
      for (const id of kept) expect(await endMovedPrintJob(tx, id)).toBe(false);

      expect(
        await tx
          .select({
            status: printJobs.status,
            attempts: printJobs.attempts,
            lastError: printJobs.lastError,
          })
          .from(printJobs)
          .where(inArray(printJobs.id, ended)),
      ).toEqual(
        ended.map(() => ({
          status: "failed",
          attempts: MAX_DELIVERY_ATTEMPTS,
          lastError: PRINT_JOB_MOVED,
        })),
      );
      expect(await tx.select().from(printJobs).where(inArray(printJobs.id, kept))).toEqual(before);
    });
  });
});
