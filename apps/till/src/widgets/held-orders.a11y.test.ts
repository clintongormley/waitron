import { afterEach, describe, expect, it } from "vitest";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import { page, userEvent } from "vitest/browser";
import { t } from "../i18n/t.js";
import "../screens/till-counter-floor.js";
import type { TillCounterFloor } from "../screens/till-counter-floor.js";
import type { HeldOrderSummary } from "../api/orders-api.js";
import type { TableState } from "../api/floor-api.js";

const orders: HeldOrderSummary[] = [
  {
    zoneId: "zone-counter",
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
    zoneId: "zone-counter",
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

async function openTablePicker(el: TillCounterFloor) {
  const row = el.shadowRoot!.querySelector("till-held-orders")!;
  const menu = row.shadowRoot!.querySelector("wt-row-actions")!;
  await userEvent.click(menu.shadowRoot!.querySelector("button")!);
  await page
    .elementLocator(menu)
    .getByRole("menuitem", { name: t("held.move_to_table") })
    .click();
  await row.updateComplete;
  return row;
}

afterEach(cleanupWidgets);

describe.each(["light", "dark"] as const)("Parked orders a11y (%s theme)", (theme) => {
  it("an empty held-orders list has no violations", async () => {
    const { host } = await mountWidget<TillCounterFloor>(
      "till-counter-floor",
      { zoneId: "zone-counter" },
      theme,
    );
    await expectNoA11yViolations(host);
  });

  it("a populated Parked list (with Open and Discard controls) has no violations", async () => {
    const { el, host } = await mountWidget<TillCounterFloor>(
      "till-counter-floor",
      { zoneId: "zone-counter", parked: orders },
      theme,
    );
    const row = el.shadowRoot!.querySelector("till-held-orders")!;
    expect(
      page
        .elementLocator(row)
        .getByRole("button", { name: /No\. 5/ })
        .query(),
    ).not.toBeNull();
    await userEvent.click(
      row.shadowRoot!.querySelector("wt-row-actions")!.shadowRoot!.querySelector("button")!,
    );
    expect(
      page
        .elementLocator(row)
        .getByRole("menuitem", { name: t("held.discard") })
        .query(),
    ).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("an order whose dishes were sent under other numbers has no violations", async () => {
    const { el, host } = await mountWidget<TillCounterFloor>(
      "till-counter-floor",
      { zoneId: "zone-counter", parked: [{ ...orders[0]!, formerNumbers: [40] }, orders[1]!] },
      theme,
    );
    expect(
      el
        .shadowRoot!.querySelector("till-held-orders")!
        .shadowRoot!.querySelector("wt-choice-tile")!
        .shadowRoot!.querySelector('[part="label"]')!.textContent,
    ).toContain("(was 40)");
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
    const { el, host } = await mountWidget<TillCounterFloor>(
      "till-counter-floor",
      { zoneId: "zone-counter", parked: signalled },
      theme,
    );
    const list = page.elementLocator(el);
    expect(list.getByRole("heading", { name: /Parked 2/i }).query()).not.toBeNull();
    expect(list.getByRole("button", { name: /No\. 5\b/ }).query()).not.toBeNull();
    expect(list.getByRole("button", { name: /Ana/ }).query()).toBeNull();
    expect(list.getByRole("button", { name: /No\. 6/ }).query()).not.toBeNull();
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
    const { el, host } = await mountWidget<TillCounterFloor>(
      "till-counter-floor",
      { zoneId: "zone-counter", parked: [partlyPaid, orders[1]!], tables },
      theme,
    );
    const row = el.shadowRoot!.querySelector("till-held-orders")!;
    expect(
      row.shadowRoot!.querySelector("wt-choice-tile")!.shadowRoot!.querySelector('[part="hint"]')!
        .textContent,
    ).toContain("1.00");
    await expectNoA11yViolations(host);
  });

  it("the table picker, with a free, a seated and a disabled table, has no violations", async () => {
    const { el, host } = await mountWidget<TillCounterFloor>(
      "till-counter-floor",
      { zoneId: "zone-counter", parked: orders, tables },
      theme,
    );
    const row = await openTablePicker(el);
    if (
      row.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-choice-tile"]>(
        'wt-choice-tile[data-target="t6"]',
      )?.disabled !== true
    )
      throw new Error("the scan must include the disabled tile of the table needing clearing");
    await expectNoA11yViolations(host);
  });

  it("has no violations once an order is moved to a seated table, which draws no bill choice", async () => {
    const { el, host } = await mountWidget<TillCounterFloor>(
      "till-counter-floor",
      { zoneId: "zone-counter", parked: orders, tables },
      theme,
    );
    let sent = 0;
    el.addEventListener("move-held-order", () => sent++);
    const row = await openTablePicker(el);
    await userEvent.click(row.shadowRoot!.querySelector<HTMLElement>('[data-target="t7"]')!);
    await row.updateComplete;
    if (sent !== 1) throw new Error("picking the seated table must send at once");
    expect(page.elementLocator(el).getByRole("dialog").query()).toBeNull();
    await expectNoA11yViolations(host);
  });
});
