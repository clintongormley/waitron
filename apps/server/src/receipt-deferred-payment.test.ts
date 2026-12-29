import { eq, sql } from "drizzle-orm";
import { describe, expect, it, onTestFinished } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { sales } from "@waitron/db";
import { receiptLabelsFor } from "@waitron/country-packs";
import { readBankAccount, saveBankAccount } from "@waitron/provisioning";
import { ibanGroups, saleId as brandSaleId } from "@waitron/shared";
import { cashPayment, inTx, seatedWith } from "./testing/bill-venue.js";
import { payPart, type Part } from "./testing/full-invoice-give-back.js";
import { setTipsForTest } from "./testing/payment-settings.js";
import {
  deferredCloseVenue,
  RECIPIENT,
  type DeferredCloseKit,
} from "./testing/deferred-close-fixture.js";
import { insertCorrective } from "./testing/replacement-fixture.js";
import { reissue } from "./testing/reissued-receipt.js";
import { LIGHTHOUSE, movedDeferredInvoice, moveTo } from "./testing/moved-deferred-invoice.js";
import { setOrderInvoiceChoice } from "./testing/order-writer-fixture.js";
import { readOrderRevision } from "./working-order-context.js";
import { FULL_INVOICE_FIXTURE } from "./testing/full-invoice-fixture.js";
import { printedLines } from "./testing/decode-ticket.js";
import { deferredTenderQuery, readDeferredPayment } from "./receipt-deferred-payment.js";
import { readReceiptEmailDocument } from "./invoice-document.js";
import { readCorrectableNow } from "./invoice-corrections.js";
import { correctionSaleOf } from "./sale-payments.js";
import { layoutA4Invoice } from "./invoice-layout.js";
import { layOutSaleReceipt } from "./receipt-print.js";
import { formatReceipt } from "./receipt-ticket.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import { tillReceiptPreview } from "./till-receipt-preview.js";
import {
  correctiveRecordsOf,
  filedInvoiceOf,
} from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { formatMoney } from "./receipt-money.js";
import "./errors.js";

const IBAN = "ES9121000418450200051332";
const BANK = "OPENBANK";
const labels = receiptLabelsFor("es-ES");
let t: DeferredCloseKit;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    t = await deferredCloseVenue(db);
  },
});

async function setAccount(iban: string, bankName: string): Promise<void> {
  await inTx(t.venue, async (tx) => {
    const before = await readBankAccount(tx);
    if ((before?.iban ?? "") === iban && (before?.bankName ?? "") === bankName) return;
    await saveBankAccount(tx, {
      expected: { iban: before?.iban ?? "", bankName: before?.bankName ?? "" },
      iban,
      bankName,
      personId: t.venue.operatorId,
    });
  });
}

async function saleOf(billId: string): Promise<typeof sales.$inferSelect> {
  const [sale] = await inTx(t.venue, (tx) =>
    tx.select().from(sales).where(eq(sales.workingOrderId, billId)),
  );
  return sale!;
}

async function deferredSale(): Promise<typeof sales.$inferSelect> {
  const billId = await t.counterOrder("placed", true);
  await t.close(await t.requestFor(billId, "18.00", null));
  return saleOf(billId);
}

/** A House salad (€12.00) with `part` paid, then closed as a deferred payment. */
async function partPaidDeferredSale(part: Part, extra?: Record<string, unknown>) {
  const party = await seatedWith(t.venue, "House salad");
  await payPart(t.venue, party.tabId, part, extra);
  await t.close(await t.requestFor(party.tabId, "12.00", party.partyId));
  return saleOf(party.tabId);
}

const instruction = (number: string): string =>
  `${labels.deferredPayment}. ${labels.transferInstruction.replace("{number}", number)}`;
const flat = (lines: readonly string[]): string => lines.join(" ").replace(/\s+/g, " ");
const grouped = ibanGroups(IBAN).join(" ");

