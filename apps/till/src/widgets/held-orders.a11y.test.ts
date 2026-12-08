import { afterEach, describe, expect, it } from "vitest";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import "./held-orders.js";
import type { TillHeldOrders } from "./held-orders.js";
import type { HeldOrderSummary } from "../api/orders-api.js";
import type { TableState } from "../api/floor-api.js";

const orders: HeldOrderSummary[] = [
  {
    zoneId: null,
    items: [],
    id: "wo-1",
    orderNumber: 5,
    label: "Table 4",
    counts: { ordered: 2, unsent: 0, held: 0, waiting: 0, ready: 0 },
    total: "3.00",
    outstanding: "3.00",
    hasPayments: false,
    partyId: null,
    billNumber: null,
    billName: null,
    openedAt: "2026-08-05T10:00:00.000Z",
    signals: [],
  },
  {
    zoneId: null,
    items: [],
    id: "wo-2",
    orderNumber: 6,
    label: null,
    counts: { ordered: 1, unsent: 0, held: 0, waiting: 0, ready: 0 },
    total: "1.50",
    outstanding: "1.50",
    hasPayments: false,
    partyId: null,
    billNumber: null,
    billName: null,
    openedAt: "2026-08-05T10:05:00.000Z",
    signals: [],
  },
];

afterEach(cleanupWidgets);

describe.each(["light", "dark"] as const)("till-held-orders a11y (%s theme)", (theme) => {
  it("an empty held-orders list has no violations", async () => {
    const { host } = await mountWidget<TillHeldOrders>("till-held-orders", { orders: [] }, theme);
    await expectNoA11yViolations(host);
  });

  it("a populated held-orders list (with Retrieve/Discard controls) has no violations", async () => {
    const { host } = await mountWidget<TillHeldOrders>("till-held-orders", { orders }, theme);
    await expectNoA11yViolations(host);
  });

  it("an order whose dishes were sent under other numbers has no violations", async () => {
    const { el, host } = await mountWidget<TillHeldOrders>(
      "till-held-orders",
      { orders: [{ ...orders[0]!, formerNumbers: [40] }, orders[1]!] },
      theme,
    );
    expect(el.shadowRoot!.querySelector(".number .was")).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("a list whose orders carry signals has no violations", async () => {
    const signalled: HeldOrderSummary[] = [
      {
        ...orders[0]!,
        label: "Ana",
        counts: { ordered: 9, unsent: 1, held: 2, waiting: 3, ready: 2 },
        signals: [
          {
            kind: "ready",
            byStation: [
              {
                stationId: "bar",
                stationName: "Bar",
                count: 2,
                oldestReadyAt: null,
                readyWarningAfterMinutes: 3,
              },
            ],
          },
          { kind: "long_wait", band: "warm" },
        ],
      },
      {
        ...orders[1]!,
        counts: { ordered: 5, unsent: 1, held: 1, waiting: 1, ready: 1 },
        signals: [{ kind: "long_wait", band: "forgotten" }],
      },
    ];
    const { el, host } = await mountWidget<TillHeldOrders>(
      "till-held-orders",
      { orders: signalled },
      theme,
    );
    expect(el.shadowRoot!.querySelectorAll("[data-chip]")).toHaveLength(2);
    for (const row of el.shadowRoot!.querySelectorAll(".order"))
      expect(
        [...row.querySelectorAll<HTMLElement>("[data-count]")].map((chip) => chip.dataset.count),
      ).toEqual(["ordered", "unsent", "held", "waiting", "ready"]);
    await expectNoA11yViolations(host);
  });

  const tableRow = (id: string, label: string, over: Partial<TableState> = {}): TableState => ({
    id,
    label,
    zoneId: "z1",
    state: "free",
    condition: "free",
    hasOpenTab: false,
    pendingDeliveries: 0,
    pendingToServe: 0,
    readyToServe: 0,
    timingBand: "fresh",
    nextReservation: null,
    today: null,
    signals: [],
    party: null,
    shortName: over.label ?? label,
    ...over,
  });
  const tables: TableState[] = [
    tableRow("t7", "Table 7", {
      state: "open-tab",
      condition: "held",
      party: {
        kitchenNote: { scope: { partyId: "v7" }, note: null, revision: 0, ownerRevision: 9 },
        id: "v7",
        revision: 9,
        guestCount: 2,
        state: "open",
        name: "Luis",
        displayName: "Luis",
        openingBillId: "wo-7",
        outstanding: "12.00",
        billCount: 1,
        tableIds: ["t7"],
        unsentDrafts: [],
        reminder: null,
      },
    }),
    tableRow("t6", "Table 6", { condition: "needs_clearing" }),
    tableRow("t9", "Table 9"),
  ];

  it("a partly paid order and Move to table have no violations", async () => {
    const partlyPaid = { ...orders[0]!, outstanding: "1.00", hasPayments: true };
    const { host } = await mountWidget<TillHeldOrders>(
      "till-held-orders",
      { orders: [partlyPaid, orders[1]!], tables },
      theme,
    );
    await expectNoA11yViolations(host);
  });

  it("the table picker, with a free, a seated and a disabled table, has no violations", async () => {
    const { el, host } = await mountWidget<TillHeldOrders>(
      "till-held-orders",
      { orders, tables },
      theme,
    );
    el.shadowRoot!.querySelector<HTMLElement>("wt-button.move")!.click();
    await el.updateComplete;
    if (
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-choice-tile"]>(
        'wt-choice-tile[data-target="t6"]',
      )?.disabled !== true
    )
      throw new Error("the scan must include the disabled tile of the table needing clearing");
    await expectNoA11yViolations(host);
  });

  it("has no violations once an order is moved to a seated table, which draws no bill choice", async () => {
    const { el, host } = await mountWidget<TillHeldOrders>(
      "till-held-orders",
      { orders, tables },
      theme,
    );
    let sent = 0;
    el.addEventListener("move-held-order", () => sent++);
    el.shadowRoot!.querySelector<HTMLElement>("wt-button.move")!.click();
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>('[data-target="t7"]')!.click();
    await el.updateComplete;
    if (sent !== 1) throw new Error("picking the seated table must send at once");
    if (
      [...el.shadowRoot!.querySelectorAll("*")].some((node) =>
        /^till-.+-dialog$/.test(node.localName),
      )
    )
      throw new Error("no bill choice may be drawn");
    await expectNoA11yViolations(host);
  });
});
