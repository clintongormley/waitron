import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { decimal, type PendingDiscountView } from "@waitron/shared";
import { courses, daily, special } from "../../test/set-menu-widgets.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import type { BillMenu, TableSetMenuBill } from "../state/table-set-menu-bill.js";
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
      compMenu: () => undefined,
    },
    theme,
  );
}

it("draws the warning icon when prices are unavailable", async () => {
  const { el } = await mountWidget<TillSetMenuBillView>("till-set-menu-bill-view", {
    priceStatus: "pending",
  });
  const notice = el.shadowRoot!.querySelector('[role="status"]')!;
  expect(notice.querySelector("wt-icon")).toBeNull();
  el.priceStatus = "unavailable";
  await el.updateComplete;
  const warning = notice.querySelector("wt-icon");
  await warning?.updateComplete;
  expect(warning?.shadowRoot?.querySelector("path")).toBeInstanceOf(SVGPathElement);
  expect(warning?.getAttribute("aria-hidden")).toBe("true");
});

it("opens six individual menus, showing recorded options, free places and a charged cancellation", async () => {
  const { el } = await mountBill(6);
  const menus = Array.from(
    el.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-disclosure"]>(
      "wt-disclosure[data-bill-menu]",
    ),
  );
  expect(menus.map((menu) => menu.open)).toEqual(Array(6).fill(true));
  expect(menus.map((menu) => menu.querySelector("[slot=heading] .name")!.textContent)).toEqual([
    "Daily menu",
    "Daily menu",
    "Daily menu",
    "Daily menu",
    "Daily menu",
    "Special menu",
  ]);
  expect(menus[0]!.querySelector("[data-bill-dish]")!.textContent).toMatch(
    /Sirloin.*Main or Starter · Medium · Cancelled, charged/s,
  );
  expect(menus[0]!.querySelector("[data-bill-dish] .amount")!.textContent).toBe("+€5.00");
  expect(menus[0]!.querySelectorAll(".free")).toHaveLength(3);
});

it("keeps every menu open in review with prices near the right edge", async () => {
  const { el } = await mountBill(7);
  el.review = true;
  await el.updateComplete;
  const root = el.shadowRoot!;
  expect(root.querySelector("wt-disclosure")).toBeNull();
  expect(root.querySelectorAll("[data-bill-menu]")).toHaveLength(7);
  const amount = root.querySelector("[data-bill-menu] .amount")!;
  expect(el.getBoundingClientRect().right - amount.getBoundingClientRect().right).toBeLessThan(20);
});

it("starts a menu at the headings' edge, before the dishes' quantities, and indents the included plates past the dish names on a phone", async () => {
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
    const menu = root.querySelector("[slot=heading] .name")!;
    const [plate, other] = root.querySelectorAll("[data-bill-dish]");
    const name = other!.querySelector(".name")!;
    const price = other!.querySelector(".amount")!;
    const start = el.getBoundingClientRect().left;
    const nameStart = name.getBoundingClientRect().left;
    expect(menu.getBoundingClientRect().left - start).toBe(16);
    expect(other!.firstElementChild!.getBoundingClientRect().left - start).toBe(36);
    expect(nameStart - start).toBe(64);
    expect(plate!.querySelector(".name")!.getBoundingClientRect().left - nameStart).toBe(22);
    expect(getComputedStyle(name).fontSize).toBe("15px");
    expect(getComputedStyle(name).fontWeight).toBe("500");
    expect(getComputedStyle(price).fontWeight).toBe("400");
    const free = root.querySelector(".free")!;
    expect(free.getBoundingClientRect().height).toBe(other!.getBoundingClientRect().height);
    expect(free.querySelector(".more")!.textContent).toBe("still to order");
    expect(getComputedStyle(price).fontSize).toBe("15px");
    const options = name.querySelector(".more")!;
    expect(options.textContent).toBe("Chips");
    expect(getComputedStyle(options).fontWeight).toBe("400");
    expect(
      root
        .querySelector("wt-disclosure")!
        .shadowRoot!.querySelector("[part=chevron]")!
        .getBoundingClientRect().width,
    ).toBe(12);
  } finally {
    await page.viewport(innerWidth, innerHeight);
  }
});

it.each(["light", "dark"] as const)(
  "folds seven menus by type with supplements and accessible disclosure in %s",
  async (theme) => {
    const { el, host } = await mountBill(7, theme);
    const groups = Array.from(
      el.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-disclosure"]>(
        "wt-disclosure[data-bill-menu-kind]",
      ),
    );
    expect(groups.map((group) => group.open)).toEqual([false, false]);
    expect(groups[0]!.querySelector("[slot=heading] .amount")!.textContent).toBe("€89.00");
    await expectNoA11yViolations(host);
    await userEvent.click(groups[0]!.shadowRoot!.querySelector("button")!);
    expect(groups[0]!.open).toBe(true);
    expect(Array.from(groups[0]!.querySelectorAll("wt-disclosure"), ({ open }) => open)).toEqual(
      Array(6).fill(true),
    );
    const comp = groups[0]!.querySelector<HTMLElement>("[data-comp-menu]")!;
    await expect.element(page.elementLocator(comp).getByRole("button")).toBeEnabled();
    el.busy = true;
    await expect.element(page.elementLocator(comp).getByRole("button")).toBeDisabled();
    await expectNoA11yViolations(host);
  },
);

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
      getComputedStyle(el.shadowRoot!.querySelector(".total")!).backgroundColor,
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

