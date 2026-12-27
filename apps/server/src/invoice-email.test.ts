import { decimal, guestMenuWords } from "@waitron/shared";
import { textPart } from "./testing/mail-text.js";
import sharp from "sharp";
import { sampleImage } from "@waitron/media/testing/sample-image.js";
import { galicianNotice, regionalNotice } from "./testing/i18n/report-mail-expected-words.js";
import { seedVenueSettings } from "@waitron/db/testing/seed.js";
import { saveSmtpForTest } from "./testing/saved-smtp.js";
import { createServer, type Socket, type AddressInfo } from "node:net";
import { once } from "node:events";
import { createServer as createTlsServer } from "node:tls";
import { mintSelfSignedServerCert } from "./self-signed-cert.js";
import { setTimeout as deadline } from "node:timers/promises";
import { describe, expect, it, vi } from "vitest";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import nodemailer from "nodemailer";
import { receiptLabelsFor } from "@waitron/country-packs";
import { composeInvoiceEmail, invoiceOutcome, readInvoiceEmailPrivacy } from "./invoice-email.js";
import { CORE_MIGRATIONS, withTransaction, type Transaction } from "@waitron/db";
import type { FiledReceipt, FiscalBackend } from "@waitron/fiscal";
import { savePrivacyContact } from "@waitron/provisioning";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedTaxpayer, seedVenue } from "@waitron/db/testing/seed.js";
import { loadKeyRing, deleteCredential } from "@waitron/credentials";
import { FULL_INVOICE_DOCUMENT_FIXTURE as fixture } from "./testing/full-invoice-fixture.js";
import { INVOICE_EMAIL_NOTICE_WORDS } from "@waitron/ui-core/email";
import { receiptDateTime } from "./receipt-dates.js";
import { resolveInvoiceEmailDelivery } from "./email-delivery.js";
import { smtpMailOutcome } from "./mail-sender.js";
import { sendSmtpMessage, type SmtpConnection } from "./smtp-send.js";

type InvoiceMessage = Parameters<typeof composeInvoiceEmail>[0] & { recipient: string };

function sendInvoiceThrough(config: SmtpConnection, ca?: string) {
  return async ({ recipient, ...document }: InvoiceMessage) => {
    const message = await composeInvoiceEmail(document);
    const outcome = await sendSmtpMessage(
      config,
      { ...message, to: recipient },
      ca === undefined ? {} : { ca },
    );
    return invoiceOutcome(smtpMailOutcome(outcome));
  };
}

async function sendWithSavedSettings(message: InvoiceMessage) {
  const delivery = await resolveInvoiceEmailDelivery(suite.db, ring, {
    onboardingIntent: "live",
    devMode: false,
  });
  return delivery.mode === "unconfigured" ? delivery : sendInvoiceThrough(delivery.smtp)(message);
}

type Reply =
  | "accepted"
  | "recipient-refused"
  | "data-refused"
  | "lost-ack"
  | "silent"
  | "temporary-recipient-refused"
  | "temporary-data-refused";

const tls = mintSelfSignedServerCert({
  hostnames: ["localhost"],
  ipAddresses: ["127.0.0.1"],
  now: new Date(),
});

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
const ring = loadKeyRing({
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 9).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
});

async function smtpRig(reply: Reply, secure = false) {
  const sockets = new Set<Socket>();
  const messages: string[] = [];
  let received!: () => void;
  let closed!: () => void;
  const connectionClosed = new Promise<void>((resolve) => {
    closed = resolve;
  });
  const dataReceived = new Promise<void>((resolve) => {
    received = resolve;
  });
  const handle = (socket: Socket) => {
    sockets.add(socket);
    socket.on("close", () => {
      sockets.delete(socket);
      closed();
    });
    socket.on("error", () => {});
    socket.setEncoding("utf8");
    socket.write("220 invoice-test ESMTP\r\n");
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
          received();
          if (reply === "lost-ack") socket.destroy();
          else if (reply === "data-refused") socket.write("550 secret-smtp-password rejected\r\n");
          else if (reply === "temporary-data-refused")
            socket.write("451 secret-smtp-password temporarily refused\r\n");
          else if (reply === "accepted") socket.write("250 accepted\r\n");
        } else if (line.startsWith("EHLO") || line.startsWith("HELO")) {
          socket.write("250 invoice-test\r\n");
        } else if (line.startsWith("RCPT")) {
          socket.write(
            reply === "recipient-refused"
              ? "550 secret-smtp-password unknown recipient\r\n"
              : reply === "temporary-recipient-refused"
                ? "450 secret-smtp-password temporarily refused\r\n"
                : "250 recipient ok\r\n",
          );
        } else if (line === "DATA") {
          data = [];
          socket.write("354 send message\r\n");
        } else if (line === "QUIT") {
          socket.end("221 bye\r\n");
        } else socket.write("250 ok\r\n");
      }
    });
  };
  const server = secure
    ? createTlsServer({ key: tls.serverKeyPem, cert: tls.serverCertPem }, handle)
    : createServer(handle);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    config: {
      url: `${secure ? "smtps" : "smtp"}://127.0.0.1:${(server.address() as AddressInfo).port}`,
      from: "venue@example.test",
    },
    messages,
    dataReceived,
    connectionClosed,
    sockets,
    close: async () => {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    },
  };
}

function subjectLine(message: string) {
  return /^Subject: (.*)$/m
    .exec(message)![1]!
    .replaceAll("?= =?UTF-8?Q?", "")
    .replace(/=\?UTF-8\?Q\?(.+)\?=/, (_, encoded: string) =>
      decodeURIComponent(encoded.replaceAll("_", " ").replaceAll("=", "%")),
    );
}

