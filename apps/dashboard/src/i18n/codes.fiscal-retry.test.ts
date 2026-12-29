import { afterEach, expect, it } from "vitest";
import { codeMessage } from "./codes.js";
import { setLocale } from "./t.js";

afterEach(() => {
  setLocale("es-ES");
});

it("words the Retry now refusals in English", () => {
  setLocale("en");
  expect(codeMessage("fiscal.not_filing")).toBe(
    "This box does not send records to the tax agency.",
  );
  expect(codeMessage("fiscal.awaiting_certificate")).toBe(
    "Nothing can be sent until your certificate for the tax agency is installed.",
  );
});

it("words the Retry now refusals in Spanish", () => {
  setLocale("es");
  expect(codeMessage("fiscal.not_filing")).toBe("Este servidor no envía registros a Hacienda.");
  expect(codeMessage("fiscal.awaiting_certificate")).toBe(
    "No se puede enviar nada hasta que se instale tu certificado para Hacienda.",
  );
});
