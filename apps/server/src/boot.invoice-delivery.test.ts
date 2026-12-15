import { saveSmtpForTest } from "./testing/saved-smtp.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { once } from "node:events";
import { createServer as createNetServer, type AddressInfo, type Socket } from "node:net";
import { randomUUID } from "node:crypto";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  invoiceDeliveries,
  invoiceSeries,
  nodes,
  printJobs,
  readMail,
  saveCloudVenueId,
  stampDeployment,
  taxpayer,
  withTransaction,
  workingOrders,
} from "@waitron/db";
import { setNodeMode, setSingletonRole, writeMirrorLink } from "@waitron/node-db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import { departments } from "@waitron/venue-service";
import {
  seedDevice,
  seedNode,
  seedPerson,
  seedTaxpayer,
  seedVenue,
  seedWorkingOrder,
  seedDepartmentReceipt,
} from "@waitron/db/testing/seed.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { loadKeyRing } from "@waitron/credentials";
import {
  hashPin,
  hashPassword,
  startManagementSession,
  loginWithPin,
  queueAccountMail,
  completeInvitationByCode,
  completePasswordResetByCode,
} from "@waitron/identity";
import { deviceCookieForTest } from "./testing/enrol.js";
import { sessionCookieForTest } from "./testing/session-device.js";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { recordSale } from "@waitron/core";
import type { TrustedClock } from "@waitron/fiscal";
import { enabledModules, fiscalSlot, parseModuleConfig } from "@waitron/module";
import { enqueuePrintJob, esc, MAX_DELIVERY_ATTEMPTS } from "@waitron/printing";
import { jobOrigin, seriesId } from "@waitron/shared";
import type { StartedServer } from "./boot.js";
import { ephemeralServerFixture } from "./testing/ephemeral-server-fixture.js";
import { configureDemoPrinter, DEMO_PRINTER_KEY } from "./demo-printer.js";
import {
  reserveInvoiceDelivery,
  reportInvoiceDelivery,
  startInvoiceEmail,
} from "./invoice-delivery.js";
import { invoiceMail } from "./invoice-mail.js";
import { runMailPass } from "./mail-sender.js";
import { FULL_INVOICE_DOCUMENT_FIXTURE } from "./testing/full-invoice-fixture.js";
import { claimInvoicePrintJobs } from "./invoice-print.js";
import { writeModuleConfig } from "./module-config.js";
import { ALL_MODULES } from "./modules.js";
import { venueModuleConfig } from "./provision.js";
import { freePort } from "./testing/free-ports.js";
import {
  retainHttpListener,
  startWithRetainedListeners,
  type RetainedHttpListener,
} from "./testing/retained-http-listener.js";
import { INVOICE_EMAIL_NOTICE_WORDS } from "./i18n/invoice-email-notice.js";
import { savePrivacyContact } from "@waitron/provisioning";
import { installationFixture } from "../test/cloud-installation-fixture.js";
import * as cloudClient from "./cloud-client.js";

vi.mock("@hono/node-server", async () => {
  const { ephemeralHttpMock } = await import("./testing/ephemeral-listener.js");
  return ephemeralHttpMock();
});

const { beforeServerStarts, startServer, startConfiguredServer, httpPort } =
  ephemeralServerFixture();

vi.mock("./demo-printer.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./demo-printer.js")>();
  return { ...actual, configureDemoPrinter: vi.fn(actual.configureDemoPrinter) };
});
afterEach(() => vi.mocked(configureDemoPrinter).mockReset());

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const modules = venueModuleConfig(parseModuleConfig({}, ALL_MODULES), "GB-vat");
let migrationsRoot: string;
let stateDir: string;
beforeAll(async () => {
  migrationsRoot = await mkdtemp(join(tmpdir(), "waitron-invoice-boot-migrations-"));
  const sets = manifestSets();
  const options = migrationOptionsFor(sets, null);
  for (const [index, set] of sets.entries()) {
    await cp(options[index]!.migrationsFolder, join(migrationsRoot, set.name), { recursive: true });
  }
  stateDir = await mkdtemp(join(tmpdir(), "waitron-invoice-boot-state-"));
});
beforeEach(() => writeModuleConfig(suite.db, modules, null));
afterAll(async () => {
  if (migrationsRoot !== undefined) await rm(migrationsRoot, { recursive: true, force: true });
  if (stateDir !== undefined) await rm(stateDir, { recursive: true, force: true });
});

