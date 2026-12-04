import { afterEach, expect, it } from "vitest";
import { codeMessage } from "./codes.js";
import { setLocale } from "./t.js";

afterEach(() => setLocale("en-GB"));

const refusalEn =
  "A check failed and the new invoice record was not saved. This is a fault in Waitron.";
const refusalEs =
  "Una comprobación ha fallado y no se ha guardado el nuevo registro de facturación. Es un fallo de Waitron.";

it.each([
  ["en", refusalEn],
  ["en-GB", refusalEn],
  ["es", refusalEs],
  ["es-ES", refusalEs],
])("explains a fingerprint refusal in %s without exposing context", (locale, sentence) => {
  expect(codeMessage("fiscal.fingerprint_mismatch", locale)).toBe(sentence);
  expect(codeMessage("unknown.fingerprint_test", locale)).not.toBe(sentence);
  expect(codeMessage("unknown.fingerprint_test", locale)).not.toContain("unknown.");
});
