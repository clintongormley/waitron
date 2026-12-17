import { userEvent } from "vitest/browser";
import { afterEach, describe, expect, it, onTestFinished } from "vitest";
import { formatMoney } from "@waitron/shared";
import { currentLocale, setLocale, t } from "../i18n/t.js";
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

const deferred = { ...paid, closedDeferred: true as const };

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

afterEach(cleanupWidgets);

const rowOf = (el: TillCounterWaiting, id: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(`[data-waiting-order="${id}"]`)!;
const buttons = (row: HTMLElement) =>
  [...row.querySelectorAll<HTMLElement>("wt-button")].map((b) => b.textContent!.trim());

async function openPreview(el: TillCounterWaiting, id: string): Promise<void> {
  rowOf(el, id).querySelector<HTMLButtonElement>(".summary")!.click();
  await el.updateComplete;
}

describe("till-counter-waiting", () => {
  describe("the numbers an order's dishes were sent to the kitchen under", () => {
    const number = (el: TillCounterWaiting) =>
      el.shadowRoot!.querySelector(".summary .number")!.textContent!.replace(/\s+/g, " ").trim();

    it.each([
      ["en-GB", "No. 41 (was 40)"],
      ["es-ES", "N.º 41 (antes 40)"],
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
      expect(number(el)).toBe("No. 41");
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
    expect(row.textContent).toContain("No. 11");
    expect(row.textContent).toContain("Ana");
    expect(row.textContent).toContain(formatMoney("18.00", currentLocale()));
  });

  it("names Ready actions for each order and sends Handed over and Pay to the app", async () => {
    const { el, host } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
      ready: true,
      orders: [paid, { ...sent, counts: { ...sent.counts, waiting: 0, ready: 3 } }],
    });
    const handOver = rowOf(el, paid.id).querySelector<HTMLElement>("[data-waiting-hand-over]")!;
    const pay = rowOf(el, sent.id).querySelector<HTMLElement>("[data-waiting-pay]")!;
    expect(handOver.getAttribute("variant")).toBe("secondary");
    expect(handOver.ariaLabel).toBe(`${t("waiting.hand_over")} #11 Ana`);
    expect(pay.getAttribute("variant")).toBe("primary");
    expect(pay.ariaLabel).toBe(
      `${t("bill_pay.amount_pay").replace("{amount}", formatMoney("7.50", currentLocale()))} #12`,
    );
    const seen: [string, unknown][] = [];
    for (const type of ["hand-over-order", "pay-waiting-order"])
      host.addEventListener(type, (event) => seen.push([type, (event as CustomEvent).detail]));
    handOver.click();
    pay.click();
    expect(seen).toEqual([
      ["hand-over-order", { id: paid.id }],
      ["pay-waiting-order", { id: sent.id, serviceMode: sent.serviceMode, ready: true }],
    ]);
  });

  it.each([false, true])(
    "opens a paid order without offering payment or early handover (ready %s)",
    async (ready) => {
      const { el, host } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
        orders: [paid],
        ready,
      });
      const opened: unknown[] = [];
      host.addEventListener("open-paid-order", (event) =>
        opened.push((event as CustomEvent).detail),
      );
      const row = rowOf(el, paid.id);
      await userEvent.click(row.querySelector("button.summary")!);
      expect(opened).toEqual([{ id: paid.id }]);
      expect(row.querySelector(".order-preview")).toBeNull();
      expect(buttons(row)).toEqual(ready ? [t("waiting.hand_over")] : []);
    },
  );

  describe("Move to station", () => {
    const movable: CounterWaitingOrder = {
      ...deferred,
      movableDishes: [{ lineId: "line-1", stationId: "grill" }],
    };
    const moveButton = (el: TillCounterWaiting, id: string) =>
      rowOf(el, id).querySelector<HTMLElement>("wt-button[data-waiting-move-station]");

    it("a deferred order with a dish that can move offers it after Hand over, as a secondary action naming the order", async () => {
      const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
        orders: [movable],
        canMoveStation: true,
      });
      await openPreview(el, paid.id);
      const row = rowOf(el, "wo-paid");

      expect(buttons(row)).toEqual([t("waiting.hand_over"), t("waiting.move_station")]);
      const action = moveButton(el, "wo-paid")!;
      expect(action.getAttribute("variant")).toBe("secondary");
      expect(action.ariaLabel).toBe(`${t("waiting.move_station")} #11 Ana`);
    });

    it("is not offered on a deferred order with nothing left to move", async () => {
      const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
        orders: [deferred],
        canMoveStation: true,
      });

      await openPreview(el, paid.id);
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

      await openPreview(el, paid.id);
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

      await openPreview(el, paid.id);
      moveButton(el, "wo-paid")!.click();

      expect(seen).toEqual([{ detail: { id: "wo-paid" }, bubbles: true, composed: true }]);
      expect(rowOf(el, paid.id).querySelector(".summary")?.getAttribute("aria-expanded")).toBe(
        "true",
      );
    });
  });
});