describe("readDeferredPayment", () => {
  it("answers a bill closed as a deferred payment with the venue's account", async () => {
    await setAccount(IBAN, BANK);
    const sale = await deferredSale();
    expect(await inTx(t.venue, (tx) => readDeferredPayment(tx, sale.id))).toEqual({
      account: { iban: IBAN, bankName: BANK },
    });
  });

  it("follows a replacement back to the deferred sale", async () => {
    const sale = await deferredSale();
    const replacement = await inTx(t.venue, (tx) =>
      insertCorrective(tx, sale.id, { replaces: true }),
    );
    const again = await inTx(t.venue, (tx) =>
      insertCorrective(tx, replacement, { replaces: true }),
    );
    for (const id of [replacement, again]) {
      expect(await inTx(t.venue, (tx) => readDeferredPayment(tx, id))).toBeDefined();
    }
  });

  it("follows a restatement, and a restatement of it, to the deferred sale", async () => {
    const sale = await deferredSale();
    const first = await inTx(t.venue, (tx) =>
      insertCorrective(tx, sale.id, { total: "-2.00", restates: sale.id, restatedTotal: "16.00" }),
    );
    expect(await inTx(t.venue, (tx) => readDeferredPayment(tx, first))).toBeDefined();
    const second = await inTx(t.venue, (tx) =>
      insertCorrective(tx, sale.id, { total: "-2.00", restates: first, restatedTotal: "14.00" }),
    );
    expect(await inTx(t.venue, (tx) => readDeferredPayment(tx, second))).toBeDefined();
  });

  it("answers only the newest version of a restated sale, never a version a later restatement restates", async () => {
    const sale = await deferredSale();
    const first = await inTx(t.venue, (tx) =>
      insertCorrective(tx, sale.id, { total: "0.00", restates: sale.id, restatedTotal: "18.00" }),
    );
    const second = await inTx(t.venue, (tx) =>
      insertCorrective(tx, sale.id, { total: "0.00", restates: first, restatedTotal: "18.00" }),
    );
    for (const id of [sale.id, first]) {
      expect(await inTx(t.venue, (tx) => readDeferredPayment(tx, id))).toBeUndefined();
    }
    expect(await inTx(t.venue, (tx) => readDeferredPayment(tx, second))).toBeDefined();
  });

  it("does not follow a correction by differences, nor answer a cash or unpaid sale", async () => {
    const sale = await deferredSale();
    const correction = await inTx(t.venue, (tx) =>
      insertCorrective(tx, sale.id, { total: "-2.00" }),
    );
    const cashBill = await t.counterOrder("placed", true);
    const paid = await cashPayment(t.venue, t.venue.cookie, cashBill, "20.00");
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const unpaid = await saleOf(await t.counterOrder("placed", true));
    for (const id of [correction, (await saleOf(cashBill)).id, unpaid.id]) {
      expect(await inTx(t.venue, (tx) => readDeferredPayment(tx, id))).toBeUndefined();
    }
  });

  it("follows a full invoice, and its replacement, back to the receipt it was made from, never its credit", async () => {
    const swap = await reissue(t.venue, brandSaleId((await deferredSale()).id));
    const replacement = await inTx(t.venue, (tx) =>
      insertCorrective(tx, swap.invoiceSaleId, { replaces: true }),
    );
    expect(await inTx(t.venue, (tx) => readDeferredPayment(tx, swap.invoiceSaleId))).toBeDefined();
    expect(await inTx(t.venue, (tx) => readDeferredPayment(tx, replacement))).toBeDefined();
    expect(await inTx(t.venue, (tx) => readDeferredPayment(tx, swap.creditSaleId))).toBeUndefined();

    const cashBill = await t.counterOrder("placed", true);
    const paid = await cashPayment(t.venue, t.venue.cookie, cashBill, "20.00");
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const cash = await reissue(t.venue, brandSaleId((await saleOf(cashBill)).id));
    expect(
      await inTx(t.venue, (tx) => readDeferredPayment(tx, cash.invoiceSaleId)),
    ).toBeUndefined();
  });

  it("follows a restatement of a full invoice back to the receipt it was made from", async () => {
    const swap = await reissue(t.venue, brandSaleId((await deferredSale()).id));
    const restated = await inTx(t.venue, (tx) =>
      insertCorrective(tx, swap.invoiceSaleId, {
        total: "-2.00",
        restates: swap.invoiceSaleId,
        restatedTotal: "16.00",
      }),
    );
    expect(await inTx(t.venue, (tx) => readDeferredPayment(tx, restated))).toBeDefined();
  });

  it("leaves Correct invoice nothing to give back on a deferred receipt made a full invoice, from either document", async () => {
    const receipt = brandSaleId((await deferredSale()).id);
    const swap = await reissue(t.venue, receipt);
    for (const id of [receipt, swap.invoiceSaleId]) {
      const read = await inTx(t.venue, async (tx) =>
        readCorrectableNow(
          tx,
          t.venue.backend,
          t.venue.cfg,
          t.venue.clock.now(),
          await correctionSaleOf(tx, id),
          () => false,
        ),
      );
      expect(read.amounts.correctable).toBe(0);
    }
  });

  it("still answers a receipt made a full invoice, whose own paper keeps quoting its own number", async () => {
    const receipt = brandSaleId((await deferredSale()).id);
    await reissue(t.venue, receipt);
    expect(await inTx(t.venue, (tx) => readDeferredPayment(tx, receipt))).toBeDefined();
  });

  it("answers neither a moved full invoice, nor its earlier correction of details, nor its credit, and answers its new invoice", async () => {
    const moved = await movedDeferredInvoice(t, true);
    for (const id of [moved.originalSaleId, moved.correctionId!, moved.creditSaleId]) {
      expect(await inTx(t.venue, (tx) => readDeferredPayment(tx, id))).toBeUndefined();
    }
    expect(await inTx(t.venue, (tx) => readDeferredPayment(tx, moved.invoiceSaleId))).toBeDefined();
  });

  it("asks only the last customer of a receipt's full invoice moved twice to pay, and still answers the receipt", async () => {
    const receipt = brandSaleId((await deferredSale()).id);
    const first = (await reissue(t.venue, receipt)).invoiceSaleId;
    const second = await moveTo(t, first);
    const other = { ...LIGHTHOUSE, taxId: "B65410011", legalName: "Corner Bakery SL" };
    const last = await moveTo(t, second, other);
    for (const id of [first, second])
      expect(await inTx(t.venue, (tx) => readDeferredPayment(tx, id))).toBeUndefined();
    for (const id of [receipt, last])
      expect(await inTx(t.venue, (tx) => readDeferredPayment(tx, id))).toBeDefined();
  });

  it("finds tenders through their sale's index, never by reading the whole table", async () => {
    // A box gathers no planner statistics, so the plan is what this engine picks without them.
    const plan = await inTx(t.venue, async (tx) =>
      tx.execute(sql`explain query plan ${deferredTenderQuery("sale")}`),
    );
    const steps = plan.rows.map((row) => String(row.detail));
    expect(steps).toContainEqual(expect.stringMatching(/^SEARCH t USING INDEX tenders_sale_idx/u));
    expect(steps.filter((step) => /^SCAN t\b/u.test(step))).toEqual([]);
    expect(steps).toContainEqual(
      expect.stringMatching(/^SEARCH paid USING (COVERING )?INDEX tenders_sale_idx/u),
    );
    expect(steps.filter((step) => /^SCAN paid\b/u.test(step))).toEqual([]);
    expect(steps).toContainEqual(
      expect.stringMatching(/^SEARCH x USING (COVERING )?INDEX sale_reissues_invoice_key/u),
    );
    expect(steps.filter((step) => /^SCAN x\b/u.test(step))).toEqual([]);
    expect(steps).toContainEqual(
      expect.stringMatching(
        /^SEARCH moved_on (EXISTS )?USING (COVERING )?INDEX sale_reissues_original_key/u,
      ),
    );
    expect(steps.filter((step) => /^SCAN (m|moved_on|moved_from)\b/u.test(step))).toEqual([]);
    expect(steps).toContainEqual(
      expect.stringMatching(/^SEARCH later USING (COVERING )?INDEX sales_one_restatement_uq/u),
    );
    expect(steps.filter((step) => /^SCAN later\b/u.test(step))).toEqual([]);
  });

  it("answers no account once the setting is cleared", async () => {
    const sale = await deferredSale();
    await setAccount("", "");
    expect(await inTx(t.venue, (tx) => readDeferredPayment(tx, sale.id))).toEqual({
      account: null,
    });
    await setAccount(IBAN, BANK);
  });
});

