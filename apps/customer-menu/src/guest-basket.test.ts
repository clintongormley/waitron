import { guestMenuWords, type PublicGuestMenu } from "@waitron/shared";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { published } from "../test/published-menu.js";
import "./customer-menu-page.js";

const soup = {
  kind: "product",
  menuItemId: "soup",
  counted: true,
  name: "Soup",
  description: "",
  price: { min: "4.15", max: "4.15" },
  unit: "",
  allergens: null,
  dietary: [],
  variants: [],
  modifiers: [],
  image: null,
} satisfies PublicGuestMenu["members"][number];

const menu = {
  ...published().menu,
  members: [
    soup,
    { ...soup, name: "Bread", menuItemId: "bread", price: { min: "1.00", max: "1.00" } },
  ],
};
const button = (name: string) => page.getByRole("button", { name, exact: true });
let customer: HTMLElementTagNameMap["customer-menu-page"];
beforeEach(() => {
  customer = document.createElement("customer-menu-page");
});
afterEach(() => {
  customer.remove();
  vi.restoreAllMocks();
});

it("keeps a flat order on the phone and lets the guest remove the last dish", async () => {
  customer.menu = menu;
  document.body.append(customer);
  await customer.updateComplete;
  expect(button("Add Soup").query()).toBeNull();
  const traffic = vi.spyOn(window, "fetch");
  customer.menu = { ...menu, ordering: { edition: "lunch", maxQuantity: 10 } };
  await customer.updateComplete;
  expect(button("Add Soup").query()).toBeNull();
  customer.place = "Table 7";
  await customer.updateComplete;
  expect(customer.shadowRoot!.textContent).toContain("Table 7");
  await button("Add Soup").click();
  await button("Soup (1)").click();
  await button("Increase Soup").click();
  await button("Add Bread").click();
  await button("View order (3) €9.30").click();
  await expect.element(page.getByRole("heading", { name: "Your order" })).toBeVisible();
  await expect.element(page.getByText("€8.30", { exact: true })).toBeVisible();
  expect(customer.shadowRoot!.querySelector(".detail strong")?.textContent).toBe("Table 7");
  const row = customer.shadowRoot!.querySelector(".order-line")!;
  expect.soft(parseFloat(getComputedStyle(row).fontSize)).toBe(16);
  expect
    .soft(button("Soup (2)").element().getBoundingClientRect().width)
    .toBeGreaterThanOrEqual(44);
  expect(button("Decrease Bread").query()).toBeNull();
  await button("Bread (1)").click();
  await button("Decrease Bread").click();
  await button("Back to menu").click();
  await button("View order (2) €8.30").click();
  await button("Soup (2)").click();
  await button("Decrease Soup").click();
  await button("Decrease Soup").click();
  await expect.element(button("Add Soup")).toBeVisible();
  expect(traffic).not.toHaveBeenCalled();
  expect(page.getByRole("button", { name: /View order/ }).query()).toBeNull();
});

it("retains quantities by offer across an in-place language change", async () => {
  const ordering = { edition: "dinner", maxQuantity: 2 };
  customer.menu = { ...menu, ordering };
  customer.place = "Garden";
  document.body.append(customer);
  await customer.updateComplete;
  await button("Add Soup").click();
  customer.menu = { ...menu, ordering, language: "es", members: [{ ...soup, name: "Soup ES" }] };
  await customer.updateComplete;
  await button("Soup ES (1)").click();
  expect(customer.shadowRoot!.textContent).toContain(guestMenuWords("es", "en").text.viewOrder!);
});

it("limits a dish to the host's maximum and clears counts on a new edition", async () => {
  customer.menu = { ...menu, ordering: { edition: "lunch", maxQuantity: 1 } };
  customer.place = "Garden";
  document.body.append(customer);
  await customer.updateComplete;
  await button("Add Soup").click();
  await button("Soup (1)").click();
  await expect.element(button("Increase Soup")).toBeDisabled();
  customer.menu = { ...menu, ordering: { edition: "evening", maxQuantity: 5 } };
  await customer.updateComplete;
  await expect.element(button("Add Soup")).toBeVisible();
  expect(page.getByRole("button", { name: /View order/ }).query()).toBeNull();
});

it("offers no shortcut for weighted dishes, choices or shared links", async () => {
  customer.place = "Terrace";
  customer.menu = {
    ...menu,
    ordering: { edition: "lunch", maxQuantity: 10 },
    members: [
      { ...soup, unit: "kg", counted: false },
      { ...soup, modifiers: [{ kind: "options", name: "Size", labels: ["Large"] }] },
      {
        ...soup,
        variants: [{ price: "1.00", name: "Small", unit: "", allergens: null, dietary: [] }],
      },
      { ...soup, menuItemId: undefined, dishId: "public" },
    ],
  };
  document.body.append(customer);
  await customer.updateComplete;
  expect(button("Add Soup").elements()).toHaveLength(0);
});

