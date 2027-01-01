import { expect, it } from "vitest";
import { bookingPaymentWords } from "./booking-payment-strings.js";

it.each(Object.entries(bookingPaymentWords))(
  "keeps the payment details and distinct refund states in %s",
  (_, words) => {
    for (const [key, text] of Object.entries(words)) expect(text.trim(), key).not.toBe("");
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
  },
);