async function attachmentText(message: string) {
  const pdfPart = message.split("Content-Type: application/pdf")[1]!;
  expect(pdfPart).toBeDefined();
  expect(pdfPart).toContain("Content-Disposition: attachment");
  const base64 = pdfPart.split("\r\n\r\n")[1]!.split("\r\n--")[0]!;
  const bytes = Buffer.from(base64.replace(/\s/g, ""), "base64");
  expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
  const loading = getDocument({ data: Uint8Array.from(bytes), useSystemFonts: false });
  try {
    const pdf = await loading.promise;
    const page = await pdf.getPage(1);
    const content = await page.getTextContent();
    return content.items.flatMap((item) => ("str" in item ? [item.str] : [])).join(" ");
  } finally {
    await loading.destroy();
  }
}

it("embeds a small logo beside the PDF and still sends without a readable image", async () => {
  const framing = { x: 5000, y: 5000, zoom: 100 };
  const bytes = await sharp({
    create: { width: 800, height: 200, channels: 4, background: "transparent" },
  })
    .png()
    .toBuffer();
  const message = await composeInvoiceEmail({
    document: {
      ...fixture,
      duplicate: true,
      issuer: { ...fixture.issuer, venueName: "Current Ltd" },
      receiptHeader: { tradingName: "Corner Bistro", printTradingName: true },
      result: {
        ...fixture.result,
        issuer: { ...fixture.result.issuer!, venueName: "Original Ltd" },
      },
    },
    logo: { bytes, framing },
    cloud: { timeZone: "Europe/Madrid", expiresAt: "2026-12-29T12:00:00Z" },
    privacy: { privacyEmail: "privacy@example.test", privacyNoticeUrl: null, taxRecord: true },
  });
  expect(message.staffNotice).toMatchObject({
    displayName: "Corner Bistro",
    pdf: { issuerName: "Original Ltd", logo: message.attachments?.[1]?.content },
  });
  expect(message.html).toContain("cid:logo@waitron");
  expect(message.attachments?.[0]?.contentType).toBe("application/pdf");
  const image = message.attachments?.[1];
  expect(image).toMatchObject({ cid: "logo@waitron", contentType: "image/png" });
  expect(await sharp(image!.content as Buffer).metadata()).toMatchObject({
    format: "png",
    width: 240,
    height: 72,
    hasAlpha: false,
  });
  const pixels = await sharp(image!.content as Buffer)
    .raw()
    .toBuffer();
  expect(pixels.every((channel) => channel === 255)).toBe(true);
  expect(message.html).toContain('width="120" height="36"');
  const small = await sampleImage({ width: 100, height: 20, format: "png" });
  const compact = await composeInvoiceEmail({
    document: { ...fixture, result: { ...fixture.result, invoiceType: "F2" } },
    logo: { bytes: small, framing },
    privacy: { privacyEmail: "privacy@example.test", privacyNoticeUrl: null, taxRecord: true },
    cloud: { timeZone: "Europe/Madrid", expiresAt: "2026-12-29T12:00:00Z" },
  });
  expect(compact.staffNotice).toMatchObject({ pdf: { logo: compact.attachments?.[1]?.content } });
  if (compact.staffNotice?.class !== "invoice") throw new Error("Missing receipt template");
  expect(compact.staffNotice.facts).not.toHaveProperty("privacy");
  expect(compact.staffNotice.pdf).not.toHaveProperty("issuerName");
  expect(compact.html).toContain('width="108" height="28"');
  const fallback = await composeInvoiceEmail({
    document: fixture,
    logo: { bytes: new Uint8Array(), framing },
  });
  expect(fallback.html).not.toContain("<img");
  expect(fallback.attachments).toHaveLength(1);
});

it("marks a live restaurant's copies, not its originals, in the subject and links the privacy contacts after the total", async () => {
  for (const duplicate of [false, true]) {
    const message = await composeInvoiceEmail({
      document: { ...fixture, invoiceLocale: "en-GB", duplicate },
      privacy: {
        privacyEmail: "me@example.org",
        privacyNoticeUrl: "https://example.org/privacy",
        taxRecord: true,
      },
    });
    expect(message.subject).toBe(duplicate ? "Invoice FF/1 · DUPLICATE" : "Invoice FF/1");
    expect(message.html).toMatch(
      /La Buena.*Invoice FF\/1.*€19.69.*href="mailto:me@example.org".*href="https:\/\/example.org\/privacy"/s,
    );
    expect(message.html?.includes("DUPLICATE")).toBe(duplicate);
  }
});

it.each(["F2", "F1", "R5"] as const)(
  "uses collection words only on the receipt (%s)",
  async (invoiceType) => {
    const message = await composeInvoiceEmail({
      document: {
        ...fixture,
        result: { ...fixture.result, invoiceType },
        invoiceLocale: "en-GB",
        receiptHeader: { tradingName: "Sea {number}", printTradingName: true },
      },
      receipt: { "en-GB": "Thanks from {venue} for {number} at {amount}" },
    });
    if (invoiceType === "F2") {
      expect(message.text).toContain("Thanks from Sea {number} for FF/1 at €19.69");
    } else {
      expect(message.text).not.toContain("Thanks from");
      expect(message.html).not.toContain("Thanks from");
    }
  },
);

it.each([
  ["en-GB", "Invoice FF/1 · TEST DOCUMENT", "DUPLICATE"],
  ["es-ES", "Factura FF/1 · DOCUMENTO DE PRUEBA", "DUPLICADO"],
  ["ca-ES", "Factura FF/1 · PROVA", "DUPLICAT"],
  ["ca-ES-valencia", "Factura FF/1 · PROVA", "DUPLICAT"],
  ["gl-ES", "Factura FF/1 · PROBA", "DUPLICADO"],
  ["eu-ES", "Faktura FF/1 · PROBA", "BIKOIZKARIA"],
])("says a %s practice invoice is practice, before the copy mark", async (locale, marked, copy) => {
  const practice = { ...fixture, invoiceLocale: locale, simulated: true };
  for (const [duplicate, caption] of [
    [false, marked],
    [true, `${marked} · ${copy}`],
  ] as const) {
    const message = await composeInvoiceEmail({ document: { ...practice, duplicate } });
    expect(message.subject).toBe(caption);
    expect(message.text?.split("\n")[1]).toBe(caption);
    expect(message.html).toContain(`>${caption.slice(caption.indexOf(" · ") + 3)}</span></h3>`);
  }
});

