import { userEvent } from "vitest/browser";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { formatMoney } from "@waitron/shared";
import { countText, currentLocale, setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import { es } from "../i18n/strings.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { TillHeldOrders } from "./held-orders.js";
import type { HeldOrderSummary } from "../api/orders-api.js";
import type { FloorZone, TableParty, TableState } from "../api/floor-api.js";

const labeledOrder: HeldOrderSummary = {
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
};

const unlabeledOrder: HeldOrderSummary = {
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
};

afterEach(cleanupWidgets);

describe("till-held-orders", () => {
  it("returns focus to the chosen order's Move control and leaves focus alone if it disappeared", async () => {
    const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
      orders: [labeledOrder, unlabeledOrder],
    });
    const buttons = [...el.shadowRoot!.querySelectorAll(".move")];
    await Promise.all(
      buttons.map(
        (button) => (button as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete,
      ),
    );
    const second = buttons[1]!.shadowRoot!.querySelector("button")!;
    el.focusMove("wo-2");
    expect(second.matches(":focus")).toBe(true);
    el.focusMove("gone");
    expect(second.matches(":focus")).toBe(true);
  });

  it("returns focus to the chosen parked order's row menu on the floor", async () => {
    const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
      floor: true,
      orders: [labeledOrder, unlabeledOrder],
    });
    const menu = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
      'wt-row-actions[data-order-id="wo-2"]',
    )!;
    await menu.updateComplete;
    el.focusMove("wo-2");
    expect(el.shadowRoot!.activeElement).toBe(menu);
    expect(menu.shadowRoot!.activeElement).toBe(
      menu.shadowRoot!.querySelector('button[part="trigger"]'),
    );
  });

  describe("the numbers an order's dishes were sent to the kitchen under", () => {
    const number = (el: TillHeldOrders) =>
      el.shadowRoot!.querySelector(".summary .number")!.textContent!.replace(/\s+/g, " ").trim();

    it.each([
      ["en-GB", "#41 (was 40)"],
      ["es-ES", "#41 (antes 40)"],
    ])("follow the order's number (%s)", async (locale, text) => {
      const previousLocale = currentLocale();
      setLocale(locale);
      try {
        const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
          orders: [{ ...labeledOrder, orderNumber: 41, formerNumbers: [40] }],
        });
        expect(number(el)).toBe(text);
      } finally {
        setLocale(previousLocale);
      }
    });

    it("leave a plain number on an order that never moved", async () => {
      const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
        orders: [{ ...labeledOrder, orderNumber: 41 }],
      });
      expect(number(el)).toBe("#41");
    });
  });

  it("registers as a custom element", () => {
    expect(customElements.get("till-held-orders")).toBe(TillHeldOrders);
  });

  it("retrieves a Counter's parked order from the keyboard and keeps Discard separate", async () => {
    const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
      floor: true,
      orders: [labeledOrder],
    });
    const events: unknown[] = [];
    for (const type of ["retrieve-order", "discard-order"])
      el.addEventListener(type, (event) => events.push([type, (event as CustomEvent).detail]));

    el.shadowRoot!.querySelector<HTMLButtonElement>("button.summary")!.focus();
    await userEvent.keyboard("{Enter}{Tab}{Enter}{End}{Enter}");

    expect(events).toEqual([
      ["retrieve-order", { id: labeledOrder.id }],
      ["discard-order", { id: labeledOrder.id }],
    ]);
  });

  it("shows the empty placeholder when there are no parked orders", async () => {
    const { el } = await mountWidget<TillHeldOrders>("till-held-orders", { orders: [] });
    expect(el.shadowRoot!.querySelectorAll(".order")).toHaveLength(0);
    expect(el.shadowRoot!.querySelector('[role="status"]')?.textContent?.trim()).toBe(
      t("held.empty"),
    );
  });

  it("renders one row per parked order with its number, label, item count and total", async () => {
    const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
      orders: [labeledOrder, unlabeledOrder],
    });
    const rows = el.shadowRoot!.querySelectorAll(".order");
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain("5");
    expect(rows[0]!.textContent).toContain("Table 4");
    expect(
      [...rows[0]!.querySelectorAll("[data-count]")].map((chip) => chip.textContent!.trim()),
    ).toEqual([countText(2, "order_counts.items", "order_counts.items_one")]);
    expect(rows[0]!.textContent).toContain(formatMoney("3.00", currentLocale()));
  });

  it("shows how many items an order holds and how many are held and ready under its total, and no count beside the money", async () => {
    const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
      orders: [
        { ...labeledOrder, counts: { ordered: 6, unsent: 0, held: 2, waiting: 0, ready: 2 } },
      ],
    });
    const row = el.shadowRoot!.querySelector(".order")!;
    const chips = [...row.querySelectorAll<HTMLElement>(".counts [data-count]")];
    expect(chips.map((chip) => [chip.dataset.count, chip.textContent!.trim()])).toEqual([
      ["ordered", countText(6, "order_counts.items", "order_counts.items_one")],
      ["held", countText(2, "order_counts.held", "order_counts.held_one")],
      ["ready", countText(2, "order_counts.ready", "order_counts.ready_one")],
    ]);
    const meta = row.querySelector(".meta")!;
    expect(meta.textContent!.trim()).toBe(formatMoney("3.00", currentLocale()));
    const counts = row.querySelector(".counts")!;
    expect(meta.compareDocumentPosition(counts) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(counts.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      meta.getBoundingClientRect().bottom,
    );
  });

  it("renders an unlabelled order (label null) without crashing", async () => {
    const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
      orders: [unlabeledOrder],
    });
    const rows = el.shadowRoot!.querySelectorAll(".order");
    expect(rows).toHaveLength(1);
    expect(rows[0]!.textContent).toContain("6");
    expect(rows[0]!.textContent).toContain(formatMoney("1.50", currentLocale()));
  });

  describe("what wants attention on each order", () => {
    const ana: HeldOrderSummary = {
      ...unlabeledOrder,
      id: "wo-7",
      orderNumber: 7,
      label: "Ana",
      counts: { ordered: 4, unsent: 0, held: 0, waiting: 1, ready: 3 },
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
            {
              stationId: "kitchen",
              stationName: "Kitchen",
              count: 1,
              oldestReadyAt: null,
              readyWarningAfterMinutes: 3,
            },
          ],
        },
        { kind: "long_wait", band: "overdue" },
      ],
    };
    const chips = (row: Element) =>
      [...row.querySelectorAll("[data-chip]")].map((chip) => chip.textContent!.trim());
    const rowOf = (el: TillHeldOrders, number: number) =>
      [...el.shadowRoot!.querySelectorAll(".order")].find((row) =>
        row.querySelector(".number")!.textContent!.includes(`#${number}`),
      )!;

    beforeEach(() => setLocale("en"));
    afterEach(() => setLocale("en"));

    it("shows a counter tab with no table by its label, with its signals", async () => {
      const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
        orders: [labeledOrder, ana],
      });
      const row = rowOf(el, 7);
      expect(row.querySelector(".label")!.textContent!.trim()).toBe("Ana");
      expect(chips(row)).toEqual(["Overdue"]);
      expect(row.querySelector('[data-count="ready"]')!.textContent!.trim()).toBe(
        countText(3, "order_counts.ready", "order_counts.ready_one"),
      );
      expect(chips(rowOf(el, 5))).toEqual([]);
    });

    it("shows an order with no label by its number, with its signals", async () => {
      const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
        orders: [{ ...ana, label: null, signals: [{ kind: "long_wait", band: "forgotten" }] }],
      });
      const row = rowOf(el, 7);
      expect(row.querySelector(".label")).toBeNull();
      expect(chips(row)).toEqual(["Forgotten"]);
    });

    it("says them in Spanish", async () => {
      setLocale("es");
      const { el } = await mountWidget<TillHeldOrders>("till-held-orders", { orders: [ana] });
      const row = rowOf(el, 7);
      expect(chips(row)).toEqual([es["signal.wait_overdue"]]);
      expect(row.querySelector('[data-count="ready"]')!.textContent!.trim()).toBe(
        countText(3, "order_counts.ready", "order_counts.ready_one"),
      );
    });

    it("says a single ready item in the Spanish singular", async () => {
      setLocale("es");
      const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
        orders: [{ ...ana, counts: { ...ana.counts, ready: 1 } }],
      });
      expect(rowOf(el, 7).querySelector('[data-count="ready"]')!.textContent!.trim()).toBe(
        es["order_counts.ready_one"],
      );
    });
  });

  it("a Retrieve control emits a composed retrieve-order carrying its own id", async () => {
    const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
      orders: [labeledOrder, unlabeledOrder],
    });
    let captured: CustomEvent<{ id: string }> | undefined;
    el.addEventListener("retrieve-order", (event) => {
      captured = event as CustomEvent<{ id: string }>;
    });
    el.shadowRoot!.querySelectorAll<HTMLElement>("wt-button.retrieve")[1]!.click();
    expect(captured).toBeInstanceOf(CustomEvent);
    expect(captured!.composed).toBe(true);
    expect(captured!.detail).toEqual({ id: "wo-2" });
  });

  it("a Discard control emits a composed discard-order carrying its own id", async () => {
    const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
      orders: [labeledOrder, unlabeledOrder],
    });
    let captured: CustomEvent<{ id: string }> | undefined;
    el.addEventListener("discard-order", (event) => {
      captured = event as CustomEvent<{ id: string }>;
    });
    el.shadowRoot!.querySelectorAll<HTMLElement>("wt-button.discard")[0]!.click();
    expect(captured).toBeInstanceOf(CustomEvent);
    expect(captured!.composed).toBe(true);
    expect(captured!.detail).toEqual({ id: "wo-1" });
  });

  it("labels its Retrieve/Discard controls with the localised actions", async () => {
    const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
      orders: [labeledOrder],
    });
    expect(el.shadowRoot!.querySelector("wt-button.retrieve")!.textContent).toContain(
      t("held.retrieve"),
    );
    expect(el.shadowRoot!.querySelector("wt-button.discard")!.textContent).toContain(
      t("held.discard"),
    );
  });

  it("gives each Retrieve/Discard control an order-specific accessible name", async () => {
    const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
      orders: [labeledOrder, unlabeledOrder],
    });
    const retrieves = el.shadowRoot!.querySelectorAll("wt-button.retrieve");
    const discards = el.shadowRoot!.querySelectorAll("wt-button.discard");
    expect(retrieves[0]!.getAttribute("aria-label")).toBe(`${t("held.retrieve")} #5 Table 4`);
    expect(discards[0]!.getAttribute("aria-label")).toBe(`${t("held.discard")} #5 Table 4`);
    expect(retrieves[1]!.getAttribute("aria-label")).toBe(`${t("held.retrieve")} #6`);
    expect(discards[1]!.getAttribute("aria-label")).toBe(`${t("held.discard")} #6`);
  });
});