describe("deferred-payment instructions on the documents", () => {
  const printer = (paperWidth: "58mm" | "80mm") => ({ paperWidth, resolution: "180dpi" as const });
  const receiptLines = (saleId: string, paperWidth: "58mm" | "80mm") =>
    inTx(t.venue, async (tx) =>
      printedLines(
        await layOutSaleReceipt(
          t.venue.backend,
          tx,
          t.venue.cfg,
          saleId,
          false,
          printer(paperWidth),
          null,
        ),
      ).map((line) => line.trimEnd()),
    );
  const numberOf = async (saleId: string): Promise<string> =>
    (await inTx(t.venue, (tx) => readTransactionReceipt(t.venue.backend, tx, t.venue.cfg, saleId)))
      .invoiceNumber;
  const a4Lines = async (saleId: string): Promise<string[]> => {
    const document = await inTx(t.venue, (tx) =>
      readReceiptEmailDocument(t.venue.backend, tx, t.venue.cfg, saleId),
    );
    return layoutA4Invoice(document)
      .flatMap((one) =>
        one.elements.flatMap((element) => (element.kind === "text" ? [element.text] : [])),
      )
      .map((line) => flat([line]));
  };
  const cashFive = `${labels.cash} ${formatMoney("5.00", "es-ES")}`;
  /** A cancelled or restated original's payments, then «Pago aplazado.», and nothing it owes. */
  const expectPaymentsThenDeferredAlone = async (saleId: string): Promise<void> => {
    const transfer = labels.transferInstruction.split("{number}")[0]!.trim();
    const roll = (await receiptLines(saleId, "80mm")).map((line) => flat([line]));
    expect(roll.indexOf(cashFive)).toBeGreaterThan(-1);
    expect(roll.indexOf(labels.deferredPayment)).toBeGreaterThan(roll.indexOf(cashFive));
    const page = await a4Lines(saleId);
    const cash = page.indexOf(cashFive);
    expect(cash).toBeGreaterThan(-1);
    expect(page[cash + 1]).toBe(`${labels.deferredPayment}.`);
    for (const lines of [roll, page]) {
      expect(flat(lines)).not.toContain(labels.paid);
      expect(flat(lines)).not.toContain(labels.owed);
      expect(flat(lines)).not.toContain(labels.iban);
      expect(flat(lines)).not.toContain(transfer);
    }
    expect(roll).not.toContain(labels.paymentMethodHeading);
  };

  it("prints the heading, the instruction and the account on a 58 mm roll", async () => {
    await setAccount(IBAN, BANK);
    const sale = await deferredSale();
    const lines = await receiptLines(sale.id, "58mm");
    const heading = lines.indexOf(labels.paymentMethodHeading);
    expect(heading).toBeGreaterThan(-1);
    const iban = lines.indexOf(`${labels.iban}:`);
    expect(flat(lines.slice(heading + 1, iban))).toBe(instruction(await numberOf(sale.id)));
    expect(lines.slice(iban, iban + 3)).toEqual([
      `${labels.iban}:`,
      grouped,
      `${labels.bankName}: ${BANK}`,
    ]);
    expect(flat(lines)).not.toContain(labels.owed);
  });

  it("prints the IBAN on one line on an 80 mm roll, and no bank line without a bank name", async () => {
    await setAccount(IBAN, "");
    const sale = await deferredSale();
    const lines = await receiptLines(sale.id, "80mm");
    const heading = lines.indexOf(labels.paymentMethodHeading);
    const iban = lines.indexOf(`${labels.iban}: ${grouped}`);
    expect(heading).toBeGreaterThan(-1);
    expect(flat(lines.slice(heading + 1, iban))).toBe(instruction(await numberOf(sale.id)));
    expect(flat(lines)).not.toContain(`${labels.bankName}:`);
    await setAccount(IBAN, BANK);
  });

  it("reprints a deferred receipt with the deferred payment alone once the account is cleared", async () => {
    await setAccount(IBAN, BANK);
    const sale = await deferredSale();
    await setAccount("", "");
    const lines = await receiptLines(sale.id, "80mm");
    expect(lines).toContain(`${labels.deferredPayment}.`);
    expect(flat(lines)).not.toContain(labels.iban);
    expect(flat(lines)).not.toContain(labels.transferInstruction.split("{number}")[0]!.trim());
    await setAccount(IBAN, BANK);
  });

  it("gives a deferred bill's replacement the instructions on A4 and on the roll, never paid or owed", async () => {
    await setAccount(IBAN, BANK);
    const sale = await deferredSale();
    const replacement = await inTx(t.venue, (tx) =>
      insertCorrective(tx, sale.id, { replaces: true }),
    );
    const document = await inTx(t.venue, (tx) =>
      readReceiptEmailDocument(t.venue.backend, tx, t.venue.cfg, replacement),
    );
    expect(document.deferredPayment).toEqual({ account: { iban: IBAN, bankName: BANK } });
    const page = flat(
      layoutA4Invoice(document).flatMap((one) =>
        one.elements.flatMap((element) => (element.kind === "text" ? [element.text] : [])),
      ),
    );
    const number = document.result.invoiceNumber;
    expect(page).toContain(instruction(number));
    expect(page).toContain(grouped);
    expect(page).not.toContain(labels.paid);
    expect(page).not.toContain(labels.owed);
    const roll = flat(await receiptLines(replacement, "80mm"));
    expect(roll).toContain(instruction(number));
    expect(roll).toContain(`${labels.iban}: ${grouped}`);
    expect(roll).not.toContain(labels.paid);
    expect(roll).not.toContain(labels.owed);
  });

  it("gives a deferred receipt's full invoice the instructions under its own number on the roll, and its credit no payment", async () => {
    await setAccount(IBAN, BANK);
    const swap = await reissue(t.venue, brandSaleId((await deferredSale()).id));
    const invoice = await receiptLines(swap.invoiceSaleId, "58mm");
    const iban = invoice.indexOf(`${labels.iban}:`);
    expect(flat(invoice)).toContain(instruction(await numberOf(swap.invoiceSaleId)));
    expect(invoice.slice(iban, iban + 2)).toEqual([`${labels.iban}:`, grouped]);
    expect(flat(invoice)).not.toContain(labels.paid);
    expect(flat(invoice)).not.toContain(labels.owed);
    const credit = flat(await receiptLines(swap.creditSaleId, "58mm"));
    expect(credit).not.toContain(labels.paymentMethodHeading);
    expect(credit).not.toContain(labels.iban);
    expect(credit).not.toContain(labels.paid);
    expect(credit).not.toContain(labels.owed);
  });

  it("asks for the transfer only on a moved full invoice's new invoice, never on the cancelled original or its credit", async () => {
    await setAccount(IBAN, BANK);
    const moved = await movedDeferredInvoice(t);
    const invoice = flat(await receiptLines(moved.invoiceSaleId, "80mm"));
    expect(invoice).toContain(instruction(await numberOf(moved.invoiceSaleId)));
    expect(invoice).toContain(`${labels.iban}: ${grouped}`);

    const transfer = labels.transferInstruction.split("{number}")[0]!.trim();
    const original = await receiptLines(moved.originalSaleId, "80mm");
    const credit = await receiptLines(moved.creditSaleId, "80mm");
    for (const lines of [original, credit]) {
      expect(flat(lines)).not.toContain(labels.paymentMethodHeading);
      expect(flat(lines)).not.toContain(transfer);
      expect(flat(lines)).not.toContain(labels.iban);
    }

    const partPaid = await movedDeferredInvoice(t, false, { cash: "5.00" });
    expect(flat(await receiptLines(partPaid.invoiceSaleId, "80mm"))).toContain(
      `${labels.owed} ${formatMoney("7.00", "es-ES")}`,
    );
    for (const id of [partPaid.originalSaleId, partPaid.creditSaleId]) {
      expect(flat(await receiptLines(id, "80mm"))).not.toContain(labels.owed);
    }
    await expectPaymentsThenDeferredAlone(partPaid.originalSaleId);
    const page = await inTx(t.venue, (tx) =>
      readReceiptEmailDocument(t.venue.backend, tx, t.venue.cfg, moved.originalSaleId),
    );
    expect(page.deferredPayment).toBeUndefined();
    const preview = await inTx(t.venue, async (tx) =>
      tillReceiptPreview(
        tx,
        moved.originalSaleId,
        await readTransactionReceipt(t.venue.backend, tx, t.venue.cfg, moved.originalSaleId),
        false,
      ),
    );
    const texts = (preview.receiptPreview ?? []).flatMap((element) =>
      element.kind === "text" ? [element.text] : [],
    );
    expect(flat(texts)).not.toContain(transfer);
  });

  it("prints a part-paid deferred original that a restatement replaced with its payment and «Pago aplazado.» alone", async () => {
    await setAccount(IBAN, BANK);
    const sale = await partPaidDeferredSale({ cash: "5.00" });
    await inTx(t.venue, (tx) =>
      insertCorrective(tx, sale.id, { total: "0.00", restates: sale.id, restatedTotal: "12.00" }),
    );
    await expectPaymentsThenDeferredAlone(sale.id);
  });

  it("prints a part-paid deferred A4 invoice's payment and what is still owed when the venue has no bank account", async () => {
    await setAccount("", "");
    onTestFinished(() => setAccount(IBAN, BANK));
    const sale = await partPaidDeferredSale({ cash: "5.00" });
    const page = await a4Lines(sale.id);
    const owed = page.indexOf(`${labels.owed} ${formatMoney("7.00", "es-ES")}`);
    expect(page[owed - 1]).toBe(cashFive);
    expect(page[owed + 1]).toBe(`${labels.deferredPayment}.`);
    expect(flat(page)).not.toContain(labels.paid);
    expect(flat(page)).not.toContain(labels.iban);
  });

  it("lists a part payment, then what is still owed as the deferred line's amount, then the transfer", async () => {
    await setAccount(IBAN, BANK);
    const sale = await partPaidDeferredSale({ cash: "5.00" });
    const lines = (await receiptLines(sale.id, "80mm")).map((line) => flat([line]));
    const cash = lines.indexOf(`${labels.cash} ${formatMoney("5.00", "es-ES")}`);
    const owed = lines.indexOf(`${labels.owed} ${formatMoney("7.00", "es-ES")}`);
    const heading = lines.indexOf(labels.paymentMethodHeading);
    expect(cash).toBeGreaterThan(-1);
    expect(owed).toBeGreaterThan(cash);
    expect(heading).toBeGreaterThan(owed);
    expect(flat(lines.slice(heading + 1))).toContain(instruction(await numberOf(sale.id)));
  });

  it("leaves a card part payment's tip out of what is owed, on the roll and on A4", async () => {
    await setAccount(IBAN, BANK);
    await setTipsForTest(t.venue.db, true);
    onTestFinished(() => setTipsForTest(t.venue.db, false));
    const sale = await partPaidDeferredSale({ reader: "5.00" }, { addedTip: "1.00", tip: "1.00" });
    const owed = `${labels.owed} ${formatMoney("7.00", "es-ES")}`;
    expect(flat(await receiptLines(sale.id, "80mm"))).toContain(owed);

    const page = await a4Lines(sale.id);
    const number = await numberOf(sale.id);
    const card = page.findIndex((line) =>
      line.endsWith(`${labels.tip} ${formatMoney("1.00", "es-ES")}`),
    );
    expect(page[card]).toMatch(new RegExp(`^${labels.card}\\b`, "u"));
    expect(page.indexOf(owed)).toBeGreaterThan(card);
    expect(page.findIndex((line) => line.startsWith(instruction(number)))).toBeGreaterThan(
      page.indexOf(owed),
    );
    expect(flat(page)).not.toContain(labels.paid);
  });

  it("shows the same lines in the till's on-screen receipt", async () => {
    await setAccount(IBAN, BANK);
    const sale = await deferredSale();
    const preview = await inTx(t.venue, async (tx) =>
      tillReceiptPreview(
        tx,
        sale.id,
        await readTransactionReceipt(t.venue.backend, tx, t.venue.cfg, sale.id),
        false,
      ),
    );
    const texts = (preview.receiptPreview ?? []).flatMap((element) =>
      element.kind === "text" ? [element.text] : [],
    );
    expect(texts).toEqual(
      expect.arrayContaining([
        labels.paymentMethodHeading,
        instruction(preview.invoiceNumber),
        `${labels.iban}: ${grouped}`,
        `${labels.bankName}: ${BANK}`,
      ]),
    );
  });

  it("leaves a receipt that was not deferred as it was", async () => {
    for (const paperWidth of ["58mm", "80mm"] as const) {
      const text = flat(
        printedLines(formatReceipt({ ...FULL_INVOICE_FIXTURE, printer: printer(paperWidth) })),
      );
      expect(text).not.toContain(labels.paymentMethodHeading);
      expect(text).not.toContain(labels.iban);
    }
    const cashBill = await t.counterOrder("placed", true);
    await cashPayment(t.venue, t.venue.cookie, cashBill, "20.00");
    const lines = await receiptLines((await saleOf(cashBill)).id, "80mm");
    expect(lines).not.toContain(labels.paymentMethodHeading);
  });

  it("prints the instructions in place of an owed amount on a deferred document", () => {
    const text = flat(
      printedLines(
        formatReceipt({
          ...FULL_INVOICE_FIXTURE,
          printer: printer("80mm"),
          result: { ...FULL_INVOICE_FIXTURE.result, tender: { method: "unpaid" }, owed: "19.69" },
          deferredPayment: { account: { iban: IBAN, bankName: null } },
        }),
      ),
    );
    expect(text).toContain(instruction("FF/1"));
    expect(text).not.toContain(labels.owed);
    expect(text).not.toContain(`${labels.bankName}:`);
  });
});

