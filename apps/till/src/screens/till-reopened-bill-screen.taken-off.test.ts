import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { billOrderRows, settled } from "../../test/find-bill-fixtures.js";
import { checkBill, tabLine } from "../../test/party-app-fixture.js";
import { takenDiscount, takenWine } from "../../test/taken-off-fixtures.js";
import type { TabLine } from "../api/kitchen-api.js";
import type { TakenOff } from "../api/take-offs-api.js";
import { setLocale } from "../i18n/t.js";
import type { OwnScreenBill } from "../state/reopened-bill-session.js";
import type { PutBackDetail, TillBillDiscountRow } from "../widgets/bill-discount-row.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import type { TillReopenedBillScreen } from "./till-reopened-bill-screen.js";
import "./till-reopened-bill-screen.js";

beforeEach(() => setLocale("en"));
afterEach(async () => {
  cleanupWidgets();
  await page.viewport(1280, 800);
});

const dish = (id: string, lineNo: number, name: string, price: string): TabLine => ({
  ...tabLine,
  id,
  lineNo,
  name,
  productId: `p-${id}`,
  quantity: "1",
  unitPriceGross: price,
  unitPrecision: 0,
  portion: true,
  parentLineNo: null,
});
const soup = dish("soup", 1, "Soup", "12.00");
const wine = dish("wine", 2, "Red wine", "20.00");
const steak = dish("steak", 3, "Steak", "28.00");
const zeroed: TabLine = { ...wine, unitPriceGross: "0", cancelledQuantity: "1" };

const read = (lines: TabLine[], takenOff?: TakenOff[], total = "40.00"): OwnScreenBill => ({
  bill: {
    ...checkBill,
    status: "open",
    reopened: true,
    discounts: [],
    total,
    outstanding: "0.00",
    ...(total === "40.00" && { overpaid: "20.00" }),
    ...(takenOff && { takenOff }),
  },
  place: ["Table 12"],
  paidAt: null,
  reopened: true,
  atTable: false,
  dishes: billOrderRows("wo-check", lines),
  edit: {
    billId: "wo-check",
    editorId: null,
    editorName: null,
    editorVersion: 1,
    draftId: null,
    draftRevision: null,
  },
  removable: [],
  tab: { lines, revision: 6, receiptTradingName: null },
  balance: { ...settled, status: "open", total, received: "60.00", payments: [] },
});
const whole = () => read([soup, wine, steak], undefined, "60.00");
const off = (over: Partial<typeof takenWine> = {}) =>
  read([soup, zeroed, steak], [{ ...takenWine, ...over }]);

async function mount(props: Partial<TillReopenedBillScreen>, theme?: "light" | "dark") {
  const { el, host } = await mountWidget<TillReopenedBillScreen>(
    "till-reopened-bill-screen",
    { billId: "wo-check", back() {}, viewPayments() {}, discount() {}, takeOff() {}, ...props },
    theme,
  );
  const all = <T extends HTMLElement>(selector: string) => [
    ...el.shadowRoot!.querySelectorAll<T>(selector),
  ];
  return { el, host, all, find: (selector: string) => all(selector)[0] };
}
const markers = async (el: Element) => {
  const rows = [...el.shadowRoot!.querySelectorAll<TillBillDiscountRow>("till-bill-discount-row")];
  await Promise.all(rows.map((row) => row.updateComplete));
  return rows;
};
const words = (row: Element, selector: string) =>
  row
    .shadowRoot!.querySelector(selector)
    ?.textContent.replace(/\u2060/g, "")
    .replace(/\s+/g, " ")
    .trim();
const x = (row: Element) => row.shadowRoot!.querySelector<HTMLElement>(".remove");
const struck = (at: Element | null | undefined) =>
  getComputedStyle(at!).textDecorationLine === "line-through";