describe("whole-order kitchen note from Waiting", () => {
  it("adds the note action to a deferred order's preview when the device can take orders", async () => {
    const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
      orders: [deferred],
    });
    await openPreview(el, paid.id);
    const row = rowOf(el, paid.id);
    expect(row.querySelector("[data-waiting-kitchen-note]")).toBeNull();
    el.canEditKitchenNote = true;
    await el.updateComplete;
    const details: unknown[] = [];
    el.addEventListener("edit-waiting-kitchen-note", (event) =>
      details.push((event as CustomEvent).detail),
    );
    row.querySelector<HTMLElement>("[data-waiting-kitchen-note]")!.click();
    expect(details).toEqual([{ id: paid.id }]);
    expect(row.querySelector(".summary")?.getAttribute("aria-expanded")).toBe("true");
  });
});

describe("A738 order item previews", () => {
  const items = [
    {
      lineId: "dish-1",
      name: "Staff soup (Large)",
      quantity: "0.375",
      note: "No salt <please>",
      extras: [
        {
          lineId: "extra-1",
          name: "Staff cheese",
          quantity: "0.75",
          unitName: { en: "kg", es: "kg" },
        },
      ],
    },
    { lineId: "dish-2", name: "Staff water", quantity: "2", note: null, extras: [] },
  ];

  it.each([
    ["en-GB", "0.375"],
    ["es-ES", "0,375"],
  ])("trims stored quantities in the deferred order preview (%s)", async (locale, fraction) => {
    const previousLocale = currentLocale();
    onTestFinished(() => setLocale(previousLocale));
    setLocale(locale);
    const paidItems = [
      {
        ...items[0]!,
        unitName: { en: "l" },
        quantity: "1.000",
        extras: [{ ...items[0]!.extras[0]!, quantity: "0.375" }],
      },
      { ...items[1]!, quantity: "2.000" },
    ];
    const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
      ready: true,
      orders: [{ ...deferred, items: paidItems }],
    });
    const row = rowOf(el, paid.id);
    expect(row.querySelector(".summary .state")?.textContent?.trim()).toBe(
      "Staff soup (Large)\u00a01\u00a0l, Staff water\u00a0×\u00a02",
    );
    const dishes = row.querySelector(".summary .dishes")!;
    expect(
      [...dishes.children].map((dish) => [dish.textContent, getComputedStyle(dish).display]),
    ).toEqual([
      ["Staff soup (Large)\u00a01\u00a0l", "inline-block"],
      ["Staff water\u00a0×\u00a02", "inline-block"],
    ]);
    await userEvent.click(row.querySelector<HTMLButtonElement>("button.summary")!);
    await el.updateComplete;
    expect(
      [...row.querySelectorAll("[data-preview-dish] > .preview-quantity")].map((cell) =>
        cell.textContent!.trim(),
      ),
    ).toEqual(["Staff soup (Large)\u00a01\u00a0l", "Staff water\u00a0×\u00a02"]);
    expect(row.querySelector("[data-preview-extra]")?.textContent?.trim()).toBe(
      `+ Staff cheese\u00a0${fraction}\u00a0kg`,
    );
  });

  it("shows the ready time beside the order and names the dishes before handover", async () => {
    const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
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
    expect(row.querySelector(".summary")?.textContent).toContain("Staff water\u00a0×\u00a02");
    expect(buttons(row)).toEqual(["Handed over"]);
  });

  it("marks deferred payment as unpaid in the Counter's Preparing row", async () => {
    const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
      orders: [deferred],
    });
    const row = rowOf(el, paid.id);
    expect(row.querySelector(".state")?.textContent?.trim()).toBe(t("counter.floor_not_paid"));
  });

  it("shows unpaid Preparing details and opens the order from the keyboard", async () => {
    const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
      orders: [{ ...sent, items }],
    });
    const row = rowOf(el, sent.id);
    expect(row.querySelector(".state")?.textContent?.trim()).toBe(
      "Staff soup (Large)\u00a0×\u00a00.375, Staff water\u00a0×\u00a02 · not paid",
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

  it("A738 toggles an order preview with extras per dish without retrieving it", async () => {
    const [soup, water] = items;
    const croquettes = {
      ...soup!,
      name: "Croquette",
      quantity: "2.000",
      extras: [
        { lineId: "cheese", name: "Staff cheese", quantity: "0.500", unitName: { en: "kg" } },
        { lineId: "lime", name: "Lime", quantity: "4.000" },
        { lineId: "sauce", name: "Sauce", quantity: "2.000" },
      ],
    };
    const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
      orders: [{ ...deferred, items: [croquettes, water!] }],
    });
    const events: unknown[] = [];
    el.addEventListener("retrieve-order", (event) => events.push(event));
    const summary = () => el.shadowRoot!.querySelector<HTMLButtonElement>("button.summary")!;
    expect(summary()).not.toBeNull();
    expect(summary().getAttribute("aria-expanded")).toBe("false");
    expect(summary().querySelector(".dishes")?.textContent).toBe(
      "Croquette\u00a0×\u00a02, Staff water\u00a0×\u00a02",
    );
    await userEvent.click(summary());
    await el.updateComplete;
    expect(summary().getAttribute("aria-expanded")).toBe("true");
    const preview = el.shadowRoot!.querySelector<HTMLElement>(".order-preview")!;
    expect(preview.hidden).toBe(false);
    expect(preview.querySelectorAll("[data-preview-dish]")).toHaveLength(2);
    expect(preview.querySelector("[data-preview-dish]")!.textContent).toContain(
      "Croquette\u00a0×\u00a02",
    );
    expect(summary().querySelector(".dishes")).toBeNull();
    expect(
      [...preview.querySelectorAll("[data-preview-extra]")].map((extra) =>
        extra.textContent?.trim(),
      ),
    ).toEqual(["+ Staff cheese\u00a00.25\u00a0kg", "+ Lime\u00a0×\u00a02", "+ Sauce"]);
    expect(preview.textContent).toContain("No salt <please>");
    expect(preview.querySelector("please")).toBeNull();
    expect(preview.id).toBe(summary().getAttribute("aria-controls"));
    await userEvent.click(summary());
    await el.updateComplete;
    expect(summary().getAttribute("aria-expanded")).toBe("false");
    expect(summary().querySelector(".dishes")?.textContent).toBe(
      "Croquette\u00a0×\u00a02, Staff water\u00a0×\u00a02",
    );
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
    const first = { ...deferred, items };
    const second = { ...deferred, id: "other-order", orderNumber: 99, items: [] };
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
    "Handed over leaves the deferred preview as it found it (expanded %s)",
    async (expanded) => {
      const { el } = await mountWidget<TillCounterWaiting>("till-counter-waiting", {
        ready: true,
        orders: [{ ...deferred, items }],
      });
      if (expanded) await openPreview(el, paid.id);
      const row = rowOf(el, paid.id);
      const calls: unknown[] = [];
      el.addEventListener("hand-over-order", (event) => calls.push((event as CustomEvent).detail));
      await userEvent.click(row.querySelector("[data-waiting-hand-over]")!);
      expect(calls).toEqual([{ id: paid.id }]);
      expect(row.querySelector("button.summary")!.getAttribute("aria-expanded")).toBe(
        String(expanded),
      );
    },
  );
});