describe("a pay-later full invoice moved to another customer", () => {
  const roll = (saleId: string) =>
    inTx(t.venue, async (tx) =>
      flat(
        printedLines(
          await layOutSaleReceipt(
            t.venue.backend,
            tx,
            t.venue.cfg,
            saleId,
            false,
            { paperWidth: "80mm", resolution: "180dpi" },
            null,
          ),
        ),
      ),
    );
  const a4 = async (saleId: string) => {
    const document = await inTx(t.venue, (tx) =>
      readReceiptEmailDocument(t.venue.backend, tx, t.venue.cfg, saleId),
    );
    return {
      number: document.result.invoiceNumber,
      page: flat(
        layoutA4Invoice(document).flatMap((one) =>
          one.elements.flatMap((element) => (element.kind === "text" ? [element.text] : [])),
        ),
      ),
    };
  };
  const transfer = () => labels.transferInstruction.split("{number}")[0]!.trim();

  /** A seated €12.00 bill set to be invoiced to `RECIPIENT`. */
  async function invoicedBill(): Promise<{ tabId: string; partyId: string }> {
    const party = await seatedWith(t.venue, "House salad");
    await setOrderInvoiceChoice(t.venue.db, t.venue.backend, t.venue.cfg, party.tabId, {
      revision: await inTx(t.venue, (tx) => readOrderRevision(tx, party.tabId)),
      invoiceType: "F1",
      recipient: RECIPIENT,
    });
    return party;
  }

  const moneyRows = (ids: string[]) => ({
    tenders: t.venue.db.all(
      sql`select * from tenders where sale_id in (${sql.join(ids, sql`, `)}) order by id`,
    ),
    settlements: t.venue.db.all(
      sql`select * from sale_settlements where sale_id in (${sql.join(ids, sql`, `)}) order by sale_id`,
    ),
    closures: t.venue.db.all(
      sql`select * from deferred_closures where sale_id in (${sql.join(ids, sql`, `)}) order by id`,
    ),
  });

  it("files the credit and the new invoice, and leaves the pay-later tender, settlement and closure on the moved invoice alone", async () => {
    const party = await invoicedBill();
    await t.close(await t.requestFor(party.tabId, "12.00", party.partyId));
    const original = (await saleOf(party.tabId)).id;
    const before = moneyRows([original]);
    expect(before.tenders).toEqual([expect.objectContaining({ method: "deferred" })]);
    expect(before.settlements).toHaveLength(1);
    expect(before.closures).toHaveLength(1);

    const invoiceSaleId = await moveTo(t, original);

    const [link] = t.venue.db.all<{ creditSaleId: string }>(
      sql`select credit_sale_id as creditSaleId from sale_reissues where original_sale_id = ${original}`,
    );
    expect(correctiveRecordsOf(t.venue.db, original)).toEqual([
      expect.objectContaining({ type: "R4", by: "differences", total: -1200 }),
    ]);
    expect(filedInvoiceOf(t.venue.db, invoiceSaleId)).toMatchObject({
      kind: "F1",
      total: "12.00",
    });
    expect(moneyRows([original, link!.creditSaleId, invoiceSaleId])).toEqual(before);
  });

  it("asks for the transfer on the new invoice's A4 copy under its own number, with the IBAN and no amount owed", async () => {
    await setAccount(IBAN, BANK);
    const moved = await movedDeferredInvoice(t);
    const { number, page } = await a4(moved.invoiceSaleId);
    expect(page).toContain(instruction(number));
    expect(page).toContain(grouped);
    expect(page).not.toContain(labels.owed);
  });

  it("reprints the moved invoice, on the roll and on A4, as a deferred payment with neither the instruction nor the IBAN", async () => {
    await setAccount(IBAN, BANK);
    const moved = await movedDeferredInvoice(t);
    const rolled = await roll(moved.originalSaleId);
    const { page } = await a4(moved.originalSaleId);
    for (const text of [rolled, page]) {
      expect(text).toContain(labels.deferredPayment);
      expect(text).not.toContain(transfer());
      expect(text).not.toContain(labels.iban);
      expect(text).not.toContain(grouped);
    }
  });

  it("control: a pay-later invoice not moved prints the instruction and the IBAN on the roll and on A4", async () => {
    await setAccount(IBAN, BANK);
    const party = await invoicedBill();
    await t.close(await t.requestFor(party.tabId, "12.00", party.partyId));
    const sale = (await saleOf(party.tabId)).id;
    const { number, page } = await a4(sale);
    for (const text of [await roll(sale), page]) {
      expect(text).toContain(instruction(number));
      expect(text).toContain(grouped);
    }
  });

  it("control: a paid invoice moved prints neither the instruction nor the IBAN on the new invoice", async () => {
    await setAccount(IBAN, BANK);
    const { tabId } = await invoicedBill();
    const paid = await cashPayment(t.venue, t.venue.cookie, tabId, "20.00");
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const invoiceSaleId = await moveTo(t, (await saleOf(tabId)).id);
    const { page } = await a4(invoiceSaleId);
    for (const text of [await roll(invoiceSaleId), page]) {
      expect(text).not.toContain(transfer());
      expect(text).not.toContain(grouped);
    }
  });
});