it("leaves the email of a live restaurant unmarked", async () => {
  for (const live of [{}, { simulated: false }]) {
    const message = await composeInvoiceEmail({
      document: { ...fixture, invoiceLocale: "en-GB", ...live },
    });
    expect(message.subject).toBe("Invoice FF/1");
    expect(message.text).toBe("La Buena\nInvoice FF/1\nTotal\n€19.69");
    expect(message.html).toContain(">Invoice FF/1</h3>");
  }
});

it("keeps the practice word beside the title and out of the restaurant's own message", async () => {
  const message = await composeInvoiceEmail({
    document: {
      ...fixture,
      result: { ...fixture.result, invoiceType: "F2" },
      invoiceLocale: "en-GB",
      simulated: true,
    },
    receipt: { "en-GB": "Thanks for {number}" },
  });
  expect(message.subject).toBe("Simplified invoice FF/1 · TEST DOCUMENT");
  expect(message.text).toBe(
    "La Buena\nSimplified invoice FF/1 · TEST DOCUMENT\nTotal\n€19.69\n\nThanks for FF/1",
  );
});

it("keeps the Basque receipt link in Basque and escapes the venue name", async () => {
  const message = await composeInvoiceEmail({
    document: {
      ...fixture,
      invoiceLocale: "eu-ES",
      receiptHeader: { tradingName: "A & <B>", printTradingName: true },
    },
    privacy: { privacyEmail: "guest#1@example.org", privacyNoticeUrl: null, taxRecord: false },
    orderUrl: "https://example.org/_order/o/example",
  });
  expect(message.html).toContain('<html lang="eu-ES">');
  expect(message.html).toContain('<div lang="es"');
  expect(message.html).toContain('href="mailto:guest%231@example.org"');
  expect(message.text).toContain("Ikusi eskaera:\nhttps://example.org/_order/o/example");
  expect(message.html).toContain(">Ikusi eskaera</a>");
  expect(message.html).toContain("A &amp; &lt;B&gt;");
});

it.each([
  ["es-ES", "ca-ES"],
  ["es-ES", "ca-ES-valencia"],
  ["es-ES", "gl-ES"],
  ["es-ES", "eu-ES"],
  ["es-ES", "es-ES"],
  ["en-GB", "en-GB"],
] as const)("requests %s from Cloud for a %s invoice", async (locale, invoiceLocale) => {
  const document = { ...fixture, invoiceLocale, duplicate: true };
  const privacy = { privacyEmail: "privacy@example.test", privacyNoticeUrl: null, taxRecord: true };
  const expiresAt = "2026-11-29T23:00:00.000Z";
  const message = await composeInvoiceEmail({
    document,
    privacy,
    cloud: { timeZone: "Europe/Madrid", expiresAt },
  });
  expect(message.staffNotice).toMatchObject({
    class: "invoice",
    locale,
    expiresAt,
    facts: {
      invoiceNumber: document.result.invoiceNumber,
      invoiceType: "F1",
      duplicate: true,
      privacy,
    },
  });
  if (message.staffNotice?.class !== "invoice") throw new Error("Missing invoice template");
  expect(message.staffNotice.pdf.bytes).toBe(message.attachments?.[0]?.content);
  expect(message.staffNotice.pdf.filename).toBe(message.attachments?.[0]?.filename);
});

