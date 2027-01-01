import { enqueueA4PrintJob } from "@waitron/printing";
import { sampleDocument } from "./sample-receipt.js";
import { dateA4Job, readDeliveryAndClaim } from "./testing/a4-print-job.js";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { AsyncResource } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import {
  a4HoldCodes,
  installChangeFeed,
  subscribeToChanges,
  invoiceDeliveries,
  invoiceSeries,
  printerDocumentFormat,
  printerMedia,
  printers,
  printJobs,
  printAgents,
  sales,
  taxpayer,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { hashDeviceToken, startManagementSession } from "@waitron/identity";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import sharp from "sharp";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { createClient, PAGE_FORMATS, PAGE_HOLDS, PAGE_MEDIA } from "@waitron/print-agent";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedNode, seedPerson, seedTaxpayer, seedVenue } from "@waitron/db/testing/seed.js";
import { recordSale } from "@waitron/core";
import { enabledModules, fiscalSlot, parseModuleConfig } from "@waitron/module";
import type { TrustedClock } from "@waitron/fiscal";
import { jobOrigin, nodeId as brandNode, seriesId } from "@waitron/shared";
import { ALL_MODULES } from "./modules.js";
import { venueModuleConfig } from "./provision.js";
import {
  abandonInvoiceEmail,
  reserveInvoiceDelivery,
  settleInvoiceEmail,
  startInvoiceEmail,
} from "./invoice-delivery.js";
import { claimInvoicePagePrint } from "./invoice-page-print.js";
import { readInvoiceDocument } from "./invoice-document.js";
import { registerPagePrinter } from "./page-printers.js";
import { renderInvoicePdf } from "./invoice-pdf.js";
import { renderInvoiceRaster } from "./invoice-raster.js";
import { encodeInvoiceRaster } from "./invoice-raster-encode.js";
import { LiveEvents, changeSubscriber } from "./live-api.js";
import { mountPrintApi } from "./print-api.js";
import { renderInvoicePage, type PageFormat } from "./page-print-api.js";
import { FULL_INVOICE_DOCUMENT_FIXTURE } from "./testing/full-invoice-fixture.js";
import { createPairingMode } from "./pairing-mode.js";
import type { ReceiptDocumentInput } from "./receipt-document.js";
import type { TradingContext } from "./trading-context.js";
import "./errors.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
const T0 = Date.parse("2026-10-12T10:00:00.000Z");
const at = (ms: number) => new Date(T0 + ms);
const SECRET = "synthetic-agent-secret";
const clock: TrustedClock = {
  now: () => ({
    instant: new Date("2026-10-12T09:00:00.000Z"),
    offsetMinutes: 0,
    confident: true,
    confidence: "anchored",
    anchorAgeSeconds: 0,
  }),
  anchor: () => {
    throw new Error("Unused anchor");
  },
  currentAnchor: () => null,
};

type Render = (
  document: ReceiptDocumentInput,
  format: PageFormat,
  resolutionDpi: number,
) => Promise<Buffer>;

type Venue = Awaited<ReturnType<typeof venue>>;

async function venue(
  opts: {
    render?: Render;
    realClock?: true;
    bus?: LiveEvents;
    /** Wraps the real invoice read. */
    read?: (
      tx: Transaction,
      saleId: string,
      real: () => Promise<ReceiptDocumentInput>,
    ) => Promise<ReceiptDocumentInput>;
  } = {},
) {
  await seedPerson(suite.db, { id: "staff-one" });
  await seedTaxpayer(suite.db);
  await suite.db.update(taxpayer).set({ taxpayerDomicile: "Saved domicile" });
  await seedVenue(suite.db, {
    name: "Bar",
    invoiceLocales: ["es-ES"],
  });
  const nodeId = await seedNode(suite.db);
  const [series] = await suite.db
    .insert(invoiceSeries)
    .values({ nodeId, code: "F", purpose: "full" })
    .returning();
  const backend = fiscalSlot(
    enabledModules(ALL_MODULES, venueModuleConfig(parseModuleConfig({}, ALL_MODULES), "GB-vat")),
    null,
  ).makeBackend({ db: suite.db, clock, environment: "preproduction" });
  const cfg: TradingContext = {
    nodeId: brandNode(nodeId),
    locale: "es-ES",
    simplifiedInvoiceLimit: null,
  };
  const agentOne = await agent("Back office agent");
  const agentTwo = await agent("Re-paired agent");
  const state = { now: at(0), reads: 0 };
  const app = new Hono();
  mountPrintApi(
    app,
    {
      db: suite.db,
      bus: opts.bus,
      cfg,
      pairingMode: createPairingMode(),
      readMembership: async () => null,
      venueLocale: "es-ES",
      ...(opts.realClock
        ? {}
        : {
            now: () => {
              state.reads++;
              return state.now;
            },
          }),
      readInvoiceDocument: (tx, saleId) => {
        const real = () => readInvoiceDocument(backend, tx, cfg, saleId);
        return opts.read === undefined ? real() : opts.read(tx, saleId, real);
      },
      layOutSaleReceipt: () => Promise.reject(new Error("No receipt is laid out here")),
      ...(opts.render === undefined ? {} : { renderInvoicePage: opts.render }),
    },
    () => {},
  );
  return {
    app,
    state,
    cfg,
    backend,
    nodeId,
    seriesId: series!.id,
    agentOne,
    agentTwo,
    tokenOne: `${agentOne}.${SECRET}`,
    tokenTwo: `${agentTwo}.${SECRET}`,
  };
}

async function agent(name: string): Promise<string> {
  const [row] = await suite.db
    .insert(printAgents)
    .values({ name, tokenHash: hashDeviceToken(SECRET) })
    .returning({ id: printAgents.id });
  return row!.id;
}

let hostCounter = 20;

