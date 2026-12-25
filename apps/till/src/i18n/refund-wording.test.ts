import { describe, expect, it } from "vitest";
import { en, es } from "./strings.js";
import { CODE_TABLES, codeMessage } from "./codes.js";
import { helpEn, helpEs, helpText } from "./help-strings.js";
import { t } from "./t.js";

describe("A803 refund wording", () => {
  it.each([
    ["cancel_item.refund_at_till", "This device cannot refund this payment."],
    ["held.discard_holds_money", "This order still holds money from a payment."],
    ["table.finish_bill_holds_money", "A bill on this table owes nothing but still holds money."],
    [
      "bill.received_exceeds_total_excess",
      "Moving these items would leave this bill owing {amount} less than has already been paid on it.",
    ],
    [
      "bill.received_exceeds_total_send_excess",
      "Sending these dishes would leave this bill owing {amount} less than has already been paid on it.",
    ],
    [
      "bill.received_exceeds_total_merge_excess",
      "Merging would leave this bill owing {amount} less than has already been paid on it.",
    ],
    [
      "bill.refund_excess_bill_gone",
      "{bill} has left this table or been paid, so there is nothing to refund here.",
    ],
    [
      "bill.received_exceeds_total_line_excess",
      "This change would leave this bill owing {amount} less than has already been paid on it.",
    ],
    ["bill.refund_excess", "Refund {amount}"],
    ["find_page.history_digits", "Refunded to card {card}"],
    ["bill_refund.title", "Refund a payment"],
    ["bill_refund.how_much", "How much to refund"],
    ["bill_refund.amount", "Amount to refund"],
    ["bill_refund.continue", "Refund {amount}"],
    [
      "bill_refund.terminal_next",
      "Next, refund it on the separate card terminal it was keyed on. A supervisor or manager then approves it with their PIN.",
    ],
    [
      "bill_refund.terminal",
      "This card was keyed on a separate card terminal, so Waitron cannot refund it itself. Refund {amount} on that terminal first, then confirm it here. A supervisor or manager approves it with their PIN.",
    ],
    ["bill_refund.terminal_done", "Refunded on the terminal"],
    ["bill_refund.done_cash", "Refunded {amount} in cash."],
    ["bill_refund.done_card", "Refunded {amount} to the card."],
    [
      "bill_refund.failed",
      "The card refund of {amount} did not go through, so nothing was refunded.",
    ],
  ] as const)("calls the payment return a refund in %s", (key, wording) => {
    expect(en[key]).toBe(wording);
  });
});

describe("A803 refund refusal wording", () => {
  it.each([
    [
      "bill.refund_exceeds_payment",
      "That is more than can be refunded from this payment. A tip is refunded only with the whole payment",
    ],
    [
      "tender.refund_exceeds_payment",
      "That is more than can be refunded from this payment. A tip is refunded on its own, or with all the remaining payment",
    ],
    ["payment.not_refundable", "This card payment can no longer be refunded."],
    ["payment.refund_exceeds_capture", "That is more than is left to refund on this card payment."],
  ] as const)("calls the payment return a refund in %s", (code, wording) => {
    expect(codeMessage(code, "en")).toBe(wording);
  });
});

const OLD_EN = /correct invoice\b|refund a payment/i;
const OLD_ES = /rectificar factura\b|devolver un pago/i;

/** Every `en`/`es` pair the code tables hold, however deeply nested. */
function pairs(value: unknown, at: string, out: [string, string, string][]): void {
  if (typeof value !== "object" || value === null) return;
  const entry = value as Record<string, unknown>;
  if (typeof entry.en === "string" && typeof entry.es === "string") {
    out.push([at, entry.en, entry.es]);
    return;
  }
  for (const [key, inner] of Object.entries(entry)) pairs(inner, `${at}.${key}`, out);
}