it("keeps a dish taken off in its place, crossed out, with why, what it took and its ×", async () => {
  const { el, all } = await mount({ bill: off() });
  const rows = all(".sent-row");
  expect(rows.map((row) => row.querySelector(".product-name")!.textContent)).toEqual([
    "Soup",
    "Red wine",
    "Steak",
  ]);
  const [plain, gone] = rows;
  expect(struck(gone!.querySelector(".row-name"))).toBe(true);
  expect(struck(plain!.querySelector(".row-name"))).toBe(false);
  expect(gone!.querySelector(".row-price")!.textContent.trim()).toBe("€20.00");
  expect(gone!.querySelector("[data-sent-row]")!.matches(":disabled")).toBe(true);
  expect(gone!.querySelector("wt-row-actions, .served-mark")).toBeNull();
  const [why] = await markers(el);
  expect(gone!.contains(why!)).toBe(true);
  expect(words(why!, "[data-discount-label]")).toBe("Taken off · Entry error");
  expect(words(why!, "[data-discount-amount]")).toBe("−€20.00");
  expect(struck(why!.shadowRoot!.querySelector(".amount"))).toBe(false);
  expect(x(why!)!.getAttribute("aria-label")).toBe("Put back Red wine");
});

it("draws extras and options, several portions, a free dish, and one with no reason", async () => {
  const { el, all } = await mount({
    bill: read(
      [soup, { ...zeroed, optionSnapshots: [answer] }, steak],
      [
        {
          ...takenWine,
          quantity: "2.000",
          lineIds: ["wine", "wine-2"],
          amount: "0.00",
          reasonName: null,
          extras: [{ lineId: "milk", name: "Oat milk", quantity: "1.000", perDish: 1 }],
        },
      ],
    ),
  });
  const gone = all(".sent-row")[1]!;
  expect(gone.querySelector(".row-name")!.textContent).toMatch(/Red wine\s*.*2/);
  expect(gone.querySelector(".row-more")!.textContent.replace(/\s+/g, " ").trim()).toBe(
    "Oat milk · Large",
  );
  const [why] = await markers(el);
  expect(words(why!, "[data-discount-label]")).toBe("Taken off");
  expect(words(why!, "[data-discount-amount]")).toBe("€0.00");
});
const answer = {
  listName: { en: "Glass" },
  listCustomerName: null,
  listKitchenName: null,
  labelName: { en: "Large" },
  labelCustomerName: null,
  labelKitchenName: null,
};

it("keeps a removed discount under its dish, and the bill's at the foot, its amount crossed out", async () => {
  const { el, find } = await mount({
    bill: read(
      [soup, wine, steak],
      [
        takenDiscount({ kind: "line", lineId: "steak" }),
        takenDiscount({ kind: "bill" }, { recordId: "record-bill" }),
      ],
    ),
  });
  const [dishes, bill] = await markers(el);
  expect(dishes!.closest(".sent-row")!.textContent).toContain("Steak");
  expect(find("[data-bill-discounts]")!.contains(bill!)).toBe(true);
  for (const row of [dishes!, bill!]) {
    expect(words(row, "[data-discount-label]")).toBe("Discount removed");
    expect(words(row, "[data-discount-amount]")).toBe("−€9.00");
    expect(struck(row.shadowRoot!.querySelector(".amount"))).toBe(true);
    expect(x(row)!.getAttribute("aria-label")).toMatch(/^Put back .*9\.00/);
  }
});

it("a press of × asks to put that entry back, once, and never to remove a discount", async () => {
  const { el } = await mount({ bill: off() });
  const asked: PutBackDetail[] = [];
  const removed = vi.fn();
  el.addEventListener("put-back", (event) => asked.push((event as CustomEvent).detail));
  el.addEventListener("remove-discount", removed);
  const [why] = await markers(el);
  x(why!)!.click();
  expect(asked).toEqual([{ recordId: "record-wine" }]);
  el.removing = "record-wine";
  await el.updateComplete;
  await markers(el);
  expect(x(why!)!.hasAttribute("loading")).toBe(true);
  x(why!)!.click();
  expect(asked).toHaveLength(1);
  expect(removed).not.toHaveBeenCalled();
});