async function printer(
  agentId: string | null,
  extra: Parameters<typeof insertA4Printer>[1] = {},
): Promise<string> {
  const printerId = await insertA4Printer(suite.db, {
    name: "Back office",
    host: `192.0.2.${hostCounter++}`,
    supportedFormats: ["application/pdf", "image/pwg-raster", "image/urf"],
    agentId,
    ...extra,
  });
  return printerId;
}

/** A synthetic F1 written through the core, as part 1's delivery suites do. */
async function fullInvoice(v: Venue, name = "Coffee"): Promise<string> {
  const sale = await withTransaction(suite.db, (tx) =>
    recordSale(tx, v.backend, {
      operationDescription: "Sale on premises",
      origin: jobOrigin("operator_script"),
      nodeId: brandNode(v.nodeId),
      seriesId: seriesId(v.seriesId),
      locale: "es-ES",
      invoiceLocales: ["es-ES"],
      total: "1.00",
      lines: [
        {
          lineNo: 1,
          name,
          descriptions: { "es-ES": name },
          quantity: "1",
          unitPrice: "1.00",
          vatRate: "0",
          lineTotal: "1.00",
        },
      ],
      clock,
      settlement: { kind: "deferred" },
      counterparty: { taxId: "12345678Z", legalName: "Saved customer", countryCode: "ES" },
      recipientAddress: "Saved address",
    }),
  );
  return sale.saleId;
}

async function queueA4(saleId: string, pagePrinterId: string, ms = 0): Promise<string> {
  const delivery = await withTransaction(suite.db, (tx) =>
    reserveInvoiceDelivery(tx, saleId, {
      requestKey: randomUUID(),
      personId: "staff-one",
      medium: "a4",
      pagePrinterId,
    }),
  );
  await dateA4Job(suite.db, delivery.printJobId!, at(ms));
  return delivery.printJobId!;
}

function row(id: string) {
  return readDeliveryAndClaim(suite.db, eq(invoiceDeliveries.printJobId, id));
}

type Job = {
  id: string;
  printer: {
    id: string;
    host: string;
    port: number;
    resourcePath: string;
    documentFormat: string;
    media: string;
    resolutionDpi: number;
  };
};