describe("Give money back replaces the two old buttons in the till's words", () => {
  const codes: [string, string, string][] = [];
  pairs(CODE_TABLES, "codes", codes);

  it.each(codes)("%s names neither old button, nor a corrective", (_, english, spanish) => {
    expect(english).not.toMatch(OLD_EN);
    expect(english).not.toMatch(/corrective/i);
    expect(spanish).not.toMatch(OLD_ES);
  });

  // Refund on the Pay window keeps its own title.
  const KEPT_KEYS = new Set(["bill_refund.title"]);
  const kept = (key: string) => KEPT_KEYS.has(key);

  it("lists only keys the till still has", () => {
    expect([...KEPT_KEYS].filter((key) => !Object.hasOwn(en, key))).toEqual([]);
  });

  it.each(Object.keys(en).filter((key) => !kept(key)))("%s names neither old button", (key) => {
    expect(en[key as keyof typeof en]).not.toMatch(OLD_EN);
    expect(es[key as keyof typeof es]).not.toMatch(OLD_ES);
  });

  it.each(["cancel_item.refund_at_till", "cancel_item.free_served", "meal_end.unserved_no_mark"])(
    "%s names no corrective",
    (key) => {
      expect(en[key as keyof typeof en]).not.toMatch(/corrective/i);
    },
  );

  it("words the help bubble in Refund's terms", () => {
    expect(helpEn["help.give_money_back"]).toBe(
      "Refund a guest: for a dish, as goodwill, or the extra paid on top. If you close it before it is all refunded, tap the refunds strip at the top of Find a bill and choose the receipt; if it is not there, open Refund on the receipt again on this device.",
    );
    expect(helpEs["help.give_money_back"]).toBe(
      "Devuelve dinero a un cliente: por un plato, por cortesía o lo pagado de más. Si la cierras antes de que se devuelva todo el dinero, toca la franja de devoluciones de arriba en Buscar cuenta y elige el ticket; si no está, vuelve a abrir Devolución en el ticket en este dispositivo.",
    );
  });
});

describe("Refund names the receipt's action in English", () => {
  it.each([
    ["give_back.title", "Refund"],
    ["give_back.submit", "Refund {amount}"],
    ["give_back.submit_any", "Refund"],
    ["give_back.under_way", "Refund under way"],
    ["give_back.how", "Refund method"],
    ["give_back.back_to", "Payment to refund"],
    ["refund_ack.date", "Refunded at"],
    ["refund_ack.applied", "Payment refunded"],
    ["refund_ack.tip", "Tip refunded"],
    ["refund_ack.total", "Total refunded"],
    ["tender_refund.completed", "The money was refunded. The original invoice is unchanged."],
    ["tender_refund.failed", "The refund failed. No money was refunded by this attempt."],
    ["bill_refund.card_digits", "Card ending {last4}"],
    ["find_page.corrections", "Refunds under way"],
    ["give_back.done_card_any", "{amount} is refunded to the card."],
    ["bill_pay.given_back", "Refunded: {amount}"],
  ] as const)("%s says refund", (key, wording) => {
    expect(en[key]).toBe(wording);
  });

  it("keeps the per-dish checkbox's name", () => {
    expect(en["find_page.refund"]).toBe("Refund");
  });

  it("names a served free dish as the reason the refund cannot go ahead", () => {
    const tables = CODE_TABLES as Record<string, Record<string, { en: string }>>;
    expect(tables.FREE_ITEM_WITH_DISH!.served!.en).toBe(
      "A dish given free with this one has been served, so it cannot come back with it.",
    );
  });

  it("leaves no English string saying money goes back", () => {
    const old =
      /give (money |the money |the extra |the rest )?back|money back|given back|goes back|back to the card|^back to$|(money|payment|tip|total)( was| is)? returned|^returned at$|returns? (the |this )?(money|payment|tip)/i;
    expect(Object.entries(en).filter(([, text]) => old.test(text))).toEqual([]);
    const codes: [string, string, string][] = [];
    pairs(CODE_TABLES, "codes", codes);
    expect(codes.filter(([, english]) => old.test(english))).toEqual([]);
    expect(Object.entries(helpEn).filter(([, text]) => old.test(text))).toEqual([]);
  });
});

describe("Com retornar names the refund's last step in Catalan and Valencian", () => {
  it.each([
    ["give_back.how", "Com retornar"],
    ["give_back.back_to", "Pagament per retornar"],
  ] as const)("%s", (key, wording) => {
    expect(t(key, "ca-ES")).toBe(wording);
    expect(t(key, "ca-ES-valencia")).toBe(wording);
  });
});

