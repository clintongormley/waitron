import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { decimal, formatMoney } from "@waitron/shared";
import type { BillBalance } from "../api/payments-api.js";
import type { TabLine } from "../api/kitchen-api.js";
import { currentLocale, fill, setLocale, t } from "../i18n/t.js";
import { tabLinePortionKey } from "../state/portion-groups.js";
import { pickGroups, pickRows, type PickRow, type Picks } from "../state/portion-selection.js";
import type { WtButton } from "@waitron/ui";
import {
  cleanupWidgets,
  drawnLines,
  loadPhoneFont,
  mountWidget,
  PHONE_FONT,
  textRects,
} from "./test-helpers.js";
import { TillPortionPicker } from "./portion-picker.js";

function line(id: string, lineNo: number, over: Partial<TabLine> = {}): TabLine {
  return {
    customerName: "Customer name",
    id,
    lineNo,
    stationId: "bar",
    changesAfterSending: null,
    movable: true,
    name: "Beer",
    productId: "beer",
    parentProductId: null,
    parentLineNo: null,
    quantity: "1.000",
    priceQuantity: "1.000",
    unitPrecision: 0,
    unitPriceGross: "5.00",
    servedAt: null,
    courseId: null,
    sentAt: null,
    firedAt: null,
    state: null,
    groupId: null,
    note: null,
    listId: null,
    menuItemId: "offer-beer",
    portion: true,
    ...over,
  };
}

function dish(id: string, lineNo: number, name: string, price: string): TabLine {
  return line(id, lineNo, { name, productId: name, menuItemId: name, unitPriceGross: price });
}

function balance(total: string, received: string, reserved = "0.00"): BillBalance {
  return {
    workingOrderId: "bill-1",
    revision: 0,
    status: "open",
    total,
    received,
    reserved,
    outstanding: "0.00",
    tips: "0.00",
    payments: [],
  };
}

function rowsOf(lines: readonly TabLine[], paid: BillBalance | null, picks: Picks): PickRow[] {
  const keyOf = (row: TabLine) => tabLinePortionKey(row, lines);
  return pickRows(pickGroups(lines, keyOf, paid), picks);
}

const BEERS = [line("c1", 1), line("c2", 2), line("c3", 3), line("c4", 4)];
const money = (amount: string) => formatMoney(decimal(amount), currentLocale());
const nameOf = (dish: TabLine) => dish.name ?? "";

/** Mounts the picker and plays the screen's part: each emitted pick set is redrawn. */
async function picker(lines: readonly TabLine[], paid: BillBalance | null = null, picks?: Picks) {
  const start = picks ?? new Set<string>();
  const { el, host } = await mountWidget<TillPortionPicker>("till-portion-picker", {
    rows: rowsOf(lines, paid, start),
    picks: start,
    nameOf,
    money,
  });
  const emitted: CustomEvent<{ picks: string[] }>[] = [];
  el.addEventListener("portion-picks", (event) => {
    const picked = event as CustomEvent<{ picks: string[] }>;
    emitted.push(picked);
    const next = new Set(picked.detail.picks);
    el.picks = next;
    el.rows = rowsOf(lines, paid, next);
  });
  return { el, host, emitted, last: () => emitted.at(-1)?.detail.picks };
}

const q = <T extends Element>(el: TillPortionPicker, selector: string) =>
  el.shadowRoot!.querySelector<T>(selector);
const tick = (el: TillPortionPicker, id: string) =>
  q<HTMLInputElement>(el, `input[type="checkbox"][data-pick="${id}"]`)!;
const dec = (el: TillPortionPicker, id: string) => q<HTMLElement>(el, `[data-pick-dec="${id}"]`);
const inc = (el: TillPortionPicker, id: string) => q<HTMLElement>(el, `[data-pick-inc="${id}"]`);
const disabled = (button: HTMLElement | null) => button?.hasAttribute("disabled") ?? null;

afterEach(cleanupWidgets);

