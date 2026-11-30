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

it("opens six individual menus, showing recorded options, free places and a charged cancellation", async () => {
  const { el } = await mountBill(6);
  const menus = Array.from(
    el.shadowRoot!.querySelectorAll<HTMLDetailsElement>("details[data-bill-menu]"),
  );
  expect(menus.map((menu) => menu.open)).toEqual(Array(6).fill(true));
  expect(menus.map((menu) => menu.querySelector("summary .name")!.textContent)).toEqual([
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

it("aligns quantities and dish names with their menu and indents the included plates on a phone", async () => {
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
    const menu = root.querySelector("summary .name")!;
    const [plate, other] = root.querySelectorAll("[data-bill-dish]");
    const name = other!.querySelector(".name")!;
    const price = other!.querySelector(".amount")!;
    const menuStart = menu.getBoundingClientRect().left;
    expect(other!.firstElementChild!.getBoundingClientRect().left).toBeLessThan(menuStart);
    expect(name.getBoundingClientRect().left).toBe(menuStart);
    expect(plate!.querySelector(".name")!.getBoundingClientRect().left - menuStart).toBe(22);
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
    expect(root.querySelector("summary wt-icon")!.getBoundingClientRect().width).toBe(12);
  } finally {
    await page.viewport(innerWidth, innerHeight);
  }
});

it.each(["light", "dark"] as const)(
  "folds seven menus by type with supplements and accessible disclosure in %s",
  async (theme) => {
    const { el, host } = await mountBill(7, theme);
    const groups = Array.from(
      el.shadowRoot!.querySelectorAll<HTMLDetailsElement>("details[data-bill-menu-kind]"),
    );
    expect(groups.map((group) => group.open)).toEqual([false, false]);
    expect(groups[0]!.querySelector("summary .amount")!.textContent).toBe("€89.00");
    await expectNoA11yViolations(host);
    await userEvent.click(groups[0]!.querySelector("summary")!);
    expect(groups[0]!.open).toBe(true);
    expect(Array.from(groups[0]!.querySelectorAll("details"), ({ open }) => open)).toEqual(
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
  const menus = root.querySelectorAll("details[data-bill-menu]");
  const under = menus[1]!.nextElementSibling as TillBillDiscountRow;
  expect(under.localName).toBe("till-bill-discount-row");
  expect(under.discount.id).toBe("d-menu");
  expect(under.form).toBe("dish");
  expect(labelOf(under)).toBe("50%");
  expect(
    under.shadowRoot!.querySelector("[data-discount-remove]")!.getAttribute("aria-label"),
  ).toBe("Remove the Special menu's discount");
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
  const group = el.shadowRoot!.querySelector<HTMLDetailsElement>("details[data-bill-menu-kind]")!;

  expect(group.open).toBe(false);
  expect(rows.map((row) => row.discount.id)).toEqual(["d-menu"]);
  expect(group.nextElementSibling).toBe(rows[0]);
  expect(rows[0]!.checkVisibility()).toBe(true);
  expect(
    rows[0]!.shadowRoot!.querySelector("[data-discount-remove]")!.getAttribute("aria-label"),
  ).toBe("Remove the Daily menu 3's discount");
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