describe("Devolución names the receipt's action in Spanish", () => {
  it.each([
    ["give_back.title", "Devolución"],
    ["give_back.submit", "Devolver {amount}"],
    ["give_back.submit_any", "Devolver"],
    ["give_back.under_way", "Devolución en curso"],
    ["give_back.how", "Cómo devolver"],
    ["give_back.back_to", "Pago a devolver"],
    ["find_page.corrections", "Devoluciones en curso"],
    ["find_page.refund", "Devolución"],
    ["find_page.history_digits", "Devuelto a la tarjeta {card}"],
    ["bill_pay.given_back", "Devuelto: {amount}"],
    ["cancel_item.refund_at_till", "Este dispositivo no puede devolver este pago."],
    [
      "cancel_item.free_served",
      "Un plato por invitación que iba con este ya se ha servido, así que no puede volver con él.",
    ],
  ] as const)("%s", (key, wording) => {
    expect(es[key]).toBe(wording);
  });

  it("says in Spanish why a served free dish prevents the refund", () => {
    const tables = CODE_TABLES as Record<string, Record<string, { es: string }>>;
    expect(tables.FREE_ITEM_WITH_DISH!.served!.es).toBe(
      "Un plato por invitación que iba con este ya se ha servido, así que no puede volver con él.",
    );
  });

  it("leaves no Spanish string naming Devolver dinero", () => {
    const old = /Devolver dinero/;
    expect(Object.entries(es).filter(([, text]) => old.test(text))).toEqual([]);
    const codes: [string, string, string][] = [];
    pairs(CODE_TABLES, "codes", codes);
    expect(codes.filter(([, , spanish]) => old.test(spanish))).toEqual([]);
    expect(Object.entries(helpEs).filter(([, text]) => old.test(text))).toEqual([]);
  });
});

it.each([
  ["en-GB", "Check that the customer has their {amount} in cash."],
  ["es-ES", "Comprueba que el cliente ha recibido {amount} en efectivo."],
  ["ca-ES", "Comprova que el client ha rebut {amount} en efectiu."],
  ["ca-ES-valencia", "Comprova que el client ha rebut {amount} en efectiu."],
  ["gl-ES", "Comproba que o cliente recibiu {amount} en efectivo."],
])("asks in %s to check the customer has cash the box had already paid", (locale, line) => {
  expect(t("give_back.uw_cash_check", locale)).toBe(line);
});

describe("the Refund window's titles that share a phone's bar with the back link", () => {
  it.each([
    ["es-ES", "give_back.result_waiting", "Por devolver"],
    ["ca-ES", "give_back.result_failed", "Devolució fallida"],
    ["ca-ES-valencia", "give_back.result_failed", "Devolució fallida"],
    ["ca-ES", "give_back.result_cancelled", "Devolució anul·lada"],
    ["ca-ES-valencia", "give_back.result_cancelled", "Devolució anul·lada"],
  ] as const)("%s %s", (locale, key, title) => {
    expect(t(key, locale)).toBe(title);
  });
});

it.each([
  ["en-GB", "Find a bill", "Find a bill or receipt"],
  ["es-ES", "Buscar cuenta", "Buscar cuenta o ticket"],
  ["ca-ES", "Cerca un compte", "Cerca un compte o tiquet"],
  ["ca-ES-valencia", "Busca un compte", "Busca un compte o tiquet"],
  ["gl-ES", "Busca unha conta", "Busca unha conta ou tícket"],
])("names the bill search in invoice and payment messages in %s", (language, heading, fullName) => {
  expect(t("find_bill.title", language)).toBe(heading);
  expect(t("find_bill.open", language)).toBe(fullName);
  expect(t("bill_pay.items_barred_found", language)).toContain(t("bill_pay.way_items", language));
  const reference = language.startsWith("ca-") ? `«${heading}»` : heading;
  const named = (text: string, from: string) => {
    expect.soft(text, from).toContain(reference);
    expect.soft(text, from).not.toContain(t("find_bill.open", language));
  };
  named(codeMessage("invoice_delivery.corrective_only", language), "refusal");
  named(helpText("help.give_money_back", language), "help");
  for (const key of [
    "customer_change.invoice_not_sent",
    "bill_pay.items_barred_found",
    "give_back.corrective_not_sent",
    "give_back.cancellation_not_sent",
    "give_back.print_later_invoice",
    "give_back.print_later_cancellation_invoice",
  ] as const) {
    named(t(key, language), key);
  }
});