describe("A803 a table bill's number and name in the parked list", () => {
  const tableBill: HeldOrderSummary = {
    ...labeledOrder,
    id: "wo-3",
    orderNumber: 7,
    label: null,
    tableLabel: "4",
    partyId: "party-1",
    billNumber: 3,
    billName: "Sam",
  };
  const label = (el: TillHeldOrders) =>
    [...el.shadowRoot!.querySelectorAll(".summary .label")].map((span) => span.textContent);

  it.each([
    ["en-GB", ["4 · Bill 3 · Sam", "4 · Bill 1", "Table 4"]],
    ["es-ES", ["4 · Cuenta 3 · Sam", "4 · Cuenta 1", "Table 4"]],
  ])(
    "names a table bill as the table screen does, and a counter order by its label (%s)",
    async (locale, labels) => {
      const previousLocale = currentLocale();
      setLocale(locale);
      try {
        const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
          orders: [
            tableBill,
            { ...tableBill, id: "wo-4", billNumber: 1, billName: null },
            labeledOrder,
          ],
        });
        expect(label(el)).toEqual(labels);
      } finally {
        setLocale(previousLocale);
      }
    },
  );

  it("names a table bill stored with no number as the table screen does", async () => {
    const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
      orders: [{ ...tableBill, billNumber: null }],
    });
    expect(label(el)).toEqual(["4 · Bill · Sam"]);
  });

  it("gives Retrieve and Discard the bill's number and name", async () => {
    const { el } = await mountWidget<TillHeldOrders>("till-held-orders", { orders: [tableBill] });
    expect(el.shadowRoot!.querySelector("wt-button.retrieve")!.getAttribute("aria-label")).toBe(
      `${t("held.retrieve")} #7 4 · Bill 3 · Sam`,
    );
    expect(el.shadowRoot!.querySelector("wt-button.discard")!.getAttribute("aria-label")).toBe(
      `${t("held.discard")} #7 4 · Bill 3 · Sam`,
    );
  });
});