function post(v: Venue, path: string, bearer: string | undefined, body?: unknown) {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (bearer !== undefined) headers["authorization"] = `Bearer ${bearer}`;
  return v.app.request(path, {
    method: "POST",
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function claim(v: Venue, token = v.tokenOne): Promise<Job | undefined> {
  const res = await post(v, "/print-api/agent/page-jobs/claim", token);
  if (res.status === 204) return undefined;
  expect(res.status).toBe(200);
  return (await res.json()) as Job;
}

function fetchDocument(v: Venue, id: string, body: unknown, token = v.tokenOne) {
  return post(v, `/print-api/agent/page-jobs/${id}/document`, token, body);
}

function renew(v: Venue, id: string, body: unknown, token = v.tokenOne) {
  return post(v, `/print-api/agent/page-jobs/${id}/renew`, token, body);
}

function result(v: Venue, id: string, body: unknown, token = v.tokenOne) {
  return post(v, `/print-api/agent/page-jobs/${id}/result`, token, body);
}

async function lost(res: Response) {
  expect(res.status).toBe(409);
  expect(await res.json()).toEqual({
    error: { code: "invoice_delivery.claim_lost", params: {} },
  });
}

async function documentFor(v: Venue, saleId: string, duplicate: boolean) {
  const document = await withTransaction(suite.db, (tx) =>
    readInvoiceDocument(v.backend, tx, v.cfg, saleId),
  );
  return { ...document, duplicate };
}

async function pdfText(bytes: Uint8Array): Promise<string> {
  const loading = getDocument({ data: Uint8Array.from(bytes), useSystemFonts: false });
  const pdf = await loading.promise;
  try {
    const parts: string[] = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const content = await (await pdf.getPage(number)).getTextContent();
      for (const item of content.items) if ("str" in item) parts.push(item.str);
    }
    return parts.join(" ");
  } finally {
    await loading.destroy();
  }
}

async function within<T>(promise: Promise<T>): Promise<T> {
  let timer!: ReturnType<typeof setTimeout>;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error("Operation exceeded 5 seconds")), 5000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

describe("agent authentication", () => {
  it("refuses every page-job route without a valid, active agent token and claims nothing", async () => {
    let rendered = 0;
    const v = await venue({
      render: async () => {
        rendered++;
        return Buffer.from("unused");
      },
    });
    const office = await printer(v.agentOne);
    const id = await queueA4(await fullInvoice(v), office);
    const before = await row(id);
    const [revoked] = await suite.db
      .insert(printAgents)
      .values({
        name: "Revoked",
        tokenHash: hashDeviceToken(SECRET),
        active: false,
      })
      .returning({ id: printAgents.id });

    for (const bearer of [undefined, `${v.agentOne}.wrong-secret`, `${revoked!.id}.${SECRET}`]) {
      for (const [path, body] of [
        ["/print-api/agent/page-jobs/claim", undefined],
        [`/print-api/agent/page-jobs/${id}/document`, {}],
        [`/print-api/agent/page-jobs/${id}/renew`, {}],
        [`/print-api/agent/page-jobs/${id}/result`, { status: "sent" }],
      ] as const) {
        const res = await post(v, path, bearer, body);
        expect(res.status).toBe(401);
        expect(await res.json()).toEqual({ error: { code: "agent.unauthorized", params: {} } });
      }
    }
    expect(await row(id)).toEqual(before);
    expect(rendered).toBe(0);
    expect((await claim(v))?.id).toBe(id);
  });
});

describe("claiming a page job", () => {
  it("offers a stored sample after invoices and renders it only for its live holder", async () => {
    const render = vi.fn<Render>(async () => Buffer.from("sample"));
    const v = await venue({ render });
    const office = await printer(v.agentOne, { documentFormat: "image/urf", resolutionDpi: 600 });
    const { jobId } = await withTransaction(suite.db, (tx) =>
      enqueueA4PrintJob(tx, office, null, at(-1000).toISOString()),
    );
    const invoice = await queueA4(await fullInvoice(v), office);
    expect((await claim(v))?.id).toBe(invoice);
    expect(await claim(v)).toBeUndefined();
    expect((await result(v, invoice, { status: "sent" })).status).toBe(204);
    expect(await claim(v, v.tokenTwo)).toBeUndefined();
    expect((await claim(v))?.id).toBe(jobId);
    await lost(await fetchDocument(v, jobId, {}, v.tokenTwo));
    const page = await fetchDocument(v, jobId, {});
    expect(page.status).toBe(200);
    expect(page.headers.get("content-type")).toBe("image/urf");
    expect(render).toHaveBeenCalledWith(sampleDocument(undefined, "es-ES"), "image/urf", 600);
    v.state.now = at(60_000);
    await lost(await fetchDocument(v, jobId, {}));
    expect(render).toHaveBeenCalledTimes(1);
  });

  it("answers 204 with nothing queued, then hands its own agent one job with the printer's endpoint", async () => {
    const v = await venue();
    const office = await printer(v.agentOne, {
      host: "192.0.2.40",
      port: 8631,
      resourcePath: "/ipp/office",
      documentFormat: "image/urf",
      media: "na_letter_8.5x11in",
      resolutionDpi: 600,
    });
    expect(await claim(v)).toBeUndefined();
    const id = await queueA4(await fullInvoice(v), office, 1_000);
    v.state.now = at(1_000);
    expect(await claim(v, v.tokenTwo)).toBeUndefined();
    const job = await claim(v);

    expect(job).toEqual({
      id,
      printer: {
        id: office,
        host: "192.0.2.40",
        port: 8631,
        resourcePath: "/ipp/office",
        documentFormat: "image/urf",
        media: "na_letter_8.5x11in",
        resolutionDpi: 600,
      },
    });
    expect(Object.keys(job!)).not.toContain("saleId");
    expect(await row(id)).toMatchObject({
      status: "sending",
      claimedBy: v.agentOne,
      claimedAt: at(1_000).toISOString(),
    });
    expect(await claim(v)).toBeUndefined();
  });

  it("reads the real time when the server is given no clock", async () => {
    const v = await venue({ realClock: true });
    const office = await printer(v.agentOne);
    const id = await queueA4(await fullInvoice(v), office);

    const job = await claim(v);

    expect(job?.id).toBe(id);
    expect(Date.parse((await row(id)).claimedAt!)).toBeGreaterThan(T0);
  });

  it("fails a queued delivery whose printer is disabled and hands out nothing for it", async () => {
    const v = await venue();
    const office = await printer(v.agentOne);
    const id = await queueA4(await fullInvoice(v), office);
    await suite.db.update(printers).set({ active: false }).where(eq(printers.id, office));

    expect(await claim(v)).toBeUndefined();
    expect(await row(id)).toMatchObject({ status: "failed", failureCode: "printer_disabled" });
  });

  it("gives the second of two queued claims nothing for a printer the first claim made busy", async () => {
    const v = await venue();
    const office = await printer(v.agentOne);
    const first = await queueA4(await fullInvoice(v, "Coffee"), office);
    const second = await queueA4(await fullInvoice(v, "Tea"), office);

    const answers = await Promise.all([claim(v), claim(v)]);

    expect(answers.map((job) => job?.id ?? "nothing").sort()).toEqual([first, "nothing"].sort());
    expect(await row(second)).toMatchObject({ status: "queued", claimedBy: null });
  });
});

describe("renewing a page job", () => {
  it("keeps the claim alive past 60 s, and refuses another agent", async () => {
    const v = await venue();
    const office = await printer(v.agentOne);
    const id = await queueA4(await fullInvoice(v), office);
    expect((await claim(v))?.id).toBe(id);

    v.state.now = at(40_000);
    expect((await renew(v, id, {})).status).toBe(204);
    v.state.now = at(90_000);
    expect((await renew(v, id, {})).status).toBe(204);
    expect(await row(id)).toMatchObject({ status: "sending", claimedAt: at(90_000).toISOString() });
    expect((await fetchDocument(v, id, {})).status).toBe(200);

    await lost(await renew(v, id, {}, v.tokenTwo));
    await lost(await renew(v, randomUUID(), {}));
  });

  it("keeps a renewed claim live when a claim poll runs while the renewal waits to commit", async () => {
    const v = await venue();
    const office = await printer(v.agentOne);
    const id = await queueA4(await fullInvoice(v), office);
    expect((await claim(v))?.id).toBe(id);
    v.state.now = at(40_000);
    expect((await renew(v, id, {})).status).toBe(204);

    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked!: () => void;
    const holding = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const writer = withTransaction(suite.db, async () => {
      locked();
      await gate;
    });
    await holding;
    const read = (ms: number) => {
      v.state.now = at(ms);
      const before = v.state.reads;
      return async () => {
        while (v.state.reads === before) await new Promise((resolve) => setImmediate(resolve));
      };
    };
    let renewal: Promise<Response>;
    let poll: Promise<Response>;
    try {
      const renewRead = read(95_000);
      renewal = Promise.resolve(renew(v, id, {}));
      await within(renewRead());
      const pollRead = read(101_000);
      poll = Promise.resolve(post(v, "/print-api/agent/page-jobs/claim", v.tokenOne));
      await within(pollRead());
    } finally {
      release();
      await writer;
    }
    expect((await renewal).status).toBe(204);
    expect((await poll).status).toBe(204);
    expect(await row(id)).toMatchObject({ status: "sending", claimedAt: at(95_000).toISOString() });
    expect((await fetchDocument(v, id, {})).status).toBe(200);
  });

  it("answers lost once the lease has run out without renewal", async () => {
    const v = await venue();
    const office = await printer(v.agentOne);
    const id = await queueA4(await fullInvoice(v), office);
    expect((await claim(v))?.id).toBe(id);

    v.state.now = at(60_000);
    await lost(await renew(v, id, {}));
    expect(await row(id)).toMatchObject({ status: "unknown", failureCode: "timeout" });
  });

  it("refuses a missing JSON body or malformed job id", async () => {
    const v = await venue();
    const office = await printer(v.agentOne);
    const id = await queueA4(await fullInvoice(v), office);
    expect((await claim(v))?.id).toBe(id);
    for (const step of ["renew", "document"]) {
      const res = await post(v, `/print-api/agent/page-jobs/${id}/${step}`, v.tokenOne);
      expect(res.status).toBe(400);
    }
    const bad = await renew(v, "not-a-uuid", {});
    expect(bad.status).toBe(400);
    expect(await row(id)).toMatchObject({ status: "sending", claimedAt: at(0).toISOString() });
  });
});

describe("the hold a renewal reports", () => {
  it("stores a reported hold, and clears it on a renewal with null or no hold", async () => {
    const v = await venue();
    const office = await printer(v.agentOne);
    const id = await queueA4(await fullInvoice(v), office);
    expect((await claim(v))?.id).toBe(id);

    v.state.now = at(20_000);
    expect((await renew(v, id, { hold: "paper_out" })).status).toBe(204);
    expect(await row(id)).toMatchObject({
      status: "sending",
      claimedAt: at(20_000).toISOString(),
      printerHold: "paper_out",
    });
    v.state.now = at(40_000);
    expect((await renew(v, id, { hold: null })).status).toBe(204);
    expect((await row(id)).printerHold).toBeNull();
    expect((await renew(v, id, { hold: "paper_jam" })).status).toBe(204);
    expect((await row(id)).printerHold).toBe("paper_jam");
    v.state.now = at(60_000);
    expect((await renew(v, id, {})).status).toBe(204);
    expect(await row(id)).toMatchObject({
      claimedAt: at(60_000).toISOString(),
      printerHold: null,
    });
  });

  it("refuses a hold outside the list and changes nothing", async () => {
    const v = await venue();
    const office = await printer(v.agentOne);
    const id = await queueA4(await fullInvoice(v), office);
    expect((await claim(v))?.id).toBe(id);
    v.state.now = at(10_000);
    expect((await renew(v, id, { hold: "paper_out" })).status).toBe(204);

    v.state.now = at(20_000);
    for (const hold of [
      "media-empty",
      "Printer said: out of paper",
      "",
      "PAPER_OUT",
      3,
      false,
      {},
    ]) {
      const res = await renew(v, id, { hold });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: { code: "management.request_invalid", params: { field: "hold" } },
      });
    }
    expect(await row(id)).toMatchObject({
      status: "sending",
      claimedAt: at(10_000).toISOString(),
      printerHold: "paper_out",
    });
  });

  it("keeps the last hold when the job is reported", async () => {
    const v = await venue();
    const office = await printer(v.agentOne);
    const id = await queueA4(await fullInvoice(v), office);
    expect((await claim(v))?.id).toBe(id);
    v.state.now = at(20_000);
    expect((await renew(v, id, { hold: "paper_out" })).status).toBe(204);

    v.state.now = at(30_000);
    expect((await result(v, id, { status: "sent" })).status).toBe(204);
    expect(await row(id)).toMatchObject({ status: "sent", printerHold: "paper_out" });
  });
});

