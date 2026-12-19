import { describe, expect, it, vi } from "vitest";
import { decimal } from "@waitron/shared";
import type { BillBalance } from "../api/payments-api.js";
import { t } from "../i18n/t.js";
import { balanceOf, paymentOf } from "../../test/bill-pay-app.js";
import {
  DirectCounterBalance,
  owedChangedRefusal,
  owedFrom,
  owedOf,
  owedReader,
} from "./counter-owed.js";
import { TABLE_REQUEST_LIMIT_MS } from "./draft-sync.js";

const placed = (over: Partial<BillBalance> = {}) =>
  balanceOf({ status: "placed", total: "80.52", received: "20.00", outstanding: "60.52", ...over });

describe("owedOf", () => {
  it("opens a placed bill with money owed and no card payment in progress at what is owed", () => {
    expect(owedOf(placed())).toEqual({ amount: decimal("60.52") });
  });

  it.each([
    ["settled", placed({ status: "settled", received: "80.52", outstanding: "0.00" })],
    ["open", placed({ status: "open" })],
    ["abandoned", placed({ status: "abandoned" })],
    ["placed owing 0.00", placed({ received: "80.52", outstanding: "0.00" })],
  ])("a %s bill has nothing to collect", (_name, balance) => {
    expect(owedOf(balance)).toEqual({ refusal: "tender.nothing_owed" });
  });

  it.each(["ca-ES", "ca-ES-valencia"])(
    "names why an open bill cannot be collected in %s",
    (locale) => {
      const result = owedOf(placed({ status: "open" }));
      const message = "refusal" in result ? t(result.refusal, locale) : "";
      expect(message).toContain("La comanda no es pot cobrar");
      expect(message).toContain("modificat en un altre dispositiu");
    },
  );

  it("offers only the remainder while a card holds part of the bill", () => {
    expect(owedOf(placed({ reserved: "10.00", outstanding: "50.52" }))).toEqual({
      amount: decimal("50.52"),
    });
    expect(owedOf(placed({ reserved: "60.52", outstanding: "0.00" }))).toEqual({
      refusal: "sale.payment_in_flight",
    });
    expect(
      owedOf(placed({ payments: [paymentOf({ state: "pending", applied: "0.00" })] })),
    ).toEqual({ refusal: "sale.payment_in_flight" });
  });
});

describe("owedFrom", () => {
  it("a read that fails, or answers what the till cannot read, counts as failed", async () => {
    await expect(owedFrom(() => Promise.reject(new Error("down")), "wo-1")).resolves.toEqual({
      refusal: "tender.owed_read_failed",
    });
    await expect(owedFrom(async () => placed({ outstanding: "" }), "wo-1")).resolves.toEqual({
      refusal: "tender.owed_read_failed",
    });
  });

  it("reads the order it is asked for", async () => {
    const read = vi.fn(async () => placed());
    await expect(owedFrom(read, "wo-7")).resolves.toEqual({ amount: decimal("60.52") });
    expect(read).toHaveBeenCalledExactlyOnceWith("wo-7");
  });
});

describe("owedReader", () => {
  it("gives up on a read with no answer at a request's time limit, as a failed read", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const getBillBalance = vi.fn(
        (_billId: string, options?: { signal?: AbortSignal }) =>
          new Promise<BillBalance>((_resolve, reject) =>
            options!.signal!.addEventListener("abort", () =>
              reject(new DOMException("aborted", "AbortError")),
            ),
          ),
      );
      const answered = vi.fn();
      void owedFrom(owedReader({ getBillBalance }), "wo-1").then(answered);

      await vi.advanceTimersByTimeAsync(TABLE_REQUEST_LIMIT_MS - 1);
      expect(answered).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1);
      expect(answered).toHaveBeenCalledExactlyOnceWith({ refusal: "tender.owed_read_failed" });
      expect(getBillBalance).toHaveBeenCalledExactlyOnceWith("wo-1", {
        signal: expect.any(AbortSignal),
      });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("owedChangedRefusal", () => {
  const changed = { code: "bill.allocation_changed", workingOrderId: "wo-1" };

  it("says what is owed changed, with the terminal's refund for a hand-keyed card", () => {
    expect(owedChangedRefusal(changed, { method: "cash", amount: "90" })).toBe(
      "tender.owed_changed",
    );
    expect(owedChangedRefusal(changed, { method: "card", amount: "60.52" })).toBe(
      "tender.owed_changed_manual_card",
    );
  });

  it("leaves every other refusal to the sale's own wording", () => {
    expect(
      owedChangedRefusal({ code: "sale.tender_shortfall" }, { method: "cash", amount: "90" }),
    ).toBeUndefined();
    expect(owedChangedRefusal(undefined, { method: "cash", amount: "90" })).toBeUndefined();
  });
});

it("keeps a newer payment over a late preview and clears it on a fresh visit", async () => {
  const store = { id: "bill", loadGeneration: 1, total: decimal("80.52") };
  const entry = placed({ workingOrderId: store.id });
  const api = { getBillBalance: vi.fn().mockResolvedValue(entry) };
  const preview = new DirectCounterBalance({
    api,
    store,
    stage: "collect",
    orderFlow: "ticket_then_pay",
    paymentWindow: false,
    requestUpdate: vi.fn(),
  });
  const paid = placed({ workingOrderId: store.id, received: "80.52", outstanding: "0.00" });
  preview.forOrder(false);
  preview.accept(paid);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(preview.forOrder(false)).toEqual(paid);
  store.loadGeneration++;
  expect(preview.forOrder(false)).toBeUndefined();
  api.getBillBalance.mockResolvedValue(placed({ workingOrderId: "another" }));
  await expect(preview.read(store.id)).rejects.toThrow("Unexpected bill");
  expect(preview.balance).toBeUndefined();
});