async function fixture(environment: "preproduction" | "production" = "preproduction") {
  beforeServerStarts();
  await seedPerson(suite.db, { id: "staff-one" });
  await seedTaxpayer(suite.db);
  await stampDeployment(suite.db, environment);
  await suite.db.update(taxpayer).set({ taxpayerDomicile: "Saved issuer address" });
  await seedVenue(suite.db, {
    name: "Bar",
    invoiceLocales: ["es-ES"],
  });
  const node = await seedNode(suite.db);
  await suite.db.update(nodes).set({ filingModule: "none" }).where(eq(nodes.id, node));
  const [series] = await suite.db
    .insert(invoiceSeries)
    .values({ nodeId: node, code: "F", purpose: "full" })
    .returning();
  const instant = new Date();
  const clock: TrustedClock = {
    now: () => ({
      instant,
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
  const backend = fiscalSlot(enabledModules(ALL_MODULES, modules), null).makeBackend({
    db: suite.db,
    clock,
    environment,
  });
  const sale = await withTransaction(suite.db, (tx) =>
    recordSale(tx, backend, {
      operationDescription: "Sale on premises",
      origin: jobOrigin("operator_script"),
      nodeId: node,
      seriesId: seriesId(series!.id),
      locale: "es-ES",
      invoiceLocales: ["es-ES"],
      total: "1.00",
      clock,
      lines: [
        {
          lineNo: 1,
          name: "Coffee",
          descriptions: { "es-ES": "Café" },
          quantity: "1",
          unitPrice: "1.00",
          vatRate: "0",
          lineTotal: "1.00",
        },
      ],
      settlement: { kind: "deferred" },
      counterparty: { taxId: "12345678Z", legalName: "Saved customer", countryCode: "ES" },
      recipientAddress: "Saved customer address",
    }),
  );
  const identity = (await configureDemoPrinter(suite.db, true))!;
  const { jobId } = await withTransaction(suite.db, (tx) =>
    enqueuePrintJob(tx, identity.printerId, esc().init().bytes(), null, {
      saleId: sale.saleId,
      receiptCopy: false,
    }),
  );
  const paper = await withTransaction(suite.db, (tx) =>
    reserveInvoiceDelivery(tx, sale.saleId, {
      medium: "receipt",
      requestKey: randomUUID(),
      personId: null,
      printJobId: jobId,
    }),
  );
  const [job] = await withTransaction(suite.db, (tx) =>
    claimInvoicePrintJobs(
      tx,
      identity.agentId,
      { visibleKeys: [DEMO_PRINTER_KEY] },
      new Date(Date.now() + 1000),
    ),
  );
  expect(job!.invoiceClaim).toBeDefined();
  const { rows: files } = await suite.db.execute<{ name: string; file: string }>(
    sql`pragma database_list`,
  );
  const venueDir = dirname(files.find((file) => file.name === "main")!.file);
  const env = {
    WAITRON_VENUE_DIR: venueDir,
    WAITRON_STATE_DIR: stateDir,
    WAITRON_MIGRATIONS_DIR: migrationsRoot,
    WAITRON_HTTP_PORT: String(await freePort()),
    WAITRON_HTTP_LANDING_PORT: "0",
    WAITRON_ENV: environment,
    WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 5).toString("base64"),
    WAITRON_CREDENTIALS_KEY_VERSION: "1",
    WAITRON_NODE_ID: node,

    WAITRON_ONBOARDING_INTENT: "demo",
  };
  return {
    backend,
    clock,
    paper,
    jobId,
    identity,
    env,
    node,
    claim: { ...job!.invoiceClaim!, holder: identity.agentId, printJobId: jobId },
  };
}

async function startMirror(env: NodeJS.ProcessEnv, held: RetainedHttpListener) {
  return startWithRetainedListeners([held], () =>
    startConfiguredServer({ ...env, WAITRON_HTTP_PORT: String(held.port) }),
  );
}

async function delivery(id: string) {
  return (await suite.db.select().from(invoiceDeliveries).where(eq(invoiceDeliveries.id, id)))[0]!;
}

describe("invoice delivery recovery at trading boot", () => {
  it("marks a fresh inherited receipt claim unknown before printing resumes, while ordinary jobs still print", async () => {
    const ctx = await fixture();
    const { jobId: ordinary } = await withTransaction(suite.db, (tx) =>
      enqueuePrintJob(tx, ctx.identity.printerId, esc().init().bytes(), null),
    );
    let server: StartedServer | undefined;
    try {
      server = await startServer(ctx.env);
      await vi.waitFor(async () => {
        const response = await fetch(`http://127.0.0.1:${httpPort()}/health`);
        expect(response.status).toBe(200);
      });
      expect(() => beforeServerStarts()).toThrow(
        "write to the venue database before the server starts",
      );
      expect(await delivery(ctx.paper.id)).toMatchObject({
        status: "unknown",
        failureCode: "restart",
        reportedAt: null,
      });
      expect((await delivery(ctx.paper.id)).expiredAt).not.toBeNull();
      const [job] = await suite.db.select().from(printJobs).where(eq(printJobs.id, ctx.jobId));
      expect(job).toMatchObject({
        status: "failed",
        attempts: MAX_DELIVERY_ATTEMPTS,
        lastError: "restart",
      });
      await vi.waitFor(async () => {
        const [control] = await suite.db.select().from(printJobs).where(eq(printJobs.id, ordinary));
        expect(control!.status).toBe("done");
      });
      expect(await delivery(ctx.paper.id)).toMatchObject({
        status: "unknown",
        designation: "original",
      });
    } finally {
      await server?.close();
    }
    expect(() => beforeServerStarts()).not.toThrow();
  });

  it.each(["sent", "failed"] as const)(
    "recovers a fresh email claim independently of filing and accepts authenticated late %s",
    async (outcome) => {
      const ctx = await fixture();
      await withTransaction(suite.db, (tx) =>
        reportInvoiceDelivery(tx, ctx.claim, { status: "failed", failureCode: "transport_failed" }),
      );
      const email = await withTransaction(suite.db, (tx) =>
        reserveInvoiceDelivery(tx, ctx.paper.saleId, {
          medium: "email",
          requestKey: randomUUID(),
          personId: "staff-one",
          recipient: "customer@example.test",
        }),
      );
      let release!: () => void;
      const sending = new Promise<void>((resolve) => {
        release = resolve;
      });
      let reachedTransport = false;
      const pass = runMailPass({
        db: suite.db,
        owners: [
          invoiceMail({
            db: suite.db,
            readDocument: async () => FULL_INVOICE_DOCUMENT_FIXTURE,
            render: async () => ({ subject: "Invoice", text: "Invoice attached" }),
          }),
        ],
        now: () => new Date(),
        signal: new AbortController().signal,
        isPrimary: () => true,
        resolveDelivery: async () => ({
          mode: "smtp",
          smtp: { url: "smtp://mail.example.test", from: "sender@example.test" },
        }),
        log: () => {},
        send: async () => {
          reachedTransport = true;
          await sending;
          return outcome === "sent"
            ? { status: "sent" }
            : { status: "rejected", reason: "email.test_refused", serverRefused: true };
        },
      });
      let server: StartedServer | undefined;
      try {
        await vi.waitFor(() => expect(reachedTransport).toBe(true));
        server = await startServer(ctx.env);
        await vi.waitFor(async () => {
          const response = await fetch(`http://127.0.0.1:${httpPort()}/health`);
          expect(response.status).toBe(200);
        });
        expect(await delivery(email.id)).toMatchObject({
          status: "unknown",
          failureCode: "timeout",
          designation: "original",
          recipient: "customer@example.test",
          personId: "staff-one",
        });
        await server.close();
        beforeServerStarts();
        expect(await readMail(suite.db, `invoice:${email.id}`)).toMatchObject({
          status: "unknown",
          failureCode: "mail.claim_abandoned",
          attempts: 1,
        });
        release();
        await pass;
        expect(await delivery(email.id)).toMatchObject({
          status: outcome === "sent" ? "sent" : "unknown",
          reportedOutcome: outcome,
          failureCode: outcome === "sent" ? null : "timeout",
        });
        expect(await delivery(ctx.paper.id)).toMatchObject({
          status: "failed",
          failureCode: "transport_failed",
        });
      } finally {
        await server?.close();
        release();
        await pass;
      }
    },
  );

  it("leaves inherited delivery claims unchanged when the trading node is read-only", async () => {
    const ctx = await fixture();
    const held = await retainHttpListener();
    let server: StartedServer | undefined;
    try {
      const deadPeerPort = await freePort();
      await setNodeMode({ venue: suite.db, node: suite.node }, ctx.node, "mirror", "adopt");
      await writeMirrorLink(suite.node, ctx.node, {
        originUrl: `http://127.0.0.1:${deadPeerPort}`,
        boxHostname: "waitron.local",
        boxCaPem: "unused",
        originNodeId: ctx.node,
      });
      const before = await delivery(ctx.paper.id);
      server = await startMirror(ctx.env, held);
      await vi.waitFor(async () => {
        const response = await fetch(`http://127.0.0.1:${held.port}/health`);
        expect(response.status).toBe(200);
      });
      expect(await delivery(ctx.paper.id)).toEqual(before);
      const [job] = await suite.db.select().from(printJobs).where(eq(printJobs.id, ctx.jobId));
      expect(job).toMatchObject({ status: "printing", claimedBy: ctx.identity.agentId });
    } finally {
      await server?.close();
      if (held.server.listening) await held.close();
    }
  });
});

async function smtpFixture(hold = false) {
  const sockets = new Set<Socket>();
  const messages: string[] = [];
  let pending: Socket | undefined;
  const listener = createNetServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => {});
    socket.setEncoding("utf8");
    socket.write("220 boot-invoice ESMTP\r\n");
    let buffer = "";
    let data: string[] | undefined;
    socket.on("data", (chunk: string) => {
      buffer += chunk;
      let end: number;
      while ((end = buffer.indexOf("\r\n")) !== -1) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (data !== undefined) {
          if (line !== ".") {
            data.push(line);
            continue;
          }
          messages.push(data.join("\r\n"));
          data = undefined;
          pending = socket;
          if (!hold) socket.write("250 accepted\r\n");
        } else if (line.startsWith("EHLO") || line.startsWith("HELO")) {
          socket.write("250 boot-invoice\r\n");
        } else if (line === "DATA") {
          data = [];
          socket.write("354 send message\r\n");
        } else if (line === "QUIT") socket.end("221 bye\r\n");
        else socket.write("250 ok\r\n");
      }
    });
  });
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  return {
    messages,
    accept: () => pending?.write("250 accepted\r\n"),
    smtp: {
      url: `smtp://127.0.0.1:${(listener.address() as AddressInfo).port}`,
      from: "boot-venue@example.test",
    },
    close: async () => {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve, reject) =>
        listener.close((error) => (error ? reject(error) : resolve())),
      );
    },
  };
}

