import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import { t } from "../i18n/t.js";
import "../screens/till-counter-floor.js";
import type { TillCounterFloor } from "../screens/till-counter-floor.js";
import type { CounterWaitingOrder, HeldOrderSummary } from "../api/orders-api.js";

const sent: CounterWaitingOrder = {
  items: [],
  id: "wo-sent",
  orderNumber: 12,
  label: "Ana",
  status: "placed",
  openedAt: "2026-10-01T10:02:00.000Z",
  settledAt: null,
  readyAt: "2026-10-01T10:04:00.000Z",
  zoneId: "zone-counter",
  collectedAt: null,
  total: "7.50",
  canHandOver: true,
  serviceMode: "ticket_then_pay",
  movableDishes: [],
  counts: { ordered: 4, unsent: 0, held: 0, waiting: 0, ready: 4 },
};
const paid: CounterWaitingOrder = {
  ...sent,
  id: "wo-paid",
  orderNumber: 11,
  status: "settled",
  settledAt: "2026-10-01T10:01:00.000Z",
  serviceMode: null,
};
const parked: HeldOrderSummary = {
  ...sent,
  id: "wo-parked",
  orderNumber: 13,
  partyId: null,
  billNumber: null,
  billName: null,
  outstanding: sent.total,
  hasPayments: false,
  signals: [],
};

afterEach(cleanupWidgets);

describe.each(["light", "dark"] as const)("Counter list a11y (%s theme)", (theme) => {
  it("Ready, Preparing and Parked with Pay and Handed over have no violations", async () => {
    const { el, host } = await mountWidget<TillCounterFloor>(
      "till-counter-floor",
      {
        zoneId: "zone-counter",
        parked: [parked],
        waiting: [
          sent,
          paid,
          {
            ...sent,
            id: "wo-preparing",
            orderNumber: 14,
            readyAt: null,
            counts: { ...sent.counts, waiting: 4, ready: 0 },
          },
        ],
      },
      theme,
    );
    const list = page.elementLocator(el);
    expect(list.getByRole("heading", { name: /Ready to hand over 2/i }).query()).not.toBeNull();
    expect(list.getByRole("heading", { name: /Preparing 1/i }).query()).not.toBeNull();
    expect(list.getByRole("heading", { name: /Parked 1/i }).query()).not.toBeNull();
    expect(list.getByRole("button", { name: /Pay .*7\.50.*#12/ }).query()).not.toBeNull();
    expect(
      list.getByRole("button", { name: `${t("waiting.hand_over")} #11 Ana` }).query(),
    ).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("an order whose dishes were sent under other numbers has no violations", async () => {
    const { el, host } = await mountWidget<TillCounterFloor>(
      "till-counter-floor",
      { zoneId: "zone-counter", waiting: [{ ...sent, formerNumbers: [40] }, paid] },
      theme,
    );
    expect(
      el
        .shadowRoot!.querySelector('till-counter-waiting[slot="wo-sent"]')!
        .shadowRoot!.querySelector(".number .was"),
    ).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("a deferred order with Handed over and Move to station has no violations", async () => {
    const { el, host } = await mountWidget<TillCounterFloor>(
      "till-counter-floor",
      {
        zoneId: "zone-counter",
        waiting: [
          {
            ...paid,
            closedDeferred: true,
            movableDishes: [{ lineId: "line-1", stationId: "grill" }],
          },
        ],
        canMoveStation: true,
      },
      theme,
    );
    const row = el.shadowRoot!.querySelector("till-counter-waiting")!;
    await userEvent.click(row.shadowRoot!.querySelector("button.summary")!);
    const list = page.elementLocator(el);
    expect(
      list.getByRole("button", { name: `${t("waiting.hand_over")} #11 Ana` }).query(),
    ).not.toBeNull();
    expect(
      list.getByRole("button", { name: `${t("waiting.move_station")} #11 Ana` }).query(),
    ).not.toBeNull();
    await expectNoA11yViolations(host);
  });
});
