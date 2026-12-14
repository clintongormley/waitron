import { expect, it } from "vitest";
import { parseSuggestedTipRates } from "./suggested-tip-rates.js";

it("drops empty boxes and sorts the exact rates from smallest to largest", () => {
  expect(parseSuggestedTipRates(["15.00", "", "2.05"])).toEqual({
    ok: true,
    rates: ["2.05", "15"],
  });
  expect(parseSuggestedTipRates(["100"])).toEqual({ ok: true, rates: ["100"] });
});

it.each([
  [["", "", ""], "payment.tip_rates_required", 0],
  [["10", "", "010.00"], "payment.tip_rate_duplicate", 2],
  [["0"], "payment.tip_rate_out_of_range", 0],
  [["-1"], "payment.tip_rate_out_of_range", 0],
  [["100.01"], "payment.tip_rate_out_of_range", 0],
  [["0.001"], "management.request_invalid", 0],
  [[5], "management.request_invalid", 0],
  [["1e1"], "management.request_invalid", 0],
  [["1,00"], "management.request_invalid", 0],
  [null, "management.request_invalid", null],
  [["1", "2", "3", "4"], "management.request_invalid", null],
])("rejects %j as %s and identifies the field", (rates, code, index) => {
  expect(parseSuggestedTipRates(rates)).toEqual({ ok: false, code, index });
});