describe("invoice SMTP transport", () => {
  it("omits the full-invoice privacy notice from a simplified receipt", async () => {
    const rig = await smtpRig("accepted");
    try {
      const document = structuredClone(fixture);
      document.invoiceLocale = "en-GB";
      document.result.invoiceType = "F2";
      document.result.invoiceNumber = "S/1";
      document.result.issuer = { venueName: "Dining Room Ltd", nif: "B12345678" };
      delete document.result.recipient;
      expect(
        await sendInvoiceThrough(rig.config)({
          recipient: "guest@example.test",
          document,
          privacy: {
            privacyNoticeUrl: "https://example.com/privacy",
            privacyEmail: null,
            taxRecord: true,
          },
        }),
      ).toEqual({ status: "sent" });
      expect(textPart(rig.messages[0]!)).toBe("La Buena\nSimplified invoice S/1\nTotal\n€19.69");
    } finally {
      await rig.close();
    }
  });

  it.each([
    {
      locale: "en-GB",
      duplicate: false,
      total: "19.69",
      body: "La Buena\nSimplified invoice S/1\nTotal\n€19.69",
    },
    {
      locale: "es-ES",
      duplicate: true,
      total: "19,69",
      body: "La Buena\nFactura simplificada S/1 · DUPLICADO\nTotal\n19,69 €",
    },
  ])(
    "emails a simplified receipt in $locale with duplicate=$duplicate",
    async ({ locale, duplicate, total, body }) => {
      const rig = await smtpRig("accepted");
      try {
        const document = structuredClone(fixture);
        document.invoiceLocale = locale;
        document.duplicate = duplicate;
        document.result.invoiceType = "F2";
        document.result.invoiceNumber = "S/1";
        delete document.result.recipient;
        const labels = receiptLabelsFor(locale);
        const caption = `${labels.simplifiedInvoice} S/1`;
        expect(
          await sendInvoiceThrough(rig.config)({ recipient: "guest@example.test", document }),
        ).toEqual({ status: "sent" });
        expect(rig.messages).toHaveLength(1);
        const message = rig.messages[0]!;
        expect(subjectLine(message)).toBe(duplicate ? caption + " · " + labels.duplicate : caption);
        expect(textPart(message)).toBe(body);
        expect(message).toContain("filename=S-1.pdf");
        const pdf = (await attachmentText(message)).replace(/\s+/g, " ");
        expect(pdf).toContain(
          `${caption}${duplicate ? ` ${labels.duplicate}` : ""} ${labels.date} ${receiptDateTime(document.result.issuedAt, locale, document.result.issuedOffsetMinutes)}`,
        );
        expect(pdf).toContain(total);
        expect(pdf.includes(labels.duplicate)).toBe(duplicate);
        expect(pdf).not.toContain(fixture.result.recipient!.taxId);
      } finally {
        await rig.close();
      }
    },
  );

  it.each([
    ["en-GB", "La Buena\nCorrective invoice R/7\nTotal\n−\u2060€2.00"],
    ["es-ES", "La Buena\nFactura rectificativa R/7\nTotal\n−2,00 €"],
  ])("emails a corrective receipt with its signed total in %s", async (locale, body) => {
    const rig = await smtpRig("accepted");
    try {
      const document = structuredClone(fixture);
      document.invoiceLocale = locale;
      document.result.invoiceType = "R5";
      document.result.invoiceNumber = "R/7";
      document.result.total = "-2.00";
      document.result.corrects = { invoiceNumber: "A/41", issuedAt: fixture.result.issuedAt };
      delete document.result.recipient;
      const caption = `${receiptLabelsFor(locale).correctiveInvoice} R/7`;
      expect(
        await sendInvoiceThrough(rig.config)({ recipient: "guest@example.test", document }),
      ).toEqual({ status: "sent" });
      expect(rig.messages[0]).toContain(`Subject: ${caption}`);
      expect(textPart(rig.messages[0]!)).toBe(body);
      const message = await composeInvoiceEmail({
        document,
        cancellation: { number: 42, amount: decimal("2.00") },
      });
      const [sender, ...receipt] = body.split("\n");
      const price = locale === "en-GB" ? "€2.00" : "2,00\u00a0€";
      const sentence =
        guestMenuWords(locale, "es").text.cardReturn!.replace("{price}", price) + ".";
      const [name, heading, line, blank, ...rest] = message.text.split("\n");
      expect(name).toBe(sender);
      expect(heading).toContain("42");
      expect(line).toBe(sentence);
      expect(blank).toBe("");
      expect(rest).toEqual(receipt);
      expect(message.subject).toBe(caption);
      expect(message.html).toContain(heading);
      expect(message.html).toContain(sentence);
      expect(message.html!.indexOf(sentence)).toBeLessThan(message.html!.indexOf(caption));
      const pdf = (await attachmentText(rig.messages[0]!)).replace(/\s+/g, " ");
      expect(pdf).toContain(caption);
    } finally {
      await rig.close();
    }
  });

  it.each([
    ["en-GB", "La Buena\nCorrective invoice R/8\nTotal\n€19.69"],
    ["es-ES", "La Buena\nFactura rectificativa R/8\nTotal\n19,69 €"],
  ])(
    "emails a replacement of a full invoice as a corrective invoice in %s",
    async (locale, body) => {
      const rig = await smtpRig("accepted");
      try {
        const document = structuredClone(fixture);
        document.invoiceLocale = locale;
        document.result.invoiceType = "R4";
        document.result.invoiceNumber = "R/8";
        document.result.corrects = {
          invoiceNumber: fixture.result.invoiceNumber,
          issuedAt: fixture.result.issuedAt,
          inFull: true,
        };
        const caption = `${receiptLabelsFor(locale).correctiveInvoice} R/8`;
        expect(
          await sendInvoiceThrough(rig.config)({ recipient: "guest@example.test", document }),
        ).toEqual({ status: "sent" });
        expect(rig.messages[0]).toContain(`Subject: ${caption}`);
        expect(textPart(rig.messages[0]!)).toBe(body);
        const pdf = (await attachmentText(rig.messages[0]!)).replace(/\s+/g, " ");
        expect(pdf).toContain(caption);
      } finally {
        await rig.close();
      }
    },
  );

  it.each([
    ["en-GB", "La Buena\nCorrective invoice RF/2\nTotal\n−\u2060€2.00"],
    ["es-ES", "La Buena\nFactura rectificativa RF/2\nTotal\n−2,00 €"],
  ])("emails a full invoice's corrective as a corrective invoice in %s", async (locale, body) => {
    const rig = await smtpRig("accepted");
    try {
      const document = structuredClone(fixture);
      document.invoiceLocale = locale;
      document.result.invoiceType = "R1";
      document.result.invoiceNumber = "RF/2";
      document.result.total = "-2.00";
      document.result.corrects = {
        invoiceNumber: fixture.result.invoiceNumber,
        issuedAt: fixture.result.issuedAt,
      };
      const caption = `${receiptLabelsFor(locale).correctiveInvoice} RF/2`;
      expect(
        await sendInvoiceThrough(rig.config)({ recipient: "guest@example.test", document }),
      ).toEqual({ status: "sent" });
      expect(rig.messages[0]).toContain(`Subject: ${caption}`);
      expect(textPart(rig.messages[0]!)).toBe(body);
      const pdf = (await attachmentText(rig.messages[0]!)).replace(/\s+/g, " ");
      expect(pdf).toContain(caption);
      expect(pdf).toContain(fixture.result.recipient!.taxId);
    } finally {
      await rig.close();
    }
  });

  it("sends a full Valencian invoice with its Valencian opening and Valencian privacy notice", async () => {
    const rig = await smtpRig("accepted");
    try {
      expect(
        await sendInvoiceThrough(rig.config)({
          recipient: "customer@example.test",
          document: { ...fixture, invoiceLocale: "ca-ES-valencia" },
          privacy: {
            privacyEmail: "privacy@example.test",
            privacyNoticeUrl: null,
            taxRecord: true,
          },
        }),
      ).toEqual({ status: "sent" });
      expect(rig.messages).toHaveLength(1);
      const message = rig.messages[0]!;
      expect(message).toContain("Subject: Factura FF/1");
      expect(textPart(message)).toBe(
        "La Buena\nFactura FF/1\nTotal\n19,69 €\n\n" +
          regionalNotice(true, true, "privacy@example.test"),
      );
      expect(message).toContain("filename=FF-1.pdf");
      expect((await attachmentText(message)).replace(/\s+/g, " ")).toContain("Base imposable");
    } finally {
      await rig.close();
    }
  });

  it("sends the English subject, message and PDF from the document language", async () => {
    const rig = await smtpRig("accepted");
    try {
      const send = sendInvoiceThrough(rig.config);
      expect(
        await send({
          recipient: "customer@example.test",
          document: { ...fixture, invoiceLocale: "en-GB", duplicate: true },
        }),
      ).toEqual({ status: "sent" });
      expect(rig.messages).toHaveLength(1);
      expect(subjectLine(rig.messages[0]!)).toBe("Invoice FF/1 · DUPLICATE");
      expect(textPart(rig.messages[0]!)).toBe("La Buena\nInvoice FF/1 · DUPLICATE\nTotal\n€19.69");
      expect(rig.messages[0]).toContain("filename=FF-1.pdf");
      const pdf = await attachmentText(rig.messages[0]!);
      expect(pdf).toMatch(/INVOICE\s+FF\/1/);
      expect(pdf).toContain("DUPLICATE");
      expect(pdf.replace(/\s+/g, " ")).toContain("TOTAL €19.69");
    } finally {
      await rig.close();
    }
  });

  it("keeps Galician thousands together in the invoice email", async () => {
    const message = await composeInvoiceEmail({
      document: {
        ...fixture,
        invoiceLocale: "gl-ES",
        result: { ...fixture.result, total: "1320.00" },
      },
    });
    expect(message.text).toContain("1\u00a0320,00 €");
  });

  it.each([
    ["es-ES", "F1", "Factura FF-0EBGA/4\nTotal\n2,00 €"],
    ["en-GB", "F1", "Invoice FF-0EBGA/4\nTotal\n€2.00"],
    ["ca-ES", "F1", "Factura FF-0EBGA/4\nTotal\n2,00 €"],
    ["gl-ES", "F1", "Factura FF-0EBGA/4\nTotal\n2,00 €"],
    ["eu-ES", "F1", "Faktura FF-0EBGA/4\nGuztira\n2,00 €"],
    ["fr-FR", "F1", "Factura FF-0EBGA/4\nTotal\n2,00 €"],
    ["ca-ES", "F2", "Factura simplificada FF-0EBGA/4\nTotal\n2,00 €"],
    ["gl-ES", "R5", "Factura rectificativa FF-0EBGA/4\nTotal\n2,00 €"],
    ["eu-ES", "F2", "Faktura erraztua FF-0EBGA/4\nGuztira\n2,00 €"],
  ] as const)("composes the %s %s email summary", async (invoiceLocale, invoiceType, body) => {
    const message = await composeInvoiceEmail({
      document: {
        ...fixture,
        invoiceLocale,
        receiptHeader: { printTradingName: true, tradingName: "Juniper Test Cafe" },
        result: { ...fixture.result, invoiceType, invoiceNumber: "FF-0EBGA/4", total: "2.00" },
      },
    });
    expect(message.html).toContain(
      '<html lang="' + (invoiceLocale === "fr-FR" ? "es-ES" : invoiceLocale) + '">',
    );
    expect(message.text).toBe(`Juniper Test Cafe\n${body}`);
    expect(message.attachments?.[0]?.filename).toBe("FF-0EBGA-4.pdf");
  });

  it("uses the same file-safe name for the original and a copy", async () => {
    const result = { ...fixture.result, invoiceNumber: "F/A/1" };
    for (const duplicate of [false, true]) {
      const message = await composeInvoiceEmail({ document: { ...fixture, duplicate, result } });
      expect(message.attachments?.[0]?.filename).toBe("F_A-1.pdf");
    }
  });

  it("routes successive invoices through rotated stored credentials without restarting the sender", async () => {
    await seedVenue(suite.db, { name: "Dining Room" });
    const first = await smtpRig("accepted");
    const second = await smtpRig("accepted");
    try {
      const send = sendWithSavedSettings;
      await withTransaction(suite.db, (tx) => saveSmtpForTest(tx, ring, first.config));
      expect(await send({ recipient: "first@example.test", document: fixture })).toEqual({
        status: "sent",
      });
      await withTransaction(suite.db, (tx) =>
        saveSmtpForTest(tx, ring, { ...second.config, from: "new@example.test" }),
      );
      expect(
        await send({ recipient: "second@example.test", document: { ...fixture, duplicate: true } }),
      ).toEqual({ status: "sent" });
      expect(first.messages).toHaveLength(1);
      expect(first.messages[0]).toContain("To: first@example.test");
      expect(second.messages).toHaveLength(1);
      expect(second.messages[0]).toContain("To: second@example.test");
      expect(second.messages[0]).toContain("From: Dining Room <new@example.test>");
      expect(await attachmentText(second.messages[0]!)).toContain("DUPLICADO");
      await withTransaction(suite.db, (tx) =>
        deleteCredential(tx, { personId: null, purpose: "email.smtp" }),
      );
      expect(await send({ recipient: "third@example.test", document: fixture })).toEqual({
        mode: "unconfigured",
      });
      expect(first.messages).toHaveLength(1);
      expect(second.messages).toHaveLength(1);
    } finally {
      await first.close();
      await second.close();
    }
  });

  it("adds the sender name while keeping the subject, message and PDF bytes identical", async () => {
    await seedVenue(suite.db, { name: "Dining Room" });
    const rig = await smtpRig("accepted");
    try {
      const message = { recipient: "customer@example.test", document: fixture };
      expect(await sendInvoiceThrough(rig.config)(message)).toEqual({ status: "sent" });
      await withTransaction(suite.db, (tx) => saveSmtpForTest(tx, ring, rig.config));
      expect(await sendWithSavedSettings(message)).toEqual({ status: "sent" });
      const [plain, named] = rig.messages as [string, string];
      expect(named).toContain("From: Dining Room <venue@example.test>");
      expect(/^Subject: (.*)$/m.exec(named)?.[1]).toBe("Factura FF/1");
      expect(/^Subject: (.*)$/m.exec(named)?.[1]).toBe(/^Subject: (.*)$/m.exec(plain)?.[1]);
      expect(textPart(named)).toBe("La Buena\nFactura FF/1\nTotal\n19,69 €");
      expect(textPart(named)).toBe(textPart(plain));
      const pdfBytes = (raw: string) =>
        Buffer.from(
          raw
            .split("Content-Type: application/pdf")[1]!
            .split("\r\n\r\n")[1]!
            .split("\r\n--")[0]!
            .replace(/\s/g, ""),
          "base64",
        );
      expect(pdfBytes(named).subarray(0, 5).toString()).toBe("%PDF-");
      expect(pdfBytes(named)).toEqual(pdfBytes(plain));
    } finally {
      await rig.close();
    }
  });

  it.each([false, true])(
    "implicit TLS validates certificates with test trust override=%s",
    async (trustTestCertificate) => {
      const rig = await smtpRig("accepted", true);
      try {
        expect(
          await sendInvoiceThrough(
            rig.config,
            trustTestCertificate ? tls.caCertPem : undefined,
          )({
            recipient: "customer@example.test",
            document: fixture,
          }),
        ).toEqual(
          trustTestCertificate
            ? { status: "sent" }
            : { status: "unknown", failureCode: "transport_failed" },
        );
        expect(rig.messages).toHaveLength(trustTestCertificate ? 1 : 0);
        if (trustTestCertificate)
          expect(await attachmentText(rig.messages[0]!)).toMatch(/FACTURA\s+FF\/1/);
      } finally {
        await rig.close();
      }
    },
  );
  it.each([
    ["es-ES", false, "Factura FF/1", /FACTURA\s+FF\/1/, "DUPLICADO"],
    ["en-GB", true, "Invoice FF/1", /INVOICE\s+FF\/1/, "DUPLICATE"],
  ] as const)(
    "sends a readable %s PDF with duplicate=%s after SMTP acceptance",
    async (invoiceLocale, duplicate, subject, caption, marker) => {
      const rig = await smtpRig("accepted");
      try {
        const send = sendInvoiceThrough(rig.config);
        expect(
          await send({
            recipient: "customer@example.test",
            document: { ...fixture, invoiceLocale, duplicate },
          }),
        ).toEqual({ status: "sent" });
        expect(rig.messages).toHaveLength(1);
        const message = rig.messages[0]!;
        expect(message).toContain("From: venue@example.test");
        expect(message).toContain("To: customer@example.test");
        expect(subjectLine(message)).toBe(duplicate ? subject + " · " + marker : subject);
        const text = await attachmentText(message);
        expect(text).toMatch(caption);
        expect(text).toContain("B11223344");
        expect(text).toContain(invoiceLocale === "es-ES" ? "19,69" : "19.69");
        if (duplicate) expect(text).toContain(marker);
        else expect(text).not.toContain(marker);
      } finally {
        await rig.close();
      }
    },
  );

  it.each([
    ["es-ES", "Factura FF/1", "Base imponible"],
    ["eu-ES", "Faktura FF/1", "Zerga-oinarria"],
  ] as const)(
    "words a %s invoice's subject and page in its own language and its goods in the names' language",
    async (invoiceLocale, subject, fixedWords) => {
      const rig = await smtpRig("accepted");
      try {
        const named = (index: number) => ({
          "ca-ES": `CA plat ${index}`,
          "es-ES": `ES plato ${index}`,
          "eu-ES": `EU platera ${index}`,
        });
        const document = {
          ...fixture,
          invoiceLocale,
          namesLocale: "ca-ES",
          result: {
            ...fixture.result,
            locale: invoiceLocale,
            namesLocale: "ca-ES",
            lines: fixture.result.lines.map((line, index) => ({
              ...line,
              descriptions: named(index),
            })),
          },
        };
        expect(
          await sendInvoiceThrough(rig.config)({
            recipient: "customer@example.test",
            document,
          }),
        ).toEqual({ status: "sent" });
        const message = rig.messages[0]!;
        expect(message).toContain(`Subject: ${subject}`);
        const text = (await attachmentText(message)).replace(/\s+/g, " ");
        expect(text).toContain(fixedWords);
        expect(text).toContain("CA plat 0");
        expect(text).not.toContain("ES plato");
        expect(text).not.toContain("EU platera");
      } finally {
        await rig.close();
      }
    },
  );

  it.each(["recipient-refused", "data-refused"] as const)(
    "returns a sanitised certain refusal for %s",
    async (reply) => {
      const rig = await smtpRig(reply);
      try {
        expect(
          await sendInvoiceThrough(rig.config)({
            recipient: "customer@example.test",
            document: fixture,
          }),
        ).toEqual({ status: "failed", failureCode: "transport_failed" });
        expect(rig.messages).toHaveLength(reply === "data-refused" ? 1 : 0);
      } finally {
        await rig.close();
      }
    },
  );

  it("keeps a lost final SMTP acknowledgement unknown", async () => {
    const rig = await smtpRig("lost-ack");
    try {
      expect(
        await sendInvoiceThrough(rig.config)({
          recipient: "customer@example.test",
          document: fixture,
        }),
      ).toEqual({ status: "unknown", failureCode: "transport_failed" });
      expect(rig.messages).toHaveLength(1);
    } finally {
      await rig.close();
    }
  });

  it("ends an unanswered SMTP attempt after 30 seconds with an unknown outcome", async () => {
    const rig = await smtpRig("silent");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const sending = sendInvoiceThrough(rig.config)({
        recipient: "customer@example.test",
        document: fixture,
      });
      await rig.dataReceived;
      let settled = false;
      void sending.then(() => {
        settled = true;
      });
      await vi.advanceTimersByTimeAsync(29_999);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(await sending).toEqual({ status: "unknown", failureCode: "timeout" });
      expect(rig.messages).toHaveLength(1);
      const abort = new AbortController();
      const closeResult = await Promise.race([
        rig.connectionClosed.then(() => "closed"),
        deadline(1_000, "still open", { signal: abort.signal }),
      ]);
      abort.abort();
      expect(closeResult).toBe("closed");
      expect(rig.sockets.size).toBe(0);
    } finally {
      vi.useRealTimers();
      await rig.close();
    }
  });
});

