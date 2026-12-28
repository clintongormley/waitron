import { expect, it } from "vitest";
import { billMoneyWords } from "./bill-money-strings.js";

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
