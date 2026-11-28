import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { decimal } from "@waitron/shared";
import { courses, daily, special } from "../../test/set-menu-widgets.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import type { BillMenu, TableSetMenuBill } from "../state/table-set-menu-bill.js";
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
    expect(groups[0]!.querySelector("[data-comp-menu]")).not.toBeNull();
    await expectNoA11yViolations(host);
  },
);

it("shows the inexact estimate and free places in Spanish", async () => {
  const original = currentLocale();
  try {
    setLocale("es-ES");
    const { el } = await mountBill(2);
    const view = page.elementLocator(el);
    await expect.element(view.getByText(t("set_menu.not_cheapest"), { exact: true })).toBeVisible();
    expect(el.shadowRoot!.querySelector(".free .more")!.textContent).toBe("Por pedir");
    el.bill = { ...display(2), exact: true };
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-not-cheapest]")).toBeNull();
  } finally {
    setLocale(original);
  }
});