it.each(["temporary-recipient-refused", "temporary-data-refused"] as const)(
  "classifies a real SMTP %s as failed so the worker can retry it",
  async (reply) => {
    const rig = await smtpRig(reply);
    try {
      const outcome = await sendInvoiceThrough(rig.config)({
        recipient: "customer@example.test",
        document: fixture,
      });
      expect(outcome).toEqual({ status: "failed", failureCode: "transport_failed" });
      expect(rig.messages).toHaveLength(reply === "temporary-data-refused" ? 1 : 0);
      await rig.connectionClosed;
      expect(rig.sockets.size).toBe(0);
    } finally {
      await rig.close();
    }
  },
);

describe("invoice email privacy notice", () => {
  const venue = "Charcutería La Buena SL";
  const addressSearch = {
    en: "If address suggestions were on, Waitron Cloud may have sent the street address staff typed, and any suggestion they chose, to Google Maps.",
    es: "Si las sugerencias de dirección estaban activadas, Waitron Cloud pudo enviar a Google Maps la dirección que escribió el personal y la sugerencia que eligió, si eligió alguna.",
  };
  const notice = (language: "en" | "es", taxRecord: boolean, contacts: string): string => {
    const words = INVOICE_EMAIL_NOTICE_WORDS[language];
    return [
      (taxRecord ? words.purposeWithRecord : words.purpose).replace("{venue}", () => venue),
      addressSearch[language],
      words.contact.replace("{contacts}", () => contacts),
    ].join("\n");
  };
  const email = "privacy@example.com";
  const page = "https://example.com/privacy";
  const sendText = async (message: {
    document: typeof fixture;
    privacy?: { privacyNoticeUrl: string | null; privacyEmail: string | null; taxRecord: boolean };
  }) => {
    const rig = await smtpRig("accepted");
    try {
      expect(
        await sendInvoiceThrough(rig.config)({
          recipient: "customer@example.test",
          ...message,
        }),
      ).toEqual({ status: "sent" });
      expect(rig.messages).toHaveLength(1);
      return textPart(rig.messages[0]!);
    } finally {
      await rig.close();
    }
  };

  it.each([true, false])(
    "uses Galician throughout the notice with tax record %s",
    async (taxRecord) => {
      const message = await composeInvoiceEmail({
        document: { ...fixture, invoiceLocale: "gl-ES" },
        privacy: { privacyEmail: email, privacyNoticeUrl: page, taxRecord },
      });
      expect(message.html).toContain('<div lang="gl-ES"');
      expect(message.text).toContain(galicianNotice(venue, taxRecord, email + ", " + page));
    },
  );

  const spanish = "La Buena\nFactura FF/1\nTotal\n19,69 €";
  const english = "La Buena\nInvoice FF/1\nTotal\n€19.69";
  const basque = "La Buena\nFaktura FF/1\nGuztira\n19,69 €";
  const catalan = "La Buena\nFactura FF/1\nTotal\n19,69 €";
  it.each([
    ["es-ES", email, page, true, spanish, notice("es", true, `${email}, ${page}`)],
    ["es-ES", null, page, false, spanish, notice("es", false, page)],
    ["eu-ES", email, null, false, basque, notice("es", false, email)],
    ["ca-ES", email, page, true, catalan, regionalNotice(false, true, `${email}, ${page}`)],
    ["ca-ES", email, null, false, catalan, regionalNotice(false, false, email)],
    ["ca-ES-valencia", null, page, false, catalan, regionalNotice(true, false, page)],
    ["ca-ES-valencia", null, null, true, catalan, undefined],
    ["en-GB", email, page, false, english, notice("en", false, `${email}, ${page}`)],
    ["en-GB", email, page, true, english, notice("en", true, `${email}, ${page}`)],
    ["es-ES", null, null, true, spanish, undefined],
  ] as const)(
    "a %s invoice with email %s and page %s (tax record %s) carries its notice in the text",
    async (invoiceLocale, privacyEmail, privacyNoticeUrl, taxRecord, opening, expected) => {
      const text = await sendText({
        document: { ...fixture, invoiceLocale },
        privacy: { privacyEmail, privacyNoticeUrl, taxRecord },
      });
      expect(text).toBe(expected === undefined ? opening : `${opening}\n\n${expected}`);
    },
  );

  it("carries the notice on a corrective full invoice (R1), which names the same customer", async () => {
    const corrective = {
      ...fixture,
      result: {
        ...fixture.result,
        invoiceType: "R1" as const,
        invoiceNumber: "FR/1",
        corrects: { invoiceNumber: "FF/1", issuedAt: fixture.result.issuedAt },
      },
    };
    const opening = await sendText({ document: corrective });
    expect(opening).toContain("FR/1");
    expect(
      await sendText({
        document: corrective,
        privacy: { privacyEmail: email, privacyNoticeUrl: page, taxRecord: true },
      }),
    ).toBe(`${opening}\n\n${notice("es", true, `${email}, ${page}`)}`);
  });

  it("carries the notice on a replacement full invoice (R4), which names the same customer", async () => {
    const replacement = {
      ...fixture,
      result: {
        ...fixture.result,
        invoiceType: "R4" as const,
        invoiceNumber: "FR/2",
        corrects: { invoiceNumber: "FF/1", issuedAt: fixture.result.issuedAt },
      },
    };
    const opening = await sendText({ document: replacement });
    expect(opening).toContain("FR/2");
    expect(
      await sendText({
        document: replacement,
        privacy: { privacyEmail: email, privacyNoticeUrl: page, taxRecord: true },
      }),
    ).toBe(`${opening}\n\n${notice("es", true, `${email}, ${page}`)}`);
  });

  it("sends just the invoice summary when the message carries no privacy facts", async () => {
    expect(await sendText({ document: fixture })).toBe(spanish);
  });

  it("prints a venue name holding a replacement pattern as typed", async () => {
    const typed = "Bar $& Co";
    const words = INVOICE_EMAIL_NOTICE_WORDS.es;
    expect(
      await sendText({
        document: {
          ...fixture,
          receiptHeader: { printTradingName: false, tradingName: "Hidden name" },
          result: { ...fixture.result, issuer: { ...fixture.result.issuer!, venueName: typed } },
        },
        privacy: { privacyEmail: email, privacyNoticeUrl: null, taxRecord: false },
      }),
    ).toBe(
      `${typed}\nFactura FF/1\nTotal\n19,69 €\n\n${words.purpose.split("{venue}").join(typed)}\n${addressSearch.es}\n${words.contact.split("{contacts}").join(email)}`,
    );
  });

  it("puts the notice after the invoice summary, duplicate mark and blank line", async () => {
    expect(
      await sendText({
        document: { ...fixture, duplicate: true },
        privacy: { privacyEmail: email, privacyNoticeUrl: page, taxRecord: true },
      }),
    ).toBe(
      `La Buena\nFactura FF/1 · DUPLICADO\nTotal\n19,69 €\n\n${notice("es", true, `${email}, ${page}`)}`,
    );
  });

  it("textPart decodes an accented line longer than a mail line", async () => {
    const rig = await smtpRig("accepted");
    const known = `Data protection: ${"naïve café ".repeat(20)}end`;
    try {
      await nodemailer.createTransport({ url: rig.config.url }).sendMail({
        from: rig.config.from,
        to: "customer@example.test",
        subject: "x",
        text: known,
        attachments: [{ filename: "a.txt", content: "a" }],
      });
      expect(rig.messages[0]).not.toContain(known);
      expect(textPart(rig.messages[0]!)).toBe(known);
    } finally {
      await rig.close();
    }
  });
});