describe("stored sample jobs", () => {
  it.each([
    [{ status: "sent" }, { status: "done", lastError: null }],
    [
      { status: "failed", failureCode: "printer_unreachable" },
      {
        status: "failed",
        lastError: "printer_unreachable",
        lastDeliveryFailure: "print_job.could_not_connect",
      },
    ],
    [
      { status: "unknown", failureCode: "timeout" },
      {
        status: "failed",
        lastError: "timeout",
        lastDeliveryFailure: "print_job.delivery_failed",
      },
    ],
  ] as const)("only accepts the holder's first result: %j", async (outcome, expected) => {
    const v = await venue();
    const office = await printer(v.agentOne);
    const { jobId } = await withTransaction(suite.db, (tx) =>
      enqueueA4PrintJob(tx, office, null, at(0).toISOString()),
    );
    const job = async () =>
      (await suite.db.select().from(printJobs).where(eq(printJobs.id, jobId)))[0];
    await lost(await result(v, jobId, outcome));
    expect((await claim(v))?.id).toBe(jobId);
    await lost(await result(v, jobId, outcome, v.tokenTwo));
    if (outcome.status === "sent") {
      v.state.now = at(30_000);
      await lost(await renew(v, jobId, {}, v.tokenTwo));
      expect((await renew(v, jobId, { hold: "paper_out" })).status).toBe(204);
      expect(await job()).toMatchObject({
        printerHold: "paper_out",
        claimedAt: at(30_000).toISOString(),
      });
      v.state.now = at(65_000);
    }
    expect((await result(v, jobId, outcome)).status).toBe(204);
    const done = await job();
    expect(done).toMatchObject(expected);
    await lost(await renew(v, jobId, {}));
    v.state.now = at(75_000);
    expect((await result(v, jobId, { status: "sent" })).status).toBe(204);
    expect(await job()).toEqual(done);
  });
});

