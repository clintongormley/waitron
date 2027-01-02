import { expect, it } from "vitest";
import { billMoneyWords, billSettlementMessages } from "./bill-money-strings.js";

it.each([
  ["en-GB", "Refund method", "up to"],
  ["es", "Cómo devolver", "hasta"],
  ["es-ES", "Cómo devolver", "hasta"],
  ["ca-ES", "Com retornar", "fins a"],
  ["ca-ES-valencia", "Com retornar", "fins a"],
  ["gl-ES", "Como devolver", "ata"],
])("names the refund method and limit in %s", (locale, label, prefix) => {
  expect(billMoneyWords(locale)).toMatchObject({
    "give_back.how": label,
    "give_back.method_limit": prefix + " {amount}",
  });
});

it.each([
  ["en-GB", "This bill", "Overpaid"],
  ["es-ES", "Esta cuenta", "Pagado de más"],
  ["ca-ES", "Aquest compte", "Pagat de més"],
  ["ca-ES-valencia", "Este compte", "Pagat de més"],
  ["gl-ES", "Esta conta", "Pago de máis"],
  ["eu-ES", "Kontu hau", "Gehiegi ordainduta"],
])("names the bill and the excess in %s and leaves no blank labels", (locale, title, excess) => {
  const words = billMoneyWords(locale);
  expect(words["bill_pay.balance"]).toBe(title);
  expect(words["bill_pay.overpaid"]).toBe(excess);
  for (const [key, value] of Object.entries(words)) expect(value.trim(), key).not.toBe("");
});

it.each([
  ["en-GB", "From tip", "Tip"],
  ["es-ES", "De la propina", "Propina"],
  ["ca-ES", "De la propina", "Propina"],
  ["ca-ES-valencia", "De la propina", "Propina"],
  ["gl-ES", "Da propina", "Propina"],
  ["eu-ES", "Eskupekotik", "Eskupekoa"],
])("names paying from the tip apart from the tip itself in %s", (locale, way, tip) => {
  expect(billMoneyWords(locale)).toMatchObject({ "bill_pay.way_tip": way, "bill_pay.tip": tip });
});

it.each([
  ["en-GB", "Outside Waitron", "Refunded outside Waitron", "Tip refunded outside Waitron"],
  ["es-ES", "Fuera de Waitron", "Devuelto fuera de Waitron", "Propina devuelta fuera de Waitron"],
  ["ca-ES", "Fora de Waitron", "Retornat fora de Waitron", "Propina retornada fora de Waitron"],
  [
    "ca-ES-valencia",
    "Fora de Waitron",
    "Retornat fora de Waitron",
    "Propina retornada fora de Waitron",
  ],
  ["gl-ES", "Fóra de Waitron", "Devolto fóra de Waitron", "Propina devolta fóra de Waitron"],
  [
    "eu-ES",
    "Waitronetik kanpo",
    "Waitronetik kanpo itzulita",
    "Eskupekoa Waitronetik kanpo itzulita",
  ],
])("names money given back outside Waitron in %s", (locale, way, done, tip) => {
  expect(billMoneyWords(locale)).toMatchObject({
    "tender.outside_waitron": way,
    "find_page.history_outside": done,
    "find_page.tip_outside": tip,
  });
});

it.each([
  ["en-GB", "Reopen bill", "Close bill", "Pay {amount}", "Not reopened."],
  ["es-ES", "Reabrir cuenta", "Cerrar cuenta", "Cobrar {amount}", "No se ha reabierto."],
  ["ca-ES", "Reobre el compte", "Tanca el compte", "Cobra {amount}", "No s’ha reobert."],
  ["ca-ES-valencia", "Reobri el compte", "Tanca el compte", "Cobra {amount}", "No s’ha reobert."],
  ["gl-ES", "Reabre a conta", "Pecha a conta", "Cobra {amount}", "Non se reabriu."],
  ["eu-ES", "Ireki berriro kontua", "Itxi kontua", "Kobratu {amount}", "Ez da berriro ireki."],
])("names reopening, paying and closing a bill in %s", (locale, reopen, close, pay, refused) => {
  expect(billMoneyWords(locale)).toMatchObject({
    "split.action": reopen,
    "deferred_close.close": close,
    "bill_pay.amount_pay": pay,
    "close_paid.not_reopened": refused,
  });
});

it.each([
  [
    "working_order.out_of_date",
    "Someone else changed this order.",
    "Otra persona ha cambiado este pedido.",
  ],
  [
    "working_order.not_open",
    "This bill is no longer open: it has been presented, paid or cancelled",
    "Esta cuenta ya no está abierta: se ha presentado, pagado o cancelado",
  ],
  ["bill.reopened", "This bill has been reopened", "Esta cuenta se ha reabierto"],
  ["bill.not_closed", "This bill is not closed", "Esta cuenta no está cerrada"],
  ["bill.not_reopened", "This bill has not been reopened", "Esta cuenta no se ha reabierto"],
  ["draft.taken_over", "This order belongs to someone else.", "Este pedido es de otra persona."],
  [
    "draft.out_of_date",
    "This order has changed since you opened it.",
    "Este pedido ha cambiado desde que lo abriste.",
  ],
  [
    "bill.unsent_dishes",
    "This bill still has unsent dishes.",
    "Esta cuenta todavía tiene platos sin enviar.",
  ],
])("words the refusal %s of a reopened bill for both apps", (code, en, es) => {
  const messages: Record<string, Record<string, string>> = billSettlementMessages;
  expect(messages[code]).toMatchObject({ en, es });
  for (const locale of ["ca-ES", "gl-ES", "eu-ES"]) expect(messages[code]![locale]).toBeTruthy();
});

it.each([
  ["en-GB", "{amount} left to pay."],
  ["es-ES", "Quedan {amount} por pagar."],
  ["ca-ES", "Queden {amount} per pagar."],
  ["ca-ES-valencia", "Queden {amount} per pagar."],
  ["gl-ES", "Quedan {amount} por pagar."],
  ["eu-ES", "Oraindik {amount} falta dira ordaintzeko."],
])("says what a part payment leaves owed in %s", (locale, left) => {
  expect(billMoneyWords(locale)["bill_pay.left"]).toBe(left);
});