describe("readInvoiceEmailPrivacy reads the privacy facts", () => {
  const saleId = "0193a4f2-7c1e-7b3a-9d4e-5f6a7b8c9d0e";
  const filed: FiledReceipt = { verificationUrl: "https://example.com/verify", vatBreakdown: [] };
  /** A backend that answers `filedReceiptFor` alone, recording the sale it was asked about. */
  function backendAnswering(receipt: FiledReceipt | undefined) {
    const asked: string[] = [];
    const backend = new Proxy({} as FiscalBackend, {
      get(_target, prop) {
        if (prop === "filedReceiptFor") {
          return (_tx: Transaction, saleId: string) => {
            asked.push(saleId);
            return Promise.resolve(receipt);
          };
        }
        throw new Error(`unexpected backend read: ${String(prop)}`);
      },
    });
    return { backend, asked };
  }

  it.each([
    {
      name: "the stored values and a filed record",
      taxpayer: true,
      receipt: filed,
      expected: {
        privacyNoticeUrl: "https://example.com/privacy",
        privacyEmail: "privacy@example.com",
        taxRecord: true,
      },
    },
    {
      name: "the stored values and no filed record",
      taxpayer: true,
      receipt: undefined,
      expected: {
        privacyNoticeUrl: "https://example.com/privacy",
        privacyEmail: "privacy@example.com",
        taxRecord: false,
      },
    },
    {
      name: "no taxpayer row",
      taxpayer: false,
      receipt: filed,
      expected: { privacyNoticeUrl: null, privacyEmail: null, taxRecord: true },
    },
  ])("reads $name", async ({ taxpayer, receipt, expected }) => {
    if (taxpayer) {
      await seedTaxpayer(suite.db);
      await seedVenueSettings(suite.db);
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
    }
    const { backend, asked } = backendAnswering(receipt);
    expect(
      await withTransaction(suite.db, (tx) => readInvoiceEmailPrivacy(backend, tx, saleId)),
    ).toEqual(expected);
    expect(asked).toEqual([saleId]);
  });
});

it.each([
  ["ca-ES", "1.50", "1,50 €"],
  ["ca-ES-valencia", "11.20", "11,20 €"],
  ["ca-ES", "19.69", "19,69 €"],
  ["ca-ES", "1500.00", "1.500,00 €"],
  ["ca-ES", "1000000.00", "1.000.000,00 €"],
])("shows the amount on its own line for %s and %s", async (invoiceLocale, total, amount) => {
  const message = await composeInvoiceEmail({
    document: { ...fixture, invoiceLocale, result: { ...fixture.result, total } },
  });
  expect(message.text).toBe("La Buena\nFactura FF/1\nTotal\n" + amount);
});
