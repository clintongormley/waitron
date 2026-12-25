import { describe, expect, it } from "vitest";
import { decimal } from "@waitron/shared";
import { CheckoutAmountMismatch, CheckoutCreationRefused, refundLookupOf } from "./provider.js";
import type { CardDetails, PaymentResult, PaymentResultState } from "./provider.js";

describe("PaymentResult shape", () => {
  it("accepts a captured online result", () => {
    const r: PaymentResult = {
      provider: "fake",
      paymentRef: "pay-1",
      state: "captured",
      amount: decimal("10.00"),
      settledAt: new Date("2026-07-22T10:00:00Z"),
    };
    expect(r.state satisfies PaymentResultState).toBe("captured");
    expect(r.settledAt).not.toBeNull();
  });

  it("accepts a failed result with no settlement", () => {
    const r: PaymentResult = {
      provider: "fake",
      paymentRef: "pay-2",
      state: "failed",
      amount: decimal("10.00"),
      settledAt: null,
    };
    expect(r.settledAt).toBeNull();
  });

  it("accepts a network_unavailable result (return-only, nothing settled)", () => {
    const r: PaymentResult = {
      provider: "fake",
      paymentRef: "pay-4",
      state: "network_unavailable",
      amount: decimal("10.00"),
      settledAt: null,
    };
    expect(r.state).toBe("network_unavailable");
  });
});

describe("PaymentResult.card", () => {
  it("carries an optional CardDetails block on a captured result", () => {
    const card: CardDetails = {
      scheme: "VISA",
      last4: "5838",
      entryMode: "contactless",
      authCode: "328600",
    };
    const result: PaymentResult = {
      provider: "sumup_cloud",
      paymentRef: "ref_1",
      state: "captured",
      amount: decimal("1.00"),
      settledAt: new Date("2026-09-11T10:53:58Z"),
      card,
    };
    expect(result.card).toEqual(card);
  });

  it("omits card on a result whose provider supplies none", () => {
    const result: PaymentResult = {
      provider: "manual",
      paymentRef: "ref_2",
      state: "captured",
      amount: decimal("1.00"),
      settledAt: new Date(),
    };
    expect(result.card).toBeUndefined();
  });
});

describe("refundLookupOf", () => {
  const matchOf = (id: string) => ({
    providerRefundRef: id,
    outcome: "completed" as const,
    providerStatus: "succeeded",
  });

  it("finds nothing among no candidates, even one called unattributable", () => {
    expect(refundLookupOf([], matchOf)).toEqual({ kind: "none" });
    expect(refundLookupOf([], matchOf, true)).toEqual({ kind: "none" });
  });

  it("matches the one candidate", () => {
    expect(refundLookupOf(["re_1"], matchOf)).toEqual({
      kind: "match",
      providerRefundRef: "re_1",
      outcome: "completed",
      providerStatus: "succeeded",
    });
  });

  it("is ambiguous over more than one candidate, or over one that is unattributable", () => {
    expect(refundLookupOf(["re_1", "re_2"], matchOf)).toEqual({ kind: "ambiguous", candidates: 2 });
    expect(refundLookupOf(["re_1"], matchOf, true)).toEqual({ kind: "ambiguous", candidates: 1 });
  });
});

it("keeps the charged amount and both provider references for a mismatched checkout", () => {
  const error = new CheckoutAmountMismatch("checkout-1", "charge-2", decimal("12.34"), "EUR");
  expect(error).toMatchObject({
    name: "CheckoutAmountMismatch",
    checkoutId: "checkout-1",
    externalRef: "charge-2",
    amount: decimal("12.34"),
    currency: "EUR",
  });
});

it("keeps the provider's answer to a checkout it refused to create", () => {
  expect(new CheckoutCreationRefused(403)).toMatchObject({
    name: "CheckoutCreationRefused",
    status: 403,
    message: "checkout creation refused: HTTP 403",
  });
});
