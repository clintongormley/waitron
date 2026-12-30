import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { takenDiscount } from "../../test/taken-off-fixtures.js";
import type { TakenOffDiscount } from "../api/take-offs-api.js";
import type { PutBackDetail } from "./bill-discount-row.js";
import { html, render } from "lit";
import type { PendingDiscountView } from "@waitron/shared";
import { applyTokens } from "@waitron/ui";
import { setLocale } from "../i18n/t.js";
import {
  type BillDiscountsView,
  type RemoveDiscountDetail,
  type TillBillDiscountRow,
  discountFoot,
  billDiscountsViews,
  discountsUnder,
  dishAndExtraLineIds,
  setMenuDiscountsUnder,
} from "./bill-discount-row.js";
import { cleanupWidgets, expectRingInside, tokenColour } from "./test-helpers.js";

const tenPercent: PendingDiscountView = {
  id: "d-10",
  lines: [],
  target: { kind: "bill" },
  action: "discount_percent",
  percentBp: 1000,
  amount: null,
  takes: "4.50",
  holds: "yes",
  origin: "given",
  reasonName: "Regular",
};
const tenEuros: PendingDiscountView = {
  ...tenPercent,
  id: "d-eur",
  action: "discount_amount",
  percentBp: null,
  amount: "10.00",
  takes: "10.00",
};
const burgerShare: PendingDiscountView = {
  ...tenEuros,
  id: "d-share",
  target: { kind: "line", lineId: "burger" },
  lines: [{ lineId: "burger", takes: "1.20" }],
  amount: "1.20",
  takes: "1.20",
  origin: "bill_share",
};
const menuHalf: PendingDiscountView = {
  ...tenPercent,
  id: "d-menu",
  target: { kind: "set_menu", lineId: "menu-1" },
  percentBp: 5000,
  takes: "5.50",
};

const names: Record<string, string> = { burger: "Burger", "menu-1": "Lunch menu" };
const view = (
  discounts: PendingDiscountView[],
  over: Partial<BillDiscountsView> = {},
): BillDiscountsView => ({
  discounts,
  nameOf: (lineId) => names[lineId],
  removing: null,
  counter: false,
  ...over,
});

let host: HTMLElement;
beforeEach(() => {
  setLocale("en");
  host = document.createElement("div");
  applyTokens(host);
  document.body.append(host);
});
afterEach(() => {
  host.remove();
  cleanupWidgets();
});

async function drawn(template: unknown): Promise<TillBillDiscountRow[]> {
  render(template, host);
  const rows = [...host.querySelectorAll<TillBillDiscountRow>("till-bill-discount-row")];
  await Promise.all(rows.map((row) => row.updateComplete));
  return rows;
}
const inRow = (row: TillBillDiscountRow, selector: string) =>
  row.shadowRoot!.querySelector<HTMLElement>(selector);
const text = (row: TillBillDiscountRow, selector: string) =>
  inRow(row, selector)?.textContent?.trim();
const remove = (row: TillBillDiscountRow) =>
  inRow(row, "[data-discount-remove]") as HTMLElementTagNameMap["wt-button"];