describe("till-portion-picker", () => {
  it("shows a fresh read's corrected quantity and describes its limit on the stepper", async () => {
    const lines = BEERS.slice(0, 2);
    const { el } = await picker(lines, null, new Set(["c1"]));
    el.setAttribute("mode", "quantity");
    await el.updateComplete;
    const stepper = el.shadowRoot!.querySelector("wt-stepper")!;
    const plus = stepper.shadowRoot!.querySelector<HTMLButtonElement>('[data-step="1"]')!;
    plus.focus();
    await userEvent.keyboard("{Enter}");
    expect(stepper.value).toBe(2);
    el.picks = new Set(["c1"]);
    el.rows = rowsOf(lines, balance("10.00", "5.00"), el.picks);
    await el.updateComplete;
    await stepper.updateComplete;
    expect(stepper.value).toBe(1);
    expect(plus.disabled).toBe(true);
    const group = stepper.shadowRoot!.querySelector('[role="group"]')!;
    expect(stepper.shadowRoot!.activeElement).toBe(group);
    expect(group.getAttribute("aria-description")).toEqual(
      expect.stringContaining("This bill must keep"),
    );
  });
  it("registers as a custom element", () => {
    expect(customElements.get("till-portion-picker")).toBe(TillPortionPicker);
  });

  it("a stepper button that reaches its limit hands focus to the other, keeping the keyboard in the picker", async () => {
    const { el } = await picker(BEERS);
    await userEvent.click(tick(el, "c1"));
    await el.updateComplete;
    const pressStepper = async (button: HTMLElement) => {
      button.focus();
      await userEvent.keyboard("{Enter}");
      await el.updateComplete;
    };
    await pressStepper(dec(el, "c1")!);
    await pressStepper(dec(el, "c1")!);
    expect(el.shadowRoot!.activeElement).toBe(dec(el, "c1"));
    await pressStepper(dec(el, "c1")!);
    expect(disabled(dec(el, "c1"))).toBe(true);
    await expect.poll(() => el.shadowRoot!.activeElement).toBe(inc(el, "c1"));
    await pressStepper(inc(el, "c1")!);
    await pressStepper(inc(el, "c1")!);
    await pressStepper(inc(el, "c1")!);
    expect(disabled(inc(el, "c1"))).toBe(true);
    await expect.poll(() => el.shadowRoot!.activeElement).toBe(dec(el, "c1"));
  });

  it("A803 picker: ticking a grouped row of four emits all four, bubbling and composed", async () => {
    const { el, emitted, last } = await picker(BEERS);
    expect(el.shadowRoot!.querySelectorAll('input[type="checkbox"]')).toHaveLength(1);
    await userEvent.click(tick(el, "c1"));
    expect(last()).toEqual(["c1", "c2", "c3", "c4"]);
    expect(emitted[0]!.bubbles).toBe(true);
    expect(emitted[0]!.composed).toBe(true);
    await el.updateComplete;
    expect(tick(el, "c1").checked).toBe(true);
    expect(q(el, '[data-pick-count="c1"]')!.textContent!.trim()).toBe(
      fill(t("table.pick_count"), { count: "4", total: "4" }),
    );
  });

  it("A803 picker: − then emits the first three; + at the member count is disabled", async () => {
    const { el, last } = await picker(BEERS, null, new Set(["c1", "c2", "c3", "c4"]));
    expect(disabled(inc(el, "c1"))).toBe(true);
    await userEvent.click(dec(el, "c1")!);
    expect(last()).toEqual(["c1", "c2", "c3"]);
    await el.updateComplete;
    expect(disabled(inc(el, "c1"))).toBe(false);
    await userEvent.click(inc(el, "c1")!);
    expect(last()).toEqual(["c1", "c2", "c3", "c4"]);
  });

  it("A803 picker: from 2 of 4, − picks the first one and + the first three", async () => {
    const down = await picker(BEERS, null, new Set(["c1", "c2"]));
    await userEvent.click(dec(down.el, "c1")!);
    expect(down.last()).toEqual(["c1"]);
    const up = await picker(BEERS, null, new Set(["c1", "c2"]));
    await userEvent.click(inc(up.el, "c1")!);
    expect(up.last()).toEqual(["c1", "c2", "c3"]);
  });

  it("A803 picker: an unticked grouped row shows how many it holds; a ticked one shows the count control instead", async () => {
    const lines = [...BEERS, dish("h1", 5, "Ham", "9.00")];
    const { el } = await picker(lines);
    expect(q(el, '[data-pick-row="c1"] .name')!.textContent!.trim()).toBe(
      BEERS[0]!.name + "\u00a0×\u00a04",
    );
    expect(q(el, '[data-pick-row="h1"] .name')!.textContent!.trim()).toBe("Ham");
    await userEvent.click(tick(el, "c1"));
    await el.updateComplete;
    expect(q(el, '[data-pick-row="c1"] .name')!.textContent!.trim()).toBe(BEERS[0]!.name);
    expect(q(el, '[data-pick-count="c1"]')).not.toBeNull();
  });

  it("A803 picker: − at 1 is disabled, and an unticked row shows no count control", async () => {
    const { el } = await picker(BEERS, null, new Set(["c1"]));
    expect(disabled(dec(el, "c1"))).toBe(true);
    expect(disabled(inc(el, "c1"))).toBe(false);
    const unticked = await picker(BEERS);
    expect(dec(unticked.el, "c1")).toBeNull();
    expect(inc(unticked.el, "c1")).toBeNull();
  });

  it("A803 picker: toggling a ticked row clears it", async () => {
    const { el, last } = await picker(BEERS, null, new Set(["c1", "c2"]));
    await userEvent.click(tick(el, "c1"));
    expect(last()).toEqual([]);
  });

  it("A803 picker: a tick the screen does not answer goes back to what the picks say", async () => {
    const { el } = await mountWidget<TillPortionPicker>("till-portion-picker", {
      rows: rowsOf(BEERS, null, new Set()),
      picks: new Set(),
      nameOf,
      money,
    });
    let heard = 0;
    el.addEventListener("portion-picks", () => heard++);
    await userEvent.click(tick(el, "c1"));
    await el.updateComplete;
    expect(heard).toBe(1);
    expect(tick(el, "c1").checked).toBe(false);
  });

  it("A803 picker: a tick the screen answers with the same picks stays unticked", async () => {
    const { el } = await mountWidget<TillPortionPicker>("till-portion-picker", {
      rows: rowsOf(BEERS, null, new Set()),
      picks: new Set(),
      nameOf,
      money,
    });
    el.addEventListener("portion-picks", () => {
      el.picks = new Set();
      el.rows = rowsOf(BEERS, null, new Set());
    });
    await userEvent.click(tick(el, "c1"));
    await el.updateComplete;
    expect(tick(el, "c1").checked).toBe(false);
  });

  it("A803 picker: a weighed row is a tick with no count control", async () => {
    const lines = [
      line("w1", 1, {
        name: "Octopus",
        productId: "octopus",
        menuItemId: "octopus",
        quantity: "0.350",
        priceQuantity: "0.350",
        unitPrecision: 3,
        unitPriceGross: "40.00",
      }),
    ];
    const { el, last } = await picker(lines);
    await userEvent.click(tick(el, "w1"));
    expect(last()).toEqual(["w1"]);
    await el.updateComplete;
    expect(tick(el, "w1").checked).toBe(true);
    expect(dec(el, "w1")).toBeNull();
    expect(inc(el, "w1")).toBeNull();
    expect(q(el, '[data-pick-count="w1"]')).toBeNull();
  });

  it.each([
    ["en", (kept: string) => `This bill must keep ${kept} for payments received or reserved.`],
    [
      "es",
      (kept: string) => `Esta cuenta debe retener ${kept} por los pagos recibidos o reservados.`,
    ],
  ])(
    "a dish held back by a reserved payment stays blocked, its reason in %s",
    async (locale, expected) => {
      const previous = currentLocale();
      try {
        setLocale(locale);
        const { el, emitted } = await picker(BEERS, balance("20.00", "0.00", "20.00"));
        const held = tick(el, "c1");
        expect(held.disabled).toBe(true);
        const reason = el.shadowRoot!.getElementById(held.getAttribute("aria-describedby")!)!;
        expect(reason.textContent!.trim()).toBe(expected(formatMoney(decimal("20.00"), locale)));
        expect(reason.checkVisibility()).toBe(true);
        await userEvent.click(held, { force: true });
        expect(emitted).toHaveLength(0);
      } finally {
        setLocale(previous);
      }
    },
  );

  it.each([
    ["40.00", "0.00"],
    ["0.00", "40.00"],
    ["10.00", "30.00"],
  ])(
    "a floor-blocked row explains received %s plus reserved %s in EN/ES",
    async (received, reserved) => {
      const lines = [...BEERS, dish("s1", 5, "Steak", "32.00")];
      const paid = balance("52.00", received, reserved);
      const previous = currentLocale();
      try {
        setLocale("en-GB");
        const { el } = await picker(lines, paid);
        const steak = tick(el, "s1");
        expect(steak.disabled).toBe(true);
        const reason = el.shadowRoot!.getElementById(steak.getAttribute("aria-describedby")!)!;
        expect(reason.textContent!.trim()).toBe(
          "This bill must keep €40.00 for payments received or reserved.",
        );
        setLocale("es-ES");
        await el.updateComplete;
        expect(reason.isConnected).toBe(true);
        const spanish = el.shadowRoot!.getElementById(steak.getAttribute("aria-describedby")!)!;
        expect(spanish.textContent!.trim()).toBe(
          `Esta cuenta debe retener ${formatMoney(decimal("40.00"), "es-ES")} por los pagos recibidos o reservados.`,
        );
      } finally {
        setLocale(previous);
      }
    },
  );

  it("A803 picker: a ticked row whose next member would break the floor has + disabled", async () => {
    const lines = [...BEERS, dish("s1", 5, "Steak", "32.00")];
    const { el, last } = await picker(lines, balance("52.00", "40.00"));
    await userEvent.click(tick(el, "c1"));
    expect(last()).toEqual(["c1", "c2"]);
    await el.updateComplete;
    expect(q(el, '[data-pick-count="c1"]')!.textContent!.trim()).toBe(
      fill(t("table.pick_count"), { count: "2", total: "4" }),
    );
    expect(disabled(inc(el, "c1"))).toBe(true);
    expect(disabled(dec(el, "c1"))).toBe(false);
    const reasonId = tick(el, "c1").getAttribute("aria-describedby");
    const reason = el.shadowRoot!.getElementById(reasonId!)!.textContent!.trim();
    expect(reason).toBe("This bill must keep €40.00 for payments received or reserved.");
    const plus = inc(el, "c1") as WtButton;
    await plus.updateComplete;
    expect(plus.shadowRoot!.querySelector("button")!.getAttribute("aria-description")).toBe(reason);
  });

  it("A803 picker: + that can still add a dish carries no reason", async () => {
    const { el } = await picker(BEERS, null, new Set(["c1", "c2"]));
    const plus = inc(el, "c1") as WtButton;
    await plus.updateComplete;
    expect(plus.shadowRoot!.querySelector("button")!.hasAttribute("aria-description")).toBe(false);
  });

  it("A803 picker: a row ticked at its floor limit can be stepped down or unticked", async () => {
    const lines = [...BEERS, dish("s1", 5, "Steak", "32.00")];
    const paid = balance("52.00", "40.00");
    const down = await picker(lines, paid, new Set(["c1", "c2"]));
    await userEvent.click(dec(down.el, "c1")!);
    expect(down.last()).toEqual(["c1"]);
    const off = await picker(lines, paid, new Set(["c1", "c2"]));
    expect(tick(off.el, "c1").checked).toBe(true);
    expect(tick(off.el, "c1").disabled).toBe(false);
    await userEvent.click(tick(off.el, "c1"));
    expect(off.last()).toEqual([]);
  });

  it("A803 picker: a row holding more picks than the floor allows can be unticked", async () => {
    const lines = [...BEERS, dish("s1", 5, "Steak", "32.00")];
    const { el, last } = await picker(
      lines,
      balance("52.00", "40.00"),
      new Set(["c1", "c2", "c3", "c4"]),
    );
    expect(tick(el, "c1").checked).toBe(true);
    expect(tick(el, "c1").disabled).toBe(false);
    expect(tick(el, "c1").hasAttribute("aria-describedby")).toBe(true);
    await userEvent.click(tick(el, "c1"));
    expect(last()).toEqual([]);
  });

  it("A803 picker: Space toggles a tick and Tab reaches − and +", async () => {
    const { el, last } = await picker(BEERS, null, new Set(["c1", "c2"]));
    tick(el, "c1").focus();
    expect(el.shadowRoot!.activeElement).toBe(tick(el, "c1"));
    await userEvent.tab();
    expect(el.shadowRoot!.activeElement).toBe(dec(el, "c1"));
    await userEvent.tab();
    expect(el.shadowRoot!.activeElement).toBe(inc(el, "c1"));
    tick(el, "c1").focus();
    await userEvent.keyboard(" ");
    expect(last()).toEqual([]);
  });

  it("A803 picker: the event detail is in line order", async () => {
    const lines = [line("c1", 1), dish("h1", 2, "Ham", "9.00"), line("c3", 3)];
    const { el, last } = await picker(lines, null, new Set(["h1"]));
    await userEvent.click(tick(el, "c1"));
    expect(last()).toEqual(["c1", "h1", "c3"]);
  });

  it("A803 picker: every tick is named by its visible text", async () => {
    const lines = [...BEERS, dish("h1", 5, "Ham", "9.00")];
    const { el } = await picker(lines, null, new Set(["c1"]));
    for (const box of el.shadowRoot!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')) {
      const label = box.closest("label")!;
      expect(label).not.toBeNull();
      expect(label.textContent).toContain(box.dataset.pick === "c1" ? "Beer" : "Ham");
    }
    for (const button of el.shadowRoot!.querySelectorAll<HTMLElement>(
      "[data-pick-dec], [data-pick-inc]",
    )) {
      expect(button.getAttribute("aria-label")).toContain("Beer");
    }
  });

  it("A803 picker: shows the row's amount and, with no dishes, says there are none", async () => {
    const { el } = await picker([...BEERS, dish("h1", 5, "Ham", "9.00")]);
    expect(q(el, '[data-pick-amount="c1"]')!.textContent!.trim()).toBe(money("20.00"));
    expect(q(el, '[data-pick-amount="h1"]')!.textContent!.trim()).toBe(money("9.00"));
    const empty = await picker([]);
    expect(empty.el.shadowRoot!.querySelector('[role="status"]')?.textContent?.trim()).toBe(
      t("table.move_dishes_none"),
    );
    expect(empty.el.shadowRoot!.querySelector('input[type="checkbox"]')).toBeNull();
  });

  it("A803 picker: a ticked row shows the amount of the dishes moving, €10.00 at 2 of 4 Beers", async () => {
    const { el } = await picker(BEERS, null, new Set(["c1", "c2"]));
    expect(q(el, '[data-pick-amount="c1"]')!.textContent!.trim()).toBe(money("10.00"));
    await userEvent.click(inc(el, "c1")!);
    await el.updateComplete;
    expect(q(el, '[data-pick-amount="c1"]')!.textContent!.trim()).toBe(money("15.00"));
  });

  it("A803 picker: two €9.00 Burgers with a €1.00 extra each are told apart by their extras, in the tick's name and the stepper's", async () => {
    const burger = (id: string, lineNo: number) => dish(id, lineNo, "Burger", "9.00");
    const extra = (
      id: string,
      lineNo: number,
      parent: number,
      name: string,
      quantity = "1.000",
      price = "1.00",
    ) =>
      line(id, lineNo, {
        name,
        productId: name,
        parentLineNo: parent,
        quantity,
        unitPriceGross: price,
        portion: false,
      });
    const lines = [
      burger("b1", 1),
      extra("x1", 2, 1, "Cheese"),
      burger("b3", 3),
      extra("x3", 4, 3, "Cheese"),
      burger("b5", 5),
      extra("x5", 6, 5, "Bacon"),
      extra("x6", 9, 5, "Pickles", "1.000", "0.00"),
      dish("b7", 7, "Burger", "8.00"),
      extra("x7", 8, 7, "Onion", "2.000"),
    ];
    const { el } = await picker(lines, null, new Set(["b1", "b3"]));
    const text = (id: string) => tick(el, id).closest("label")!.textContent!.replace(/\s+/g, " ");
    expect(el.rows.map((row) => row.members.map((member) => member.id))).toEqual([
      ["b1", "b3"],
      ["b5"],
      ["b7"],
    ]);
    expect(q(el, '[data-pick-amount="b1"]')!.textContent!.trim()).toBe(money("20.00"));
    expect(q(el, '[data-pick-amount="b5"]')!.textContent!.trim()).toBe(money("10.00"));
    expect(q(el, '[data-pick-amount="b7"]')!.textContent!.trim()).toBe(money("10.00"));
    // The browser's computed name: the dish and each extra must read as separate words.
    const tickNamed = (name: RegExp) => page.getByRole("checkbox", { name }).element();
    expect(tickNamed(/^Burger\s+Cheese\s/)).toBe(tick(el, "b1"));
    expect(tickNamed(/^Burger\s+Bacon\s+Pickles\s/)).toBe(tick(el, "b5"));
    expect(tickNamed(/^Burger\s+Onion × 2\s/)).toBe(tick(el, "b7"));
    expect(text("b1")).not.toContain("Bacon");
    expect(text("b5")).not.toContain("Cheese");
    expect(text("b1")).not.toContain("×");
    expect(dec(el, "b1")!.getAttribute("aria-label")).toContain("Cheese");
    expect(inc(el, "b1")!.getAttribute("aria-label")).toContain("Cheese");
  });

  it("A803 picker: with no nameOf or money given, rows show their lines' own names and plain amounts", async () => {
    const lines = [
      dish("b1", 1, "Burger", "9.00"),
      line("x2", 2, { name: "Cheese", productId: "cheese", parentLineNo: 1, portion: false }),
      line("x3", 3, { name: undefined, productId: "pickles", parentLineNo: 1, portion: false }),
    ];
    const { el } = await mountWidget<TillPortionPicker>("till-portion-picker", {
      rows: rowsOf(lines, null, new Set()),
      picks: new Set(),
    });
    expect(q(el, '[data-pick-amount="b1"]')!.textContent!.trim()).toBe("19.00");
    const label = tick(el, "b1").closest("label")!.textContent!.replace(/\s+/g, " ");
    expect(label).toContain("Burger");
    expect(label).toContain("Cheese");
    expect(label).not.toContain("pickles");
    expect(el.shadowRoot!.querySelectorAll(".extra")).toHaveLength(2);
  });

  it("A803 picker: a weighed dish shows its weight as the order list does, in English and Spanish", async () => {
    const ham = (id: string, lineNo: number, quantity: string) =>
      line(id, lineNo, {
        name: "Iberian ham",
        productId: "ham",
        menuItemId: "ham",
        quantity,
        priceQuantity: quantity,
        unitPrecision: 3,
        unitPriceGross: "89.00",
        unitName: { en: "kg", es: "kg" },
        portion: false,
      });
    const lines = [ham("h1", 1, "0.320"), ham("h2", 2, "0.320"), ham("h3", 3, "1.000")];
    const text = (el: TillPortionPicker, id: string) =>
      tick(el, id).closest("label")!.textContent!.replace(/\s+/g, " ");
    const previous = currentLocale();
    try {
      setLocale("en-GB");
      const { el } = await picker(lines);
      expect(el.rows).toHaveLength(3);
      expect(text(el, "h1")).toContain("Iberian ham 0.32 kg");
      expect(text(el, "h2")).toContain("Iberian ham 0.32 kg");
      expect(text(el, "h3")).toContain("Iberian ham 1 kg");
      setLocale("es-ES");
      await el.updateComplete;
      expect(text(el, "h1")).toContain("Iberian ham 0,32 kg");
    } finally {
      setLocale(previous);
    }
  });

  it("shows a dish and its extra in Waitron's kilograms in grams, to move and to pick a quantity", async () => {
    const weighed = {
      quantity: "0.200",
      priceQuantity: "0.200",
      unitPrecision: 3,
      unitName: { en: "kg" },
      hardwareUnit: "kg" as const,
      portion: false,
    };
    const { el } = await picker([
      line("h1", 1, { ...weighed, name: "Ham" }),
      line("x1", 2, { ...weighed, name: "Cheese", quantity: "0.050", parentLineNo: 1 }),
    ]);
    const text = () => el.shadowRoot!.textContent!.replace(/\s+/g, " ");
    expect(text()).toContain("Ham 200 g");
    expect(text()).toContain("Cheese 50 g");
    el.setAttribute("mode", "quantity");
    await el.updateComplete;
    expect(text()).toContain("Ham 200 g");
    expect(text()).toContain("Cheese 50 g");
  });

  it("A803 picker: with no dishes, there is no tick", async () => {
    const empty = await picker([]);
    expect(empty.el.shadowRoot!.querySelector('input[type="checkbox"]')).toBeNull();
  });
});