async function queuedEmail(
  ctx: Awaited<ReturnType<typeof fixture>>,
  smtp: { url: string; from: string },
  duplicate = false,
) {
  await withTransaction(suite.db, (tx) =>
    reportInvoiceDelivery(
      tx,
      ctx.claim,
      duplicate ? { status: "sent" } : { status: "failed", failureCode: "transport_failed" },
    ),
  );
  await withTransaction(suite.db, (tx) => saveSmtpForTest(tx, loadKeyRing(ctx.env), smtp));
  ctx.env.WAITRON_ONBOARDING_INTENT = "prepare";
  return withTransaction(suite.db, (tx) =>
    reserveInvoiceDelivery(tx, ctx.paper.saleId, {
      medium: "email",
      requestKey: randomUUID(),
      personId: "staff-one",
      recipient: "saved-customer@example.test",
    }),
  );
}

async function pdfText(message: string) {
  const part = message.split("Content-Type: application/pdf")[1]!;
  expect(part).toContain("Content-Disposition: attachment");
  const base64 = part.split("\r\n\r\n")[1]!.split("\r\n--")[0]!;
  const loading = getDocument({
    data: Uint8Array.from(Buffer.from(base64.replace(/\s/g, ""), "base64")),
    useSystemFonts: false,
  });
  try {
    const pdf = await loading.promise;
    const page = await pdf.getPage(1);
    const content = await page.getTextContent();
    return content.items.flatMap((item) => ("str" in item ? [item.str] : [])).join(" ");
  } finally {
    await loading.destroy();
  }
}

function textPart(message: string) {
  const boundary = /boundary="?([^"\r\n;]+)"?/.exec(message)?.[1];
  expect(boundary).toBeDefined();
  // The rig records the SMTP data stream, where a line starting with "." carries a second one.
  const part = message
    .replace(/\r\n\.\./g, "\r\n.")
    .split(`--${boundary}`)
    .find((section) => /^Content-Type: text\/plain/im.test(section.split("\r\n\r\n")[0]!));
  expect(part).toBeDefined();
  const [headers, ...body] = part!.replace(/^\r\n/, "").split("\r\n\r\n");
  const value = body.join("\r\n\r\n").replace(/\r\n$/, "");
  if (/Content-Transfer-Encoding: base64/i.test(headers!))
    return Buffer.from(value.replace(/\s/g, ""), "base64").toString("utf8").replace(/\r\n/g, "\n");
  return value
    .replace(/=\r\n/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/(?:=[\dA-F]{2})+/g, (run) =>
      Buffer.from(run.replaceAll("=", ""), "hex").toString("utf8"),
    );
}