describe("the bill's foot", () => {
  it("draws a percentage and an amount with what each takes off now, under a Discounts heading", async () => {
    const rows = await drawn(discountFoot(view([tenPercent, tenEuros])));

    expect(host.querySelector("wt-course-heading")!.textContent!.trim()).toBe("Discounts");
    expect(rows.map((row) => text(row, "[data-discount-label]"))).toEqual(["Discount", "Discount"]);
    expect(rows.map((row) => text(row, "[data-discount-amount]"))).toEqual([
      "−\u2060€4.50",
      "−\u2060€10.00",
    ]);
    expect(rows.map((row) => remove(row).getAttribute("aria-label"))).toEqual([
      "Remove 10%",
      "Remove Discount €10.00",
    ]);
    expect(rows.map((row) => remove(row).textContent!.trim())).toEqual(["×", "×"]);
  });

  it("names a set menu's discount by its set menu, and says Set menu once the till cannot find it", async () => {
    const gone: PendingDiscountView = {
      ...menuHalf,
      id: "d-gone",
      target: { kind: "set_menu", lineId: null },
    };
    const rows = await drawn(discountFoot(view([menuHalf, gone])));

    expect(rows.map((row) => text(row, "[data-discount-label]"))).toEqual([
      "Discount · Lunch menu",
      "Discount · Set menu",
    ]);
  });

  it("labels a free set menu Free, and a free bill, which is held as 100% off, Discount", async () => {
    const free = { action: "comp" as const, percentBp: null, amount: null };
    const rows = await drawn(
      discountFoot(
        view([
          { ...tenPercent, percentBp: 10000, id: "d-free" },
          { ...menuHalf, ...free, id: "d-free-menu" },
        ]),
      ),
    );

    expect(rows.map((row) => text(row, "[data-discount-label]"))).toEqual([
      "Discount",
      "Free · Lunch menu",
    ]);
  });

  it("leaves a dish's discount out of the foot", async () => {
    const rows = await drawn(discountFoot(view([burgerShare, tenEuros])));

    expect(rows.map((row) => row.discount.id)).toEqual(["d-eur"]);
  });

  it("labels a whole-bill discount's share on a dish the surface does not draw as under a dish, naming the dish, and a dish's own discount the same way", async () => {
    const own: PendingDiscountView = { ...burgerShare, id: "d-own", origin: "given" };
    const rows = await drawn(discountFoot(view([burgerShare, own]), [], new Set()));

    expect(rows.map((row) => row.discount.id)).toEqual(["d-share", "d-own"]);
    expect(rows.map((row) => text(row, "[data-discount-label]"))).toEqual([
      "Discount · Burger",
      "Discount · Burger",
    ]);
  });

  it("draws nothing, not even its heading, for a bill with no discount on the bill", async () => {
    const rows = await drawn(discountFoot(view([burgerShare])));

    expect(rows).toEqual([]);
    expect(host.querySelector("wt-course-heading")).toBeNull();
  });

  it("marks an amount bigger than the bill, which takes what the bill costs, in the text colour", async () => {
    const [row] = await drawn(
      discountFoot(view([{ ...tenEuros, holds: "cut_down", takes: "6.50" }])),
    );

    expect(text(row!, "[data-discount-mark]")).toBe("More than the bill");
    expect(text(row!, "[data-discount-amount]")).toBe("−\u2060€6.50");
    expect(getComputedStyle(inRow(row!, "[data-discount-amount]")!).color).toBe(
      tokenColour(row!.shadowRoot!, "--wt-color-text"),
    );
  });

  it("marks a set menu's discount whose set menu has gone, which takes nothing, muted", async () => {
    const [row] = await drawn(
      discountFoot(view([{ ...menuHalf, holds: "set_menu_gone", takes: "0.00" }])),
    );

    expect(text(row!, "[data-discount-mark]")).toBe("No longer applies");
    expect(text(row!, "[data-discount-amount]")).toBe("€0.00");
    expect(getComputedStyle(inRow(row!, "[data-discount-amount]")!).color).toBe(
      tokenColour(row!.shadowRoot!, "--wt-color-text-muted"),
    );
  });

  it("while the order's sum is not known, leaves empty only the amounts a new dish can change, and keeps each × in place", async () => {
    const bill = [
      tenPercent,
      tenEuros,
      { ...tenEuros, id: "d-cut", holds: "cut_down" as const, takes: "6.50" },
      { ...menuHalf, id: "d-free", action: "comp" as const, percentBp: null },
    ];
    const place = (row: TillBillDiscountRow) => remove(row).getBoundingClientRect().x;
    const known = (await drawn(discountFoot(view(bill)))).map(place);
    const rows = await drawn(discountFoot(view(bill, { unpriced: true })));

    expect(rows.map((row) => text(row, "[data-discount-amount]"))).toEqual([
      "",
      "−\u2060€10.00",
      "",
      "−\u2060€5.50",
    ]);
    expect(rows.map((row) => text(row, "[data-discount-label]"))).toEqual([
      "Discount",
      "Discount",
      "Discount",
      "Free · Lunch menu",
    ]);
    expect(text(rows[2]!, "[data-discount-mark]")).toBe("More than the bill");
    expect(rows.map(place)).toEqual(known);
  });

  it("a discount that holds is not marked", async () => {
    const [row] = await drawn(discountFoot(view([tenPercent])));

    expect(inRow(row!, "[data-discount-mark]")).toBeNull();
    expect(row!.hasAttribute("marked")).toBe(false);
  });
});