describe("till-portion-picker's free row", () => {
  const detail = (el: TillPortionPicker, id: string) =>
    q(el, `[data-pick-row="${id}"] .extra`)?.textContent?.trim();

  it("names a row freeOf says is free in its detail line, in English and Spanish, and no other row", async () => {
    const sent = [
      line("c1", 1, { sentAt: "2026-12-01T12:00:00Z" }),
      line("c2", 2, { sentAt: "2026-12-01T12:00:00Z", note: "cold" }),
    ];
    const { el } = await picker(sent);
    el.setAttribute("mode", "quantity");
    el.freeOf = (row) => row.members[0]!.id === "c1";
    await el.updateComplete;
    expect(detail(el, "c1")).toBe("Sent · Free · 1 on the bill");
    expect(detail(el, "c2")).toBe("Sent · 1 on the bill");
    setLocale("es-ES");
    try {
      el.requestUpdate();
      await el.updateComplete;
      expect(detail(el, "c1")).toBe(
        [t("table.sent_title"), "Gratis", fill(t("table.pick_on_bill"), { n: "1" })].join(" · "),
      );
    } finally {
      setLocale("en-GB");
    }
  });

  it("names no row free by default", async () => {
    const { el } = await picker([line("c1", 1, { sentAt: "2026-12-01T12:00:00Z" })]);
    el.setAttribute("mode", "quantity");
    await el.updateComplete;
    expect(detail(el, "c1")).toBe("Sent · 1 on the bill");
  });
});