it("draws a set menu's discount once, under its set menu, and the bill's and a gone set menu's at the foot above Total", async () => {
  const { el, rows } = await withDiscounts(2, [
    onMenu("d-menu", "1"),
    onBill,
    onMenu("d-gone", null, { holds: "set_menu_gone", takes: "0.00" }),
  ]);
  const root = el.shadowRoot!;

  expect(rows.map((row) => row.discount.id).sort()).toEqual(["d-bill", "d-gone", "d-menu"]);
  const menus = root.querySelectorAll("wt-disclosure[data-bill-menu]");
  const under = menus[1]!.nextElementSibling as TillBillDiscountRow;
  expect(under.localName).toBe("till-bill-discount-row");
  expect(under.discount.id).toBe("d-menu");
  expect(under.form).toBe("dish");
  expect(labelOf(under)).toBe("50%");
  expect(
    under.shadowRoot!.querySelector("[data-discount-remove]")!.getAttribute("aria-label"),
  ).toBe("Remove 50% off the Special menu");
  expect(menus[0]!.nextElementSibling?.localName).not.toBe("till-bill-discount-row");

  const foot = root.querySelector("[data-bill-discounts]")!;
  const footRows = [...foot.querySelectorAll<TillBillDiscountRow>("till-bill-discount-row")];
  expect(footRows.map((row) => row.discount.id)).toEqual(["d-bill", "d-gone"]);
  expect(footRows.map(labelOf)).toEqual(["10%", "50% · Set menu"]);
  expect(footRows[1]!.shadowRoot!.querySelector("[data-discount-mark]")!.textContent!.trim()).toBe(
    "No longer applies",
  );
  expect(foot.compareDocumentPosition(root.querySelector(".total")!)).toBe(
    Node.DOCUMENT_POSITION_FOLLOWING,
  );
});

it("draws no Discounts heading when its only discount sits under its set menu", async () => {
  const { el, rows } = await withDiscounts(2, [onMenu("d-menu", "0")]);

  expect(rows.map((row) => row.discount.id)).toEqual(["d-menu"]);
  expect(el.shadowRoot!.querySelector("[data-bill-discounts]")).toBeNull();
});

it("draws a folded type's set-menu discounts under its folded row, where they show while it is closed", async () => {
  const { el, rows } = await withDiscounts(7, [onMenu("d-menu", "2")]);
  const group = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-disclosure"]>(
    "wt-disclosure[data-bill-menu-kind]",
  )!;

  expect(group.open).toBe(false);
  expect(rows.map((row) => row.discount.id)).toEqual(["d-menu"]);
  expect(group.nextElementSibling).toBe(rows[0]);
  expect(rows[0]!.checkVisibility()).toBe(true);
  expect(
    rows[0]!.shadowRoot!.querySelector("[data-discount-remove]")!.getAttribute("aria-label"),
  ).toBe("Remove 50% off the Daily menu 3");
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
      },
    },
    theme,
  );
  const rows = [...el.shadowRoot!.querySelectorAll<TillBillDiscountRow>("till-bill-discount-row")];
  await Promise.all(rows.map((row) => row.updateComplete));
  return { el, host, rows };
}

