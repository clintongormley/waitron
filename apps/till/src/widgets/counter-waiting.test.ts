import { userEvent } from "vitest/browser";
import { afterEach, describe, expect, it, onTestFinished } from "vitest";
import { formatMoney } from "@waitron/shared";
import { countText, currentLocale, setLocale, t } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { TillCounterWaiting } from "./counter-waiting.js";
import type { CounterWaitingOrder } from "../api/orders-api.js";

const paid: CounterWaitingOrder = {
  items: [],
  id: "wo-paid",
  orderNumber: 11,
  label: "Ana",
  status: "settled",
  openedAt: "2026-10-01T10:00:00.000Z",
  settledAt: "2026-10-01T10:01:00.000Z",
  readyAt: null,
  zoneId: "zone-counter",
  collectedAt: null,
  total: "18.00",
  canHandOver: true,
  serviceMode: null,
  movableDishes: [],
  counts: { ordered: 2, unsent: 0, held: 0, waiting: 0, ready: 2 },
};

const sent: CounterWaitingOrder = {
  items: [],
  id: "wo-sent",
  orderNumber: 12,
  label: null,
  status: "placed",
  openedAt: "2026-10-01T10:02:00.000Z",
  settledAt: null,
  readyAt: null,
  zoneId: "zone-counter",
  collectedAt: null,
  total: "7.50",
  canHandOver: true,
  serviceMode: "ticket_then_pay",
  movableDishes: [],
  counts: { ordered: 3, unsent: 0, held: 0, waiting: 3, ready: 0 },
};

const handedOver: CounterWaitingOrder = {
  ...sent,
  id: "wo-handed",
  orderNumber: 13,
  collectedAt: "2026-10-01T10:05:00.000Z",
  canHandOver: false,
  counts: { ordered: 3, unsent: 0, held: 0, waiting: 0, ready: 0 },
};

afterEach(cleanupWidgets);