describe("what was taken off", () => {
  const taken = (over: Partial<TakenOffDiscount> = {}) => ({
    ...takenDiscount({ kind: "bill" }),
    ...over,
  });

  it("draws a removed discount after the standing ones, its amount crossed out, with × to put it back", async () => {
    const rows = await drawn(discountFoot(view([tenPercent], { takenOff: [taken()] })));
    expect(rows).toHaveLength(2);
    const row = rows[1]!;
    expect(row.shadowRoot!.textContent).toContain("Discount removed");
    const amounts = [...row.shadowRoot!.querySelectorAll("*")].filter((part) =>
      getComputedStyle(part).textDecorationLine.includes("line-through"),
    );
    expect(amounts.map((part) => part.textContent!.replace(/[\u2060\s]/g, ""))).toContain("−€9.00");
    const heard = vi.fn();
    host.addEventListener("put-back", (event) =>
      heard((event as CustomEvent<PutBackDetail>).detail),
    );
    inRow(row, "[data-put-back]")!.click();
    expect(heard).toHaveBeenCalledExactlyOnceWith({ recordId: "record-discount" });
    expect(inRow(row, "[data-discount-remove]")).toBeNull();
  });

  it("has no × where the box says it cannot be put back", async () => {
    const [row] = await drawn(discountFoot(view([], { takenOff: [taken({ canPutBack: false })] })));
    expect(row!.shadowRoot!.textContent).toContain("Discount removed");
    expect(inRow(row!, "[data-put-back]")).toBeNull();
  });

  it("has no × while money moves, on the bill, a dish or a set menu", async () => {
    for (const moneyMoves of [true, false]) {
      const at = (target: PendingDiscountView["target"]) =>
        view([], { takenOff: [takenDiscount(target)], moneyMoves });
      for (const drawnAs of [
        discountFoot(at({ kind: "bill" })),
        discountsUnder(at({ kind: "line", lineId: "steak" }), ["steak"], false),
        setMenuDiscountsUnder(at({ kind: "set_menu", lineId: "menu" }), "menu", "Lunch"),
      ]) {
        const [row] = await drawn(drawnAs);
        expect(row!.shadowRoot!.textContent).toContain("Discount removed");
        expect(inRow(row!, "[data-put-back]") === null).toBe(moneyMoves);
      }
    }
  });

  it("says nothing of a limit it was past, and a standing discount drawn after it is not crossed out", async () => {
    const steak = { kind: "line" as const, lineId: "steak" };
    const past = taken();
    past.discount = { ...past.discount, target: steak, holds: "cut_down" as const };
    const [row] = await drawn(discountsUnder(view([], { takenOff: [past] }), ["steak"], false));
    expect(inRow(row!, "[data-discount-mark]")).toBeNull();
    const standing = { ...past.discount, id: "d-1", holds: "yes" as const };
    const [again] = await drawn(discountsUnder(view([standing]), ["steak"], false));
    expect(again).toBe(row);
    expect(getComputedStyle(inRow(again!, ".amount")!).textDecorationLine).toBe("none");
  });

  it("keeps the view while nothing changed, and makes another for what came off or money moving", () => {
    const views = billDiscountsViews();
    const lines = [{ id: "steak", name: "Steak" }];
    const bill = { discounts: [tenPercent] };
    const first = views(bill, lines, null);
    expect(views({ ...bill }, lines, null)).toBe(first);
    const off = { ...bill, takenOff: [taken()] };
    expect(views(off, lines, null).takenOff).toBe(off.takenOff);
    expect(views(off, lines, null, undefined, true).moneyMoves).toBe(true);
  });

  it("waits, with its own × turning, while it is put back, and holds every other ×", async () => {
    const [standing, row] = await drawn(
      discountFoot(view([tenPercent], { takenOff: [taken()], removing: "record-discount" })),
    );
    const x = inRow(row!, "[data-put-back]") as HTMLElementTagNameMap["wt-button"];
    expect(x.loading).toBe(true);
    expect(remove(standing!).disabled).toBe(true);
  });
});

describe("Remove", () => {
  it("asks to take the discount off, naming it and the surface", async () => {
    const [row] = await drawn(discountFoot(view([tenPercent], { counter: true })));
    const heard = vi.fn();
    host.addEventListener("remove-discount", (event) =>
      heard((event as CustomEvent<RemoveDiscountDetail>).detail),
    );

    remove(row!).click();

    expect(heard).toHaveBeenCalledExactlyOnceWith({
      discountId: "d-10",
      counter: true,
    });
  });

  it("while one Remove is out, it shows its loading state and every other Remove on the bill is disabled", async () => {
    render(
      html`${discountFoot(view([tenPercent, tenEuros], { removing: "d-eur" }))}
      ${discountsUnder(view([burgerShare], { removing: "d-eur" }), ["burger"], true)}`,
      host,
    );
    const rows = [...host.querySelectorAll<TillBillDiscountRow>("till-bill-discount-row")];
    await Promise.all(rows.map((row) => row.updateComplete));
    const heard = vi.fn();
    host.addEventListener("remove-discount", heard);

    expect(rows.map((row) => [row.discount.id, remove(row).loading, remove(row).disabled])).toEqual(
      [
        ["d-10", false, true],
        ["d-eur", true, true],
        ["d-share", false, true],
      ],
    );
    (remove(rows[0]!).shadowRoot!.querySelector("button") as HTMLButtonElement).click();
    expect(heard).not.toHaveBeenCalled();
  });
});