it("places the table below the venue on a wide menu and keeps search alongside", async () => {
  const size = [innerWidth, innerHeight] as const;
  try {
    await page.viewport(1024, 800);
    customer.menu = { ...menu, ordering: { edition: "lunch", maxQuantity: 4 } };
    customer.place = "Table 7";
    customer.area = "Dining room";
    document.body.append(customer);
    await customer.updateComplete;
    await document.fonts.ready;
    const rect = (selector: string) =>
      customer.shadowRoot!.querySelector(selector)!.getBoundingClientRect();
    expect(customer.shadowRoot!.querySelector("header")!.textContent).toContain("Dining room");
    expect(rect(".place").height).toBeGreaterThanOrEqual(56);
    expect(rect("header strong").top).toBeGreaterThanOrEqual(rect(".menu-title").bottom);
    expect(rect("search").left).toBeGreaterThanOrEqual(rect(".menu-title").right);
  } finally {
    await page.viewport(...size);
  }
});

it("keeps the name and price clear of both controls under a large photo", async () => {
  const size = [innerWidth, innerHeight] as const;
  try {
    await page.viewport(1100, 800);
    customer.menu = {
      ...menu,
      ordering: { edition: "lunch", maxQuantity: 4 },
      members: [
        {
          ...soup,
          image: "a".repeat(64) + ".webp",
          description:
            "A long description of the soup with roasted garlic mayonnaise and fresh herbs.",
        },
        menu.members[1]!,
      ],
    };
    customer.photoSource = () => "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E";
    customer.place = "Table 7";
    document.body.append(customer);
    await customer.updateComplete;
    const bounds = (selector: string) =>
      customer.shadowRoot!.querySelector(selector)!.getBoundingClientRect();
    const clear = (selector: string) => {
      const buttonBox = bounds(selector);
      const text = bounds(".dish-heading");
      return (
        buttonBox.bottom <= text.top || buttonBox.top >= text.bottom || buttonBox.left >= text.right
      );
    };
    expect(bounds(".dish + .dish .add-dish").top).toBeLessThan(
      bounds(".dish + .dish .dish-heading").bottom,
    );
    expect.soft(bounds(".dish-heading").top).toBe(bounds(".dish + .dish .dish-heading").top);
    const photo = bounds(".dish img");
    const plus = bounds(".add-dish");
    expect.soft(photo.left).toBe(bounds(".dish-heading").left);
    expect.soft(plus.left).toBeLessThan(photo.right);
    expect.soft(plus.top).toBeLessThan(photo.bottom);
    expect.soft(plus.bottom).toBeGreaterThanOrEqual(photo.bottom);
    expect.soft(clear(".add-dish")).toBe(true);
    await button("Add Soup").click();
    await button("Soup (1)").click();
    expect(bounds("wt-stepper").right).toBeGreaterThanOrEqual(plus.right - 8);
    expect(clear("wt-stepper")).toBe(true);
    await button("View order (1) €4.15").click();
    expect.soft(bounds(".order-line").left).toBe(bounds(".detail .menu-title").left);
    expect.soft(bounds(".order-line").left).toBe(bounds(".detail .place").left);
    await button("Back to menu").click();
    await page.viewport(390, 800);
    expect(bounds(".dish + .dish .add-dish").right).toBe(bounds(".dish + .dish").right);
    await button("Add Bread").click();
    const countEdge = bounds(".dish + .dish .add-dish").right;
    await button("Bread (1)").click();
    expect(bounds(".dish + .dish wt-stepper").right).toBe(countEdge);
  } finally {
    await page.viewport(...size);
  }
});

it("returns to the same part of a long menu after checking the order", async () => {
  customer.standalone = true;
  customer.place = "Table 7";
  customer.menu = {
    ...menu,
    ordering: { edition: "lunch", maxQuantity: 4 },
    members: Array.from({ length: 60 }, (_, i) => ({
      ...soup,
      name: "Soup " + i,
      menuItemId: String(i),
    })),
  };
  document.body.append(customer);
  await customer.updateComplete;
  await button("Add Soup 44").click();
  const top = scrollY;
  expect(top).toBeGreaterThan(0);
  await button("View order (1) €4.15").click();
  const heading = page.getByRole("heading", { name: "Your order" });
  await expect.element(heading).toBeVisible();
  expect.soft(heading.element().tagName).toBe("H1");
  expect.soft(customer.shadowRoot!.activeElement).toBe(heading.element());
  await button("Back to menu").click();
  expect(Math.abs(scrollY - top)).toBeLessThan(80);
});

it("counts a serving and restores focus when the last portion is removed", async () => {
  customer.menu = {
    ...menu,
    ordering: { edition: "lunch", maxQuantity: 4 },
    members: [{ ...soup, unit: "srv", counted: true }],
  };
  customer.place = "Table 7";
  document.body.append(customer);
  await customer.updateComplete;
  expect(button("Add Soup").query()).not.toBeNull();
  await button("Add Soup").click();
  await button("Soup (1)").click();
  await expect.poll(() => customer.shadowRoot!.activeElement?.localName).toBe("wt-stepper");
  await button("Decrease Soup").click();
  await expect
    .poll(() => customer.shadowRoot!.activeElement?.getAttribute("aria-label"))
    .toBe("Add Soup");
});

