import { LitElement } from "lit";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { balanceOf } from "../../test/bill-pay-app.js";
import { liveConnectionFixture } from "../../test/live-connection.js";
import type { CounterWaitingOrder } from "../api/orders-api.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { CounterPaidSettlement } from "./counter-paid-settlement.js";
import type { SettlementDocument } from "./till-app-types.js";

class CounterPaidHost extends LitElement {}
customElements.define("test-counter-paid-host", CounterPaidHost);
afterEach(cleanupWidgets);

it.each(["uncollected", "refused"] as const)(
  "paces live updates after the balance read returns %s",
  async (answer) => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "performance"],
    });
    const live = liveConnectionFixture();
    onTestFinished(() => {
      live.connection?.stop();
      vi.useRealTimers();
    });
    const { el } = await mountWidget<CounterPaidHost>("test-counter-paid-host", {});
    const paidId = "paid-order";
    const time = "2026-12-05T12:00:00Z";
    const document: SettlementDocument = {
      surface: "counter",
      cashChange: null,
      items: { amount: "12.00", dishes: [], tip: "0.00" },
    };
    let waiting: CounterWaitingOrder[] = [];
    const balance = balanceOf({ workingOrderId: paidId, status: "settled", outstanding: "0.00" });
    const readPaidBalance = vi.fn(async () => balance);
    if (answer === "refused")
      readPaidBalance.mockRejectedValue(new TypeError("Network request failed"));
    const refreshWaiting = vi.fn(async () => {});
    const paid = new CounterPaidSettlement(el, {
      document: () => document,
      waiting: () => waiting,
      refreshWaiting,
      readPaidBalance,
      readSource: async () => null,
      live: () => live.connection,
      handOver: async () => undefined,
    });
    paid.open(document, paidId, 42, 1);
    live.ready();
    el.requestUpdate();
    await vi.advanceTimersByTimeAsync(0);
    expect(readPaidBalance).toHaveBeenCalled();
    const refreshes = refreshWaiting.mock.calls.length;
    for (let change = 0; change < 20; change += 1) {
      live.change("working_order_lines");
      await vi.advanceTimersByTimeAsync(500);
    }
    expect(refreshWaiting.mock.calls.length).toBe(refreshes + 20);
    expect(readPaidBalance).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(4_999);
    expect(readPaidBalance).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    expect(readPaidBalance).toHaveBeenCalledTimes(2);

    waiting = [
      {
        id: paidId,
        orderNumber: 42,
        status: "settled",
        items: [],
        label: null,
        openedAt: time,
        settledAt: time,
        readyAt: time,
        zoneId: "counter",
        collectedAt: null,
        total: "12.00",
        counts: { ordered: 1, unsent: 0, held: 0, waiting: 0, ready: 1 },
        canHandOver: true,
        serviceMode: null,
        movableDishes: [],
      },
    ];
    live.change("working_orders");
    await vi.advanceTimersByTimeAsync(0);
    expect(paid.view()?.waitingForHandOver).toBe(true);
    waiting = [];
    readPaidBalance.mockResolvedValue({ ...balance, collectedAt: time });
    live.change("working_orders");
    await vi.advanceTimersByTimeAsync(0);
    expect(readPaidBalance).toHaveBeenCalledTimes(3);
    expect(paid.view()?.collected).toBe(true);
  },
);
