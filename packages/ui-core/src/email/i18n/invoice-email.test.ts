import { expect, it } from "vitest";
import { WAITRON_DEFAULTS } from "../../theme/waitron.js";
import { invoiceEmail } from "../../email.js";

it.each([
  ["ca-ES", "1.50", "1,50 €"],
  ["ca-ES-valencia", "11.20", "11,20 €"],
  ["ca-ES", "19.69", "19,69 €"],
  ["ca-ES", "1500.00", "1.500,00 €"],
  ["ca-ES", "1000000.00", "1.000.000,00 €"],
])("shows the amount on its own line for %s and %s", (locale, total, amount) => {
  const message = invoiceEmail(WAITRON_DEFAULTS, {
    sender: "La Buena",
    locale,
    total,
    invoiceType: "F1",
    invoiceNumber: "FF/1",
  });
  expect(message.text).toBe("La Buena\nFactura FF/1\nTotal\n" + amount);
});

it.each([
  ["en-GB", "Invoice FF/1 · TEST DOCUMENT", "DUPLICATE"],
  ["es-ES", "Factura FF/1 · DOCUMENTO DE PRUEBA", "DUPLICADO"],
  ["ca-ES", "Factura FF/1 · PROVA", "DUPLICAT"],
  ["ca-ES-valencia", "Factura FF/1 · PROVA", "DUPLICAT"],
  ["gl-ES", "Factura FF/1 · PROBA", "DUPLICADO"],
])("says a %s practice invoice is practice, before the copy mark", (locale, marked, copy) => {
  for (const [duplicate, caption] of [
    [false, marked],
    [true, `${marked} · ${copy}`],
  ] as const) {
    const message = invoiceEmail(WAITRON_DEFAULTS, {
      sender: "La Buena",
      locale,
      total: "19.69",
      invoiceNumber: "FF/1",
      invoiceType: "F1",
      practice: true,
      duplicate,
    });
    expect(message.subject).toBe(caption);
    expect(message.text?.split("\n")[1]).toBe(caption);
    expect(message.html).toContain(`>${caption.slice(caption.indexOf(" · ") + 3)}</span></h3>`);
  }
});
