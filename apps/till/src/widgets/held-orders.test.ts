import { userEvent } from "vitest/browser";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { formatMoney } from "@waitron/shared";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { catalanOrderEntry } from "../i18n/strings/order.js";
import { codeMessage } from "../i18n/codes.js";
import { es } from "../i18n/strings.js";
import {
  cleanupWidgets,
  expectLoneActionAtLeft,
  mountWidget,
  pageAt,
  resetPage,
  sizeActionsAsTheTill,
  usePhoneFont,
} from "./test-helpers.js";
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
  it.each(["ca-ES", "ca-ES-valencia"])("offers the parked order actions in %s", async (locale) => {
    const previous = currentLocale();
    setLocale(locale);
    try {
      const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
        orders: [labeledOrder],
      });
      const actions = [...el.shadowRoot!.querySelectorAll('[role="menuitem"]')];
      expect(actions.map((action) => action.textContent!.trim())).toEqual([
        catalanOrderEntry["held.move_to_table"],
        catalanOrderEntry["held.discard"],
      ]);
    } finally {
      setLocale(previous);
    }
  });

  it("returns focus to the chosen parked order's row menu on the floor", async () => {
    const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
      orders: [labeledOrder, unlabeledOrder],
    });
    const menu = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
      'wt-row-actions[data-order-id="wo-2"]',
    )!;
    await menu.updateComplete;
    el.focusMove("wo-2");
    expect(el.shadowRoot!.activeElement).toBe(menu);
    const trigger = menu.shadowRoot!.querySelector('button[part="trigger"]');
    expect(menu.shadowRoot!.activeElement).toBe(trigger);
    el.focusMove("gone");
    expect(menu.shadowRoot!.activeElement).toBe(trigger);
  });

  describe("the numbers an order's dishes were sent to the kitchen under", () => {
    const number = (el: TillHeldOrders) =>
      el
        .shadowRoot!.querySelector("wt-choice-tile")!
        .shadowRoot!.querySelector('[part="label"]')!
        .textContent!.replace(/\s+/g, " ")
        .trim();

    const regionalNumber = catalanOrderEntry["find_page.order_number"].replace("{number}", "41");
    const regionalFormer = catalanOrderEntry["order.was_numbers"].replace("{numbers}", "40");

    it.each([
      ["en-GB", "No. 41 (was 40)"],
      ["es-ES", "N.º 41 (antes 40)"],
      ["ca-ES", `${regionalNumber} ${regionalFormer}`],
      ["ca-ES-valencia", `${regionalNumber} ${regionalFormer}`],
    ])("follow the order's number (%s)", async (locale, text) => {
      const previousLocale = currentLocale();
      setLocale(locale);
      try {
        const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
          orders: [{ ...labeledOrder, label: null, orderNumber: 41, formerNumbers: [40] }],
        });
        expect(number(el)).toBe(text);
      } finally {
        setLocale(previousLocale);
      }
    });

    it("leave a plain number on an order that never moved", async () => {
      const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
        orders: [{ ...labeledOrder, label: null, orderNumber: 41 }],
      });
      expect(number(el)).toBe("No. 41");
    });
  });

  it("registers as a custom element", () => {
    expect(customElements.get("till-held-orders")).toBe(TillHeldOrders);
  });

  it("retrieves a Counter's parked order from the keyboard and keeps Discard separate", async () => {
    const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
      orders: [labeledOrder],
    });
    const events: unknown[] = [];
    for (const type of ["retrieve-order", "discard-order"])
      el.addEventListener(type, (event) => events.push([type, (event as CustomEvent).detail]));

    el.shadowRoot!.querySelector("wt-choice-tile")!.shadowRoot!.querySelector("button")!.focus();
    await userEvent.keyboard("{Enter}{Tab}{Enter}{End}{Enter}");

    expect(events).toEqual([
      ["retrieve-order", { id: labeledOrder.id }],
      ["discard-order", { id: labeledOrder.id }],
    ]);
  });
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
  async function openPicker(el: TillHeldOrders): Promise<void> {
    el.shadowRoot!.querySelector<HTMLButtonElement>("wt-row-actions [data-row-choice]")!.click();
    await el.updateComplete;
  }

  it("says what a partly paid order still owes", async () => {
    const partlyPaid = { ...labeledOrder, outstanding: "1.00", hasPayments: true };
    const { el } = await mountWidget<TillHeldOrders>("till-held-orders", { orders: [partlyPaid] });

    expect(
      el.shadowRoot!.querySelector("wt-choice-tile")!.shadowRoot!.querySelector('[part="hint"]')!
        .textContent,
    ).toContain(t("table.bill_to_pay").replace("{amount}", formatMoney("1.00", currentLocale())));
  });

  it("shows how much was overpaid on a parked order", async () => {
    const overpaid = { ...labeledOrder, outstanding: "-5.00", hasPayments: true };
    const { el } = await mountWidget<TillHeldOrders>("till-held-orders", { orders: [overpaid] });

    expect(
      el.shadowRoot!.querySelector("wt-choice-tile")!.shadowRoot!.querySelector('[part="hint"]')!
        .textContent,
    ).toContain(`${t("bill_pay.overpaid")} ${formatMoney("5.00", currentLocale())}`);
  });

  it("asks the app for the floor, and lists every table with its condition under the order it moves", async () => {
    const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
      orders: [{ ...labeledOrder, tableLabel: "Terrace 4" }],
      tables,
    });
    const opened = heard(el, "move-held-order-open");

    await openPicker(el);

    expect(opened).toEqual([null]);
    expect(picker(el)!.heading).toBe(
      t("table.move_bill_heading").replace("{bill}", "No. 5 · Terrace 4"),
    );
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
      ).toEqual(["open-free", "closed-free", "closed-seated"]);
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

  it.each([390, 1024])(
    "puts the list of tables' lone Cancelar at the window's left on the shared row, at %i px",
    async (width) => {
      onTestFinished(resetPage);
      onTestFinished(() => setLocale("en"));
      await usePhoneFont();
      setLocale("es");
      await pageAt(width, 844);
      const { el } = await mountWidget<TillHeldOrders>("till-held-orders", {
        orders: [labeledOrder],
        tables,
      });
      await openPicker(el);
      sizeActionsAsTheTill(el);
      const row = picker(el)!.querySelector('wt-form-actions[slot="footer"]')!;
      expect(row).not.toBeNull();
      await vi.waitFor(() => expectLoneActionAtLeft(row, es["action.cancel"]), 5_000);
      expect(row.querySelector('[slot="cancel"]')).toBe(row.querySelector("wt-button"));
    },
  );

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