it("has no × where the box says it cannot be put back, nor while money moves", async () => {
  for (const props of [{ bill: off({ canPutBack: false }) }, { bill: off(), moneyMoves: true }]) {
    const { el } = await mount(props);
    const [why] = await markers(el);
    expect(words(why!, "[data-discount-label]")).toBe("Taken off · Entry error");
    expect(x(why!)).toBeNull();
  }
});

it("only offers Discount for a served dish and no action for a free served dish", async () => {
  const servedAt = "2026-12-31T12:05:00Z";
  const { all } = await mount({
    bill: read([
      { ...wine, servedAt },
      { ...soup, servedAt, unitPriceGross: "0" },
    ]),
  });
  expect(all("[data-sent-line-void]")).toHaveLength(0);
  expect(all("[data-sent-line-comp]")).toHaveLength(1);
});

it("a dish's sheet takes it off the bill, every portion its row stands for, and a free one too", async () => {
  const takeOff = vi.fn();
  const beer = dish("beer", 4, "Beer", "0");
  const { all } = await mount({
    bill: read([wine, { ...wine, id: "wine-2", lineNo: 3 }, beer]),
    takeOff,
  });
  const choices = all("[data-sent-line-void]");
  expect(choices.map((choice) => choice.textContent.trim() || choice.innerHTML)).toHaveLength(2);
  expect(choices[0]!.querySelector("wt-menu-row")!.getAttribute("label")).toBe(
    "Take it off the bill",
  );
  expect(all("[data-sent-line-comp]")).toHaveLength(1);
  choices[0]!.click();
  expect(takeOff).toHaveBeenLastCalledWith({
    lineId: "wine",
    lineIds: ["wine", "wine-2"],
    offBill: true,
  });
  choices[1]!.click();
  expect(takeOff).toHaveBeenLastCalledWith({ lineId: "beer", offBill: true });
});