describe("reporting a page job", () => {
  it("records the outcome, and answers a repeat, agreeing or not, with the same success", async () => {
    const v = await venue();
    const office = await printer(v.agentOne);
    const id = await queueA4(await fullInvoice(v), office);
    expect((await claim(v))?.id).toBe(id);

    v.state.now = at(5_000);
    expect((await result(v, id, { status: "sent" })).status).toBe(204);
    const done = await row(id);
    expect(done).toMatchObject({ status: "sent", reportedOutcome: "sent" });
    v.state.now = at(6_000);
    expect((await result(v, id, { status: "sent" })).status).toBe(204);
    expect(
      (
        await result(v, id, {
          status: "unknown",
          failureCode: "printer_aborted",
        })
      ).status,
    ).toBe(204);
    expect(await row(id)).toEqual(done);
  });

  it("records a failure with its code and answers lost for a claim that matches no row", async () => {
    const v = await venue();
    const office = await printer(v.agentOne);
    const id = await queueA4(await fullInvoice(v), office);
    await lost(await result(v, id, { status: "sent" }));
    expect((await row(id)).status).toBe("queued");
    expect((await claim(v))?.id).toBe(id);
    await lost(await result(v, id, { status: "sent" }, v.tokenTwo));
    expect((await row(id)).status).toBe("sending");

    const failed = await result(v, id, {
      status: "failed",
      failureCode: "printer_refused",
    });
    expect(failed.status).toBe(204);
    expect(await row(id)).toMatchObject({
      status: "failed",
      failureCode: "printer_refused",
      reportedOutcome: "failed",
    });
  });

  it("shows a newer failed agent report in the office printer summary", async () => {
    const v = await venue();
    const office = await printer(v.agentOne);
    const sentId = await queueA4(await fullInvoice(v), office);
    expect((await claim(v))?.id).toBe(sentId);
    v.state.now = at(2_000);
    expect((await result(v, sentId, { status: "sent" })).status).toBe(204);

    v.state.now = at(3_000);
    const failedId = await queueA4(await fullInvoice(v, "Tea"), office, 3_000);
    expect((await claim(v))?.id).toBe(failedId);
    v.state.now = at(5_000);
    const refused = await result(v, failedId, {
      status: "failed",
      failureCode: "printer_unreachable",
    });
    expect(refused.status).toBe(204);

    const session = await withTransaction(suite.db, async (tx) => {
      const [manager] = await seedPersons(tx, {
        displayName: "Manager",
        pinHash: fixturePinHash("1234"),
        role: "manager",
      });
      return startManagementSession(tx, { method: "password", personId: manager!.id });
    });
    const response = await v.app.request("/management-api/page-printers?jobSummary=1", {
      headers: { cookie: `${MANAGEMENT_COOKIE}=${session.token}` },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toContainEqual(
      expect.objectContaining({
        id: office,
        lastPrintAt: at(2_000).toISOString(),
        lastDeliveryFailure: "print_job.could_not_connect",
        lastDeliveryFailureAt: at(5_000).toISOString(),
      }),
    );
    expect(await row(failedId)).toMatchObject({
      reportedOutcome: "failed",
      reportedFailureCode: "printer_unreachable",
    });
  });

  it("refuses an outcome outside the list, or a failure without a code, and changes nothing", async () => {
    const v = await venue();
    const office = await printer(v.agentOne);
    const id = await queueA4(await fullInvoice(v), office);
    expect((await claim(v))?.id).toBe(id);

    for (const [outcome, field] of [
      [{ status: "done" }, "status"],
      [{ status: "failed" }, "failureCode"],
      [{ status: "unknown", failureCode: "transport_failed" }, "failureCode"],
      [{ status: "failed", failureCode: "Printer said: paper jam" }, "failureCode"],
      [{ status: "failed", failureCode: "switched" }, "failureCode"],
      [{ status: "failed", failureCode: "printer_disabled" }, "failureCode"],
      [{ status: "unknown", failureCode: "printer_disabled" }, "failureCode"],
      [{ status: "unknown", failureCode: "printer_refused" }, "failureCode"],
      [{ status: "unknown", failureCode: "document_unavailable" }, "failureCode"],
      [{ status: "failed", failureCode: "timeout" }, "failureCode"],
      [{ status: "failed", failureCode: "printer_aborted" }, "failureCode"],
      [{ status: "sent", failureCode: "timeout" }, "failureCode"],
    ] as const) {
      const res = await result(v, id, { ...outcome });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: { code: "management.request_invalid", params: { field } },
      });
    }
    expect(await row(id)).toMatchObject({ status: "sending", reportedAt: null });
  });

  it.each([
    ["failed", "printer_refused", "print_job.delivery_failed"],
    ["failed", "printer_unreachable", "print_job.could_not_connect"],
    ["failed", "document_unavailable", "print_job.delivery_failed"],
    ["unknown", "printer_aborted", null],
    ["unknown", "timeout", null],
  ] as const)("records an agent's %s outcome with %s", async (status, failureCode, failure) => {
    const v = await venue();
    const office = await printer(v.agentOne);
    const id = await queueA4(await fullInvoice(v), office);
    expect((await claim(v))?.id).toBe(id);

    expect((await result(v, id, { status, failureCode })).status).toBe(204);
    expect(await row(id)).toMatchObject({
      reportedOutcome: status,
      reportedFailureCode: failureCode,
      failureCode,
    });
    const [printed] = await suite.db
      .select({
        lastError: printJobs.lastError,
        lastDeliveryFailure: printJobs.lastDeliveryFailure,
        lastDeliveryFailureAt: printJobs.lastDeliveryFailureAt,
      })
      .from(printJobs)
      .where(eq(printJobs.id, id));
    expect(printed).toEqual({
      lastError: failureCode,
      lastDeliveryFailure: failure,
      lastDeliveryFailureAt: failure === null ? null : at(0).toISOString(),
    });
  });

  it("accepts a late success as history after a reclaim, and the new claim is unaffected", async () => {
    const v = await venue();
    const office = await printer(v.agentOne);
    const saleId = await fullInvoice(v);
    const first = await queueA4(saleId, office);
    expect((await claim(v))?.id).toBe(first);
    v.state.now = at(61_000);
    await lost(await renew(v, first, {}));
    const retry = await queueA4(saleId, office, 61_000);
    const fresh = (await claim(v))!;
    expect(fresh.id).toBe(retry);

    expect((await result(v, first, { status: "sent" })).status).toBe(204);
    expect(await row(first)).toMatchObject({ status: "unknown", reportedOutcome: "sent" });
    expect(await row(retry)).toMatchObject({ status: "sending", reportedOutcome: null });
    expect((await renew(v, retry, {})).status).toBe(204);
  });
});

