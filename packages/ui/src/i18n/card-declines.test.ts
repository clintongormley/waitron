import { expect, it } from "vitest";
import { cardDeclineKey, cardDeclines } from "./card-declines.js";

it("keeps a reader that did not answer distinct from a bank decline", () => {
  expect(cardDeclineKey("reader_unavailable")).toBe("card.no_answer");
  expect(cardDeclineKey("unknown")).toBeUndefined();
});

it("maps known declines to specific keys with non-generic wording", () => {
  const cases = {
    keep_card: "lost_card stolen_card pickup_card",
    insufficient_funds: "insufficient_funds",
    expired: "expired_card",
    wrong_pin: "incorrect_pin invalid_pin",
    authentication: "authentication_required authentication_not_handled",
    limit: "card_velocity_exceeded withdrawal_count_limit_exceeded",
    unsupported_purchase: "card_not_supported",
    unsupported_currency: "currency_not_supported",
    duplicate: "duplicate_transaction",
    wrong_address: "incorrect_address incorrect_zip",
    wrong_cvc: "incorrect_cvc invalid_cvc",
    wrong_number: "incorrect_number invalid_number",
    invalid_account: "invalid_account new_account_information_available",
    invalid_amount: "invalid_amount",
    wrong_expiry: "invalid_expiry_month invalid_expiry_year",
    bank_no_answer: "issuer_not_available",
    pin_required: "offline_pin_required online_or_offline_pin_required",
    pin_limit: "pin_try_exceeded",
    processing_error: "processing_error reenter_transaction",
    not_permitted: "restricted_card not_permitted",
    test_card: "testmode_decline",
    mobile_authentication: "mobile_device_authentication_required",
    cancelled: "customer_canceled",
  };
  const { en, es, ca, valencia, gl, eu } = cardDeclines;
  const languages = [en, es, ca, { ...ca, ...valencia }, gl, eu];
  for (const words of languages) {
    for (const [key, text] of Object.entries(words)) expect(text, key).toMatch(/\S/);
  }
  for (const [message, reasons] of Object.entries(cases)) {
    for (const reason of reasons.split(" ")) {
      const key = cardDeclineKey(reason);
      expect(key, reason).toBe("card." + message);
      for (const words of languages) {
        expect(words[key!]).not.toBe(words["card.declined"]);
      }
    }
  }
});