describe("till-portion-picker's mark", () => {
  const mark = (el: TillPortionPicker, id: string) =>
    q(el, `[data-pick-mark="${id}"]`)?.textContent?.trim();

  it("draws what markOf says beside the dish's name, inside the tick's label", async () => {
    const { el } = await picker(BEERS);
    el.markOf = () => "Held · Mains";
    await el.updateComplete;

    expect(mark(el, "c1")).toBe("Held · Mains");
    expect(q(el, '[data-pick-row="c1"] .name')!.textContent).toMatch(/Beer\s+×\s+4\s+Held · Mains/);
    expect(page.getByRole("checkbox", { name: /Beer\s+×\s+4\s+Held · Mains/ }).element()).toBe(
      tick(el, "c1"),
    );
  });

  it("draws nothing for a dish markOf has no words for, and by default", async () => {
    const { el } = await picker(BEERS);
    expect(q(el, "[data-pick-mark]")).toBeNull();
    el.markOf = () => "";
    await el.updateComplete;
    expect(q(el, "[data-pick-mark]")).toBeNull();
  });

  it.each(["checkbox", "quantity"] as const)(
    "shows a neutral Held badge in a %s row",
    async (mode) => {
      const { el } = await picker(BEERS.slice(0, 1));
      if (mode === "quantity") el.setAttribute("mode", "quantity");
      el.markOf = () => "Held · Mains";
      await el.updateComplete;

      const badge = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-lozenge"]>(
        'wt-lozenge[data-pick-mark="c1"]',
      );
      expect(badge?.tone).toBe("neutral");
      expect(badge?.textContent?.trim()).toBe("Held · Mains");
      expect(getComputedStyle(badge!).marginInlineStart).toBe("8px");
    },
  );

  it("names the held status on Move dishes count controls", async () => {
    const { el } = await picker(BEERS);
    el.setAttribute("mode", "quantity");
    el.markOf = () => "Held · Mains";
    await el.updateComplete;

    expect(
      page.getByRole("button", { name: "Increase Beer, Held · Mains, 4 on the bill" }).element(),
    ).toBeInstanceOf(HTMLButtonElement);
  });

  it("marks a whole bill's row too", async () => {
    const { el } = await picker(BEERS);
    el.whole = true;
    el.markOf = () => "Held · Mains";
    await el.updateComplete;
    expect(mark(el, "c1")).toBe("Held · Mains");
  });
});