it("gives the order a Back step on a standalone menu", async () => {
  const push = vi.spyOn(history, "pushState").mockImplementation(() => {});
  customer.publicMenuPath = "/table/en";
  customer.menu = { ...menu, ordering: { edition: "lunch", maxQuantity: 4 } };
  customer.place = "Table 7";
  document.body.append(customer);
  await customer.updateComplete;
  await button("Add Soup").click();
  await button("View order (1) €4.15").click();
  expect(push).toHaveBeenCalledTimes(1);
  window.dispatchEvent(new PopStateEvent("popstate"));
  await expect.element(button("Soup (1)")).toBeVisible();
  await button("View order (1) €4.15").click();
  vi.spyOn(history, "state", "get").mockReturnValue(push.mock.calls[0]![0]);
  const back = vi.spyOn(history, "back").mockImplementation(() => {});
  await button("Soup (1)").click();
  await button("Decrease Soup").click();
  customer.requestUpdate();
  await customer.updateComplete;
  expect(back).toHaveBeenCalledTimes(1);
  window.dispatchEvent(new PopStateEvent("popstate"));
  await expect.element(button("Add Soup")).toBeVisible();
});

it("removes the plus for unknown allergens when the guest excludes fish", async () => {
  customer.menu = { ...menu, ordering: { edition: "lunch", maxQuantity: 4 } };
  customer.place = "Table 7";
  document.body.append(customer);
  await customer.updateComplete;
  await expect.element(button("Add Soup")).toBeVisible();
  await button("Allergies and diets").click();
  await page.getByRole("combobox", { name: "Exclude allergens" }).click();
  await page.getByRole("option", { name: "Fish", exact: true }).click();
  await userEvent.keyboard("{Escape}");
  await button("Close").click();
  await expect
    .element(page.getByText(guestMenuWords("en", "en").text.noFilteredDishes!))
    .toBeVisible();
  expect(button("Add Soup").query()).toBeNull();
});

async function openReportableMenu() {
  vi.spyOn(history, "pushState").mockImplementation(() => {});
  customer.standalone = true;
  customer.publicMenuPath = "/table/en";
  customer.cloudOrigin = "https://cloud.example";
  customer.menu = {
    ...menu,
    ordering: { edition: "lunch", maxQuantity: 4 },
    members: [
      ...Array.from({ length: 30 }, (_, i) => ({
        ...soup,
        name: `Soup ${i}`,
        menuItemId: `soup-${i}`,
        dishId: `dish-${i}`,
        description: "Slowly cooked with vegetables from the garden. ".repeat(40),
      })),
      published().menu.members[0]!,
    ],
  };
  customer.place = "Table 7";
  document.body.append(customer);
  await customer.updateComplete;
  await button("Add Soup 0").click();
}
const reportLink = page.getByRole("link", { name: "Report illegal content", exact: true });

it("keeps the report link clear of the order bar at the end of the menu, a dish and a set menu", async () => {
  const size = [innerWidth, innerHeight] as const;
  try {
    await page.viewport(390, 500);
    await openReportableMenu();
    const expectTappableAtTheEnd = async () => {
      await expect.element(reportLink).toBeVisible();
      scrollTo(0, document.documentElement.scrollHeight);
      expect(scrollY).toBeGreaterThan(0);
      const link = reportLink.element();
      const box = link.getBoundingClientRect();
      expect(box.top).toBeGreaterThanOrEqual(0);
      expect(box.bottom).toBeLessThanOrEqual(innerHeight);
      for (const y of [box.top + 1, box.bottom - 1])
        expect(customer.shadowRoot!.elementFromPoint(box.left + box.width / 2, y)).toBe(link);
      return box;
    };
    const box = await expectTappableAtTheEnd();
    await expect.element(button("View order (1) €4.15")).toBeVisible();
    const bar = customer.shadowRoot!.querySelector(".order-bar")!.getBoundingClientRect();
    expect(box.bottom).toBeLessThanOrEqual(bar.top);

    await page.getByRole("link", { name: "Soup 0", exact: true }).click();
    await expect.element(page.getByRole("heading", { level: 1, name: "Soup 0" })).toBeVisible();
    await expectTappableAtTheEnd();
    window.dispatchEvent(new PopStateEvent("popstate"));
    await button("Two courses").click();
    await expect
      .element(page.getByRole("heading", { level: 1, name: "Two courses" }))
      .toBeVisible();
    await page.viewport(390, 240);
    await expectTappableAtTheEnd();
  } finally {
    await page.viewport(...size);
  }
});

it("leaves the report link off Your order", async () => {
  await openReportableMenu();
  await expect.element(reportLink).toBeVisible();
  await button("View order (1) €4.15").click();
  await expect.element(page.getByRole("heading", { name: "Your order" })).toBeVisible();
  expect(reportLink.query()).toBeNull();
});
