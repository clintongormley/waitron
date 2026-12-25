import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { decimal, type PendingDiscountView } from "@waitron/shared";
import { courses, daily, seaBass, special } from "../../test/set-menu-widgets.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import {
  tableSetMenuBill,
  type BillMenu,
  type TableSetMenuBill,
} from "../state/table-set-menu-bill.js";
import type { BillDiscountsView, TillBillDiscountRow } from "./bill-discount-row.js";
import { TillSetMenuBillView } from "./set-menu-bill-view.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";

afterEach(cleanupWidgets);

function display(count: number): TableSetMenuBill {
  const menus: BillMenu[] = Array.from({ length: count }, (_, index) => {
    const copy = index === count - 1 ? special : daily;
    return {
      key: String(index),
      kind: copy.menuId,
      name: copy.name,
      saved: true,
      amount: decimal(copy.terms.price),
      places: copy.terms.lines.map((term) => ({ term, dishes: [] })),
    };
  });
  menus[0]!.places[1]!.dishes = [
    {
      name: "Sirloin",
      quantity: decimal("1"),
      amount: decimal("5.00"),
      options: ["Medium"],
      place: { key: "0", place: 1 },
      unsent: false,
      cancelled: true,
    },
  ];
  return {
    menus,
    other: [],
    total: (24 + (count - 1) * 14).toFixed(2),
    savedTotal: (24 + (count - 1) * 14).toFixed(2),
    exact: false,
    sent: new Map(),
    draft: new Map(),
  };
}

async function mountBill(count: number, theme?: "light" | "dark") {
  return mountWidget<TillSetMenuBillView>(
    "till-set-menu-bill-view",
    {
      bill: display(count),
      courseNames: courses,
    },
    theme,
  );
}

it("shows the unit on an unsent weighed dish in the bill view", async () => {
  const dish = {
    ...seaBass,
    product: { ...seaBass.product, pricingUnit: "weight" as const },
    quantity: "0.500",
  };
  const bill = tableSetMenuBill({ total: "0.00" }, [], [dish], undefined, [], () => "");
  const { el } = await mountWidget<TillSetMenuBillView>("till-set-menu-bill-view", { bill });
  expect(el.shadowRoot!.querySelector("[data-bill-dish] .name")?.textContent).toMatch(
    /^Sea bass\u00a0500\u00a0g/,
  );
});

it("shows the options, unfilled places and a charged cancellation in the itemised review", async () => {
  const { el } = await mountBill(6);
  const menus = [...el.shadowRoot!.querySelectorAll("[data-bill-menu]")];
  expect(menus.map((menu) => menu.querySelector(".row .name")!.textContent)).toEqual([
    "Daily menu",
    "Daily menu",
    "Daily menu",
    "Daily menu",
    "Daily menu",
    "Special menu",
  ]);
  expect(menus[0]!.querySelector("[data-bill-dish]")!.textContent).toMatch(
    /Sirloin.*Medium · Cancelled, charged/s,
  );
  expect(menus[0]!.querySelector("[data-bill-dish] .amount")!.textContent).toBe("+€5.00");
  expect(menus[0]!.querySelectorAll(".free")).toHaveLength(3);
});

it("keeps every menu open in review with prices near the right edge", async () => {
  const { el } = await mountBill(7);
  const root = el.shadowRoot!;
  expect(root.querySelector("wt-disclosure")).toBeNull();
  expect(root.querySelectorAll("[data-bill-menu]")).toHaveLength(7);
  const amount = root.querySelector("[data-bill-menu] .amount")!;
  expect(el.getBoundingClientRect().right - amount.getBoundingClientRect().right).toBeLessThan(20);
});