describe("the print agent's own client", () => {
  it("accepts exactly the formats and paper the server stores for an office printer", () => {
    expect([...PAGE_FORMATS].sort()).toEqual([...printerDocumentFormat.enumValues].sort());
    expect([...PAGE_MEDIA].sort()).toEqual([...printerMedia.enumValues].sort());
  });

  it("reports exactly the holds the server stores", () => {
    expect([...PAGE_HOLDS]).toEqual([...a4HoldCodes]);
  });

  it("claims, fetches, renews and reports over these routes, and reads a lost claim as claim_lost", async () => {
    const v = await venue({ render: async () => Buffer.from([1, 2, 3]) });
    const office = await printer(v.agentOne, { documentFormat: "image/pwg-raster" });
    const id = await queueA4(await fullInvoice(v), office);
    const agentClient = createClient({
      fetch: ((input: RequestInfo | URL, init?: RequestInit) =>
        v.app.request(String(input), init)) as typeof fetch,
    });
    const url = "http://box.test";

    expect(await agentClient.claimPageJob(url, v.tokenTwo)).toEqual({ ok: true, value: null });
    const claimed = await agentClient.claimPageJob(url, v.tokenOne);
    if (!claimed.ok || claimed.value === null) throw new Error("expected a claim");
    const job = claimed.value;
    expect(job).toEqual({
      id,
      printer: {
        id: office,
        host: expect.any(String),
        port: 631,
        resourcePath: "/ipp/print",
        documentFormat: "image/pwg-raster",
        media: "iso_a4_210x297mm",
        resolutionDpi: 300,
      },
    });
    expect(await agentClient.fetchPageDocument(url, v.tokenOne, job)).toEqual({
      ok: true,
      value: new Uint8Array([1, 2, 3]),
    });
    expect(await agentClient.renewPageJob(url, v.tokenOne, job, "paper_out")).toEqual({
      ok: true,
      value: undefined,
    });
    expect(await row(id)).toMatchObject({ status: "sending", printerHold: "paper_out" });
    expect(
      await agentClient.renewPageJob(url, v.tokenOne, { ...job, id: randomUUID() }, null),
    ).toEqual({
      ok: false,
      failure: { kind: "claim_lost" },
    });
    expect(
      await agentClient.reportPageJob(url, v.tokenOne, job, {
        status: "failed",
        failureCode: "document_unavailable",
      }),
    ).toEqual({ ok: true, value: undefined });
    expect(await row(id)).toMatchObject({ status: "failed", failureCode: "document_unavailable" });
    expect(await agentClient.reportPageJob(url, v.tokenTwo, job, { status: "sent" })).toEqual({
      ok: false,
      failure: { kind: "claim_lost" },
    });
  });
});

it("redraws the queued A4 preview with the linked sale and its recorded copy mark", async () => {
  const v = await venue();
  const office = await printer(v.agentOne);
  await fullInvoice(v, "Tomato soup");
  const saleId = await fullInvoice(v, "Orange juice");
  const original = await queueA4(saleId, office);
  expect((await claim(v))?.id).toBe(original);
  expect((await result(v, original, { status: "sent" })).status).toBe(204);
  const copy = await queueA4(saleId, office, 1000);
  const session = await withTransaction(suite.db, async (tx) => {
    const [person] = await seedPersons(tx, {
      displayName: "Printer manager",
      pinHash: fixturePinHash("1234"),
      role: "manager",
    });
    return startManagementSession(tx, { method: "password", personId: person!.id });
  });

  const response = await v.app.request(`/management-api/print-jobs/${copy}/preview`, {
    headers: { cookie: `${MANAGEMENT_COOKIE}=${session.token}` },
  });
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const preview = (await response.json()) as {
    kind: string;
    pages: { data: string; width: number; height: number }[];
  };
  expect(preview.kind).toBe("a4");
  expect(preview.pages).toHaveLength(1);
  const page = preview.pages[0]!;
  const image = sharp(Buffer.from(page.data, "base64"));
  expect(await image.metadata()).toMatchObject({
    format: "png",
    width: page.width,
    height: page.height,
  });
  expect(page.width).toBeLessThan(2480);
  const [expected] = await renderInvoiceRaster(await documentFor(v, saleId, true), 300);
  const { width, height, pixels } = expected!;
  expect(await image.greyscale().raw().toBuffer()).toEqual(
    await sharp(pixels, { raw: { width, height, channels: 1 } })
      .resize(page.width)
      .greyscale()
      .raw()
      .toBuffer(),
  );
});