describe("focus", () => {
  const said = (el: Element) =>
    el.shadowRoot!.querySelector("[data-totals-said]")!.textContent.trim();
  const at = (el: TillReopenedBillScreen) => el.shadowRoot!.activeElement;

  it("goes to the × of the dish this till took off, and the new totals are said", async () => {
    const { el, find } = await mount({ bill: whole() });
    expect(said(el)).toBe("");
    find('.sent-row:has([data-sent-row="wine"]) [data-sent-line-void]')!.click();
    (document.activeElement as HTMLElement).blur();
    el.bill = off();
    await expect.poll(() => at(el)?.localName).toBe("till-bill-discount-row");
    expect(at(el)!.shadowRoot!.activeElement!.getAttribute("data-put-back")).toBe("record-wine");
    expect(said(el)).toBe("Total €40.00. €20.00 overpaid");
    expect(find("[data-totals-said]")!.getAttribute("role")).toBe("status");
  });

  it("stops saying totals the bill no longer has", async () => {
    const { el, find } = await mount({ bill: whole() });
    find('.sent-row:has([data-sent-row="wine"]) [data-sent-line-void]')!.click();
    el.bill = off();
    await expect.poll(() => said(el)).toBe("Total €40.00. €20.00 overpaid");
    const refunded = off();
    refunded.bill = { ...refunded.bill, overpaid: "0.00" };
    el.bill = refunded;
    await expect.poll(() => said(el)).toBe("");
  });

  it("goes back to the dish once it is put back", async () => {
    const { el } = await mount({ bill: off() });
    const [why] = await markers(el);
    x(why!)!.focus();
    el.removing = "record-wine";
    await el.updateComplete;
    el.bill = whole();
    await el.updateComplete;
    el.removing = null;
    await expect.poll(() => at(el)?.getAttribute("data-sent-row")).toBe("wine");
    expect(said(el)).toBe("Total €60.00");
  });

  it("goes to the × of a removed discount, and once put back to the dish it is on", async () => {
    const held = { ...takenDiscount({ kind: "line", lineId: "steak" }).discount, id: "d-1" };
    const given = whole();
    given.bill = { ...given.bill, discounts: [held] };
    given.removable = ["d-1"];
    const { el } = await mount({ bill: given });
    el.removing = "d-1";
    await el.updateComplete;
    el.bill = read([soup, wine, steak], [takenDiscount({ kind: "line", lineId: "steak" })]);
    el.removing = null;
    await expect
      .poll(() => at(el)?.shadowRoot?.activeElement?.getAttribute("data-put-back"))
      .toBe("record-discount");
    el.removing = "record-discount";
    await el.updateComplete;
    el.bill = given;
    el.removing = null;
    await expect.poll(() => at(el)?.getAttribute("data-sent-row")).toBe("steak");
  });

  it("goes to the title when what was taken off cannot be put back", async () => {
    const { el, find } = await mount({ bill: whole() });
    find('.sent-row:has([data-sent-row="wine"]) [data-sent-line-void]')!.click();
    (document.activeElement as HTMLElement).blur();
    el.bill = off({ canPutBack: false });
    await expect.poll(() => at(el)).toBe(find(".order-table-title"));
    expect(said(el)).toBe("Total €40.00. €20.00 overpaid");
  });

  it("a bill discount put back takes it to that discount's ×, not to one still off or on a dish", async () => {
    const held = (id: string, target: Parameters<typeof takenDiscount>[0]) => ({
      ...takenDiscount(target).discount,
      id,
    });
    const back = takenDiscount({ kind: "bill" });
    const still = takenDiscount({ kind: "bill" }, { recordId: "record-still" });
    still.discount = { ...still.discount, id: "still-gone" };
    const { el } = await mount({ bill: read([soup, steak], [back, still]) });
    el.removing = "record-discount";
    await el.updateComplete;
    const now = read([soup, steak], [still]);
    now.bill.discounts = [
      held("d-bill", { kind: "bill" }),
      held("d-dish", { kind: "line", lineId: "steak" }),
    ];
    now.removable = ["d-bill", "d-dish"];
    el.bill = now;
    el.removing = null;
    await expect
      .poll(() => at(el)?.shadowRoot?.activeElement?.getAttribute("data-discount-remove"))
      .toBe("d-bill");
  });

  it.each(["the first", "the last"])(
    "a bill discount put back takes it to its own × where it is %s of two",
    async (place) => {
      const back = takenDiscount({ kind: "bill" });
      const newer = { ...back.discount, id: "newer" };
      const { el } = await mount({ bill: read([soup, steak], [back]) });
      el.removing = "record-discount";
      await el.updateComplete;
      const now = read([soup, steak]);
      now.bill.discounts = place === "the first" ? [back.discount, newer] : [newer, back.discount];
      now.removable = [back.discount.id, "newer"];
      el.bill = now;
      el.removing = null;
      await expect
        .poll(() => at(el)?.shadowRoot?.activeElement?.getAttribute("data-discount-remove"))
        .toBe(back.discount.id);
    },
  );

  it("does not call at the title on its way back to the dish", async () => {
    const { el, find } = await mount({ bill: off() });
    x((await markers(el))[0]!)!.focus();
    const title = vi.fn();
    find(".order-table-title")!.addEventListener("focus", title);
    el.removing = "record-wine";
    await el.updateComplete;
    el.bill = whole();
    await el.updateComplete;
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(document.activeElement).toBe(document.body);
    expect(title).not.toHaveBeenCalled();
    el.removing = null;
    await expect.poll(() => at(el)?.getAttribute("data-sent-row")).toBe("wine");
    expect(title).not.toHaveBeenCalled();
  });

  it("goes to the title when the dish put back has nothing to press", async () => {
    const { el, find } = await mount({ bill: off(), discount: undefined, takeOff: undefined });
    x((await markers(el))[0]!)!.focus();
    el.removing = "record-wine";
    await el.updateComplete;
    el.bill = whole();
    el.removing = null;
    await expect.poll(() => at(el)).toBe(find(".order-table-title"));
  });

  it("while this till asks about a dish, stays when another till takes something else off", async () => {
    const { el, find } = await mount({ bill: whole() });
    const menu = find('[data-sent-row="soup"]')!;
    find('.sent-row:has([data-sent-row="wine"]) [data-sent-line-void]')!.click();
    menu.focus();
    el.bill = read(
      [soup, wine, steak],
      [
        { ...takenWine, recordId: "record-steak", lineIds: ["steak"] },
        takenDiscount({ kind: "line", lineId: "wine" }),
      ],
    );
    await el.updateComplete;
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(at(el)).toBe(menu);
    expect(said(el)).toBe("");
  });

  it("forgets the dish it asked about, and the totals it said, once another bill is shown", async () => {
    const { el, find } = await mount({ bill: whole() });
    const ask = () => find('.sent-row:has([data-sent-row="wine"]) [data-sent-line-void]')!.click();
    const other = (from: OwnScreenBill): OwnScreenBill => ({
      ...from,
      bill: { ...from.bill, workingOrderId: "wo-other" },
    });
    ask();
    el.bill = off();
    await expect.poll(() => said(el)).not.toBe("");
    el.bill = whole();
    await el.updateComplete;
    ask();
    el.bill = other(whole());
    await expect.poll(() => said(el)).toBe("");
    const menu = find('[data-sent-row="soup"]')!;
    menu.focus();
    el.bill = other(off());
    await el.updateComplete;
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(at(el)).toBe(menu);
    expect(said(el)).toBe("");
  });

  it("does not go to a discount taken off before, when one given since goes with no entry", async () => {
    const before = takenDiscount({ kind: "line", lineId: "steak" });
    const { el, find } = await mount({ bill: read([soup, wine, steak], [before]) });
    find('[data-sent-row="soup"]')!.focus();
    el.removing = "d-since";
    await el.updateComplete;
    el.bill = read([soup, wine, steak], [before]);
    el.removing = null;
    await el.updateComplete;
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(at(el)).toBe(find('[data-sent-row="soup"]'));
    expect(said(el)).toBe("");
  });

  it("stays with a window open over the bill, and moves once that has gone", async () => {
    const { el, host, find } = await mount({ bill: whole() });
    find('.sent-row:has([data-sent-row="wine"]) [data-sent-line-void]')!.click();
    const window = host.appendChild(document.createElement("button"));
    window.focus();
    el.bill = off();
    await el.updateComplete;
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(document.activeElement).toBe(window);
    window.remove();
    el.requestUpdate();
    await expect
      .poll(() => at(el)?.shadowRoot?.activeElement?.getAttribute("data-put-back"))
      .toBe("record-wine");
  });

  it("stays where it is when another till takes a dish off, and nothing is said", async () => {
    const { el, find } = await mount({ bill: whole() });
    const menu = find('[data-sent-row="soup"]')!;
    menu.focus();
    el.bill = off();
    await el.updateComplete;
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(at(el)).toBe(menu);
    expect(said(el)).toBe("");
  });
});

describe.each(["light", "dark"] as const)("a11y (%s)", (theme) => {
  it.each([390, 1280])("a dish and a discount taken off, %i px wide", async (width) => {
    await page.viewport(width, 844);
    const { host, el, find } = await mount(
      {
        bill: read(
          [soup, zeroed, steak],
          [takenWine, takenDiscount({ kind: "line", lineId: "steak" })],
        ),
      },
      theme,
    );
    await markers(el);
    await expectNoA11yViolations(host);
    const list = find(".dishes")!.getBoundingClientRect();
    for (const row of await markers(el)) {
      const box = x(row)!.getBoundingClientRect();
      expect(box.right).toBeLessThanOrEqual(list.right + 1);
      expect(box.width).toBeGreaterThanOrEqual(44);
    }
  });
});