describe("the × and the amounts", () => {
  const edge = (node: Element) => node.getBoundingClientRect();
  const amountEnds = (rows: readonly TillBillDiscountRow[]) =>
    rows.map((row) => edge(inRow(row, "[data-discount-amount]")!).right);

  it.each([360, 390, 800])(
    "at %d px, stand in the same columns at the foot and under a dish, with nothing past the row",
    async (width) => {
      host.style.width = `${width}px`;
      const bill = view([tenPercent, { ...tenEuros, holds: "cut_down" }, burgerShare]);
      const rows = await drawn(
        html`${discountsUnder(bill, ["burger"], true)}${discountFoot(bill)}`,
      );

      expect(rows).toHaveLength(3);
      for (const row of rows) {
        const x = edge(remove(row).shadowRoot!.querySelector("button")!);
        expect([x.width, x.height]).toEqual([44, 44]);
        expect(x.right).toBe(edge(row).right);
        expect(edge(inRow(row, "[data-discount-amount]")!).right).toBe(x.left);
      }
    },
  );

  it("show the ×'s whole keyboard focus ring, inside its tap area", async () => {
    const bill = view([tenPercent, burgerShare]);
    const rows = await drawn(html`${discountsUnder(bill, ["burger"], true)}${discountFoot(bill)}`);
    expect(rows).toHaveLength(2);
    for (const row of rows) await expectRingInside(remove(row));
  });

  it("keeps the amounts' column while a discount is being removed, and on a surface that offers no ×", async () => {
    const [idle] = amountEnds(await drawn(discountFoot(view([tenPercent]))));
    const removing = await drawn(discountFoot(view([tenPercent], { removing: "d-10" })));
    expect(amountEnds(removing)).toEqual([idle]);
    const x = remove(removing[0]!);
    const inner = x.shadowRoot!.querySelector("button")!;
    expect(inner.querySelector("wt-spinner")!.checkVisibility()).toBe(true);
    expect(x.querySelector("span")!.checkVisibility()).toBe(false);
    expect(edge(inner).width).toBe(44);
    const rows = await drawn(discountFoot(view([tenPercent], { readOnly: true })));
    expect(remove(rows[0]!)).toBeNull();
    expect(amountEnds(rows)).toEqual([idle]);
  });
});

