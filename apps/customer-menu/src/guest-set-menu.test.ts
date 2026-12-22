import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import type { GuestMember } from "@waitron/shared";
import { published } from "../test/published-menu.js";
import "./customer-menu-page.js";

function pick(name: string, course: string, price = "0.00", variantId: string | null = null) {
  return {
    name,
    menuItemId: "offer-" + name,
    productId: "product-" + name,
    variantId,
    countsAsCourseId: course,
    price,
    allergens: {},
    dietary: [],
    unit: "",
  };
}
const lunch = {
  kind: "set_menu",
  setMenuId: "fixed",
  name: "Lunch",
  price: "14.00",
  lines: [
    {
      count: 1,
      courses: ["Starter", "Side"],
      courseIds: ["starter", "side"],
      choices: [pick("Soup", "starter"), pick("Salad", "side")],
    },
    {
      count: 1,
      courses: ["a main"],
      courseIds: ["main"],
      choices: [pick("Pasta", "main"), pick("Steak", "main", "4.00", "large")],
    },
  ],
} satisfies GuestMember;
const button = (name: string) => page.getByRole("button", { name, exact: true });
const radio = (name: string) => page.getByRole("radio", { name, exact: true });
let customer: HTMLElementTagNameMap["customer-menu-page"];
afterEach(() => customer.remove());
async function open(count = 1, soldOut: string[] = [], orderable = true) {
  customer = document.createElement("customer-menu-page");
  customer.menu = {
    ...published().menu,
    ordering: { edition: "day", maxQuantity: 5, soldOut },
    members: [
      {
        ...lunch,
        setMenuId: orderable ? lunch.setMenuId : undefined,
        lines: [{ ...lunch.lines[0]!, count }, lunch.lines[1]!],
      },
    ],
  };
  customer.place = "Garden";
  document.body.append(customer);
  await customer.updateComplete;
  if (orderable) {
    expect(button("Add Lunch").query()).not.toBeNull();
    await button("Add Lunch").click();
  } else await button("Lunch").click();
}

it("keeps each diner’s courses together and charges only their supplement", async () => {
  await open();
  expect(radio("Salad").query()).not.toBeNull();
  await radio("Salad").click();
  await button("Choose a main").click();
  expect(customer.shadowRoot!.activeElement?.textContent).toContain("Pasta");
  await radio("Pasta").click();
  await expect.element(button("Add €14.00")).toBeVisible();
  await radio("Steak").click();
  await button("Add €18.00").click();
  for (let i = 0; i < 2; i++) {
    await button("Lunch").click();
    await expect.element(radio("Salad")).not.toBeChecked();
    await radio("Soup").click();
    await radio("Pasta").click();
    await button("Add €14.00").click();
  }
  await button("View order (3) €46.00").click();
  const rows = () => [...customer.shadowRoot!.querySelectorAll(".order-line")];
  expect(rows()).toHaveLength(3);
  expect(rows()[0]!.textContent).toContain("Salad, Steak");
  expect(rows()[1]!.textContent).toContain("Soup, Pasta");
  await button("Lunch, Salad, Steak (1)").click();
  await button("Decrease Lunch, Salad, Steak").click();
  expect(rows()).toHaveLength(2);
  expect(customer.shadowRoot!.querySelector(".guest-order strong")?.textContent).toContain(
    "€28.00",
  );
});

it("requires every portion even when the shared fitter can place fewer", async () => {
  await open(2);
  await radio("Pasta").click();
  await button("Increase Soup").click();
  expect(button("Add €14.00").query()).toBeNull();
  await button("Increase Soup").click();
  await expect.element(button("Increase Salad")).toBeDisabled();
  await button("Add €14.00").click();
  await button("View order (1) €14.00").click();
  expect(customer.shadowRoot!.querySelector(".order-line")?.textContent).toContain(
    "Soup, Soup, Pasta",
  );
});

it("disables sold-out products and variants but leaves alternatives available", async () => {
  await open(1, ["product-Soup", "large"]);
  await expect.element(radio("Soup")).toBeDisabled();
  await expect.element(radio("Steak")).toBeDisabled();
  expect(page.getByText("Sold out").all()).toHaveLength(2);
  await radio("Salad").click();
  await radio("Pasta").click();
  await expect.element(button("Add €14.00")).toBeVisible();
});

it("dims an unavailable counted choice and keeps the alternative usable", async () => {
  await open(2, ["product-Soup"]);
  await expect.element(button("Increase Soup")).toBeDisabled();
  const rows = customer.shadowRoot!.querySelectorAll(".choices li");
  expect(getComputedStyle(rows[0]!).color).not.toBe(getComputedStyle(rows[1]!).color);
  await button("Increase Salad").click();
  await button("Increase Salad").click();
  await radio("Pasta").click();
  await expect.element(button("Add €14.00")).toBeVisible();
});

it("leaves a set without an ordering ID readable but offers no way to add it", async () => {
  await open(1, [], false);
  expect(page.getByRole("radio").query()).toBeNull();
  expect(customer.shadowRoot!.querySelector(".order-bar")).toBeNull();
  await expect.element(page.getByText("Steak", { exact: true })).toBeVisible();
  await button("Back to menu").click();
  expect(button("Add Lunch").query()).toBeNull();
});