describe("fetching a page job's document", () => {
  it.each([
    ["application/pdf", 300],
    ["image/pwg-raster", 300],
    ["image/urf", 300],
  ] as const)("returns %s bytes the renderer gives for that document", async (format, dpi) => {
    const v = await venue();
    const office = await printer(v.agentOne, { documentFormat: format, resolutionDpi: dpi });
    const saleId = await fullInvoice(v);
    const id = await queueA4(saleId, office);
    expect((await claim(v))?.id).toBe(id);

    const res = await fetchDocument(v, id, {});

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe(format);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const bytes = Buffer.from(await res.arrayBuffer());
    const document = await documentFor(v, saleId, false);
    const expected =
      format === "application/pdf"
        ? await renderInvoicePdf(document)
        : encodeInvoiceRaster(
            await renderInvoiceRaster(document, dpi),
            format === "image/pwg-raster" ? "pwg" : "apple",
          );
    expect(bytes.equals(expected)).toBe(true);
    if (format === "application/pdf") expect(await pdfText(bytes)).not.toContain("DUPLICADO");
    expect(await row(id)).toMatchObject({ status: "sending" });
  });

  it("prints the invoice as it stands at each fetch", async () => {
    // What the invoice shows; a payment taken between claim and print changes it.
    let owed = "1.00";
    const seen: string[] = [];
    const rendered: ReceiptDocumentInput[] = [];
    let deliveryId = "";
    // Bound here, outside the fetch, so the read is another caller's rather than the fetch's own.
    const statusSeenOutside = AsyncResource.bind(async () => (await row(deliveryId)).status);
    const v = await venue({
      read: async (_tx, _saleId, real) => {
        seen.push(await statusSeenOutside());
        const document = await real();
        return { ...document, result: { ...document.result, owed } };
      },
      render: async (document) => {
        rendered.push(document);
        return Buffer.from("bytes");
      },
    });
    const office = await printer(v.agentOne);
    deliveryId = await queueA4(await fullInvoice(v), office);
    expect((await claim(v))?.id).toBe(deliveryId);
    expect(seen).toEqual([]);
    owed = "0.50";

    expect((await fetchDocument(v, deliveryId, {})).status).toBe(200);
    owed = "0.25";
    expect((await fetchDocument(v, deliveryId, {})).status).toBe(200);

    expect(seen).toEqual(["sending", "sending"]);
    expect(rendered.map((document) => document.result.owed)).toEqual(["0.50", "0.25"]);
  });

  it("answers a claim whose invoice could not be read with no bytes, leaving it claimed", async () => {
    let rendered = 0;
    const v = await venue({
      read: async () => {
        throw new Error("Unreadable invoice");
      },
      render: async () => {
        rendered++;
        return Buffer.from("bytes");
      },
    });
    const office = await printer(v.agentOne);
    const id = await queueA4(await fullInvoice(v), office);
    const job = (await claim(v))!;
    expect(job.id).toBe(id);

    expect((await fetchDocument(v, id, {})).status).toBe(500);

    expect(rendered).toBe(0);
    expect(await row(id)).toMatchObject({ status: "sending" });
  });

  it("marks a duplicate's PDF «duplicado»", async () => {
    const v = await venue();
    const office = await printer(v.agentOne);
    const saleId = await fullInvoice(v);
    const original = await queueA4(saleId, office);
    expect((await claim(v))?.id).toBe(original);
    expect((await result(v, original, { status: "sent" })).status).toBe(204);
    const duplicate = await queueA4(saleId, office);
    expect(await row(duplicate)).toMatchObject({ designation: "duplicate" });
    expect((await claim(v))?.id).toBe(duplicate);

    const res = await fetchDocument(v, duplicate, {});

    expect(res.status).toBe(200);
    const bytes = Buffer.from(await res.arrayBuffer());
    expect(bytes.equals(await renderInvoicePdf(await documentFor(v, saleId, true)))).toBe(true);
    expect(await pdfText(bytes)).toContain("DUPLICADO");
  });

  it("marks «duplicado» a queued A4 original once an earlier email's late success counts", async () => {
    const v = await venue();
    const office = await printer(v.agentOne);
    const saleId = await fullInvoice(v);
    const first = await withTransaction(suite.db, (tx) =>
      reserveInvoiceDelivery(tx, saleId, {
        requestKey: randomUUID(),
        personId: "staff-one",
        medium: "email",
        recipient: "customer@example.test",
      }),
    );
    await withTransaction(suite.db, async (tx) => {
      await startInvoiceEmail(tx, first.id);
      await abandonInvoiceEmail(tx, first.id, at(60_000));
    });
    const page = await queueA4(saleId, office);
    expect(await row(page)).toMatchObject({ designation: "original" });

    await withTransaction(suite.db, (tx) =>
      settleInvoiceEmail(tx, first, 1, { status: "sent" }, at(61_000)),
    );

    expect(await row(page)).toMatchObject({ status: "queued", designation: "duplicate" });
    expect((await claim(v))?.id).toBe(page);
    const res = await fetchDocument(v, page, {});
    expect(res.status).toBe(200);
    expect(await pdfText(Buffer.from(await res.arrayBuffer()))).toContain("DUPLICADO");
  });

  it("renders only live claims, including one made directly in the database", async () => {
    let rendered = 0;
    const v = await venue({
      render: async () => {
        rendered++;
        return Buffer.from("bytes");
      },
    });
    const office = await printer(v.agentOne);
    const saleId = await fullInvoice(v);
    const first = await queueA4(saleId, office);
    expect((await claim(v))?.id).toBe(first);

    await lost(await fetchDocument(v, first, {}, v.tokenTwo));
    v.state.now = at(60_000);
    await lost(await fetchDocument(v, first, {}));
    expect(await row(first)).toMatchObject({ status: "unknown" });

    const retry = await queueA4(saleId, office, 60_000);
    const fresh = (await claim(v))!;
    expect(fresh.id).toBe(retry);
    expect((await result(v, first, { status: "sent" })).status).toBe(204);
    await lost(await fetchDocument(v, first, {}));
    expect((await fetchDocument(v, retry, {})).status).toBe(200);
    expect((await result(v, retry, { status: "sent" })).status).toBe(204);
    await lost(await fetchDocument(v, retry, {}));

    const direct = await queueA4(await fullInvoice(v, "Tea"), office, 60_000);
    const { job: directJob } = await withTransaction(suite.db, (tx) =>
      claimInvoicePagePrint(tx, v.agentOne, {}, at(60_000)),
    );
    expect(directJob?.jobId).toBe(direct);
    expect(rendered).toBe(1);
    expect((await fetchDocument(v, direct, {})).status).toBe(200);
    expect(rendered).toBe(2);
  });

  it("gives no bytes after the stored agent changes", async () => {
    const v = await venue({ render: async () => Buffer.from("bytes") });
    const office = await printer(v.agentOne);
    const id = await queueA4(await fullInvoice(v), office);
    expect((await claim(v))?.id).toBe(id);
    expect((await fetchDocument(v, id, {})).status).toBe(200);

    await suite.db.update(printJobs).set({ claimedBy: v.agentTwo }).where(eq(printJobs.id, id));
    await lost(await fetchDocument(v, id, {}));
  });

  it("renders in the current format and resolution after a re-point, and the old agent still renews and reports", async () => {
    const v = await venue();
    const office = await printer(v.agentOne, {
      host: "192.0.2.90",
      resourcePath: "/ipp/print",
      documentFormat: "image/pwg-raster",
      resolutionDpi: 300,
    });
    const saleId = await fullInvoice(v);
    const id = await queueA4(saleId, office);
    const job = (await claim(v))!;
    expect(job.printer).toMatchObject({ documentFormat: "image/pwg-raster", resolutionDpi: 300 });

    const repointed = await withTransaction(suite.db, (tx) =>
      registerPagePrinter(
        tx,
        {
          name: "Back office",
          entry: {
            agentId: v.agentTwo,
            host: "192.0.2.90",
            reportedAt: T0,
            office: {
              port: 631,
              resourcePath: "/ipp/print",
              printable: true,
              documentFormat: "image/urf",
              media: "iso_a4_210x297mm",
              resolutionDpi: 600,
              supportedFormats: ["image/urf"],
            },
          },
        },
        { now: T0 + 1_000, discoveryEnd: 0 },
      ),
    );
    expect(repointed).toEqual({ id: office, outcome: "repointed" });
    expect(
      (await suite.db.select().from(printers).where(eq(printers.id, office)))[0],
    ).toMatchObject({ agentId: v.agentTwo, documentFormat: "image/urf", resolutionDpi: 600 });

    v.state.now = at(2_000);
    const res = await fetchDocument(v, id, {});
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/urf");
    const bytes = Buffer.from(await res.arrayBuffer());
    const expected = encodeInvoiceRaster(
      await renderInvoiceRaster(await documentFor(v, saleId, false), 600),
      "apple",
    );
    expect(bytes.equals(expected)).toBe(true);

    v.state.now = at(30_000);
    expect((await renew(v, id, {})).status).toBe(204);
    expect((await result(v, id, { status: "sent" })).status).toBe(204);
    expect((await row(id)).status).toBe("sent");
  });

  it("commits the claim before rendering, renders with no transaction open, and caches nothing", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let started!: () => void;
    const rendering = new Promise<void>((resolve) => {
      started = resolve;
    });
    const renders: { format: string; resolutionDpi: number; duplicate: boolean | undefined }[] = [];
    const v = await venue({
      render: async (document, format, resolutionDpi) => {
        renders.push({ format, resolutionDpi, duplicate: document.duplicate });
        started();
        await gate;
        return Buffer.from(`rendered ${renders.length}`);
      },
    });
    const office = await printer(v.agentOne, {
      documentFormat: "image/urf",
      resolutionDpi: 600,
    });
    const id = await queueA4(await fullInvoice(v), office);
    expect((await claim(v))?.id).toBe(id);

    const fetching = Promise.resolve(fetchDocument(v, id, {}));
    try {
      await within(
        Promise.race([
          rendering,
          fetching.then(() => {
            throw new Error("Document answered before rendering");
          }),
        ]),
      );
      expect(await row(id)).toMatchObject({ status: "sending", claimedBy: v.agentOne });
      await within(fullInvoice(v, "Tea"));
      expect(await suite.db.select().from(sales)).toHaveLength(2);
    } finally {
      release();
    }
    const res = await fetching;
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("rendered 1");
    expect(await (await fetchDocument(v, id, {})).text()).toBe("rendered 2");
    expect(renders).toEqual([
      { format: "image/urf", resolutionDpi: 600, duplicate: false },
      { format: "image/urf", resolutionDpi: 600, duplicate: false },
    ]);
  });
});