describe("under a dish", () => {
  it.each(["line", "set_menu"] as const)(
    "leaves a percentage on a %s empty while the order's sum is not known",
    async (kind) => {
      const bill = view([{ ...tenPercent, target: { kind, lineId: "burger" } }], {
        unpriced: true,
      });
      const [row] = await drawn(
        kind === "line"
          ? discountsUnder(bill, ["burger"], true)
          : setMenuDiscountsUnder(bill, "burger", "Lunch menu"),
      );

      expect(text(row!, "[data-discount-label]")).toBe("Discount");
      expect(text(row!, "[data-discount-amount]")).toBe("");
      expect(remove(row!).disabled).toBe(false);
    },
  );

  it("draws a dish's discount as Discount, with its amount and a Remove naming the dish", async () => {
    const rows = await drawn(discountsUnder(view([burgerShare, tenEuros]), ["burger"], true));
    const heard = vi.fn();
    host.addEventListener("remove-discount", (event) =>
      heard((event as CustomEvent<RemoveDiscountDetail>).detail),
    );

    expect(rows.map((row) => row.discount.id)).toEqual(["d-share"]);
    expect(text(rows[0]!, "[data-discount-label]")).toBe("Discount");
    expect(text(rows[0]!, "[data-discount-amount]")).toBe("−\u2060€1.20");
    expect(remove(rows[0]!).getAttribute("aria-label")).toBe("Remove €1.20 off the Burger");
    remove(rows[0]!).click();
    expect(heard).toHaveBeenCalledExactlyOnceWith({
      discountId: "d-share",
      counter: false,
    });
  });

  it("draws a discount split across rows with only the share on each row's lines, and whole under a row holding all of them", async () => {
    const both: PendingDiscountView = {
      ...burgerShare,
      id: "d-both",
      origin: "given",
      action: "discount_percent",
      percentBp: 1000,
      amount: null,
      target: { kind: "line", lineId: "p1" },
      lines: [
        { lineId: "p1", takes: "0.33" },
        { lineId: "p2", takes: "0.34" },
      ],
      takes: "0.66",
    };
    const amounts = async (lineIds: string[]) =>
      (await drawn(discountsUnder(view([both]), lineIds, true))).map((row) =>
        text(row, "[data-discount-amount]"),
      );

    expect(await amounts(["p1"])).toEqual(["−\u2060€0.33"]);
    expect(await amounts(["p2"])).toEqual(["−\u2060€0.34"]);
    expect(await amounts(["p1", "p2"])).toEqual(["−\u2060€0.66"]);
  });

  it("names Remove on a row holding a share of a split Free by the whole it takes off, since Remove takes it all off", async () => {
    const free: PendingDiscountView = {
      ...burgerShare,
      id: "d-free",
      origin: "given",
      action: "comp",
      amount: null,
      target: { kind: "line", lineId: "p1" },
      lines: [
        { lineId: "p1", takes: "7.80" },
        { lineId: "p2", takes: "7.80" },
      ],
      takes: "15.60",
    };
    const heard: string[] = [];
    host.addEventListener("remove-discount", (event) =>
      heard.push((event as CustomEvent<RemoveDiscountDetail>).detail.discountId),
    );
    const shown: (string | null | undefined)[][] = [];
    for (const lineIds of [["p1"], ["p2"]]) {
      const [row] = await drawn(
        discountsUnder(view([free], { nameOf: () => "Burger" }), lineIds, true),
      );
      shown.push([text(row!, "[data-discount-amount]"), remove(row!).getAttribute("aria-label")]);
      remove(row!).click();
    }

    expect(shown).toEqual([
      ["−\u2060€7.80", "Remove €15.60 off the Burger"],
      ["−\u2060€7.80", "Remove €15.60 off the Burger"],
    ]);
    expect(heard).toEqual(["d-free", "d-free"]);
  });

  it("names Remove under an extra's row by the dish the discount is on, since Remove takes the whole of it off, keeping the extra's label", async () => {
    const onBurger = (over: Partial<PendingDiscountView>): PendingDiscountView => ({
      ...burgerShare,
      origin: "given",
      target: { kind: "line", lineId: "burger" },
      ...over,
    });
    const discounts = view(
      [
        onBurger({
          id: "d-free",
          action: "comp",
          amount: null,
          lines: [
            { lineId: "burger", takes: "12.00" },
            { lineId: "cheese", takes: "1.50" },
          ],
          takes: "13.50",
        }),
        onBurger({
          id: "d-pc",
          action: "discount_percent",
          percentBp: 1000,
          amount: null,
          lines: [
            { lineId: "burger", takes: "1.20" },
            { lineId: "cheese", takes: "0.15" },
          ],
          takes: "1.35",
        }),
      ],
      { nameOf: (lineId) => ({ burger: "Burger", cheese: "Cheese" })[lineId] },
    );
    const heard: string[] = [];
    host.addEventListener("remove-discount", (event) =>
      heard.push((event as CustomEvent<RemoveDiscountDetail>).detail.discountId),
    );
    const shown: (string | null | undefined)[][] = [];
    for (const [lineIds, words] of [
      [["burger"], []],
      [["cheese"], ["cheese"]],
    ]) {
      for (const row of await drawn(discountsUnder(discounts, lineIds!, true, words))) {
        shown.push([
          text(row, "[data-discount-label]"),
          text(row, "[data-discount-amount]"),
          remove(row).getAttribute("aria-label"),
        ]);
        remove(row).click();
      }
    }

    expect(shown).toEqual([
      ["Free", "−\u2060€12.00", "Remove €13.50 off the Burger"],
      ["Discount", "−\u2060€1.20", "Remove 10% off the Burger"],
      ["Free · Cheese", "−\u2060€1.50", "Remove €13.50 off the Burger"],
      ["Discount · Cheese", "−\u2060€0.15", "Remove 10% off the Burger"],
    ]);
    expect(heard).toEqual(["d-free", "d-pc", "d-free", "d-pc"]);
  });

  it("draws nothing under a row whose share of a split discount is zero while the discount takes something, but a discount taking nothing still draws", async () => {
    const both: PendingDiscountView = {
      ...burgerShare,
      id: "d-both",
      origin: "given",
      action: "discount_percent",
      percentBp: 1000,
      amount: null,
      target: { kind: "line", lineId: "p1" },
      lines: [
        { lineId: "p1", takes: "0.00" },
        { lineId: "p2", takes: "0.78" },
      ],
      takes: "0.78",
    };
    const idle: PendingDiscountView = {
      ...both,
      id: "d-idle",
      lines: [
        { lineId: "p1", takes: "0.00" },
        { lineId: "p2", takes: "0.00" },
      ],
      takes: "0.00",
    };
    const amounts = async (discount: PendingDiscountView, lineIds: string[]) =>
      (await drawn(discountsUnder(view([discount]), lineIds, true))).map((row) =>
        text(row, "[data-discount-amount]"),
      );

    expect(await amounts(both, ["p1"])).toEqual([]);
    expect(await amounts(both, ["p2"])).toEqual(["−\u2060€0.78"]);
    expect(await amounts(both, ["p1", "p2"])).toEqual(["−\u2060€0.78"]);
    expect(await drawn(discountsUnder(view([idle]), ["p1"], true))).toHaveLength(1);
  });

  it("labels a dish's own discount and a moved share Discount, and one given with Free Free; Remove names the dish", async () => {
    const own = (over: Partial<PendingDiscountView>): PendingDiscountView => ({
      ...burgerShare,
      origin: "given",
      ...over,
    });
    const rows = await drawn(
      discountsUnder(
        view([
          own({ id: "d-pc", action: "discount_percent", percentBp: 1000, amount: null }),
          own({ id: "d-two", amount: "2.00", takes: "2.00" }),
          own({ id: "d-free", action: "comp", amount: null, takes: "14.50" }),
          burgerShare,
        ]),
        ["burger"],
        true,
      ),
    );
    const heard = vi.fn();
    host.addEventListener("remove-discount", (event) =>
      heard((event as CustomEvent<RemoveDiscountDetail>).detail),
    );

    expect(rows.map((row) => [row.discount.id, text(row, "[data-discount-label]")])).toEqual([
      ["d-pc", "Discount"],
      ["d-two", "Discount"],
      ["d-free", "Free"],
      ["d-share", "Discount"],
    ]);
    expect(remove(rows[1]!).getAttribute("aria-label")).toBe("Remove €2.00 off the Burger");
    remove(rows[1]!).click();
    expect(heard).toHaveBeenCalledExactlyOnceWith({
      discountId: "d-two",
      counter: false,
    });
  });

  it("sends the selected discount id, in English and Spanish", async () => {
    const own = (over: Partial<PendingDiscountView>): PendingDiscountView => ({
      ...burgerShare,
      origin: "given",
      ...over,
    });
    const discounts = view([
      own({ id: "d-pc", action: "discount_percent", percentBp: 1000, amount: null }),
      own({ id: "d-free", action: "comp", amount: null, takes: "14.50" }),
    ]);
    const heard: string[] = [];
    host.addEventListener("remove-discount", (event) =>
      heard.push((event as CustomEvent<RemoveDiscountDetail>).detail.discountId),
    );

    for (const row of await drawn(discountsUnder(discounts, ["burger"], true))) remove(row).click();
    setLocale("es");
    for (const row of await drawn(discountsUnder(discounts, ["burger"], true))) remove(row).click();

    expect(heard).toEqual(["d-pc", "d-free", "d-pc", "d-free"]);
  });

  it("names Remove on a dish's discount, in English and Spanish", async () => {
    const own = (over: Partial<PendingDiscountView>): PendingDiscountView => ({
      ...burgerShare,
      origin: "given",
      ...over,
    });
    const discounts = view([
      own({ id: "d-pc", action: "discount_percent", percentBp: 1000, amount: null }),
      own({ id: "d-free", action: "comp", amount: null, takes: "14.50" }),
    ]);
    const spoken = async () =>
      (await drawn(discountsUnder(discounts, ["burger"], true))).map((row) =>
        remove(row).getAttribute("aria-label"),
      );

    const english = await spoken();
    setLocale("es");
    const spanish = await spoken();

    expect([...english, ...spanish]).toEqual([
      "Remove 10% off the Burger",
      "Remove €14.50 off the Burger",
      "Quitar descuento del 10\u00a0% en Burger",
      "Quitar descuento de 14,50\u00a0€ en Burger",
    ]);
  });

  it("names a dish's Free that no longer takes anything as Free, never as €0.00 off, in English and Spanish", async () => {
    const free = (over: Partial<PendingDiscountView>): PendingDiscountView => ({
      ...burgerShare,
      origin: "given",
      action: "comp",
      percentBp: null,
      amount: null,
      ...over,
    });
    const discounts = view([
      free({ id: "d-gone", holds: "set_menu_gone", takes: "0.00" }),
      free({ id: "d-zero", takes: "0.00" }),
    ]);
    const heard: string[] = [];
    host.addEventListener("remove-discount", (event) =>
      heard.push((event as CustomEvent<RemoveDiscountDetail>).detail.discountId),
    );
    const spoken: (string | null)[] = [];
    const press = async () => {
      for (const row of await drawn(discountsUnder(discounts, ["burger"], true))) {
        spoken.push(remove(row).getAttribute("aria-label"));
        remove(row).click();
      }
    };

    await press();
    setLocale("es");
    await press();

    expect(spoken).toEqual([
      "Remove Free on the Burger",
      "Remove Free on the Burger",
      "Quitar Burger gratis",
      "Quitar Burger gratis",
    ]);
    expect(heard).toEqual(["d-gone", "d-zero", "d-gone", "d-zero"]);
  });

  it("labels a dish's held Free Gratis in Spanish, and one on an extra its row shows as words Gratis · the extra", async () => {
    setLocale("es");
    const free = { origin: "given", action: "comp", percentBp: null, amount: null } as const;
    const rows = await drawn(
      discountsUnder(
        view(
          [
            { ...burgerShare, ...free, id: "d-burger", takes: "12.00" },
            {
              ...burgerShare,
              ...free,
              id: "d-olives",
              target: { kind: "line", lineId: "olives" },
              lines: [{ lineId: "olives", takes: "1.20" }],
            },
          ],
          { nameOf: (lineId) => ({ burger: "Burger", olives: "Olives" })[lineId] },
        ),
        ["burger", "olives"],
        true,
        ["olives"],
      ),
    );

    expect(rows.map((row) => text(row, "[data-discount-label]"))).toEqual([
      "Gratis",
      "Gratis · Olives",
    ]);
  });

  it("marks a dish's own discount bigger than the dish with the dish's words, keeping its label", async () => {
    const [row] = await drawn(
      discountsUnder(
        view([{ ...burgerShare, origin: "given", holds: "cut_down" }]),
        ["burger"],
        false,
      ),
    );

    expect(text(row!, "[data-discount-label]")).toBe("Discount");
    expect(text(row!, "[data-discount-mark]")).toBe("More than the dish's price");
  });

  it("draws nothing under a dish no discount is on", async () => {
    const rows = await drawn(discountsUnder(view([burgerShare, tenEuros]), ["hake"], true));

    expect(rows).toEqual([]);
  });

  it("marks a dish's discount bigger than the dish with the dish's words", async () => {
    const [row] = await drawn(
      discountsUnder(view([{ ...burgerShare, holds: "cut_down" }]), ["burger"], false),
    );

    expect(text(row!, "[data-discount-mark]")).toBe("More than the dish's price");
  });

  it("takes the dish's state: muted under a sent dish, the text colour under a new one", async () => {
    const [quiet] = await drawn(discountsUnder(view([burgerShare]), ["burger"], true));
    const quietColour = getComputedStyle(inRow(quiet!, "[data-discount-amount]")!).color;
    const [loud] = await drawn(discountsUnder(view([burgerShare]), ["burger"], false));

    expect(quietColour).toBe(tokenColour(quiet!.shadowRoot!, "--wt-color-text-muted"));
    expect(getComputedStyle(inRow(loud!, "[data-discount-amount]")!).color).toBe(
      tokenColour(loud!.shadowRoot!, "--wt-color-text"),
    );
  });
});

