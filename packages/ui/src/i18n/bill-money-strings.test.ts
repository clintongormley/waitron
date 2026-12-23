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
