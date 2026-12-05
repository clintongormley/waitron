import { and, eq } from "drizzle-orm";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { receiptLabelsFor } from "@waitron/country-packs";
import { previewCorrectionAmounts, recordCorrection } from "@waitron/core";
import { invoiceSeries, sales, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { loginWithPin } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBankAccount, saveBankAccount } from "@waitron/provisioning";
import {
  decimal,
  ibanGroups,
  negateDecimal,
  saleId as brandSaleId,
  seriesId as brandSeriesId,
} from "@waitron/shared";
import { AS_ADMITTED } from "./invoice-correction-legs.js";
import { readReceiptEmailDocument } from "./invoice-document.js";
import { composeInvoiceEmail } from "./invoice-email.js";
import { layoutA4Invoice } from "./invoice-layout.js";
import { inTx, seatedWith } from "./testing/bill-venue.js";
import {
  RECIPIENT,
  deferredCloseVenue,
  type DeferredCloseKit,
} from "./testing/deferred-close-fixture.js";
import { setOrderInvoiceChoice } from "./testing/order-writer-fixture.js";
import { readOrderRevision } from "./working-order-context.js";
import "./errors.js";

const IBAN = "ES9121000418450200051332";
const labels = receiptLabelsFor("es-ES");
const grouped = ibanGroups(IBAN).join(" ");
const flat = (text: string): string => text.replace(/\s+/g, " ");
const instruction = (number: string): string =>
  flat(labels.transferInstruction.replace("{number}", number));

let t: DeferredCloseKit;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    t = await deferredCloseVenue(db);
    await inTx(t.venue, async (tx) => {
      const before = await readBankAccount(tx);
      await saveBankAccount(tx, {
        expected: { iban: before?.iban ?? "", bankName: before?.bankName ?? "" },
        iban: IBAN,
        bankName: "OPENBANK",
        personId: t.venue.operatorId,
      });
    });
  },
});

/** A table's full invoice for a house salad (12.00), closed to be paid by bank transfer. */
async function transferF1(): Promise<string> {
  const party = await seatedWith(t.venue, "House salad");
  await setOrderInvoiceChoice(t.venue.db, t.venue.backend, t.venue.cfg, party.tabId, {
    revision: await inTx(t.venue, (tx) => readOrderRevision(tx, party.tabId)),
    invoiceType: "F1",
    recipient: RECIPIENT,
  });
  await t.close(await t.requestFor(party.tabId, "12.00", party.partyId));
  const [sale] = await inTx(t.venue, (tx) =>
    tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, party.tabId)),
  );
  return sale!.id;
}

/** Files `gross` of goodwill off the full invoice `saleId` through core; the corrective's id. */
async function corrected(saleId: string, gross: string): Promise<string> {
  return withTransaction(t.venue.db, async (tx) => {
    const preview = await previewCorrectionAmounts(
      tx,
      t.venue.backend,
      brandSaleId(saleId),
      t.venue.cfg.nodeId,
      { gross: decimal(gross) },
      AS_ADMITTED,
    );
    const [series] = await tx
      .select({ id: invoiceSeries.id })
      .from(invoiceSeries)
      .where(
        and(
          eq(invoiceSeries.nodeId, t.venue.cfg.nodeId),
          eq(invoiceSeries.purpose, "full_corrective"),
        ),
      );
    const session = await loginWithPin(tx, {
      deviceId: t.venue.deviceId,
      personId: t.venue.adminId,
      pin: "1234",
    });
    const filed = await recordCorrection(tx, t.venue.backend, {
      operationDescription: "Restaurant service",
      origin: t.venue.cfg.origin,
      nodeId: t.venue.cfg.nodeId,
      seriesId: brandSeriesId(series!.id),
      correctsSaleId: brandSaleId(saleId),
      fullInvoice: true,
      total: negateDecimal(preview.gross),
      lines: preview.lines,
      partialVatBreakdown: preview.vatBreakdown.map(({ rate, base, tax }) => ({
        rate,
        base: negateDecimal(base),
        tax: negateDecimal(tax),
      })),
      clock: t.venue.clock,
      authz: { sessionId: session.id },
    });
    return filed.saleId;
  });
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
    return flat(parts.join(" "));
  } finally {
    await loading.destroy();
  }
}

describe("an R1 restating a full invoice paid by bank transfer (S13)", () => {
  it("prints the venue's account and the transfer instruction under its own number, on A4 and in the emailed PDF", async () => {
    const invoice = await transferF1();
    const restatement = await corrected(invoice, "2.00");
    const [row] = await inTx(t.venue, (tx) =>
      tx
        .select({ restates: sales.restatesSaleId, customer: sales.counterpartyTaxId })
        .from(sales)
        .where(eq(sales.id, restatement)),
    );
    expect(row).toEqual({ restates: invoice, customer: RECIPIENT.taxId });

    const document = await inTx(t.venue, (tx) =>
      readReceiptEmailDocument(t.venue.backend, tx, t.venue.cfg, restatement),
    );
    expect(document.deferredPayment).toEqual({ account: { iban: IBAN, bankName: "OPENBANK" } });
    const number = document.result.invoiceNumber;
    const a4 = flat(
      layoutA4Invoice(document)
        .flatMap((page) =>
          page.elements.flatMap((element) => (element.kind === "text" ? [element.text] : [])),
        )
        .join(" "),
    );
    expect(a4).toContain(instruction(number));
    expect(a4).toContain(grouped);
    const mail = await composeInvoiceEmail({ document });
    const emailed = await pdfText(mail.attachments![0]!.content as Uint8Array);
    expect(emailed).toContain(grouped);
    expect(emailed).toContain(number);
  });
});