const rowOf = (el: TillCounterWaiting, id: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(`[data-waiting-order="${id}"]`)!;
const buttons = (row: HTMLElement) =>
  [...row.querySelectorAll<HTMLElement>("wt-button")].map((b) => b.textContent!.trim());

describe("till-counter-waiting", () => {
  describe("the numbers an order's dishes were sent to the kitchen under", () => {
    const number = (el: TillCounterWaiting) =>
      el.shadowRoot!.querySelector(".summary .number")!.textContent!.replace(/\s+/g, " ").trim();

    it.each([
      ["en-GB", "#41 (was 40)"],
      ["es-ES", "#41 (antes 40)"],
    ])("follow the order's number (%s)", async (locale, text) => {
      const previousLocale = currentLocale();
      setLocale(locale);
      try {
        const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
          orders: [{ ...sent, orderNumber: 41, formerNumbers: [40] }],
        });
        expect(number(el)).toBe(text);
      } finally {
        setLocale(previousLocale);
      }
    });

    it("leave a plain number on an order that never moved", async () => {
      const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
        orders: [{ ...sent, orderNumber: 41 }],
      });
      expect(number(el)).toBe("#41");
    });
  });

  it("registers as a custom element", () => {
    expect(customElements.get("till-counter-waiting")).toBe(TillCounterWaiting);
  });

  it("renders nothing at all when no order is waiting", async () => {
    const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", { orders: [] });
    expect(el.shadowRoot!.textContent!.trim()).toBe("");
    expect(el.shadowRoot!.querySelector("h2")).toBeNull();
  });

  it("shows each order's number, label and total", async () => {
    const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
      orders: [paid, sent],
    });
    const row = rowOf(el, "wo-paid");
    expect(row.textContent).toContain("#11");
    expect(row.textContent).toContain("Ana");
    expect(row.textContent).toContain(formatMoney("18.00", currentLocale()));
  });

  it("shows how many items an order holds and how many wait, after its state and total; a handed-over row whose items are all served shows only the items", async () => {
    const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
      orders: [sent, handedOver],
    });
    const counted = (id: string) =>
      [...rowOf(el, id).querySelectorAll<HTMLElement>(".summary .counts [data-count]")].map(
        (chip) => [chip.dataset.count, chip.textContent!.trim()],
      );
    expect(counted("wo-sent")).toEqual([
      ["ordered", countText(3, "order_counts.items", "order_counts.items_one")],
      ["waiting", countText(3, "order_counts.waiting", "order_counts.waiting_one")],
    ]);
    expect(counted("wo-handed")).toEqual([
      ["ordered", countText(3, "order_counts.items", "order_counts.items_one")],
    ]);
    const row = rowOf(el, "wo-sent");
    const meta = row.querySelector(".meta")!;
    expect(meta.textContent!.trim()).toBe(formatMoney("7.50", currentLocale()));
    const counts = row.querySelector(".counts")!;
    expect(
      row.querySelector("[data-waiting-state]")!.compareDocumentPosition(counts) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(meta.compareDocumentPosition(counts) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("wraps each order's counts inside its row at 320px wide", async () => {
    const busy = {
      ...sent,
      invoiceNumber: "A/12",
      counts: { ordered: 128, unsent: 12, held: 34, waiting: 56, ready: 78 },
    };
    const { el, host } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
      orders: [busy, paid],
    });
    host.style.width = "320px";
    await el.updateComplete;

    const edge = host.getBoundingClientRect().right;
    const counts = rowOf(el, "wo-sent").querySelector<HTMLElement>(".counts")!;
    const chips = [...counts.querySelectorAll<HTMLElement>("[data-count]")];
    expect(chips).toHaveLength(5);
    expect(
      new Set(chips.map((chip) => Math.round(chip.getBoundingClientRect().top))).size,
    ).toBeGreaterThan(1);
    for (const chip of chips)
      expect(chip.getBoundingClientRect().right, chip.dataset.count).toBeLessThanOrEqual(edge);
  });

  it("a paid order not yet handed over says so and offers Hand over only", async () => {
    const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
      orders: [paid],
    });
    const row = rowOf(el, "wo-paid");
    expect(row.querySelector("[data-waiting-state]")!.textContent).toBe(
      t("waiting.paid_not_handed_over"),
    );
    expect(buttons(row)).toEqual([t("waiting.hand_over")]);
  });

  it("an order closed as a deferred payment and not yet handed over never says paid", async () => {
    const previousLocale = currentLocale();
    setLocale("en-GB");
    try {
      const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
        orders: [{ ...paid, closedDeferred: true }],
      });
      const row = rowOf(el, "wo-paid");
      expect(row.querySelector("[data-waiting-state]")!.textContent).toBe(
        "Deferred payment, not handed over",
      );
      expect(buttons(row)).toEqual([t("waiting.hand_over")]);
    } finally {
      setLocale(previousLocale);
    }
  });

  it("a sent, unpaid order says so and offers Pay first, then Hand over", async () => {
    const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
      orders: [sent],
    });
    const row = rowOf(el, "wo-sent");
    expect(row.querySelector("[data-waiting-state]")!.textContent).toBe(t("waiting.sent_not_paid"));
    expect(buttons(row)).toEqual([t("action.pay"), t("waiting.hand_over")]);
    expect(row.querySelector("wt-button[data-waiting-pay]")!.getAttribute("variant")).toBe(
      "primary",
    );
    expect(row.querySelector("wt-button[data-waiting-hand-over]")!.getAttribute("variant")).toBe(
      "secondary",
    );
  });

  it("a sent order that cannot be handed over yet offers Pay alone", async () => {
    const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
      orders: [{ ...sent, canHandOver: false }],
    });
    expect(buttons(rowOf(el, "wo-sent"))).toEqual([t("action.pay")]);
  });

  it("an order handed over and not paid says so and offers Pay only", async () => {
    const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
      orders: [handedOver],
    });
    const row = rowOf(el, "wo-handed");
    expect(row.querySelector("[data-waiting-state]")!.textContent).toBe(
      t("waiting.handed_over_not_paid"),
    );
    expect(buttons(row)).toEqual([t("action.pay")]);
  });

  it("names each button with the order it acts on", async () => {
    const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
      orders: [paid, sent],
    });
    expect(rowOf(el, "wo-paid").querySelector("wt-button[data-waiting-hand-over]")!.ariaLabel).toBe(
      `${t("waiting.hand_over")} #11 Ana`,
    );
    expect(rowOf(el, "wo-sent").querySelector("wt-button[data-waiting-pay]")!.ariaLabel).toBe(
      `${t("action.pay")} #12`,
    );
  });

  it("Hand over and Pay ask the app, naming the order and, for Pay, its mode, past the widget's shadow root", async () => {
    const { el, host } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
      orders: [sent],
    });
    const seen: [string, unknown][] = [];
    for (const type of ["hand-over-order", "pay-waiting-order"])
      host.addEventListener(type, (event) => seen.push([type, (event as CustomEvent).detail]));
    const row = rowOf(el, "wo-sent");
    row.querySelector<HTMLElement>("wt-button[data-waiting-hand-over]")!.click();
    row.querySelector<HTMLElement>("wt-button[data-waiting-pay]")!.click();
    expect(seen).toEqual([
      ["hand-over-order", { id: "wo-sent" }],
      ["pay-waiting-order", { id: "wo-sent", serviceMode: "ticket_then_pay" }],
    ]);
  });

  describe("Move to station", () => {
    const movable: CounterWaitingOrder = {
      ...paid,
      movableDishes: [{ lineId: "line-1", stationId: "grill" }],
    };
    const moveButton = (el: TillCounterWaiting, id: string) =>
      rowOf(el, id).querySelector<HTMLElement>("wt-button[data-waiting-move-station]");

    it("a paid order with a dish that can move offers it after Hand over, as a secondary action naming the order", async () => {
      const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
        orders: [movable],
        canMoveStation: true,
      });
      const row = rowOf(el, "wo-paid");

      expect(buttons(row)).toEqual([t("waiting.hand_over"), t("waiting.move_station")]);
      const action = moveButton(el, "wo-paid")!;
      expect(action.getAttribute("variant")).toBe("secondary");
      expect(action.ariaLabel).toBe(`${t("waiting.move_station")} #11 Ana`);
    });

    it("is not offered on a paid order with nothing left to move", async () => {
      const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
        orders: [paid],
        canMoveStation: true,
      });

      expect(moveButton(el, "wo-paid")).toBeNull();
    });

    it("is not offered on an order sent and not paid, even one listing dishes", async () => {
      const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
        orders: [{ ...sent, movableDishes: movable.movableDishes }],
        canMoveStation: true,
      });

      expect(moveButton(el, "wo-sent")).toBeNull();
    });

    it("is not offered when the device may not take orders", async () => {
      const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
        orders: [movable],
      });

      expect(moveButton(el, "wo-paid")).toBeNull();
      expect(buttons(rowOf(el, "wo-paid"))).toEqual([t("waiting.hand_over")]);
    });

    it("asks the app, naming the order, in an event that bubbles and crosses shadow roots", async () => {
      const { el, host } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
        orders: [movable],
        canMoveStation: true,
      });
      const seen: unknown[] = [];
      host.addEventListener("move-waiting-order", (event) =>
        seen.push({
          detail: (event as CustomEvent).detail,
          bubbles: event.bubbles,
          composed: event.composed,
        }),
      );

      moveButton(el, "wo-paid")!.click();

      expect(seen).toEqual([{ detail: { id: "wo-paid" }, bubbles: true, composed: true }]);
    });
  });

  it("an invoiced waiting row keeps Pay without the retired Cancel and credit entry", async () => {
    const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
      orders: [{ ...sent, invoiceNumber: "A/12" }],
    });
    const row = rowOf(el, "wo-sent");
    expect(buttons(row)).toEqual([t("action.pay"), t("waiting.hand_over")]);
    expect(row.querySelector("[data-waiting-cancel-credit]")).toBeNull();
  });
});

