import { expect, it } from "vitest";
import { paymentStatusText } from "./part-paid.js";

it("shows a confirmed payment even if a stop was requested", () => {
  expect(paymentStatusText("en-GB", false)).toBe("Being paid online");
  expect(paymentStatusText("en-GB", false, true)).toBe("Stop requested. Checking the payment…");
  expect(paymentStatusText("en-GB", true, true)).toBe("Paid");
});