describe("the word on a discount's line", () => {
  const onLine = (over: Partial<PendingDiscountView>): PendingDiscountView => ({
    ...burgerShare,
    origin: "given",
    ...over,
  });
  const percent = { action: "discount_percent", percentBp: 1000, amount: null } as const;
  const amount = { action: "discount_amount", percentBp: null, amount: "2.00" } as const;

  it.each([
    ["en", "Discount", "−\u2060€9.50"],
    ["es", "Descuento", "−9,50\u00a0€"],
    ["ca-ES", "Descompte", "−9,50\u00a0€"],
    ["ca-ES-valencia", "Descompte", "−9,50\u00a0€"],
    ["gl-ES", "Desconto", "−9,50\u00a0€"],
  ])("in %s, a dish with its whole price off reads %s, %s and ×", async (locale, word, off) => {
    setLocale(locale);
    const whole = onLine({
      ...percent,
      percentBp: 10000,
      lines: [{ lineId: "burger", takes: "9.50" }],
      takes: "9.50",
    });
    const [row] = await drawn(discountsUnder(view([whole]), ["burger"], true));

    expect(text(row!, "[data-discount-label]")).toBe(word);
    expect(text(row!, "[data-discount-amount]")).toBe(off);
    expect(remove(row!).textContent!.trim()).toBe("×");
  });

  it.each([
    ["a percentage", percent],
    ["an amount", amount],
  ])(
    "%s reads Discount under a dish, an extra and a set menu, and at the foot",
    async (_, given) => {
      const bill = view([
        onLine({ ...given, id: "d-dish" }),
        onLine({
          ...given,
          id: "d-extra",
          target: { kind: "line", lineId: "bacon" },
          lines: [{ lineId: "bacon", takes: "1.20" }],
        }),
        { ...menuHalf, ...given },
        { ...tenPercent, ...given, id: "d-bill" },
      ]);
      const rows = await drawn(
        html`${discountsUnder(bill, ["burger"], true)}${discountsUnder(bill, ["bacon"], true)}
        ${setMenuDiscountsUnder(bill, "menu-1", "Lunch menu")}${discountFoot(bill, ["menu-1"])}`,
      );

      expect(rows.map((row) => [row.discount.id, text(row, "[data-discount-label]")])).toEqual([
        ["d-dish", "Discount"],
        ["d-extra", "Discount"],
        ["d-menu", "Discount"],
        ["d-bill", "Discount"],
      ]);
    },
  );

  it.each([
    [
      "on one dish",
      () =>
        discountsUnder(
          view([
            onLine({
              ...percent,
              id: "d-pc",
              lines: [{ lineId: "burger", takes: "1.45" }],
              takes: "1.45",
            }),
            onLine({
              ...amount,
              id: "d-eur",
              lines: [{ lineId: "burger", takes: "2.00" }],
              takes: "2.00",
            }),
          ]),
          ["burger"],
          true,
        ),
      ["−\u2060€1.45", "Remove 10% off the Burger"],
      ["−\u2060€2.00", "Remove €2.00 off the Burger"],
    ],
    [
      "at the foot",
      () => discountFoot(view([{ ...tenPercent, id: "d-pc" }, tenEuros])),
      ["−\u2060€4.50", "Remove 10%"],
      ["−\u2060€10.00", "Remove Discount €10.00"],
    ],
  ])(
    "two discounts %s both read Discount, told apart by their amounts and spoken names, and each Remove sends its own",
    async (_, draw, first, second) => {
      const rows = await drawn(draw());
      const heard: string[] = [];
      host.addEventListener("remove-discount", (event) =>
        heard.push((event as CustomEvent<RemoveDiscountDetail>).detail.discountId),
      );
      for (const row of rows) remove(row).click();

      expect(
        rows.map((row) => [
          text(row, "[data-discount-label]"),
          text(row, "[data-discount-amount]"),
          remove(row).getAttribute("aria-label"),
        ]),
      ).toEqual([
        ["Discount", ...first],
        ["Discount", ...second],
      ]);
      expect(heard).toEqual(["d-pc", "d-eur"]);
    },
  );
});

