import type { CardDetails } from "@waitron/payments";
import {
  recipientIdentifierLabel,
  receiptCountryNameFor,
  shownRecipientAddress,
} from "@waitron/country-packs";
import {
  addDecimal,
  compareDecimal,
  decimal,
  divideDecimal,
  formatIban,
  formatNameWithQuantity,
  MONEY_SCALE,
  negateDecimal,
  quantityLead,
  type Decimal,
  type ReceiptElement,
  type ReceiptIndent,
  type ReceiptStyle,
} from "@waitron/shared";
import {
  backsOutText,
  receiptFacts,
  type DatedInvoice,
  type ReceiptDocumentInput,
  type FiledFigureRow,
  type WithVatFigures,
} from "./receipt-facts.js";
import {
  receiptDateTime,
  receiptDateTimeNumeric,
  receiptDay,
  receiptDayNumeric,
} from "./receipt-dates.js";
import { cardEntryLabel, cardName } from "./card-details.js";
import { formatAmount, formatMoney, formatVatRate, receiptRefundLabel } from "./receipt-money.js";
import type { ReceiptTable, ReceiptTableRow } from "./receipt-table.js";
import type { TenderBlock } from "./till-sale.js";

export type { ReceiptElement, ReceiptIndent, ReceiptStyle } from "@waitron/shared";
export type { ReceiptDocumentInput, ReceiptIssuer, ReceiptTrim } from "./receipt-facts.js";

/** A part of the trim the dashboard's preview highlights. */
export type ReceiptPart =
  "headerSubtitle" | "footerMessage" | "phone" | "email" | "address" | "logo";

/** Elements `[start, end)` of a receipt document. */
export interface ElementRange {
  start: number;
  end: number;
}

export interface ReceiptDocument {
  elements: readonly ReceiptElement[];
  /**
   * Elements `[start, end)` of each part the document holds; the logo's is always there, since
   * only the drawing knows whether a picture prints.
   */
  parts: Partial<Record<ReceiptPart, ElementRange>>;
  duplicate: boolean;
  practice: boolean;
}

const ZERO = decimal("0.00");

// Accents are not folded: a near-match prints twice rather than dropping the filed address.
function sameAddress(lines: readonly string[], line: string, domicile: string): boolean {
  const fold = (value: string): string =>
    value
      .toLocaleLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  return [lines.join(", "), line].some((venue) => venue !== "" && fold(venue) === fold(domicile));
}