it("draws every held discount once in Bill, a dish's and an extra's by the dish they are on, so the rows come to the Total", async () => {
  const discounts = [
    onMenu("d-menu", "1"),
    onDish("d-sirloin", "l-sirloin", "2.00"),
    onDish("d-burger", "l-burger", "1.00"),
    onDish("d-bacon", "l-bacon", "0.50"),
    onDish("d-flan", "l-flan", "0.70"),
    onBill,
  ];
  const { el, rows } = await billWithDishDiscounts(2, discounts);
  const root = el.shadowRoot!;
  const heard: string[] = [];
  el.addEventListener("remove-discount", (event) =>
    heard.push((event as CustomEvent<{ discountId: string }>).detail.discountId),
  );

  expect(rows.map((row) => row.discount.id).sort()).toEqual(discounts.map(({ id }) => id).sort());
  const byId = (id: string) => rows.find((row) => row.discount.id === id)!;
  const menus = root.querySelectorAll("wt-disclosure[data-bill-menu]");
  expect(byId("d-sirloin").previousElementSibling).toBe(menus[0]);
  expect(byId("d-sirloin").checkVisibility()).toBe(true);
  expect(labelOf(byId("d-sirloin"))).toBe("Discount €2.00 · Sirloin");
  const burger = [...root.querySelectorAll("[data-bill-dish]")].find((row) =>
    row.textContent!.includes("Burger"),
  )!;
  expect(burger.nextElementSibling).toBe(byId("d-burger"));
  expect(labelOf(byId("d-burger"))).toBe("Discount €1.00");
  expect(byId("d-burger").nextElementSibling).toBe(byId("d-bacon"));
  expect(labelOf(byId("d-bacon"))).toBe("Discount €0.50 · Bacon");
  expect(byId("d-flan").closest("[data-bill-discounts]")).not.toBeNull();
  expect(labelOf(byId("d-flan"))).toBe("Discount €0.70 · Flan");

  const drawnCharges = [
    ...root.querySelectorAll("[slot=heading] .amount, [data-bill-dish] .amount"),
  ].reduce((sum, amount) => sum + cents(amount.textContent!), 0);
  const drawnOff = rows.reduce(
    (sum, row) =>
      sum + cents(row.shadowRoot!.querySelector("[data-discount-amount]")!.textContent!),
    0,
  );
  expect(drawnCharges - drawnOff).toBe(cents(root.querySelector(".total .amount")!.textContent!));

  byId("d-sirloin").shadowRoot!.querySelector<HTMLElement>("[data-discount-remove]")!.click();
  expect(heard).toEqual(["d-sirloin"]);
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

it("starts a menu's Discount button and its discounts where its name starts, and leaves a loose dish's discount under the dish's name, on a phone", async () => {
  const { innerWidth, innerHeight } = window;
  try {
    await page.viewport(390, 844);
    const { el, rows } = await billWithDishDiscounts(2, [
      onMenu("d-menu", "0"),
      onMenu("d-marked", "1", { holds: "cut_down" }),
      onDish("d-burger", "l-burger", "1.00"),
    ]);
    el.compMenu = () => undefined;
    await el.updateComplete;
    const root = el.shadowRoot!;
    const startOf = (element: Element) =>
      element.getBoundingClientRect().left - el.getBoundingClientRect().left;
    const names = [...root.querySelectorAll("[data-bill-menu] > [slot=heading] .name")];
    expect(names.map(startOf)).toEqual([16, 16]);
    expect.soft([...root.querySelectorAll("[data-comp-menu]")].map(startOf)).toEqual([16, 16]);
    const starts = { "d-menu": 16, "d-marked": 16, "d-burger": 64 };
    expect.soft(labelStarts(el, rows)).toEqual(starts);
    // As the table's screen sets it while its order has a dish with a unit.
    el.style.setProperty("--row-quantities", '"250 ml"');
    expect.soft(labelStarts(el, rows)).toEqual(starts);
  } finally {
    await page.viewport(innerWidth, innerHeight);
  }
});

it("starts a folded type's set-menu discount where its count starts", async () => {
  const { el, rows } = await withDiscounts(7, [onMenu("d-menu", "2")]);
  const count = el.shadowRoot!.querySelector("[data-bill-menu-kind] > [slot=heading] .quantity")!;
  const words = document.createRange();
  words.selectNodeContents(count);
  expect(words.getBoundingClientRect().left - el.getBoundingClientRect().left).toBe(16);
  expect(labelStarts(el, rows)).toEqual({ "d-menu": 16 });
});

it("keeps a set menu's discount in from the edge in review", async () => {
  const { el, rows } = await withDiscounts(2, [onMenu("d-menu", "0")]);
  el.review = true;
  await el.updateComplete;
  const shown = [...el.shadowRoot!.querySelectorAll<TillBillDiscountRow>("till-bill-discount-row")];
  expect(shown).toHaveLength(rows.length);
  await Promise.all(shown.map((row) => row.updateComplete));
  expect(labelStarts(el, shown)).toEqual({ "d-menu": 64 });
  el.style.setProperty("--row-quantities", '"250 ml"');
  expect(labelStarts(el, shown)).toEqual({ "d-menu": 64 });
});

it("draws a folded type's dish discount beside its folded row, naming the dish, where it shows while the row is closed", async () => {
  const { el, rows } = await billWithDishDiscounts(7, [onDish("d-sirloin", "l-sirloin", "2.00")]);
  const group = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-disclosure"]>(
    "wt-disclosure[data-bill-menu-kind]",
  )!;

  expect(group.open).toBe(false);
  expect(rows.map((row) => row.discount.id)).toEqual(["d-sirloin"]);
  expect(group.nextElementSibling).toBe(rows[0]);
  expect(rows[0]!.checkVisibility()).toBe(true);
  expect(labelOf(rows[0]!)).toBe("Discount €2.00 · Sirloin");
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