describe("invoice mail at trading boot", () => {
  it("sends after restart when shutdown released the mail before transport began", async () => {
    const ctx = await fixture();
    const smtp = await smtpFixture();
    let server: StartedServer | undefined;
    try {
      const email = await queuedEmail(ctx, smtp.smtp);
      await withTransaction(suite.db, (tx) => startInvoiceEmail(tx, email.id));
      expect(await readMail(suite.db, `invoice:${email.id}`)).toMatchObject({
        status: "pending",
        claimToken: null,
        attempts: 0,
      });
      server = await startServer(ctx.env);
      await vi.waitFor(
        async () => {
          expect(await delivery(email.id)).toMatchObject({ status: "sent" });
        },
        { timeout: 4_000 },
      );
      expect(await readMail(suite.db, `invoice:${email.id}`)).toMatchObject({
        status: "sent",
        attempts: 1,
      });
      expect(smtp.messages).toHaveLength(1);
    } finally {
      await server?.close();
      await smtp.close();
    }
  });

  it("sends a queued simplified receipt through the real mail job", async () => {
    const ctx = await fixture();
    const smtp = await smtpFixture();
    let server: StartedServer | undefined;
    try {
      const email = await withTransaction(suite.db, async (tx) => {
        const [series] = await tx
          .insert(invoiceSeries)
          .values({ nodeId: ctx.node, code: "S", purpose: "standard" })
          .returning();
        const sale = await recordSale(tx, ctx.backend, {
          operationDescription: "Sale on premises",
          origin: jobOrigin("operator_script"),
          nodeId: ctx.node,
          seriesId: seriesId(series!.id),
          locale: "es-ES",
          invoiceLocales: ["es-ES"],
          total: "1.00",
          clock: ctx.clock,
          lines: [
            {
              lineNo: 1,
              name: "Coffee",
              descriptions: { "en-GB": "Coffee" },
              quantity: "1",
              unitPrice: "1.00",
              vatRate: "0",
              lineTotal: "1.00",
            },
          ],
          settlement: { kind: "deferred" },
        });
        await saveSmtpForTest(tx, loadKeyRing(ctx.env), smtp.smtp);
        return reserveInvoiceDelivery(tx, sale.saleId, {
          medium: "email",
          requestKey: randomUUID(),
          personId: "staff-one",
          recipient: "guest@example.test",
        });
      });
      ctx.env.WAITRON_ONBOARDING_INTENT = "prepare";
      server = await startServer(ctx.env);
      await vi.waitFor(
        async () => expect(await delivery(email.id)).toMatchObject({ status: "sent" }),
        { timeout: 5_000 },
      );
      expect(smtp.messages).toHaveLength(1);
      expect(await readMail(suite.db, `invoice:${email.id}`)).toMatchObject({
        kind: "invoice",
        subjectId: email.id,
        status: "sent",
        attempts: 1,
      });
      expect(textPart(smtp.messages[0]!)).toBe(
        "Adjuntamos la factura simplificada S/1, de 1,00 €. Test SL",
      );
      expect(smtp.messages[0]).toContain("filename=S-1.pdf");
      const text = await pdfText(smtp.messages[0]!);
      expect(text).toContain("S/1");
      expect(text).toContain("1,00");
      expect(text).not.toContain("Saved customer");
    } finally {
      await server?.close();
      await smtp.close();
    }
  });

  it("sends the invoice customers' privacy notice in the text, read from the stored values", async () => {
    const ctx = await fixture();
    await withTransaction(suite.db, async (tx) => {
      await savePrivacyContact(
        tx,
        {
          privacyNoticeUrl: "https://example.com/privacy",
          privacyEmail: "privacy@example.com",
        },
        null,
      );
    });
    const [taxpayerRow] = await suite.db.select({ legalName: taxpayer.legalName }).from(taxpayer);
    const smtp = await smtpFixture();
    let server: StartedServer | undefined;
    try {
      const email = await queuedEmail(ctx, smtp.smtp, true);
      server = await startServer(ctx.env);
      await vi.waitFor(
        async () => expect(await delivery(email.id)).toMatchObject({ status: "sent" }),
        { timeout: 5_000 },
      );
      expect(await readMail(suite.db, `invoice:${email.id}`)).toMatchObject({
        status: "sent",
        attempts: 1,
      });
      expect(smtp.messages).toHaveLength(1);
      const words = INVOICE_EMAIL_NOTICE_WORDS.es;
      expect(textPart(smtp.messages[0]!).split("\n\n").slice(1)).toEqual([
        [
          words.purpose.replace("{venue}", () => taxpayerRow!.legalName),
          words.addressSearch,
          words.contact.replace(
            "{contacts}",
            () => "privacy@example.com, https://example.com/privacy",
          ),
        ].join("\n"),
      ]);
      const text = await pdfText(smtp.messages[0]!);
      for (const saved of [
        "F/1",
        "Saved customer",
        "Saved customer address",
        "Saved issuer address",
        "Café",
        "1,00",
        "DUPLICADO",
      ]) {
        expect(text).toContain(saved);
      }
    } finally {
      await server?.close();
      await smtp.close();
    }
  });

  it("sends a queued duplicate through stored SMTP with the saved invoice facts", async () => {
    const ctx = await fixture();
    const smtp = await smtpFixture();
    let server: StartedServer | undefined;
    try {
      const email = await queuedEmail(ctx, smtp.smtp, true);
      server = await startServer(ctx.env);
      await vi.waitFor(
        async () =>
          expect(await delivery(email.id)).toMatchObject({
            status: "sent",
            designation: "duplicate",
            reportedOutcome: "sent",
          }),
        { timeout: 5_000 },
      );
      expect(smtp.messages).toHaveLength(1);
      expect(await readMail(suite.db, `invoice:${email.id}`)).toMatchObject({
        status: "sent",
        attempts: 1,
      });
      expect(smtp.messages[0]).toContain("To: saved-customer@example.test");
      expect(smtp.messages[0]).toContain("From: Bar <boot-venue@example.test>");
      const text = await pdfText(smtp.messages[0]!);
      for (const saved of [
        "F/1",
        "Saved customer",
        "Saved customer address",
        "Saved issuer address",
        "Café",
        "1,00",
        "DUPLICADO",
      ]) {
        expect(text).toContain(saved);
      }
      expect(await delivery(ctx.paper.id)).toMatchObject({ status: "sent" });
      const [paperJob] = await suite.db.select().from(printJobs).where(eq(printJobs.id, ctx.jobId));
      expect(paperJob).toMatchObject({ status: "done", attempts: 0 });
    } finally {
      await server?.close();
      await smtp.close();
    }
  });

  it("joins a pending SMTP acceptance and records it before normal close returns", async () => {
    const ctx = await fixture();
    const smtp = await smtpFixture(true);
    const competitor = createNetServer();
    competitor.listen(0, "127.0.0.1");
    await once(competitor, "listening");
    ctx.env.WAITRON_HTTP_PORT = String((competitor.address() as AddressInfo).port);
    let server: StartedServer | undefined;
    let closing: Promise<void> | undefined;
    try {
      const email = await queuedEmail(ctx, smtp.smtp);
      server = await startServer(ctx.env);
      await vi.waitFor(() => expect(smtp.messages).toHaveLength(1), { timeout: 5_000 });
      expect(await delivery(email.id)).toMatchObject({ status: "sending" });
      expect(await readMail(suite.db, `invoice:${email.id}`)).toMatchObject({
        status: "sending",
        attempts: 1,
      });
      let closed = false;
      closing = server.close().then(() => {
        closed = true;
      });
      await new Promise<void>((resolve) => setTimeout(resolve, 50));
      expect(closed).toBe(false);
      smtp.accept();
      await closing;
      expect(await delivery(email.id)).toMatchObject({ status: "sent", reportedOutcome: "sent" });
      expect(smtp.messages).toHaveLength(1);
    } finally {
      try {
        smtp.accept();
        await closing;
        await server?.close();
      } finally {
        try {
          await smtp.close();
        } finally {
          await new Promise<void>((resolve, reject) =>
            competitor.close((error) => (error ? reject(error) : resolve())),
          );
        }
      }
    }
  });

  it("joins the SMTP report when a later startup step fails and stops claiming more email", async () => {
    const ctx = await fixture();
    const smtp = await smtpFixture(true);
    let starting: Promise<unknown> | undefined;
    try {
      const email = await queuedEmail(ctx, smtp.smtp);
      const failure = new Error("later boot step refused");
      // The outer wait starts at the startServer call, so it also covers the boot before the email
      // worker starts.
      const bootAndSend = { timeout: 30_000 };
      vi.mocked(configureDemoPrinter).mockImplementationOnce(async () => {
        await vi.waitFor(() => expect(smtp.messages).toHaveLength(1), bootAndSend);
        throw failure;
      });
      let settled = false;
      starting = startServer(ctx.env).then(
        async (server) => {
          await server.close();
          settled = true;
          return undefined;
        },
        (error: unknown) => {
          settled = true;
          return error;
        },
      );
      await vi.waitFor(() => expect(smtp.messages).toHaveLength(1), bootAndSend);
      await new Promise<void>((resolve) => setTimeout(resolve, 50));
      expect(settled).toBe(false);
      smtp.accept();
      expect(await starting).toBe(failure);
      expect(await delivery(email.id)).toMatchObject({ status: "sent", reportedOutcome: "sent" });
      const later = await withTransaction(suite.db, (tx) =>
        reserveInvoiceDelivery(tx, email.saleId, {
          medium: "email",
          requestKey: randomUUID(),
          personId: "staff-one",
          recipient: email.recipient!,
        }),
      );
      await new Promise<void>((resolve) => setTimeout(resolve, 600));
      expect(await delivery(later.id)).toMatchObject({ status: "queued" });
      expect(await readMail(suite.db, `invoice:${later.id}`)).toMatchObject({
        status: "pending",
        attempts: 0,
      });
      expect(smtp.messages).toHaveLength(1);
    } finally {
      smtp.accept();
      await starting;
      await smtp.close();
    }
  });

  it("does not send queued email from a local secondary", async () => {
    const ctx = await fixture();
    const smtp = await smtpFixture();
    let server: StartedServer | undefined;
    try {
      const email = await queuedEmail(ctx, smtp.smtp);
      await setSingletonRole(
        { venue: suite.db, node: suite.node },
        ctx.node,
        "secondary",
        "fenced",
      );
      const before = await delivery(email.id);
      server = await startServer(ctx.env);
      await new Promise<void>((resolve) => setTimeout(resolve, 600));
      expect(await delivery(email.id)).toEqual(before);
      expect(smtp.messages).toEqual([]);
    } finally {
      await server?.close();
      await smtp.close();
    }
  });

  it("leaves queued email untouched on a read-only mirror", async () => {
    const ctx = await fixture();
    const smtp = await smtpFixture();
    let held: RetainedHttpListener | undefined;
    let server: StartedServer | undefined;
    try {
      const email = await queuedEmail(ctx, smtp.smtp);
      held = await retainHttpListener();
      const deadPeerPort = await freePort();
      await setNodeMode({ venue: suite.db, node: suite.node }, ctx.node, "mirror", "adopt");
      await writeMirrorLink(suite.node, ctx.node, {
        originUrl: `http://127.0.0.1:${deadPeerPort}`,
        boxHostname: "waitron.local",
        boxCaPem: "unused",
        originNodeId: ctx.node,
      });
      const before = await delivery(email.id);
      server = await startMirror(ctx.env, held);
      await new Promise<void>((resolve) => setTimeout(resolve, 600));
      expect(await delivery(email.id)).toEqual(before);
      expect(smtp.messages).toEqual([]);
    } finally {
      await server?.close();
      if (held?.server.listening) await held.close();
      await smtp.close();
    }
  });
});