it("aligns the menu and dish names and indents its included plates on a phone", async () => {
  const { innerWidth, innerHeight } = window;
  try {
    await page.viewport(390, 844);
    const { el } = await mountBill(2);
    el.bill = {
      ...display(2),
      other: [
        {
          name: "Burger",
          quantity: decimal("1"),
          amount: decimal("14.50"),
          options: ["Chips"],
          place: null,
          unsent: false,
          cancelled: false,
        },
      ],
    };
    await el.updateComplete;
    const root = el.shadowRoot!;
    const menu = root.querySelector("[data-bill-menu] > .row .name")!;
    const [plate, other] = root.querySelectorAll("[data-bill-dish]");
    const name = other!.querySelector(".name")!;
    const price = other!.querySelector(".amount")!;
    const nameStart = name.getBoundingClientRect().left;
    expect(menu.getBoundingClientRect().left).toBe(nameStart);
    const indent = plate!.querySelector(".name")!.getBoundingClientRect().left - nameStart;
    expect(indent).toBeGreaterThan(0);
    expect(getComputedStyle(name).fontSize).toBe("16px");
    expect(getComputedStyle(name).fontWeight).toBe("500");
    expect(getComputedStyle(price).fontWeight).toBe("400");
    const free = root.querySelector(".free")!;
    expect(free.getBoundingClientRect().height).toBe(other!.getBoundingClientRect().height);
    expect(free.querySelector(".more")!.textContent).toBe("still to order");
    expect(getComputedStyle(price).fontSize).toBe("14px");
    const options = name.querySelector(".more")!;
    expect(options.textContent).toBe("Chips");
    expect(getComputedStyle(options).fontSize).toBe("14px");
    expect(getComputedStyle(options).fontWeight).toBe("400");

    const bill = el.bill!;
    el.bill = {
      ...bill,
      other: [{ ...bill.other[0]!, quantity: decimal("250"), unitName: { en: "ml" } }],
    };
    await el.updateComplete;
    const left = (selector: string) => root.querySelector(selector)!.getBoundingClientRect().left;
    const menuStart = left("[data-bill-menu] > .row .name");
    expect(left("[data-bill-dish]:not(.plate) .name")).toBe(menuStart);
    expect([
      left("[data-bill-dish].plate .name") - menuStart,
      left(".free .name") - menuStart,
    ]).toEqual([indent, indent]);
  } finally {
    await page.viewport(innerWidth, innerHeight);
  }
});

it("shows the inexact estimate and free places in Spanish", async () => {
  const original = currentLocale();
  try {
    setLocale("es-ES");
    const { el } = await mountBill(2);
    const notice = el.shadowRoot!.querySelector(".notice")!;
    const icon = notice.querySelector("wt-icon")!;
    expect(icon.getBoundingClientRect().width).toBe(18);
    const style = getComputedStyle(notice);
    expect(style.backgroundColor).toBe(
      getComputedStyle(el.shadowRoot!.querySelector("[data-bill-menu] > .row")!).backgroundColor,
    );
    expect([style.padding, style.fontSize, style.lineHeight]).toEqual([
      "10px 12px",
      "14px",
      "21px",
    ]);
    const view = page.elementLocator(el);
    await expect
      .element(view.getByText(t("set_menu.bill_not_cheapest"), { exact: true }))
      .toBeVisible();
    expect(el.shadowRoot!.querySelector(".free .more")!.textContent).toBe("por pedir");
    el.bill = { ...display(2), exact: true };
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-not-cheapest]")).toBeNull();
  } finally {
    setLocale(original);
  }
});

const onBill: PendingDiscountView = {
  id: "d-bill",
  lines: [],
  target: { kind: "bill" },
  action: "discount_percent",
  percentBp: 1000,
  amount: null,
  takes: "3.80",
  holds: "yes",
  origin: "given",
  reasonName: "Regular",
};
const onMenu = (id: string, lineId: string | null, over: Partial<PendingDiscountView> = {}) =>
  ({
    ...onBill,
    id,
    target: { kind: "set_menu", lineId },
    percentBp: 5000,
    takes: "7.00",
    ...over,
  }) satisfies PendingDiscountView;
const discountsOf = (discounts: PendingDiscountView[]): BillDiscountsView => ({
  discounts,
  nameOf: () => undefined,
  removing: null,
  counter: false,
  readOnly: true,
});

async function withDiscounts(
  count: number,
  discounts: PendingDiscountView[],
  theme?: "light" | "dark",
) {
  const mounted = await mountBill(count, theme);
  mounted.el.discounts = discountsOf(discounts);
  await mounted.el.updateComplete;
  const rows = [
    ...mounted.el.shadowRoot!.querySelectorAll<TillBillDiscountRow>("till-bill-discount-row"),
  ];
  await Promise.all(rows.map((row) => row.updateComplete));
  return { ...mounted, rows };
}
const labelOf = (row: Element) =>
  row.shadowRoot!.querySelector("[data-discount-label]")!.textContent!.trim();

it("draws a set menu's discount once, under its set menu, and the bill's and a gone set menu's at the foot of the review", async () => {
  const { el, rows } = await withDiscounts(2, [
    onMenu("d-menu", "1"),
    onBill,
    onMenu("d-gone", null, { holds: "set_menu_gone", takes: "0.00" }),
  ]);
  const root = el.shadowRoot!;

  expect(rows.map((row) => row.discount.id).sort()).toEqual(["d-bill", "d-gone", "d-menu"]);
  const menus = root.querySelectorAll("[data-bill-menu]");
  const under = menus[1]!.nextElementSibling as TillBillDiscountRow;
  expect(under.localName).toBe("till-bill-discount-row");
  expect(under.discount.id).toBe("d-menu");
  expect(under.form).toBe("dish");
  expect(labelOf(under)).toBe("Discount");
  expect(under.shadowRoot!.querySelector("[data-discount-remove]")).toBeNull();
  expect(menus[0]!.nextElementSibling?.localName).not.toBe("till-bill-discount-row");

  const foot = root.querySelector("[data-bill-discounts]")!;
  const footRows = [...foot.querySelectorAll<TillBillDiscountRow>("till-bill-discount-row")];
  expect(footRows.map((row) => row.discount.id)).toEqual(["d-bill", "d-gone"]);
  expect(footRows.map(labelOf)).toEqual(["Discount", "Discount · Set menu"]);
  expect(footRows[1]!.shadowRoot!.querySelector("[data-discount-mark]")!.textContent!.trim()).toBe(
    "No longer applies",
  );
  expect(foot.compareDocumentPosition(menus[1]!)).toBe(Node.DOCUMENT_POSITION_PRECEDING);
});

