import { CheckoutCreationRefused, CheckoutAmountMismatch } from "@waitron/payments";
import type { CheckoutRequest, CheckoutResult, PolledPaymentProvider } from "@waitron/payments";
import { compareDecimal, toScale } from "@waitron/shared";
import { SUMUP_PROVIDER, fromMajorUnits, toMinorUnits, transactionCode } from "./client.js";

const endpoint = "/v0.1/checkouts";
type Saved = CheckoutRequest & { checkoutId?: string };

function invalid(): never {
  throw new Error("sumup checkout: inconsistent response");
}

function checkoutPath(id: string): string {
  if (typeof id !== "string" || !/^[a-zA-Z0-9_-]+$/.test(id)) invalid();
  return endpoint + "/" + id;
}

function majorUnits(request: CheckoutRequest): number {
  const cents = toMinorUnits(request.amount);
  if (
    !Number.isSafeInteger(cents) ||
    cents <= 0 ||
    compareDecimal(request.amount, toScale(request.amount, 2)) !== 0 ||
    !request.paymentRef.trim()
  ) {
    throw new Error("sumup checkout: invalid request");
  }
  return cents / 100;
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid();
  return value as Record<string, unknown>;
}

function readCheckout(
  raw: unknown,
  saved: Saved,
  merchant: string,
  creating = false,
): CheckoutResult {
  const page = record(raw);
  const checkoutId = page.id;
  const amount = majorUnits(saved);
  const matches = (item: Record<string, unknown>) =>
    item.merchant_code === merchant && item.currency === saved.currency;
  if (
    typeof checkoutId !== "string" ||
    (saved.checkoutId !== undefined && saved.checkoutId !== checkoutId) ||
    !matches(page) ||
    page.checkout_reference !== saved.paymentRef ||
    !Array.isArray(page.transactions)
  )
    invalid();
  checkoutPath(checkoutId);
  const successful = page.transactions.map(record).filter((tx) => tx.status === "SUCCESSFUL");
  if (page.status === "PAID") {
    const transaction = successful[0];
    if (
      successful.length !== 1 ||
      !transaction ||
      !matches(transaction) ||
      transaction.amount !== page.amount ||
      typeof transaction.id !== "string" ||
      !transaction.id.trim() ||
      transaction.id !== page.transaction_id
    )
      invalid();
    if (page.amount !== amount) {
      const actual = page.amount;
      if (
        typeof actual !== "number" ||
        actual <= 0 ||
        !Number.isSafeInteger(Math.round(actual * 100)) ||
        Math.round(actual * 100) / 100 !== actual
      )
        invalid();
      throw new CheckoutAmountMismatch(
        checkoutId,
        transaction.id,
        fromMajorUnits(actual),
        saved.currency,
      );
    }
    return {
      checkoutId,
      state: "paid",
      externalRef: transaction.id,
      ...transactionCode(transaction.transaction_code),
    };
  }
  if (successful.length || page.amount !== amount) invalid();
  if (page.status === "EXPIRED") return { checkoutId, state: "expired" };
  // A declined card can be retried on the same hosted page.
  if (page.status !== "FAILED" && page.status !== "PENDING") invalid();
  // Allow query parameters only after matching the complete checkout path.
  const url = page.hosted_checkout_url;
  const declined = page.status === "FAILED";
  if (
    typeof url === "string" &&
    url.split("?")[0] === "https://checkout.sumup.com/pay/c-" + checkoutId
  )
    return { checkoutId, state: "pending", declined, url };
  if (creating) invalid();
  return { checkoutId, state: "pending", declined };
}

export function hostedProvider(
  merchant: string,
  call: (
    method: "GET" | "POST",
    path: string,
    body?: unknown,
  ) => Promise<{ status: number; json: unknown }>,
  callForStatus: (method: "DELETE", path: string) => Promise<number>,
): PolledPaymentProvider {
  async function lookup(saved: Saved): Promise<CheckoutResult | null> {
    const { checkoutId } = saved;
    const byReference = checkoutId === undefined;
    const path = byReference
      ? endpoint + "?checkout_reference=" + encodeURIComponent(saved.paymentRef)
      : checkoutPath(checkoutId);
    const { status, json } = await call("GET", path);
    if (status !== 200) throw new Error("sumup checkout lookup: HTTP " + status);
    if (!byReference) return readCheckout(json, saved, merchant);
    if (!Array.isArray(json) || json.length > 1) invalid();
    return json.length === 0 ? null : readCheckout(json[0], saved, merchant);
  }

  return {
    provider: SUMUP_PROVIDER,
    lookup,
    async initiate(request) {
      const { status, json } = await call("POST", endpoint, {
        merchant_code: merchant,
        amount: majorUnits(request),
        currency: request.currency,
        checkout_reference: request.paymentRef,
        hosted_checkout: { enabled: true },
        redirect_url: request.redirectUrl,
        return_url: request.returnUrl,
      });
      if (status === 409) return (await lookup(request)) ?? invalid();
      if ([400, 401, 403, 422].includes(status))
        throw new CheckoutCreationRefused("sumup checkout create: HTTP " + status);
      if (status !== 201) throw new Error("sumup checkout create: HTTP " + status);
      return readCheckout(json, request, merchant, true);
    },
    async cancel(checkoutId) {
      const result = await callForStatus("DELETE", checkoutPath(checkoutId));
      if (result === 200) return "cancelled";
      if (result === 409) return "unresolved";
      throw new Error("sumup checkout cancel: HTTP " + result);
    },
  };
}