describe("till-portion-picker's details", () => {
  const details = (el: TillPortionPicker, id: string) =>
    q(el, `[data-pick-row="${id}"] .extra`)!.textContent;
  const quantity = async (lines: readonly TabLine[], menuOf?: (line: TabLine) => string) => {
    const mounted = await picker(lines);
    if (menuOf !== undefined) mounted.el.menuOf = menuOf;
    mounted.el.setAttribute("mode", "quantity");
    await mounted.el.updateComplete;
    return mounted;
  };

  it("starts a quantity row's details with what menuOf says", async () => {
    const { el } = await quantity(BEERS, () => "Daily menu");
    expect(details(el, "c1")).toBe("Daily menu · 4 on the bill");
    expect(el.shadowRoot!.querySelector<HTMLElement & { label: string }>("wt-stepper")!.label).toBe(
      "Beer, Daily menu, 4 on the bill",
    );
  });

  it("draws no menu part by default", async () => {
    const { el } = await quantity(BEERS);
    expect(details(el, "c1")).toBe("4 on the bill");
  });

  const LONG_MENU = "Daily menu of three courses with bread, a glass of wine and coffee";

  it.each([
    {
      locale: "en",
      contents:
        "With Sirloin with rosemary potatoes, Seasonal tomato salad, and Roasted vegetable soup",
      count: /\w·1onthebill$/,
    },
    {
      locale: "es",
      contents:
        "With Sirloin and rosemary potatoes, Salad of seasonal tomatoes and Soup of roasted vegetables",
      count: /\w·1enlacuenta$/,
    },
  ] as const)(
    "keeps the count with the end of the set menu's details on a phone in $locale",
    async ({ locale, contents, count }) => {
      const font = await loadPhoneFont();
      const previous = currentLocale();
      try {
        setLocale(locale);
        const { el } = await quantity(BEERS.slice(0, 1));
        el.contentsOf = () => contents;
        el.style.display = "block";
        el.style.width = "350px";
        el.style.setProperty("--wt-font-family", PHONE_FONT);
        await el.updateComplete;

        const extra = q(el, '[data-pick-row="c1"] .extra')!;
        expect(drawnLines(extra).at(-1)).toMatch(count);
      } finally {
        setLocale(previous);
        document.fonts.delete(font);
      }
    },
  );

  const longDish = line("long", 1, {
    sentAt: "2026-12-07T12:00:00.000Z",
    optionSnapshots: [
      {
        listName: { en: "Side for the main course" },
        listCustomerName: null,
        listKitchenName: null,
        labelName: { en: "Spicy potatoes with garlic mayonnaise" },
        labelCustomerName: null,
        labelKitchenName: null,
      },
    ],
  });

  it("never starts a line of its details with a dot, from 250 to 420 pixels wide", async () => {
    const font = await loadPhoneFont();
    try {
      const { el } = await quantity([longDish], () => LONG_MENU);
      el.style.display = "block";
      el.style.setProperty("--wt-font-family", PHONE_FONT);
      const extra = q(el, '[data-pick-row="long"] .extra')!;
      expect(extra.textContent).toBe(
        `${LONG_MENU} · Side for the main course: Spicy potatoes with garlic mayonnaise · ${t("table.sent_title")} · 1 on the bill`,
      );
      const broken: [number, string[]][] = [];
      for (let width = 250; width <= 420; width += 2) {
        el.style.width = `${width}px`;
        const lines = drawnLines(extra);
        if (lines.some((text) => text.startsWith("·"))) broken.push([width, lines]);
      }
      expect(broken).toEqual([]);
    } finally {
      document.fonts.delete(font);
    }
  });

  it("keeps an unbreakable menu name wider than the column inside it", async () => {
    const word = "Dailymenuofthreecourseswithbreadwineandcoffee";
    const { el } = await quantity(BEERS, () => word);
    el.style.display = "block";
    el.style.width = "240px";
    const extra = q(el, '[data-pick-row="c1"] .extra')!;
    const right = extra.getBoundingClientRect().right;
    const part = extra.firstElementChild!;
    expect(part.textContent).toContain(word);
    expect(part.getBoundingClientRect().right).toBeLessThanOrEqual(right);
    expect(Math.max(...textRects(part).map((box) => box.right))).toBeLessThanOrEqual(right);
  });
});