it("ends each discount's amount where the review's prices end", async () => {
  const { el, rows } = await withDiscounts(2, [onMenu("d-menu", "1"), onBill]);
  const ends = (node: Element) => Math.round(node.getBoundingClientRect().right);

  const [price] = [...el.shadowRoot!.querySelectorAll(".row.heading .amount")].map(ends);
  expect(rows.map((row) => ends(row.shadowRoot!.querySelector("[data-discount-amount]")!))).toEqual(
    [price, price],
  );
});

it("draws no Discounts heading when its only discount sits under its set menu", async () => {
  const { el, rows } = await withDiscounts(2, [onMenu("d-menu", "0")]);

  expect(rows.map((row) => row.discount.id)).toEqual(["d-menu"]);
  expect(el.shadowRoot!.querySelector("[data-bill-discounts]")).toBeNull();
});

it.each(["light", "dark"] as const)(
  "keeps a set menu's discount under it and the foot's accessible in %s",
  async (theme) => {
    setLocale("en");
    const { host } = await withDiscounts(
      2,
      [
        onMenu("d-menu", "1"),
        onBill,
        onMenu("d-gone", null, { holds: "set_menu_gone", takes: "0.00" }),
      ],
      theme,
    );
    await expectNoA11yViolations(host);
  },
);

const onDish = (id: string, lineId: string, takes: string) =>
  ({
    ...onBill,
    id,
    target: { kind: "line", lineId },
    lines: [{ lineId, takes }],
    action: "discount_amount",
    percentBp: null,
    amount: takes,
    takes,
  }) satisfies PendingDiscountView;
const lineNames: Record<string, string> = {
  "l-sirloin": "Sirloin",
  "l-burger": "Burger",
  "l-bacon": "Bacon",
  "l-flan": "Flan",
};
const cents = (text: string) => Math.round(Number(text.replace(/[^\d.]/g, "")) * 100);

/** Two set menus, the first holding a saved Sirloin, and a Burger with Bacon outside them. */
async function billWithDishDiscounts(
  count: number,
  discounts: PendingDiscountView[],
  theme?: "light" | "dark",
) {
  const shown = display(count);
  shown.menus[0]!.places[1]!.dishes[0]!.lineIds = ["l-sirloin"];
  shown.menus[0]!.places[1]!.dishes[0]!.extraIds = [];
  shown.other = [
    {
      name: "Burger",
      quantity: decimal("1"),
      amount: decimal("16.00"),
      options: ["Bacon"],
      place: null,
      unsent: false,
      cancelled: false,
      lineIds: ["l-burger"],
      extraIds: ["l-bacon"],
    },
  ];
  const charges =
    shown.menus.reduce(
      (sum, menu) =>
        sum +
        cents(menu.amount) +
        menu.places.reduce(
          (inner, place) => inner + place.dishes.reduce((all, dish) => all + cents(dish.amount), 0),
          0,
        ),
      0,
    ) + 1600;
  const off = discounts.reduce((sum, discount) => sum + cents(discount.takes), 0);
  shown.total = ((charges - off) / 100).toFixed(2);
  const { el, host } = await mountWidget<TillSetMenuBillView>(
    "till-set-menu-bill-view",
    {
      bill: shown,
      courseNames: courses,
      discounts: {
        discounts,
        nameOf: (id: string) => lineNames[id],
        removing: null,
        counter: false,
        readOnly: true,
      },
    },
    theme,
  );
  const rows = [...el.shadowRoot!.querySelectorAll<TillBillDiscountRow>("till-bill-discount-row")];
  await Promise.all(rows.map((row) => row.updateComplete));
  return { el, host, rows, shown };
}