describe("under a set menu", () => {
  const gone: PendingDiscountView = {
    ...menuHalf,
    id: "d-gone",
    target: { kind: "set_menu", lineId: null },
    holds: "set_menu_gone",
    takes: "0.00",
  };
  const elsewhere: PendingDiscountView = {
    ...menuHalf,
    id: "d-elsewhere",
    target: { kind: "set_menu", lineId: "menu-9" },
  };

  it("draws a set menu's discount as Discount alone, with a Remove naming the set menu", async () => {
    const rows = await drawn(
      setMenuDiscountsUnder(
        view([menuHalf, tenPercent, burgerShare, gone]),
        "menu-1",
        "Lunch menu",
      ),
    );
    const heard = vi.fn();
    host.addEventListener("remove-discount", (event) =>
      heard((event as CustomEvent<RemoveDiscountDetail>).detail),
    );

    expect(rows.map((row) => row.discount.id)).toEqual(["d-menu"]);
    expect(rows[0]!.form).toBe("dish");
    expect(text(rows[0]!, "[data-discount-label]")).toBe("Discount");
    expect(text(rows[0]!, "[data-discount-amount]")).toBe("−\u2060€5.50");
    expect(remove(rows[0]!).getAttribute("aria-label")).toBe("Remove 50% off the Lunch menu");
    remove(rows[0]!).click();
    expect(heard).toHaveBeenCalledExactlyOnceWith({
      discountId: "d-menu",
      counter: false,
    });
  });

  it("leaves out of the foot a set menu's discount the surface draws under its set menu, keeping the bill's, a gone one and one on a set menu it does not draw", async () => {
    const rows = await drawn(
      discountFoot(view([menuHalf, tenPercent, gone, elsewhere]), ["menu-1"]),
    );

    expect(rows.map((row) => row.discount.id)).toEqual(["d-10", "d-gone", "d-elsewhere"]);
    expect(rows.map((row) => text(row, "[data-discount-label]"))).toEqual([
      "Discount",
      "Discount · Set menu",
      "Discount · Set menu",
    ]);
    expect(text(rows[1]!, "[data-discount-mark]")).toBe("No longer applies");
  });

  it("draws no Discounts heading when every discount sits under its set menu", async () => {
    const rows = await drawn(discountFoot(view([menuHalf, burgerShare]), ["menu-1"]));

    expect(rows).toEqual([]);
    expect(host.querySelector("wt-course-heading")).toBeNull();
  });
});