describe("invoice-choice email context at trading boot", () => {
  it.each([
    ["demo", false, false, 200, false],
    ["prepare", false, false, 409, false],
    ["prepare", false, false, 200, true],
    ["live", true, false, 200, false],
    ["live", false, true, 200, false],
    ["live", false, false, 409, false],
  ] as const)(
    "stages intent=%s development=%s SMTP=%s with status %s (paid Cloud=%s)",
    async (intent, development, configured, status, paid) => {
      const ctx = await fixture(intent === "live" && !development ? "production" : "preproduction");
      const env = {
        ...ctx.env,
        WAITRON_MANAGEMENT_RP_ID: "localhost",
        WAITRON_MANAGEMENT_ORIGIN: "http://localhost:5191",
        WAITRON_ONBOARDING_INTENT: intent,
        WAITRON_ENV: development ? "dev" : ctx.env.WAITRON_ENV,
      };
      const [person] = await seedPersons(suite.db, {
        displayName: "Invoice operator",
        pinHash: hashPin("5555"),
        role: "staff",
      });
      const device = await seedDevice(suite.db, {
        capabilities: ["take-orders"],
      });
      const session = await withTransaction(suite.db, (tx) =>
        loginWithPin(tx, { deviceId: device.deviceId, personId: person!.id, pin: "5555" }),
      );
      const cookie = await sessionCookieForTest(suite.db, session.token);
      // As `createOpenOrder` stores a bill opened while the time is confirmed; one without the mark
      // is stamped by the close-of-day job at boot.
      const openedAt = new Date().toISOString();
      const order = await seedWorkingOrder(suite.db, {
        source: "dashboard",
        nodeId: ctx.node,
        orderNumber: 1,
        openedAt,
        trustedOpenedAt: openedAt,
      });
      const [department] = await suite.db
        .insert(departments)
        .values({
          name: "Dining",
          tradingName: "Dining",
          isDefault: true,
          active: true,
        })
        .returning();
      await seedDepartmentReceipt(suite.db, department!.id, { email: "dining@example.test" });
      if (configured)
        await withTransaction(suite.db, (tx) =>
          saveSmtpForTest(tx, loadKeyRing(env), {
            url: "smtp://smtp.example.test:2525",
            from: "Venue <venue@example.test>",
          }),
        );
      let server: StartedServer | undefined;
      const cloud = paid
        ? await installationFixture(undefined, { emailConfiguration: true })
        : undefined;
      const origin =
        cloud && vi.spyOn(cloudClient, "loadCloudOrigin").mockReturnValue(cloud.options.origin);
      const cloudDir = join(env.WAITRON_STATE_DIR, "cloud");
      try {
        if (cloud) {
          cloud.patch({
            emailRelay: {
              version: 1,
              grant: {
                id: randomUUID(),
                revision: 1,
                enabled: true,
                paid: true,
                expiresAt: new Date(Date.now() + 3600000).toISOString(),
              },
            },
          });
          await cloud.client.refresh();
          await withTransaction(suite.db, (tx) => saveCloudVenueId(tx, cloud.venueId));
          await cp(join(cloud.stateDir, "cloud"), cloudDir, { recursive: true });
          cloud.offline();
        }
        server = await startServer(env);
        await vi.waitFor(async () =>
          expect((await fetch(`http://127.0.0.1:${httpPort()}/health`)).status).toBe(200),
        );
        const response = await fetch(
          `http://127.0.0.1:${httpPort()}/api/working-orders/${order!.id}/invoice-choice`,
          {
            method: "PUT",
            headers: {
              "content-type": "application/json",
              cookie,
            },
            body: JSON.stringify({
              revision: 0,
              invoiceType: "F1",
              recipient: {
                taxId: "12345678Z",
                legalName: "Customer",
                address: "2 Main Street, 28013 Madrid, Madrid",
                countryCode: "ES",
              },
              delivery: {
                medium: "email",
                recipient: "customer@example.test",
                personId: "forged",
              },
              emailAvailable: true,
            }),
          },
        );
        expect(response.status).toBe(status);
        const [saved] = await suite.db
          .select()
          .from(workingOrders)
          .where(eq(workingOrders.id, order!.id));
        if (status === 200) {
          expect(await response.json()).toEqual({ revision: 1 });
          expect(saved!.invoiceDelivery).toEqual({
            medium: "email",
            recipient: "customer@example.test",
            personId: person!.id,
          });
        } else {
          expect(await response.json()).toEqual({
            error: { code: "invoice_delivery.email_unavailable", params: {} },
          });
          expect(saved).toEqual(order);
        }
      } finally {
        await server?.close();
        if (cloud) {
          origin?.mockRestore();
          await cloud.close();
          await rm(cloudDir, { recursive: true });
        }
      }
    },
  );
});