describe("till-portion-picker whole", () => {
  const WHOLE_LINES = [...BEERS, dish("h1", 5, "Ham", "9.00")];

  async function whole(lines: readonly TabLine[]) {
    const { el } = await mountWidget<TillPortionPicker>("till-portion-picker", {
      rows: rowsOf(lines, null, new Set()),
      picks: new Set(),
      whole: true,
      nameOf,
      money,
    });
    const emitted: string[][] = [];
    el.addEventListener("portion-picks", (event) => {
      emitted.push((event as CustomEvent<{ picks: string[] }>).detail.picks);
    });
    return { el, emitted };
  }

  it("board 08: every row draws ticked and quiet with no stepper, keeping its count and amount", async () => {
    const { el } = await whole(WHOLE_LINES);
    expect(tick(el, "c1").checked).toBe(true);
    expect(tick(el, "c1").disabled).toBe(false);
    expect(tick(el, "h1").checked).toBe(true);
    expect(dec(el, "c1")).toBeNull();
    expect(inc(el, "c1")).toBeNull();
    expect(q(el, '[data-pick-count="c1"]')).toBeNull();
    expect(q(el, '[data-pick-row="c1"] .name')!.textContent!.trim()).toBe(
      BEERS[0]!.name + "\u00a0×\u00a04",
    );
    expect(q(el, '[data-pick-amount="c1"]')!.textContent!.trim()).toBe(money("20.00"));
    const nameBox = q(el, '[data-pick-row="c1"] .name')!;
    const muted = document.createElement("span");
    muted.style.color = "var(--wt-color-text-muted)";
    el.shadowRoot!.append(muted);
    expect(getComputedStyle(nameBox).color).toBe(getComputedStyle(muted).color);
    expect(getComputedStyle(tick(el, "c1")).opacity).toBe("1");
  });

  it("unticking a row emits every other row's members, in line order", async () => {
    const { el, emitted } = await whole([
      dish("h1", 1, "Ham", "9.00"),
      ...BEERS.map((c, i) => ({ ...c, lineNo: i + 2 })),
    ]);
    await userEvent.click(tick(el, "c1"));
    expect(emitted).toEqual([["h1"]]);
    const again = await whole(WHOLE_LINES);
    await userEvent.click(tick(again.el, "h1"));
    expect(again.emitted).toEqual([["c1", "c2", "c3", "c4"]]);
  });

  it("a tick the screen does not answer goes back to ticked", async () => {
    const { el, emitted } = await whole(WHOLE_LINES);
    await userEvent.click(tick(el, "h1"));
    expect(emitted).toHaveLength(1);
    await el.updateComplete;
    expect(tick(el, "h1").checked).toBe(true);
  });

  it("a presented row is greyed: unticked and disabled outside a whole bill, ticked and disabled inside one", async () => {
    const presented = rowsOf(BEERS, null, new Set()).map((row) => ({
      ...row,
      limit: 0,
      blocked: { reason: "presented" as const },
    }));
    const { el } = await mountWidget<TillPortionPicker>("till-portion-picker", {
      rows: presented,
      picks: new Set(),
      nameOf,
      money,
    });
    expect(tick(el, "c1").checked).toBe(false);
    expect(tick(el, "c1").disabled).toBe(true);
    expect(getComputedStyle(q(el, '[data-pick-row="c1"] .name')!).opacity).toBe("0.5");
    el.whole = true;
    await el.updateComplete;
    expect(tick(el, "c1").checked).toBe(true);
    expect(tick(el, "c1").disabled).toBe(true);
    expect(getComputedStyle(q(el, '[data-pick-row="c1"] .name')!).opacity).toBe("0.5");
  });

  it("outside a whole bill a row is not pale", async () => {
    const { el } = await picker(BEERS);
    const nameBox = q(el, '[data-pick-row="c1"] .name')!;
    expect(getComputedStyle(nameBox).opacity).toBe("1");
    const muted = document.createElement("span");
    muted.style.color = "var(--wt-color-text-muted)";
    el.shadowRoot!.append(muted);
    expect(getComputedStyle(nameBox).color).not.toBe(getComputedStyle(muted).color);
  });
});