describe("tokens", () => {
  it("paints the row, its mark and its strip from their tokens", async () => {
    const tokens = {
      "--wt-color-surface": "rgb(1, 2, 3)",
      "--wt-color-border": "rgb(4, 5, 6)",
      "--wt-color-text": "rgb(7, 8, 9)",
      "--wt-color-warning": "rgb(10, 11, 12)",
      "--wt-color-tab-warning-tint": "rgb(13, 14, 15)",
      "--wt-font-size-lg": "17px",
      "--wt-font-size-sm": "11px",
    };
    for (const [token, value] of Object.entries(tokens)) host.style.setProperty(token, value);
    const [plain, marked] = await drawn(
      discountFoot(view([tenPercent, { ...tenEuros, holds: "cut_down", takes: "6.50" }])),
    );

    const plainStyle = getComputedStyle(plain!);
    expect(plainStyle.backgroundColor).toBe(tokens["--wt-color-surface"]);
    expect(plainStyle.borderBottomColor).toBe(tokens["--wt-color-border"]);
    expect(plainStyle.borderBottomWidth).toBe("1px");
    expect(plainStyle.color).toBe(tokens["--wt-color-text"]);
    expect(getComputedStyle(inRow(plain!, ".label")!).fontSize).toBe(tokens["--wt-font-size-lg"]);
    const markedStyle = getComputedStyle(marked!);
    expect(markedStyle.backgroundColor).toBe(tokens["--wt-color-tab-warning-tint"]);
    expect(markedStyle.borderLeftColor).toBe(tokens["--wt-color-warning"]);
    expect(markedStyle.borderLeftWidth).toBe("6px");
    const mark = getComputedStyle(inRow(marked!, "[data-discount-mark]")!);
    expect(mark.color).toBe(tokens["--wt-color-warning"]);
    expect(mark.fontSize).toBe(tokens["--wt-font-size-sm"]);
    const button = getComputedStyle(remove(marked!).shadowRoot!.querySelector("button")!);
    expect(button.backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(button.color).toBe(tokens["--wt-color-text"]);
  });
});

it("gives an extra's row its pick on every dish the row stands for, and the dish's row any extra line no row draws", () => {
  const bacon = { productId: "bacon", listId: "extras" };
  expect(
    dishAndExtraLineIds(
      ["burger-1", "burger-2"],
      [
        { id: "bacon-1", ...bacon },
        { id: "gone-1", productId: "gone", listId: "extras" },
        { id: "bacon-2", ...bacon },
      ],
      [bacon],
    ),
  ).toEqual({
    dish: ["burger-1", "burger-2", "gone-1"],
    extras: [["bacon-1", "bacon-2"]],
    unclaimed: ["gone-1"],
  });
});
