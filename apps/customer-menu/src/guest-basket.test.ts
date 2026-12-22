import { guestMenuWords, type PublicGuestMenu } from "@waitron/shared";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { published } from "../test/published-menu.js";
import "./customer-menu-page.js";

const soup = {
  kind: "product",
  offerId: "soup",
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
    { ...soup, name: "Bread", offerId: "bread", price: { min: "1.00", max: "1.00" } },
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
  await button("Decrease Bread").click();
  await button("Back to menu").click();
  await button("View order (2) €8.30").click();
  await button("Decrease Soup").click();
  await button("Decrease Soup").click();
  await expect.element(button("Add Soup")).toBeVisible();
  expect(traffic).not.toHaveBeenCalled();
  expect(page.getByRole("button", { name: /View order/ }).query()).toBeNull();
});

it("retains quantities by offer when the guest changes language", async () => {
  customer.menu = menu;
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
      { ...soup, unit: "kg" },
      { ...soup, modifiers: [{ kind: "options", name: "Size", labels: ["Large"] }] },
      {
        ...soup,
        variants: [{ price: "1.00", name: "Small", unit: "", allergens: null, dietary: [] }],
      },
      { ...soup, offerId: undefined, dishId: "public" },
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
    document.body.append(customer);
    await customer.updateComplete;
    await document.fonts.ready;
    const rect = (selector: string) =>
      customer.shadowRoot!.querySelector(selector)!.getBoundingClientRect();
    expect(rect("header strong").top).toBeGreaterThanOrEqual(rect(".menu-title").bottom);
    expect(rect("search").left).toBeGreaterThanOrEqual(rect(".menu-title").right);
  } finally {
    await page.viewport(...size);
  }
});