describe("rendering a page", () => {
  it("draws a raster only at 300 or 600 dpi", async () => {
    const refusal = /^An invoice raster is drawn at 300 or 600 dpi$/;
    await expect(
      renderInvoicePage(FULL_INVOICE_DOCUMENT_FIXTURE, "image/urf", 450),
    ).rejects.toThrow(refusal);
    await expect(
      renderInvoicePage(FULL_INVOICE_DOCUMENT_FIXTURE, "image/pwg-raster", 150),
    ).rejects.toThrow(refusal);
  });
});

it.each(["queued", "reassigned"])("wakes a held pull for A4 work %s", async (action) => {
  const bus = new LiveEvents();
  onTestFinished(() => bus.close());
  const v = await venue({ bus });
  const office = await printer(action === "queued" ? v.agentOne : v.agentTwo);
  const sale = await fullInvoice(v);
  const queued = action === "reassigned" ? await queueA4(sale, office) : undefined;
  await installChangeFeed(suite.db, [
    { table: "invoice_deliveries", type: "invoice_deliveries" },
    { table: "printers", type: "printers" },
  ]);
  const unsubscribe = subscribeToChanges(changeSubscriber(bus, () => {}));
  onTestFinished(unsubscribe);
  const pending = post(v, "/print-api/agent/jobs?wait=25", v.tokenOne, {
    visible: [],
    scanned: [],
  });
  await vi.waitFor(() => expect(bus.subscriberCount).toBe(1));
  const delivery = queued ?? (await queueA4(sale, office));
  if (queued !== undefined) {
    await withTransaction(suite.db, (tx) =>
      tx.update(printers).set({ agentId: v.agentOne }).where(eq(printers.id, office)),
    );
  }
  let answered = false;
  void Promise.resolve(pending).then(() => {
    answered = true;
  });
  await vi.waitFor(() => expect(answered).toBe(true), { timeout: 500 });
  expect((await (await pending).json()).jobs).toEqual([]);
  expect((await claim(v))!.id).toBe(delivery);
});
