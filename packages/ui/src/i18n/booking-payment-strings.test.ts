import { expect, it } from "vitest";

it("keeps the payment details and distinct refund states in every language", async () => {
  const { bookingPaymentWords } = await import("./booking-payment-strings.js");
  for (const language of ["en", "es", "ca", "gl", "eu"] as const) {
    const words = bookingPaymentWords[language];
    for (const [key, text] of Object.entries(words))
      expect(text.trim(), language + " " + key).not.toBe("");
    expect(words["payment.receipt"]).not.toBe(words["payment.full_invoice"]);
    expect(words["payment.state_drawer"]).toContain("{printer}");
    expect(words["payment.state_drawer"]).toContain("{date}");
    expect(words["payment.state_outside"]).toContain("{date}");
    expect(words["payment.state_on_table_bill"]).toContain("{table}");
    const cash = words["payment.state_refunded_cash"];
    const outside = words["payment.state_refunded_outside"];
    expect(cash).not.toBe(outside);
    for (const refund of [cash, outside]) {
      expect(refund).toContain("{used}");
      expect(refund).toContain("{amount}");
    }
  }
});
