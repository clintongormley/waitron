import { afterEach, expect, it } from "vitest";
import { codeMessage } from "./codes.js";
import { setLocale, t } from "./t.js";

afterEach(() => setLocale("en-GB"));

it.each([
  ["en-GB", "This box is no longer the main box, so it cannot record this."],
  ["es-ES", "Este servidor ya no es el servidor principal, así que no puede registrar esto."],
])("says in %s why a box that is not the main server records nothing", (locale, sentence) => {
  expect(codeMessage("fiscal.chain_handed_over", locale)).toBe(sentence);
});

it.each([
  [
    "en-GB",
    "This box is no longer the main box, so it cannot record this payment. Any charge made on the card terminal still stands.",
  ],
  [
    "es-ES",
    "Este servidor ya no es el servidor principal, así que no puede registrar este pago. Si ya se hizo un cobro en el datáfono, no se ha anulado.",
  ],
])("says in %s what happened to any separate card charge", (locale, sentence) => {
  setLocale(locale);
  expect(t("sale.chain_handed_over_manual_card")).toBe(sentence);
});