export function buildReceiptDocument(input: ReceiptDocumentInput): ReceiptDocument {
  const { venueAddressLine = "", paperWidth } = input;
  const facts = receiptFacts(input);
  const { labels: label, locale, simplified, practice, testPage, letterhead, band } = facts;
  const itemAmount = (value: string): string =>
    simplified ? formatAmount(value, locale) : formatMoney(value, locale);
  const elements: ReceiptElement[] = [];
  const parts: ReceiptDocument["parts"] = {};
  const part = (name: ReceiptPart, add: () => void): void => {
    const start = elements.length;
    add();
    parts[name] = { start, end: elements.length };
  };
  const text = (text: string, indent: ReceiptIndent = 0, style?: ReceiptStyle): void => {
    elements.push({ kind: "text", text, indent, ...(style ? { style } : {}) });
  };
  const row = (
    caption: string,
    amount: string,
    indent: ReceiptIndent = 0,
    style?: ReceiptStyle,
    gap?: number,
  ): void => {
    elements.push({
      kind: "amount",
      caption,
      amount,
      indent,
      ...(style ? { style } : {}),
      ...(gap === undefined ? {} : { gap }),
    });
  };
  // Ends a section; a section that drew nothing adds no second rule.
  const rule = (): void => {
    if (elements.at(-1)?.kind !== "rule") elements.push({ kind: "rule" });
  };
  const align = (alignment: "left" | "center"): void => {
    elements.push({ kind: "align", alignment });
  };
  // A restatement can leave a "21 %" mark beside "A" or an unmarked amount: padding each item row's
  // amount to the widest mark keeps those amounts in one column. Letters alone stay as they are.
  const markWidth = Math.max(
    0,
    ...facts.sections.flatMap((section) => {
      if (section.kind === "filed") return [];
      if (section.kind === "takenOff") return section.rows.map((row) => row.rateLetter.length);
      const { rateLetter, options, adjustments } = section.group;
      return [
        rateLetter,
        ...options.map((o) => o.rateLetter),
        ...adjustments.map((a) => a.rateLetter),
      ].map((mark) => mark.length);
    }),
  );
  const lettered = (letter: string): string =>
    letter === "" && markWidth <= 1 ? "" : ` ${letter.padEnd(markWidth)}`;
  const off = (amount: Decimal, format: (value: string) => string): string =>
    compareDecimal(amount, ZERO) > 0 ? format(amount) : `-${format(negateDecimal(amount))}`;
  const takenOff = (item: string, amount: Decimal, indent: number, letter: string): void => {
    const included = simplified ? "" : ` (${label.vatIncluded})`;
    const name = `${" ".repeat(indent)}${item}${included}`;
    row(name, `${off(amount, itemAmount)}${lettered(letter)}`, indent);
  };
  const practiceMark = (): void => {
    if (practice === undefined) return;
    text(label.practice);
    if (practice.noRealCharge) text(label.noRealCharge);
  };
  practiceMark();
  if (testPage) text(label.paymentNotice);
  if (practice || testPage) rule();

  if (facts.qr !== undefined) {
    const { text: qr, caption, legend } = facts.qr;
    align("center");
    if (caption !== undefined) text(caption);
    elements.push({ kind: "qr", text: qr });
    if (legend !== undefined) text(legend);
    rule();
    align("left");
  }

  align("center");
  part("logo", () => elements.push({ kind: "logo" }));
  const { tradingName, headerSubtitle, legalName, nif, domicile, phone, email } = letterhead;
  if (tradingName !== undefined) text(tradingName, 0, { bold: true });
  if (headerSubtitle) part("headerSubtitle", () => text(headerSubtitle));
  text(legalName, 0, tradingName !== undefined ? undefined : { bold: true });
  text(`${label.nif}: ${nif}`);
  const venueLines = letterhead.venueAddress;
  if (venueLines.length > 0) part("address", () => venueLines.forEach((line) => text(line)));
  const phoneLine = phone ? `${label.phone} ${phone}` : "";
  if (phoneLine) part("phone", () => text(phoneLine));
  if (email) part("email", () => text(email));
  if (!simplified && domicile) {
    if (venueLines.length === 0) text(domicile);
    else if (!sameAddress(venueLines, venueAddressLine, domicile)) {
      text(`${label.registeredAddress}: ${domicile}`);
    }
  }
  if (band.duplicate) text(label.duplicate);
  rule();
  align("left");

  if (band.orderLabel !== null || band.orderNumber !== 0)
    row(band.orderLabel ?? "", `${label.order} ${band.orderNumber}`, 0, undefined, 2);
  if (band.takeAway) text(label.takeAway, 0, { bold: true });
  const dated = (invoice: DatedInvoice) => {
    const date =
      paperWidth === "58mm"
        ? receiptDateTimeNumeric(invoice.issuedAt, locale, invoice.issuedOffsetMinutes)
        : receiptDateTime(invoice.issuedAt, locale, invoice.issuedOffsetMinutes);
    // Two spaces at least, or the invoice number running into the date reads as one figure.
    row(invoice.invoiceNumber, date, 0, undefined, 2);
  };
  const { corrects, customer } = facts;
  if (corrects) text(label.correctiveInvoice, 0, { bold: true });
  if (simplified) {
    dated(band);
  } else {
    row(label.invoiceHeading, band.invoiceNumber, 0, { bold: true });
    row(label.date, receiptDateTime(band.issuedAt, locale, band.issuedOffsetMinutes));
  }
  if (band.saleDay !== undefined) {
    const day = paperWidth === "58mm" ? receiptDayNumeric : receiptDay;
    row(label.saleDate, day(band.saleDay, locale));
  }
  if (corrects) {
    text(
      corrects.inFull
        ? label.replacesInvoiceInFull
        : corrects.oneLine === undefined
          ? label.correctsInvoice
          : label.correctsInvoiceInFull,
    );
    dated(corrects);
    // Invoicing regulation art. 15.5: a correction marked `inFull` states the rectification's amount.
    if (corrects.inFull) {
      row(label.rectificationAmount, formatMoney(corrects.rectificationAmount ?? "0.00", locale));
      if (corrects.backsOut) text(backsOutText(corrects.backsOut, label, locale), 1);
    }
  }
  if (facts.replaces) {
    text(label.replacesSimplifiedInvoice);
    dated(facts.replaces);
  }
  if (facts.credits) {
    text(label.creditsSimplifiedInvoice);
    dated(facts.credits);
  }
  rule();
  if (customer) {
    text(label.customer);
    text(customer.legalName);
    text(`${recipientIdentifierLabel(customer.identifierType, locale)}: ${customer.taxId}`);
    text(shownRecipientAddress(customer.address, customer.countryCode));
    text(receiptCountryNameFor(customer.countryCode, locale));
    rule();
  }
  const printedRates = facts.sections.flatMap((section) =>
    section.kind === "filed" ? section.rows.flatMap((row) => row.rate ?? []) : [],
  );
  const withRate = printedRates.some((rate) => compareDecimal(rate, printedRates[0]!) !== 0);
  // A one-line document's only `line` rows are its rate lines; its advance is an `advance` row.
  const oneLine = (input.result.corrects?.oneLine ?? input.result.credits?.oneLine) !== undefined;
  const tableRow = (
    figure: FiledFigureRow,
    at: number,
    rows: readonly FiledFigureRow[],
  ): ReceiptTableRow => {
    const indent = figure.indent > 0 ? { itemIndent: figure.indent } : {};
    if (figure.kind === "answer") {
      // An advance's own base and VAT would wrap inside the item column.
      const wide = rows[at - 1]?.kind === "advance" ? { wide: true as const } : {};
      return { units: "", item: figure.item, ...indent, price: "", amount: "", ...wide };
    }
    const rate = figure.rate === undefined ? {} : { rate: formatVatRate(figure.rate, locale) };
    if (figure.kind === "discount") {
      const amount = off(figure.amountExVat!, (value) => formatAmount(value, locale));
      return { units: "", item: figure.item, ...indent, price: "", amount, ...rate };
    }
    const per = figure.priceUnit === undefined ? "" : `/${figure.priceUnit}`;
    return {
      units: figure.units,
      item: figure.item,
      ...indent,
      price:
        figure.unitPrice === undefined ? "" : `${formatAmount(figure.unitPrice, locale)}${per}`,
      amount: figure.amountExVat === undefined ? "" : formatAmount(figure.amountExVat, locale),
      ...rate,
      ...(oneLine && figure.kind === "line" ? { wholeWords: true } : {}),
    };
  };
  const withVatGroup = (group: WithVatFigures): void => {
    const lead = simplified ? "" : quantityLead(group.quantity.amount, group.quantity.unit);
    const dish = simplified
      ? formatNameWithQuantity(group.quantity.amount, group.item, group.quantity.unit ?? "")
      : lead + group.item;
    const included = simplified ? "" : ` (${label.vatIncluded})`;
    const plus = group.surcharge ? "+" : "";
    row(
      `${dish}${included}`,
      group.amount === undefined
        ? group.rateLetter && group.rateLetter.padEnd(markWidth)
        : `${plus}${itemAmount(group.amount)}${lettered(group.rateLetter)}`,
      simplified ? 0 : { after: lead },
    );
    if (group.perUnit !== undefined) {
      const price = `${plus}${formatMoney(group.perUnit.price, locale)}`;
      const each =
        group.perUnit.unitName === undefined
          ? label.perUnit.replace("{price}", () => price)
          : `${price} / ${group.perUnit.unitName}`;
      const indent = simplified ? 2 : lead.length;
      text(`${" ".repeat(indent)}${each}`, indent);
    }
    for (const answer of group.answers) text(`  ${answer}`, 2);
    for (const option of group.options) {
      const amount = `${itemAmount(option.amount)}${lettered(option.rateLetter)}`;
      if (simplified) {
        const name = formatNameWithQuantity(
          option.quantity.amount,
          option.item,
          option.quantity.unit ?? "",
        );
        row(`  ${name}`, amount, 2);
        continue;
      }
      const optionLead = quantityLead(option.quantity.amount, option.quantity.unit);
      const prefix = `  ${optionLead}`;
      row(`${prefix}${option.item}`, amount, optionLead === "" ? 2 : { after: prefix });
    }
    for (const adjustment of group.adjustments) {
      takenOff(adjustment.item, adjustment.amount, 2, adjustment.rateLetter);
    }
  };
  let tables = 0;
  for (const section of facts.sections) {
    if (section.kind === "filed") {
      const table: ReceiptTable = {
        ...(tables === 0
          ? {
              header: {
                units: label.unitsColumn,
                item: label.itemColumn,
                price: label.priceColumn,
                amount: label.amountColumn,
                ...(withRate ? { rate: label.rateColumn } : {}),
              },
            }
          : {}),
        rows: section.rows.map(tableRow),
        withRate,
      };
      elements.push({ kind: "table", table });
      tables += 1;
    } else if (section.kind === "withVat") {
      withVatGroup(section.group);
    } else {
      for (const taken of section.rows) takenOff(taken.item, taken.amount, 0, taken.rateLetter);
    }
  }
  if (tables > 0) text(`    ${label.pricesExcludeVat}`, 4);
  rule();
  const vatRows = (): void => {
    for (const v of facts.vat) {
      row(`${label.taxableBase} ${formatVatRate(v.rate, locale)}`, formatMoney(v.base, locale));
      row(`${label.vat} ${formatVatRate(v.rate, locale)}`, formatMoney(v.tax, locale));
    }
  };
  const total = (): void => {
    row(label.total, formatMoney(facts.total, locale), 0, { double: true });
  };
  if (simplified) {
    total();
    rule();
    if (facts.vat.length > 0)
      elements.push({
        kind: "taxTable",
        header: {
          rate: label.taxRateColumn,
          base: label.taxBaseColumn,
          tax: label.taxAmountColumn,
          total: label.taxTotalColumn,
        },
        rows: facts.vat.map((v) => {
          const rate = formatVatRate(v.rate, locale);
          return {
            rate: v.letter === undefined ? rate : `${v.letter} ${rate}`,
            base: formatAmount(v.base, locale),
            tax: formatAmount(v.tax, locale),
            total: formatAmount(addDecimal(v.base, v.tax), locale),
          };
        }),
      });
  } else {
    vatRows();
    rule();
    total();
  }
  rule();
  const { payments, owed, deferred } = facts.payment;
  // A deferred sale's own lines, below, take the place of its tender's.
  const t: TenderBlock = deferred === undefined ? facts.payment.tender : { method: "unpaid" };
  const cardRows = (card: CardDetails | undefined, amount: Decimal): void => {
    if (card === undefined) {
      row(label.card, formatMoney(amount, locale));
      return;
    }
    const entry = cardEntryLabel(card.entryMode, label);
    const presented = entry === undefined ? "" : ` (${entry})`;
    row(`${cardName(card, label.card)}${presented}`, formatMoney(amount, locale));
    if (card.authCode !== null) text(`${label.paymentAuthorization} ${card.authCode}`);
  };
  if (payments !== undefined && payments.length > 0) {
    for (const payment of payments) {
      if (payment.method === "cash") {
        if (payment.tipAdvance)
          row(
            label.fromTip.replace("{number}", payment.tipAdvance),
            formatMoney(payment.amount, locale),
          );
        else row(label.cash, formatMoney(payment.tendered, locale));
        if (payment.change !== "0.00") row(label.change, formatMoney(payment.change, locale));
      } else {
        const charged = payment.refunds.reduce(
          (sum, refund) => addDecimal(addDecimal(sum, decimal(refund.amount)), decimal(refund.tip)),
          decimal(payment.amount),
        );
        cardRows(payment.card, charged);
        if (payment.reference !== null) text(`${label.reference} ${payment.reference}`);
      }
      if (payment.tip !== "0.00") row(label.tip, formatMoney(payment.tip, locale));
      for (const refund of payment.refunds) {
        const given = addDecimal(decimal(refund.amount), decimal(refund.tip));
        row(
          receiptRefundLabel(label, payment.method, refund.method),
          formatMoney(negateDecimal(given), locale),
        );
      }
    }
  } else if (t.method === "cash" && owed !== facts.total) {
    row(label.cash, formatMoney(addDecimal(facts.total, decimal(t.change)), locale));
    if (t.change !== "0.00") row(label.change, formatMoney(t.change, locale));
  } else if (t.method === "other") {
    text(label.otherPayment);
  } else if (t.method === "card") {
    if (t.card === undefined) text(label.card);
    else cardRows(t.card, decimal(t.charged));
    if (t.reference !== null) text(`${label.reference} ${t.reference}`);
    if (t.tip !== "0.00") {
      row(label.tip, formatMoney(t.tip, locale));
      row(label.charged, formatMoney(t.charged, locale));
    }
  }
  if (t.method === "deferred") text(label.deferredPayment);
  if (deferred !== undefined && deferred.owed !== "0.00") {
    if (deferred.owed !== undefined)
      row(label.owed, formatMoney(deferred.owed, locale), 0, { bold: true });
    text(label.paymentMethodHeading, 0, { bold: true });
    const { account } = deferred;
    if (account === null) text(`${label.deferredPayment}.`);
    else {
      const instruction = label.transferInstruction.replace("{number}", () => band.invoiceNumber);
      text(`${label.deferredPayment}. ${instruction}`);
      const iban = formatIban(account.iban);
      if (paperWidth === "58mm") {
        text(`${label.iban}:`);
        text(iban);
      } else text(`${label.iban}: ${iban}`);
      if (account.bankName !== null) text(`${label.bankName}: ${account.bankName}`);
    }
  } else if (owed !== undefined) row(label.owed, formatMoney(owed, locale), 0, { bold: true });
  rule();
  const { guests, footerMessage } = facts;
  if (guests !== undefined) {
    const people = `${guests} ${guests === 1 ? label.guest : label.guests}`;
    const each = divideDecimal(facts.total, decimal(String(guests)), MONEY_SCALE);
    row(`${people} · ${label.perPerson}`, formatMoney(each, locale));
    rule();
  }

  if (footerMessage) {
    align("center");
    part("footerMessage", () => text(footerMessage));
    align("left");
  }
  if (practice || testPage) rule();
  practiceMark();
  if (testPage) {
    text(label.paymentNotice);
    text(testPage.printer);
  }
  if (elements.at(-1)?.kind === "rule") elements.pop();

  return {
    elements,
    parts,
    duplicate: band.duplicate,
    practice: practice !== undefined,
  };
}