describe("till-held-orders: a narrow card", () => {
  it("keeps each order's count, total and what it still owes on one line at a phone's width, with the controls below", async () => {
    const partlyPaid = { ...labeledOrder, outstanding: "1.00", hasPayments: true };
    const { el, host } = await mountWidget<TillHeldOrders>("till-held-orders", {
      orders: [partlyPaid, unlabeledOrder],
    });
    host.style.width = "333px";
    await el.updateComplete;

    for (const meta of el.shadowRoot!.querySelectorAll<HTMLElement>(".meta")) {
      const range = document.createRange();
      range.selectNodeContents(meta);
      const lines = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
      expect(lines.size, meta.textContent!).toBe(1);
    }
  });

  it("wraps each order's counts inside its row at 320px wide", async () => {
    const busy = {
      ...labeledOrder,
      outstanding: "1.00",
      hasPayments: true,
      counts: { ordered: 128, unsent: 12, held: 34, waiting: 56, ready: 78 },
    };
    const { el, host } = await mountWidget<TillHeldOrders>("till-held-orders", {
      orders: [busy, unlabeledOrder],
    });
    host.style.width = "320px";
    await el.updateComplete;

    const edge = host.getBoundingClientRect().right;
    const counts = el.shadowRoot!.querySelector<HTMLElement>(".counts")!;
    const chips = [...counts.querySelectorAll<HTMLElement>("[data-count]")];
    expect(chips).toHaveLength(5);
    expect(
      new Set(chips.map((chip) => Math.round(chip.getBoundingClientRect().top))).size,
    ).toBeGreaterThan(1);
    for (const chip of chips)
      expect(chip.getBoundingClientRect().right, chip.dataset.count).toBeLessThanOrEqual(edge);
  });

  it.each([320, 110])(
    "keeps each order's controls clear of its summary at %ipx wide",
    async (width) => {
      const partlyPaid = {
        ...labeledOrder,
        outstanding: "1.00",
        hasPayments: true,
        counts: { ordered: 128, unsent: 12, held: 34, waiting: 56, ready: 78 },
      };
      const { el, host } = await mountWidget<TillHeldOrders>("till-held-orders", {
        orders: [partlyPaid, unlabeledOrder],
      });
      host.style.width = `${width}px`;
      await el.updateComplete;

      expect(
        el.shadowRoot!.querySelectorAll(".order")[0]!.querySelectorAll("[data-count]"),
      ).toHaveLength(5);
      for (const order of el.shadowRoot!.querySelectorAll<HTMLElement>(".order")) {
        const parts = [
          ["the summary", order.querySelector(".summary")!],
          ...[...order.querySelectorAll<HTMLElement>("[data-count]")].map(
            (chip) => [`the ${chip.dataset.count} count`, chip] as const,
          ),
        ] as const;
        for (const [name, part] of parts) {
          const summary = part.getBoundingClientRect();
          for (const control of order.querySelectorAll("wt-button")) {
            const box = control.getBoundingClientRect();
            const apart =
              box.left >= summary.right ||
              box.right <= summary.left ||
              box.top >= summary.bottom ||
              box.bottom <= summary.top;
            expect(apart, `${control.className} overlaps ${name}`).toBe(true);
          }
        }
      }
    },
  );
});