it("rebuilds the saved invoice as a duplicate when an administrator retries a Cloud bounce", async () => {
  const ctx = await fixture();
  ctx.env.WAITRON_ONBOARDING_INTENT = "prepare";
  const managementOrigin = "http://localhost:5191";
  const [admin] = await seedPersons(suite.db, {
    displayName: "Email administrator",
    role: "admin",
  });
  const session = await withTransaction(suite.db, (tx) =>
    startManagementSession(tx, { method: "password", personId: admin!.id }),
  );
  const recipient = "bounced-customer@example.test";
  await withTransaction(suite.db, (tx) =>
    reportInvoiceDelivery(tx, ctx.claim, { status: "failed", failureCode: "transport_failed" }),
  );
  const email = await withTransaction(suite.db, (tx) =>
    reserveInvoiceDelivery(tx, ctx.paper.saleId, {
      medium: "email",
      requestKey: randomUUID(),
      personId: admin!.id,
      recipient,
    }),
  );
  const copies: { body: { messageId: string }; attachment: unknown }[] = [];
  const cloud = await installationFixture(undefined, {
    emailConfiguration: true,
    paidMailFailures: true,
    managementOrigin,
    email: async (claims, _saved, _request, reply, content) => {
      const body = JSON.parse(String(claims[7]));
      if (body.class === "invoice") copies.push({ body, attachment: content.attachment });
      reply.end(
        JSON.stringify({
          version: 1,
          messageId: body.messageId,
          state: "accepted",
          statusRevision: 1,
          expiresAt: body.expiresAt,
          reason: null,
        }),
      );
    },
  });
  const origin = vi.spyOn(cloudClient, "loadCloudOrigin").mockReturnValue(cloud.options.origin);
  const cloudDir = join(ctx.env.WAITRON_STATE_DIR, "cloud");
  const grant = {
    id: randomUUID(),
    revision: 1,
    enabled: true,
    paid: true,
    expiresAt: new Date(Date.now() + 3600000).toISOString(),
  };
  let server: StartedServer | undefined;
  try {
    cloud.patch({ emailRelay: { version: 1, grant } });
    await cloud.client.refresh();
    await withTransaction(suite.db, (tx) => saveCloudVenueId(tx, cloud.venueId));
    await cp(join(cloud.stateDir, "cloud"), cloudDir, { recursive: true });

    server = await startServer({ ...ctx.env, WAITRON_MANAGEMENT_ORIGIN: managementOrigin });
    const original = () => readMail(suite.db, `invoice:${email.id}`);
    await vi.waitFor(async () => expect(await original()).toMatchObject({ status: "sent" }), {
      timeout: 10_000,
    });
    const { claimToken: messageId } = (await original())!;
    cloud.patch({
      emailRelay: {
        version: 1,
        grant,
        paidFailures: {
          entries: [
            {
              messageId,
              class: "invoice",
              reason: "hard_bounce",
              failedAt: new Date().toISOString(),
            },
          ],
          olderCount: 0,
          typedRetry: true,
        },
      },
    });

    const local = `http://127.0.0.1:${httpPort()}`;
    const response = await fetch(local + `/management-api/email/failures/${messageId}/retry`, {
      method: "POST",
      headers: {
        origin: local,
        cookie: `waitron_management_session=${session.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ recipient }),
    });
    expect(await response.json()).toEqual({ status: "queued" });
    expect(response.status).toBe(200);
    expect(copies).toMatchObject([
      {
        body: { messageId, recipient, facts: { duplicate: false } },
        attachment: expect.any(String),
      },
      {
        body: { recipient, typedRetry: true, facts: { duplicate: true } },
        attachment: expect.any(String),
      },
    ]);
    const retryId = copies[1]!.body.messageId;
    expect(retryId).not.toBe(messageId);
    expect(await readMail(suite.db, `typed-retry:${messageId}`)).toMatchObject({
      status: "sent",
      claimToken: retryId,
    });
    expect(await original()).toMatchObject({ status: "sent", claimToken: messageId });
  } finally {
    await server?.close();
    origin.mockRestore();
    await cloud.close();
    await rm(cloudDir, { recursive: true, force: true });
  }
}, 60_000);

it.each(["pin_recovery", "invitation"] as const)(
  "delivers and redeems the paired till’s %s email over the box’s SMTP",
  async (purpose) => {
    const ctx = await fixture();
    ctx.env.WAITRON_ONBOARDING_INTENT = "prepare";
    const invitation = purpose === "invitation";
    const email = `${purpose}-boot@example.test`;
    const [person] = await seedPersons(suite.db, {
      displayName: "Till colleague",
      email,
      role: "staff",
      status: invitation ? "pending" : "active",
      pinHash: invitation ? null : hashPin("1234"),
      locale: "en-GB",
    });
    const { deviceId } = await seedDevice(suite.db);
    const cookie = await deviceCookieForTest(suite.db, deviceId);
    const smtp = await smtpFixture();
    let server: StartedServer | undefined;
    try {
      await withTransaction(suite.db, (tx) => saveSmtpForTest(tx, loadKeyRing(ctx.env), smtp.smtp));
      server = await startServer(ctx.env);
      const origin = `http://127.0.0.1:${httpPort()}`;
      const post = (path: string, body: object) =>
        fetch(origin + path, {
          method: "POST",
          headers: { origin, cookie, "content-type": "application/json" },
          body: JSON.stringify(body),
        });
      expect(
        (await post("/api/session/pin-recovery/request", { personId: person!.id })).status,
      ).toBe(202);
      await expect.poll(() => smtp.messages.length, { timeout: 5000 }).toBe(1);
      const message = smtp.messages[0]!;
      expect(message).toContain(
        invitation ? "Subject: Set up your Waitron account" : "Subject: Reset your Waitron PIN",
      );
      const text = textPart(message);
      expect(text).toContain(
        invitation
          ? "Enter these six digits on your till."
          : "Use these six digits in 'Forgot PIN?' on your till.",
      );
      const label = invitation ? "Temporary password" : "PIN recovery code";
      const code = new RegExp(`^${label}: ([0-9]{6})$`, "m").exec(text)?.[1];
      expect(code).toBeDefined();
      expect(
        (
          await post("/api/session/pin-recovery/complete", {
            personId: person!.id,
            code,
            pin: "2468",
          })
        ).status,
      ).toBe(204);
      const signedIn = await post("/api/session", { personId: person!.id, pin: "2468" });
      expect(signedIn.status).toBe(200);
      await signedIn.body?.cancel();
    } finally {
      await server?.close();
      await smtp.close();
    }
  },
  30_000,
);

describe("queued account mail primary admission at real boot", () => {
  it.each(["primary", "secondary"] as const)(
    "handles account requests on a local %s",
    async (role) => {
      const ctx = await fixture();
      const smtp = await smtpFixture();
      ctx.env.WAITRON_ONBOARDING_INTENT = "prepare";
      const personId = randomUUID();
      await seedPersons(suite.db, {
        id: personId,
        displayName: "Mail administrator",
        email: "reset-boot@example.test",
        passwordHash: hashPassword("current password"),
        status: "active",
        role: "admin",
      });
      const session = await withTransaction(suite.db, (tx) =>
        startManagementSession(tx, { method: "password", personId }),
      );
      if (role === "primary")
        await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, session.token));
      await withTransaction(suite.db, (tx) => saveSmtpForTest(tx, loadKeyRing(ctx.env), smtp.smtp));
      await setSingletonRole({ venue: suite.db, node: suite.node }, ctx.node, role, "fenced");
      let server: StartedServer | undefined;
      try {
        server = await startServer(ctx.env);
        const origin = `http://127.0.0.1:${httpPort()}`;
        const request = (path: string, body: object, method = "POST") =>
          fetch(origin + path, {
            method,
            headers: {
              origin,
              "content-type": "application/json",
              cookie: `waitron_management_session=${session.token}`,
            },
            body: JSON.stringify(body),
          });
        for (const email of ["reset-boot@example.test", "unknown-boot@example.test"]) {
          const reset = await request("/management-api/password-reset", { email });
          expect(reset.status).toBe(role === "primary" ? 202 : 403);
          if (role === "secondary")
            expect(await reset.json()).toEqual({
              error: {
                code: "node.read_only",
                params: {},
              },
            });
          else await reset.body?.cancel();
        }
        const invitation = await request("/management-api/staff", {
          displayName: "Queued new member",
          firstNames: "New",
          lastNames: "Member",
          telephone: null,
          roleIds: [],
          email: "invite-boot@example.test",
        });
        expect(invitation.status).toBe(role === "primary" ? 201 : 403);
        await invitation.body?.cancel();
        const profile = await request(
          "/management-api/session/me/profile",
          {
            displayName: "Mail administrator",
            firstNames: "Mail",
            lastNames: "Admin",
            telephone: null,
            email: "changed-boot@example.test",
            locale: "en-GB",
            currentPassword: "current password",
          },
          "PUT",
        );
        expect(profile.status).toBe(role === "primary" ? 200 : 403);
        await profile.body?.cancel();
        if (role === "primary") {
          await expect.poll(() => smtp.messages.length, { timeout: 5000 }).toBe(3);
          await expect
            .poll(() => suite.db.all(sql`select status from outgoing_mail order by seq`), {
              timeout: 5000,
            })
            .toEqual([{ status: "sent" }, { status: "sent" }, { status: "sent" }]);
        } else {
          expect(suite.db.all(sql`select id from outgoing_mail`)).toEqual([]);
          expect(suite.db.all(sql`select id from account_actions`)).toEqual([]);
          expect(
            suite.db.all(sql`select id from persons where email='invite-boot@example.test'`),
          ).toEqual([]);
          expect(suite.db.get(sql`select pending_email from persons where id=${personId}`)).toEqual(
            { pending_email: null },
          );
        }
      } finally {
        await server?.close();
        await smtp.close();
      }
    },
  );
});

describe("queued account mail at a fresh server start", () => {
  it("sends saved reset and invitation rows and expires the old request", async () => {
    const ctx = await fixture();
    const smtp = await smtpFixture();
    ctx.env.WAITRON_ONBOARDING_INTENT = "prepare";
    const [admin, invited] = await seedPersons(suite.db, [
      {
        displayName: "Restart inviter",
        email: "reset-restart@example.test",
        role: "admin",
        status: "active",
        locale: "en-GB",
      },
      {
        displayName: "Restart invited",
        email: "invite-restart@example.test",
        status: "pending",
        locale: "en-GB",
      },
    ]);
    const now = new Date();
    await withTransaction(suite.db, async (tx) => {
      await saveSmtpForTest(tx, loadKeyRing(ctx.env), smtp.smtp);
      await queueAccountMail(tx, {
        personId: admin!.id,
        purpose: "password_reset",
        origin: "https://entry.test",
        now,
      });
      await queueAccountMail(tx, {
        personId: invited!.id,
        purpose: "invitation",
        origin: "https://entry.test",
        requestedBy: admin!.id,
        now,
      });
      await queueAccountMail(tx, {
        personId: admin!.id,
        purpose: "password_reset",
        origin: "https://expired.test",
        now: new Date(now.getTime() - 3600000),
      });
    });
    let server: StartedServer | undefined;
    try {
      server = await startServer(ctx.env);
      await expect
        .poll(
          () => suite.db.all(sql`select status, requested_by from outgoing_mail order by seq`),
          { timeout: 5000 },
        )
        .toEqual([
          { status: "sent", requested_by: null },
          { status: "sent", requested_by: admin!.id },
          { status: "expired", requested_by: null },
        ]);
      expect(smtp.messages).toHaveLength(2);
      expect(
        smtp.messages.map((message) => message.match(/^To: (.+)$/m)![1]!.trim()).sort(),
      ).toEqual(["invite-restart@example.test", "reset-restart@example.test"]);
      await server.close();
      server = undefined;
      for (const message of smtp.messages) {
        const text = message.replace(/=\r?\n/g, "").replace(/=3D/g, "=");
        if (text.includes("To: reset-restart@example.test")) {
          expect(text).not.toContain("/account?");
          const code = /^Temporary password: ([0-9]{6})\r?$/m.exec(text)?.[1];
          expect(code).toEqual(expect.stringMatching(/^[0-9]{6}$/));
          expect(
            await withTransaction(suite.db, (tx) =>
              completePasswordResetByCode(tx, {
                email: "reset-restart@example.test",
                code: code!,
                password: "a replacement password",
                keyRing: loadKeyRing(ctx.env),
              }),
            ),
          ).toMatchObject({ personId: admin!.id });
          continue;
        }
        expect(text).toContain("Enter it in Password at https://entry.test.");
        expect(text).not.toContain("/account?");
        const code = /^Temporary password: ([0-9]{6})\r?$/m.exec(text)?.[1];
        expect(code).toMatch(/^[0-9]{6}$/);
        expect(
          await withTransaction(suite.db, (tx) =>
            completeInvitationByCode(tx, {
              email: "invite-restart@example.test",
              code: code!,
              keyRing: loadKeyRing(ctx.env),
              password: "a replacement password",
              pin: "1357",
            }),
          ),
        ).toMatchObject({ personId: invited!.id });
      }
    } finally {
      await server?.close();
      await smtp.close();
    }
  });
});