it("draws each held discount once by its dish, with charges less discounts adding to the total", async () => {
  const discounts = [
    onMenu("d-menu", "1"),
    onDish("d-sirloin", "l-sirloin", "2.00"),
    onDish("d-burger", "l-burger", "1.00"),
    onDish("d-bacon", "l-bacon", "0.50"),
    onDish("d-flan", "l-flan", "0.70"),
    onBill,
  ];
  const { el, rows, shown } = await billWithDishDiscounts(2, discounts);
  const root = el.shadowRoot!;
  expect(rows.map((row) => row.discount.id).sort()).toEqual(discounts.map(({ id }) => id).sort());
  const byId = (id: string) => rows.find((row) => row.discount.id === id)!;
  const menus = root.querySelectorAll("[data-bill-menu]");
  expect(byId("d-sirloin").previousElementSibling).toBe(menus[0]);
  expect(byId("d-sirloin").checkVisibility()).toBe(true);
  expect(labelOf(byId("d-sirloin"))).toBe("Discount · Sirloin");
  const burger = [...root.querySelectorAll("[data-bill-dish]")].find((row) =>
    row.textContent!.includes("Burger"),
  )!;
  expect(burger.nextElementSibling).toBe(byId("d-burger"));
  expect(labelOf(byId("d-burger"))).toBe("Discount");
  expect(byId("d-burger").nextElementSibling).toBe(byId("d-bacon"));
  expect(labelOf(byId("d-bacon"))).toBe("Discount · Bacon");
  expect(byId("d-flan").closest("[data-bill-discounts]")).not.toBeNull();
  expect(labelOf(byId("d-flan"))).toBe("Discount · Flan");

  const drawnCharges = [
    ...root.querySelectorAll("[data-bill-menu] > .row .amount, [data-bill-dish] .amount"),
  ].reduce((sum, amount) => sum + cents(amount.textContent!), 0);
  const drawnOff = rows.reduce(
    (sum, row) =>
      sum + cents(row.shadowRoot!.querySelector("[data-discount-amount]")!.textContent!),
    0,
  );
  expect(drawnCharges - drawnOff).toBe(cents(shown.total));
  expect(
    rows.every((row) => row.shadowRoot!.querySelector("[data-discount-remove]") === null),
  ).toBe(true);
});

/** How far inside the view each discount's words start, by its id. */
const labelStarts = (el: Element, rows: readonly TillBillDiscountRow[]) =>
  Object.fromEntries(
    rows.map((row) => [
      row.discount.id,
      row.shadowRoot!.querySelector("[data-discount-label]")!.getBoundingClientRect().left -
        el.getBoundingClientRect().left,
    ]),
  );

it("keeps a set menu's discount in from the edge in review", async () => {
  const { el, rows } = await withDiscounts(2, [onMenu("d-menu", "0")]);
  expect(labelStarts(el, rows)).toEqual({ "d-menu": 64 });
  el.style.setProperty("--row-quantities", '"250 ml"');
  expect(labelStarts(el, rows)).toEqual({ "d-menu": 64 });
});

it.each(["light", "dark"] as const)(
  "keeps a dish's and an extra's discounts in Bill accessible in %s",
  async (theme) => {
    setLocale("en");
    const { host } = await billWithDishDiscounts(
      2,
      [
        onDish("d-sirloin", "l-sirloin", "2.00"),
        onDish("d-burger", "l-burger", "1.00"),
        onDish("d-bacon", "l-bacon", "0.50"),
      ],
      theme,
    );
    await expectNoA11yViolations(host);
  },
);

it("A1913: draws a set menu's heading with no count of one and its name and price bold, in the dishes' name column", async () => {
  const { el } = await mountBill(2);
  el.bill = {
    ...display(2),
    other: [
      {
        name: "Burger",
        quantity: decimal("12"),
        amount: decimal("14.50"),
        options: [],
        place: null,
        unsent: false,
        cancelled: false,
      },
    ],
  };
  await el.updateComplete;
  const root = el.shadowRoot!;
  const headings = [...root.querySelectorAll("[data-bill-menu] > .row:first-child")];
  expect(headings).toHaveLength(2);
  for (const heading of headings) {
    expect(heading.querySelector(".quantity")).toBeNull();
    expect(heading.querySelector(".name")!.textContent).not.toContain("×");
    const name = heading.querySelector(".name")!;
    expect(getComputedStyle(name).fontWeight).toBe(
      getComputedStyle(el).getPropertyValue("--wt-font-weight-bold").trim(),
    );
    expect(getComputedStyle(heading.querySelector(".amount")!).fontWeight).toBe(
      getComputedStyle(el).getPropertyValue("--wt-font-weight-bold").trim(),
    );
    expect(name.getBoundingClientRect().left).toBe(
      root.querySelector("[data-bill-dish]:not(.plate) .name")!.getBoundingClientRect().left,
    );
  }
  expect(root.querySelector("[data-bill-dish]:not(.plate) .name")!.textContent).toBe(
    "Burger\u00a0×\u00a012",
  );
  expect(
    getComputedStyle(root.querySelector("[data-bill-dish]:not(.plate) .amount")!).fontWeight,
  ).toBe("400");
});