describe("till-held-orders: moving a counter order to a table", () => {
  beforeEach(() => setLocale("en"));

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
  const luis: TableParty = {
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
  };
  const tables = [
    tableRow("t7", "Table 7", { state: "open-tab", condition: "held", party: luis }),
    tableRow("t6", "Table 6", { condition: "needs_clearing" }),
    tableRow("t9", "Table 9"),
  ];
  const partyBill: HeldOrderSummary = {
    ...labeledOrder,
    id: "wo-7",
    orderNumber: 7,
    partyId: "v7",
  };

  const moveButtons = (el: TillHeldOrders) => [
    ...el.shadowRoot!.querySelectorAll<HTMLElement>("wt-button.move"),
  ];
  const picker = (el: TillHeldOrders) =>
    el.shadowRoot!.querySelector<HTMLElement & { heading: string; open: boolean }>(
      "[data-table-picker]",
    );
  const target = (el: TillHeldOrders, id: string) =>
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-choice-tile"]>(
      `wt-choice-tile[data-target="${id}"]`,
    );
  async function drawnPart(tile: HTMLElementTagNameMap["wt-choice-tile"], part: string) {
    await tile.updateComplete;
    return tile.shadowRoot!.querySelector(`[part=${part}]`)!.textContent!.trim();
  }
  function heard(el: TillHeldOrders, type: string): unknown[] {
    const details: unknown[] = [];
    el.addEventListener(type, (event) => {
      expect((event as CustomEvent).bubbles && (event as CustomEvent).composed).toBe(true);
      details.push((event as CustomEvent).detail);
    });
    return details;
  }
  async function openPicker(el: TillHeldOrders, index = 0): Promise<void> {
    moveButtons(el)[index]!.click();
    await el.updateComplete;
  }

  it("offers Move to table on a counter order, and not on a party's bill listed beside it", async () => {
    const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
      orders: [labeledOrder, partyBill],
      tables,
    });

    const moves = moveButtons(el);
    expect(moves).toHaveLength(1);
    expect(moves[0]!.textContent!.trim()).toBe(t("held.move_to_table"));
    expect(moves[0]!.getAttribute("aria-label")).toBe(`${t("held.move_to_table")} #5 Table 4`);
  });

  it("says what a partly paid order still owes", async () => {
    const partlyPaid = { ...labeledOrder, outstanding: "1.00", hasPayments: true };
    const { el } = await mountWidget<TillHeldOrders>("till-held-orders", { orders: [partlyPaid] });

    expect(el.shadowRoot!.querySelector(".order")!.textContent).toContain(
      t("table.bill_to_pay").replace("{amount}", formatMoney("1.00", currentLocale())),
    );
  });

  it("says nothing is left to pay on an order paid over its total", async () => {
    const overpaid = { ...labeledOrder, outstanding: "-5.00", hasPayments: true };
    const { el } = await mountWidget<TillHeldOrders>("till-held-orders", { orders: [overpaid] });

    expect(el.shadowRoot!.querySelector(".order")!.textContent).toContain(
      t("table.bill_to_pay").replace("{amount}", formatMoney("0.00", currentLocale())),
    );
  });

  it("asks the app for the floor, and lists every table with its condition under the order it moves", async () => {
    const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
      orders: [labeledOrder],
      tables,
    });
    const opened = heard(el, "move-held-order-open");

    await openPicker(el);

    expect(opened).toEqual([null]);
    expect(picker(el)!.heading).toBe(t("table.move_bill_heading").replace("{bill}", "#5 Table 4"));
    expect(
      [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-target]")].map(
        (row) => row.dataset.target,
      ),
    ).toEqual(["t6", "t7", "t9"]);
    expect(await drawnPart(target(el, "t9")!, "hint")).toBe(t("floor.free"));
    expect(await drawnPart(target(el, "t7")!, "hint")).toBe(
      t("table.held_by").replace("{party}", "Luis"),
    );
    expect(target(el, "t6")!.disabled).toBe(true);
    expect(await drawnPart(target(el, "t6")!, "hint")).toBe(t("floor.needs_clearing"));
    expect(el.shadowRoot!.querySelector("[data-target-reason]")).toBeNull();
    expect(el.shadowRoot!.textContent).not.toContain(codeMessage("table.needs_clearing"));
  });

  it.each(["prepay", "ticket_then_pay", null] as const)(
    "leaves free tables in a %s area out of Move to table, keeping seated parties and table service",
    async (serviceMode) => {
      const zone: FloorZone = {
        id: "z1",
        name: "Counter",
        displayOrder: 0,
        active: true,
        closesAt: null,
        closed: false,
        hasPlan: true,
        layoutSetName: null,
        layoutDue: null,
        serviceMode,
      };
      const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
        orders: [labeledOrder],
        zones: [zone, { ...zone, id: "dining", serviceMode: "table_tab" }],
        tables: [
          tableRow("free-counter", "1"),
          tableRow("seated-counter", "2", { party: luis, condition: "held" }),
          tableRow("free-dining", "3", { zoneId: "dining" }),
          tableRow("unknown-area", "4", { zoneId: "unknown" }),
        ],
      });

      await openPicker(el);

      expect(
        [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-target]")].map(
          (row) => row.dataset.target,
        ),
      ).toEqual(["seated-counter", "free-dining", "unknown-area"]);
      const moved = heard(el, "move-held-order");
      target(el, "free-dining")!.click();
      await el.updateComplete;
      expect(moved).toEqual([
        {
          orderId: labeledOrder.id,
          tableId: "free-dining",
          seated: null,
        },
      ]);
    },
  );

  it.each([
    ["another area", "bar"],
    ["no area", null],
    ["the closed area itself", "terrace"],
  ])(
    "includes a closed area's tables in Move to table for an order parked in %s",
    async (_, parkedIn) => {
      const area = (id: string, closed: boolean): FloorZone => ({
        id,
        name: id,
        displayOrder: 0,
        active: true,
        closesAt: null,
        closed,
        hasPlan: true,
        layoutSetName: null,
        layoutDue: null,
        serviceMode: "table_tab",
      });
      const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
        orders: [{ ...labeledOrder, zoneId: parkedIn }],
        zones: [area("bar", false), area("dining", false), area("terrace", true)],
        tables: [
          tableRow("closed-free", "1", { zoneId: "terrace" }),
          tableRow("closed-seated", "2", { zoneId: "terrace", party: luis, condition: "held" }),
          tableRow("open-free", "3", { zoneId: "dining" }),
        ],
      });

      await openPicker(el);

      expect(
        [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-target]")].map(
          (row) => row.dataset.target,
        ),
      ).toEqual(["closed-free", "closed-seated", "open-free"]);
    },
  );

  it("lists the tables in number order, whatever order the floor sends them in", async () => {
    const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
      orders: [labeledOrder],
      tables: [tableRow("t1", "T1"), tableRow("t10", "T10"), tableRow("t2", "T2")],
    });

    await openPicker(el);

    expect(
      [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-target]")].map(
        (row) => row.dataset.target,
      ),
    ).toEqual(["t1", "t2", "t10"]);
  });

  it("lists the tables in the order of the names they show for today", async () => {
    const named = (name: string) => ({
      placement: null,
      seats: 2,
      fixed: false,
      takenOff: false,
      joinId: null,
      joinSeats: null,
      zoneRevision: 0,
      name,
    });
    const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
      orders: [labeledOrder],
      tables: [
        tableRow("t1", "T1", { today: named("Zinc") }),
        tableRow("t2", "T2", { today: named("Arch") }),
      ],
    });

    await openPicker(el);

    expect(
      await Promise.all(
        [
          ...el.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-choice-tile"]>(
            "wt-choice-tile[data-target]",
          ),
        ].map(async (row) => [row.dataset.target, await drawnPart(row, "label")]),
      ),
    ).toEqual([
      ["t2", "Arch"],
      ["t1", "Zinc"],
    ]);
  });

  it("Move to table lists real tables under their own ids", async () => {
    const spare = () => ({
      placement: null,
      seats: 2,
      fixed: false,
      takenOff: false,
      joinId: null,
      joinSeats: null,
      zoneRevision: 0,
    });
    const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
      orders: [labeledOrder],
      tables: [
        tableRow("c3", "Counter 3", { today: spare() }),
        tableRow("c4", "Counter 4", { today: spare() }),
        tableRow("c5", "Counter 5", { today: spare() }),
        tableRow("long", "Long table"),
        tableRow("stool-2", "Stool 2", { today: spare() }),
      ],
    });

    await openPicker(el);

    expect(
      [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-target]")].map(
        (row) => row.dataset.target,
      ),
    ).toEqual(["c3", "c4", "c5", "long", "stool-2"]);
  });

  it("Move to table lists a table that needs moving but cannot pick it, showing only its state", async () => {
    const onMap = (needsMoving: boolean) => ({
      placement: { x: 0, y: 0, width: 2, height: 2, shape: "round" as const, rotation: 0 },
      seats: 2,
      fixed: false,
      takenOff: false,
      joinId: null,
      joinSeats: null,
      zoneRevision: 0,
      needsMoving,
    });
    const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
      orders: [labeledOrder],
      tables: [
        tableRow("t1", "Table 1", { today: onMap(true) }),
        tableRow("t2", "Table 2", { today: onMap(false) }),
      ],
    });
    const moved = heard(el, "move-held-order");

    await openPicker(el);

    expect(
      [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-target]")].map(
        (row) => row.dataset.target,
      ),
    ).toEqual(["t1", "t2"]);
    expect(await drawnPart(target(el, "t1")!, "hint")).toBe(t("floor.needs_moving"));
    expect(target(el, "t1")!.disabled).toBe(true);
    expect(el.shadowRoot!.querySelector("[data-target-reason]")).toBeNull();
    expect(el.shadowRoot!.textContent).not.toContain(codeMessage("table.needs_moving"));
    target(el, "t1")!.click();
    await el.updateComplete;
    expect(moved).toEqual([]);
    expect(target(el, "t2")!.disabled).toBe(false);
  });

  it("says so when the floor lists no table", async () => {
    const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
      orders: [labeledOrder],
      tables: [],
    });

    await openPicker(el);

    expect(picker(el)!.querySelector('[role="status"]')?.textContent?.trim()).toBe(
      t("held.no_tables"),
    );
  });

  it("sends a seated table's move only once ready, and ignores readiness after cancelling the picker", async () => {
    const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
      orders: [labeledOrder],
      tables,
    });
    const moved = heard(el, "move-held-order");
    let ready!: () => void;
    let prompt!: object;
    el.addEventListener("held-relocation-open", (raw) => {
      const event = raw as CustomEvent<{ ready: () => void; prompt: object }>;
      event.preventDefault();
      ready = event.detail.ready;
      prompt = event.detail.prompt;
    });
    await openPicker(el);
    target(el, "t7")!.click();
    await el.updateComplete;
    expect(moved).toEqual([]);
    expect(ready).toBeTypeOf("function");
    el.shadowRoot!.querySelector<HTMLElement>("[data-picker-cancel]")!.click();
    await el.updateComplete;
    ready();
    await el.updateComplete;
    expect(moved).toEqual([]);
    await openPicker(el);
    target(el, "t7")!.click();
    await el.updateComplete;
    ready();
    await el.updateComplete;
    expect(moved).toEqual([
      {
        orderId: "wo-1",
        tableId: "t7",
        seated: { id: "v7", revision: 9 },
        prompt,
      },
    ]);
  });

  it("moves the order to a free table at once, and a table needing clearing sends nothing", async () => {
    const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
      orders: [labeledOrder],
      tables,
    });
    const moved = heard(el, "move-held-order");
    await openPicker(el);

    target(el, "t6")!.click();
    await el.updateComplete;
    target(el, "t9")!.click();
    await el.updateComplete;

    expect(moved).toEqual([{ orderId: "wo-1", tableId: "t9", seated: null }]);
    expect(picker(el)).toBeNull();
  });

  it("moves the order to a seated table at once, sending who the picker showed seated there", async () => {
    const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
      orders: [labeledOrder],
      tables,
    });
    const moved = heard(el, "move-held-order");
    await openPicker(el);

    target(el, "t7")!.click();
    await el.updateComplete;

    expect(moved).toEqual([{ orderId: "wo-1", tableId: "t7", seated: { id: "v7", revision: 9 } }]);
    expect(picker(el)).toBeNull();
  });

  it("sends the party the picker showed once ready, though the floor read since seats another there", async () => {
    const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
      orders: [labeledOrder],
      tables,
    });
    const moved = heard(el, "move-held-order");
    let ready!: () => void;
    let prompt!: object;
    el.addEventListener("held-relocation-open", (raw) => {
      const event = raw as CustomEvent<{ ready: () => void; prompt: object }>;
      event.preventDefault();
      ready = event.detail.ready;
      prompt = event.detail.prompt;
    });
    await openPicker(el);
    target(el, "t7")!.click();
    await el.updateComplete;
    expect(moved).toEqual([]);
    const pedro = { ...luis, id: "v8", revision: 2, name: "Pedro", displayName: "Pedro" };
    el.tables = [{ ...tables[0]!, party: pedro }, tables[1]!, tables[2]!];
    await el.updateComplete;
    ready();
    await el.updateComplete;

    expect(moved).toEqual([
      { orderId: "wo-1", tableId: "t7", seated: { id: "v7", revision: 9 }, prompt },
    ]);
  });

  it("closes the picker, sending nothing, when its dialog is dismissed", async () => {
    const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
      orders: [labeledOrder],
      tables,
    });
    const moved = heard(el, "move-held-order");
    await openPicker(el);

    picker(el)!.dispatchEvent(new CustomEvent("wt-close"));
    await el.updateComplete;

    expect(picker(el)).toBeNull();
    expect(moved).toEqual([]);
  });

  it("Cancel in the list of tables closes it and sends nothing", async () => {
    const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
      orders: [labeledOrder],
      tables,
    });
    const moved = heard(el, "move-held-order");
    await openPicker(el);

    const cancel =
      picker(el)!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-picker-cancel]")!;
    expect(cancel.variant).toBe("secondary");
    cancel.click();
    await el.updateComplete;

    expect(picker(el)).toBeNull();
    expect(moved).toEqual([]);
  });

  describe("A803 no merge question", () => {
    const dialogs = (el: TillHeldOrders) =>
      [...el.shadowRoot!.querySelectorAll("*")]
        .map((node) => node.localName)
        .filter((name) => /^till-.+-dialog$/.test(name));

    it("moves the order to a seated table at once, sending no bills and drawing no dialog", async () => {
      const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
        orders: [labeledOrder],
        tables,
      });
      const moved = heard(el, "move-held-order");
      await openPicker(el);

      target(el, "t7")!.click();
      await el.updateComplete;

      expect(moved).toEqual([
        { orderId: "wo-1", tableId: "t7", seated: { id: "v7", revision: 9 } },
      ]);
      expect(picker(el)).toBeNull();
      expect(dialogs(el)).toEqual([]);
    });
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
  it("A738 toggles an order preview without retrieving it", async () => {
    const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
      orders: [{ ...labeledOrder, items }],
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
    const first = { ...labeledOrder, items };
    const second = { ...labeledOrder, id: "other-order", orderNumber: 99, items: [] };
    const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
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
    "A738 row action retrieve-order does not toggle its preview (expanded %s)",
    async (expanded) => {
      const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
        orders: [{ ...labeledOrder, items }],
      });
      const summary = el.shadowRoot!.querySelector<HTMLButtonElement>("button.summary")!;
      expect(summary).not.toBeNull();
      if (expanded) {
        await userEvent.click(summary);
        await el.updateComplete;
      }
      const calls: unknown[] = [];
      el.addEventListener("retrieve-order", (event) => calls.push((event as CustomEvent).detail));
      await userEvent.click(
        el.shadowRoot!.querySelector(".retrieve")!.shadowRoot!.querySelector("button")!,
      );
      await el.updateComplete;
      expect(calls).toEqual([{ id: labeledOrder.id }]);
      expect(summary.getAttribute("aria-expanded")).toBe(String(expanded));
    },
  );
  it.each([false, true])(
    "A738 row action discard-order does not toggle its preview (expanded %s)",
    async (expanded) => {
      const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
        orders: [{ ...labeledOrder, items }],
      });
      const summary = el.shadowRoot!.querySelector<HTMLButtonElement>("button.summary")!;
      expect(summary).not.toBeNull();
      if (expanded) {
        await userEvent.click(summary);
        await el.updateComplete;
      }
      const calls: unknown[] = [];
      el.addEventListener("discard-order", (event) => calls.push((event as CustomEvent).detail));
      await userEvent.click(
        el.shadowRoot!.querySelector(".discard")!.shadowRoot!.querySelector("button")!,
      );
      await el.updateComplete;
      expect(calls).toEqual([{ id: labeledOrder.id }]);
      expect(summary.getAttribute("aria-expanded")).toBe(String(expanded));
    },
  );
  it.each([false, true])(
    "A738 row action move-held-order-open does not toggle its preview (expanded %s)",
    async (expanded) => {
      const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
        orders: [{ ...labeledOrder, items }],
      });
      const summary = el.shadowRoot!.querySelector<HTMLButtonElement>("button.summary")!;
      expect(summary).not.toBeNull();
      if (expanded) {
        await userEvent.click(summary);
        await el.updateComplete;
      }
      const calls: unknown[] = [];
      el.addEventListener("move-held-order-open", (event) =>
        calls.push((event as CustomEvent).detail),
      );
      await userEvent.click(
        el.shadowRoot!.querySelector(".move")!.shadowRoot!.querySelector("button")!,
      );
      await el.updateComplete;
      expect(calls).toEqual([null]);
      expect(summary.getAttribute("aria-expanded")).toBe(String(expanded));
    },
  );
});
