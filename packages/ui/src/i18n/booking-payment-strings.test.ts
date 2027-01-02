import { expect, it } from "vitest";

it("keeps the payment details and distinct refund states in every language", async () => {
  // Load the labels inside the test so Stryker can change them before the module builds them.
  const { bookingPaymentWords } = await import("./booking-payment-strings.js");
  const labels = [
    [
      "en",
      "Receipt",
      "Full invoice",
      "Kept by the business",
      "refunded in cash",
      "refunded outside Waitron",
    ],
    [
      "es",
      "Ticket",
      "Factura completa",
      "Se lo queda el negocio",
      "devueltos en efectivo",
      "devueltos fuera de Waitron",
    ],
    [
      "ca",
      "Tiquet",
      "Factura completa",
      "Se’l queda el negoci",
      "retornats en efectiu",
      "retornats fora de Waitron",
    ],
    [
      "gl",
      "Tícket",
      "Factura completa",
      "O negocio queda co pagamento",
      "devoltos en efectivo",
      "devoltos fóra de Waitron",
    ],
    [
      "eu",
      "Tiketa",
      "Faktura osoa",
      "Negozioak mantendu du",
      "eskudirutan itzulita",
      "Waitronetik kanpo itzulita",
    ],
  ] as const;
  expect(new Set(Object.keys(bookingPaymentWords))).toEqual(
    new Set(labels.map(([language]) => language)),
  );
  for (const [language, receipt, invoice, kept, cash, outside] of labels) {
    const words = bookingPaymentWords[language];
    for (const [key, text] of Object.entries(words))
      expect(text.trim(), language + " " + key).not.toBe("");
    expect(words).toMatchObject({
      "payment.receipt": receipt,
      "payment.full_invoice": invoice,
      "payment.state_kept": kept,
      "payment.state_refunded_cash": "{used} · {amount} " + cash,
      "payment.state_refunded_outside": "{used} · {amount} " + outside,
    });
    expect(words["payment.state_drawer"]).toContain("{printer}");
    expect(words["payment.state_drawer"]).toContain("{date}");
    expect(words["payment.state_outside"]).toContain("{date}");
    expect(words["payment.state_on_table_bill"]).toContain("{table}");
  }
});