describe("whole-order kitchen note from Waiting", () => {
  it.each([paid, sent])(
    "lets staff edit the note of a $status order before handover",
    async (order) => {
      const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
        orders: [order],
        canEditKitchenNote: true,
      });
      const action = rowOf(el, order.id).querySelector<HTMLElement>("[data-waiting-kitchen-note]");
      expect(action).not.toBeNull();
      const details: unknown[] = [];
      el.addEventListener("edit-waiting-kitchen-note", (event) =>
        details.push((event as CustomEvent).detail),
      );
      action!.click();
      expect(details).toEqual([{ id: order.id }]);
    },
  );

  it("offers no note action without ordering access or after handover", async () => {
    const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
      orders: [paid, handedOver],
    });
    expect(el.shadowRoot!.querySelector("[data-waiting-kitchen-note]")).toBeNull();
    el.canEditKitchenNote = true;
    await el.updateComplete;
    expect(rowOf(el, paid.id).querySelector("[data-waiting-kitchen-note]")).not.toBeNull();
    expect(rowOf(el, handedOver.id).querySelector("[data-waiting-kitchen-note]")).toBeNull();
  });
});

describe("A738 order item previews", () => {
  const items = [
    {
      lineId: "dish-1",
      name: "Staff soup (Large)",
      quantity: "0.375",
      note: "No salt <please>",
      extras: [{ lineId: "extra-1", name: "Staff cheese", quantity: "0.75" }],
    },
    { lineId: "dish-2", name: "Staff water", quantity: "2", note: null, extras: [] },
  ];

  it.each([
    ["en-GB", "0.375"],
    ["es-ES", "0,375"],
  ])("trims stored quantities in the paid order preview (%s)", async (locale, fraction) => {
    const previousLocale = currentLocale();
    onTestFinished(() => setLocale(previousLocale));
    setLocale(locale);
    const paidItems = [
      { ...items[0]!, quantity: "1.000", extras: [{ ...items[0]!.extras[0]!, quantity: "0.375" }] },
      { ...items[1]!, quantity: "2.000" },
    ];
    const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
      floor: true,
      ready: true,
      orders: [{ ...paid, items: paidItems }],
    });
    const row = rowOf(el, paid.id);
    await userEvent.click(row.querySelector<HTMLButtonElement>("button.summary")!);
    await el.updateComplete;
    expect(
      [...row.querySelectorAll(".preview-quantity")].map((cell) => cell.textContent!.trim()),
    ).toEqual(["1 ×", `${fraction} ×`, "2 ×"]);
    expect(row.querySelector(".summary .state")?.textContent?.trim()).toBe(
      "Staff soup (Large), 2 Staff water",
    );
  });

  it("shows the ready time beside the order and names the dishes before handover", async () => {
    const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
      floor: true,
      ready: true,
      now: Date.parse("2026-10-01T10:03:00.000Z"),
      orders: [{ ...paid, items, readyAt: "2026-10-01T10:01:00.000Z" }],
    });
    el.style.inlineSize = "350px";
    const row = rowOf(el, paid.id);
    const itemsLine = row.querySelector<HTMLElement>(".state")!;
    expect(itemsLine.scrollWidth).toBeLessThanOrEqual(itemsLine.clientWidth);
    expect(row.querySelector(".number")?.textContent?.replace(/\s+/g, " ").trim()).toBe(
      "No. 11 · Ana",
    );
    expect(row.querySelector(".elapsed")?.textContent?.trim()).toBe("· 2 min");
    expect(row.querySelector(".summary")?.textContent).toContain("2 Staff water");
    expect(buttons(row)).toEqual(["Handed over"]);
  });

  it("marks deferred payment as unpaid in the Counter's Preparing row", async () => {
    const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
      floor: true,
      orders: [{ ...paid, closedDeferred: true }],
    });
    const row = rowOf(el, paid.id);
    expect(row.querySelector(".state")?.textContent?.trim()).toBe(t("counter.floor_not_paid"));
  });

  it("shows unpaid Preparing details and opens the order from the keyboard", async () => {
    const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
      floor: true,
      orders: [{ ...sent, items }],
    });
    const row = rowOf(el, sent.id);
    expect(row.querySelector(".state")?.textContent?.trim()).toBe(
      "0.375 Staff soup (Large), 2 Staff water · not paid",
    );
    expect(row.querySelector("[data-count]")).toBeNull();
    expect(buttons(row)).toEqual([]);
    const summary = row.querySelector<HTMLButtonElement>("button.summary")!;
    const opened: string[] = [];
    el.addEventListener("pay-waiting-order", (event) =>
      opened.push((event as CustomEvent).detail.id),
    );
    summary.focus();
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(summary.hasAttribute("aria-expanded")).toBe(false);
    expect(opened).toEqual([sent.id]);
  });

  it.each([false, true])(
    "A1891 opening a second order closes the first (floor %s)",
    async (floor) => {
      const second = { ...paid, id: "wo-second", orderNumber: 14, items };
      const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
        floor,
        orders: [{ ...(floor ? paid : sent), items }, second],
      });
      const expandedStates = () =>
        [...el.shadowRoot!.querySelectorAll("button.summary")].map((button) =>
          button.getAttribute("aria-expanded"),
        );
      const summaries = () => el.shadowRoot!.querySelectorAll<HTMLButtonElement>("button.summary");
      await userEvent.click(summaries()[0]!);
      await el.updateComplete;
      expect(expandedStates()).toEqual(["true", "false"]);
      await userEvent.click(summaries()[1]!);
      await el.updateComplete;
      expect(expandedStates()).toEqual(["false", "true"]);
      const previews = [...el.shadowRoot!.querySelectorAll<HTMLElement>(".order-preview")];
      expect(previews.map((preview) => preview.hidden)).toEqual([true, false]);
      await userEvent.click(summaries()[1]!);
      await el.updateComplete;
      expect(expandedStates()).toEqual(["false", "false"]);
    },
  );

  it("A738 toggles an order preview without retrieving it", async () => {
    const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
      orders: [{ ...sent, items }],
    });
    const events: unknown[] = [];
    el.addEventListener("retrieve-order", (event) => events.push(event));
    const summary = () => el.shadowRoot!.querySelector<HTMLButtonElement>("button.summary")!;
    expect(summary()).not.toBeNull();
    expect(summary().getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(summary());
    await el.updateComplete;
    expect(summary().getAttribute("aria-expanded")).toBe("true");
    const preview = el.shadowRoot!.querySelector<HTMLElement>(".order-preview")!;
    expect(preview.hidden).toBe(false);
    expect(preview.querySelectorAll("[data-preview-dish]")).toHaveLength(2);
    expect(preview.textContent).toContain("Staff soup (Large)");
    expect(preview.textContent).toContain("0.375");
    expect(preview.querySelector("[data-preview-extra]")!.textContent).toContain("0.75");
    expect(preview.querySelector("[data-preview-extra]")!.textContent).toContain("Staff cheese");
    expect(preview.textContent).toContain("No salt <please>");
    expect(preview.querySelector("please")).toBeNull();
    expect(preview.id).toBe(summary().getAttribute("aria-controls"));
    await userEvent.click(summary());
    await el.updateComplete;
    expect(summary().getAttribute("aria-expanded")).toBe("false");
    summary().focus();
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(summary().getAttribute("aria-expanded")).toBe("true");
    await userEvent.keyboard(" ");
    await el.updateComplete;
    expect(summary().getAttribute("aria-expanded")).toBe("false");
    expect(events).toEqual([]);
  });

  it("A738 follows order identity through reordering and refresh and prunes vanished expansions", async () => {
    const first = { ...sent, items };
    const second = { ...sent, id: "other-order", orderNumber: 99, items: [] };
    const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
      orders: [first, second],
    });
    await userEvent.click(el.shadowRoot!.querySelector<HTMLButtonElement>("button.summary")!);
    await el.updateComplete;
    el.orders = [
      second,
      { ...first, items: [{ ...items[0]!, name: "Refreshed stored name", note: "New note" }] },
    ];
    await el.updateComplete;
    const summaries = el.shadowRoot!.querySelectorAll("button.summary");
    expect([...summaries].map((button) => button.getAttribute("aria-expanded"))).toEqual([
      "false",
      "true",
    ]);
    const previews = el.shadowRoot!.querySelectorAll<HTMLElement>(".order-preview");
    expect(previews[1]!.textContent).toContain("Refreshed stored name");
    expect(previews[1]!.textContent).toContain("New note");
    expect(previews[1]!.textContent).not.toContain("Staff water");
    el.orders = [second];
    await el.updateComplete;
    el.orders = [first, second];
    await el.updateComplete;
    expect(
      [...el.shadowRoot!.querySelectorAll("button.summary")].map((button) =>
        button.getAttribute("aria-expanded"),
      ),
    ).toEqual(["false", "false"]);
  });
  it.each([false, true])(
    "A738 row action pay-waiting-order does not toggle its preview (expanded %s)",
    async (expanded) => {
      const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
        orders: [
          {
            ...sent,
            items,
            invoiceNumber: "A/12",
            movableDishes: [{ lineId: "dish-1", stationId: "grill" }],
          },
        ],
        canMoveStation: true,
        canEditKitchenNote: true,
      });
      const summary = el.shadowRoot!.querySelector<HTMLButtonElement>("button.summary")!;
      expect(summary).not.toBeNull();
      if (expanded) {
        await userEvent.click(summary);
        await el.updateComplete;
      }
      const calls: unknown[] = [];
      el.addEventListener("pay-waiting-order", (event) =>
        calls.push((event as CustomEvent).detail),
      );
      await userEvent.click(
        el.shadowRoot!.querySelector("[data-waiting-pay]")!.shadowRoot!.querySelector("button")!,
      );
      await el.updateComplete;
      expect(calls).toEqual([{ id: sent.id, serviceMode: sent.serviceMode }]);
      expect(summary.getAttribute("aria-expanded")).toBe(String(expanded));
    },
  );
  it.each([false, true])(
    "A738 row action hand-over-order does not toggle its preview (expanded %s)",
    async (expanded) => {
      const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
        orders: [
          {
            ...sent,
            items,
            invoiceNumber: "A/12",
            movableDishes: [{ lineId: "dish-1", stationId: "grill" }],
          },
        ],
        canMoveStation: true,
        canEditKitchenNote: true,
      });
      const summary = el.shadowRoot!.querySelector<HTMLButtonElement>("button.summary")!;
      expect(summary).not.toBeNull();
      if (expanded) {
        await userEvent.click(summary);
        await el.updateComplete;
      }
      const calls: unknown[] = [];
      el.addEventListener("hand-over-order", (event) => calls.push((event as CustomEvent).detail));
      await userEvent.click(
        el
          .shadowRoot!.querySelector("[data-waiting-hand-over]")!
          .shadowRoot!.querySelector("button")!,
      );
      await el.updateComplete;
      expect(calls).toEqual([{ id: sent.id }]);
      expect(summary.getAttribute("aria-expanded")).toBe(String(expanded));
    },
  );
  it.each([false, true])(
    "A738 row action edit-waiting-kitchen-note does not toggle its preview (expanded %s)",
    async (expanded) => {
      const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
        orders: [
          {
            ...sent,
            items,
            invoiceNumber: "A/12",
            movableDishes: [{ lineId: "dish-1", stationId: "grill" }],
          },
        ],
        canMoveStation: true,
        canEditKitchenNote: true,
      });
      const summary = el.shadowRoot!.querySelector<HTMLButtonElement>("button.summary")!;
      expect(summary).not.toBeNull();
      if (expanded) {
        await userEvent.click(summary);
        await el.updateComplete;
      }
      const calls: unknown[] = [];
      el.addEventListener("edit-waiting-kitchen-note", (event) =>
        calls.push((event as CustomEvent).detail),
      );
      await userEvent.click(
        el
          .shadowRoot!.querySelector("[data-waiting-kitchen-note]")!
          .shadowRoot!.querySelector("button")!,
      );
      await el.updateComplete;
      expect(calls).toEqual([{ id: sent.id }]);
      expect(summary.getAttribute("aria-expanded")).toBe(String(expanded));
    },
  );
  it.each([false, true])(
    "A738 row action move-waiting-order does not toggle its preview (expanded %s)",
    async (expanded) => {
      const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
        orders: [
          {
            ...paid,
            items,
            invoiceNumber: "A/12",
            movableDishes: [{ lineId: "dish-1", stationId: "grill" }],
          },
        ],
        canMoveStation: true,
        canEditKitchenNote: true,
      });
      const summary = el.shadowRoot!.querySelector<HTMLButtonElement>("button.summary")!;
      expect(summary).not.toBeNull();
      if (expanded) {
        await userEvent.click(summary);
        await el.updateComplete;
      }
      const calls: unknown[] = [];
      el.addEventListener("move-waiting-order", (event) =>
        calls.push((event as CustomEvent).detail),
      );
      await userEvent.click(
        el
          .shadowRoot!.querySelector("[data-waiting-move-station]")!
          .shadowRoot!.querySelector("button")!,
      );
      await el.updateComplete;
      expect(calls).toEqual([{ id: paid.id }]);
      expect(summary.getAttribute("aria-expanded")).toBe(String(expanded));
    },
  );
});
