import { excludeFish } from "../test/exclude-fish.js";
import { afterEach, expect, it, onTestFinished } from "vitest";
import { page } from "vitest/browser";
import type { GuestMember } from "@waitron/shared";
import { published } from "../test/published-menu.js";
import "./customer-menu-page.js";

const plain = { allergens: {}, dietary: [], unit: "" };
function pick(name: string, course: string, price = "0.00", variantId: string | null = null) {
  return {
    name,
    menuItemId: "offer-" + name,
    productId: "product-" + name,
    variantId,
    countsAsCourseId: course,
    price,
    ...plain,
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
      choices: [
        { ...pick("Soup", "starter"), allergens: { fish: {} } },
        pick("Salad", "side"),
        pick("Bread", "side", "1.50"),
      ],
    },
    {
      count: 1,
      courses: ["Main"],
      courseIds: ["main"],
      choices: [pick("Pasta", "main"), pick("Steak", "main", "4.00", "large")],
    },
  ],
} satisfies GuestMember;
const button = (name: string) => page.getByRole("button", { name, exact: true });
const soup = () => page.getByRole("radio", { name: /^Soup\b/ });
const radio = (name: string) => page.getByRole("radio", { name, exact: true });
let customer: HTMLElementTagNameMap["customer-menu-page"];
afterEach(() => customer.remove());
async function open(
  count = 1,
  soldOut: string[] = [],
  orderable = true,
  modifiers: Extract<GuestMember, { kind: "product" }>["modifiers"] = [],
  standalone = false,
) {
  customer = document.createElement("customer-menu-page");
  customer.standalone = standalone;
  customer.menu = {
    ...published().menu,
    ordering: { edition: "day", maxQuantity: 5, soldOut },
    members: [
      {
        ...lunch,
        setMenuId: orderable ? lunch.setMenuId : undefined,
        lines: [
          {
            ...lunch.lines[0]!,
            count,
            choices: lunch.lines[0]!.choices.map((item) =>
              item.name === "Salad" ? { ...item, modifiers } : item,
            ),
          },
          lunch.lines[1]!,
        ],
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
  await button("Choose Main").click();
  expect(customer.shadowRoot!.activeElement?.textContent).toContain("Pasta");
  await radio("Pasta").click();
  await expect.element(button("Add €14.00")).toBeVisible();
  await radio("Steak +€4.00").click();
  await button("Add €18.00").click();
  for (let i = 0; i < 2; i++) {
    await button("Lunch").click();
    await expect.element(radio("Salad")).not.toBeChecked();
    await soup().click();
    await radio("Pasta").click();
    await button("Add €14.00").click();
  }
  await button("View order (3) €46.00").click();
  const rows = () => [...customer.shadowRoot!.querySelectorAll(".order-line")];
  expect(rows()).toHaveLength(3);
  expect(rows()[0]!.textContent).toMatch(/Salad\s×\s1, Steak\s×\s1/);
  expect(rows()[1]!.textContent).toMatch(/Soup\s×\s1, Pasta\s×\s1/);
  await button("Change Lunch").first().click();
  await expect.element(radio("Steak +€4.00")).toBeChecked();
  await radio("Pasta").click();
  await button("Save €14.00").click();
  expect(rows()[0]!.textContent).toMatch(/Salad.*Pasta.*€14.00/s);
  await button("Change Lunch").first().click();
  await button("Remove Lunch").click();
  expect(rows()).toHaveLength(2);
  expect(customer.shadowRoot!.querySelector(".guest-order strong")?.textContent).toContain(
    "€28.00",
  );
});

it("requires every portion before adding the set", async () => {
  await open(2);
  await radio("Pasta").click();
  await button("Increase Soup").click();
  expect(button("Add €14.00").query()).toBeNull();
  await button("Increase Soup").click();
  await expect.element(button("Increase Salad")).toBeDisabled();
  await button("Add €14.00").click();
  await button("View order (1) €14.00").click();
  expect(customer.shadowRoot!.querySelector(".order-line")?.textContent).toContain(
    "Soup\u00a0×\u00a02, Pasta",
  );
});

it("disables sold-out products and variants but leaves alternatives available", async () => {
  await open(1, ["product-Soup", "large"]);
  expect((soup().element() as HTMLInputElement).disabled).toBe(true);
  await expect.element(radio("Steak +€4.00")).toBeDisabled();
  expect(page.getByText("Sold out").all()).toHaveLength(2);
  await radio("Salad").click();
  await radio("Pasta").click();
  await expect.element(button("Add €14.00")).toBeVisible();
});

it("dims an unavailable counted choice and keeps the alternative usable", async () => {
  await open(2, ["product-Soup"]);
  await expect.element(button("Increase Soup")).toBeDisabled();
  const rows = customer.shadowRoot!.querySelectorAll(".choices li");
  const left = (row: Element) => row.querySelector("wt-stepper")!.getBoundingClientRect().left;
  expect(left(rows[0]!)).toBeCloseTo(left(rows[1]!), 0);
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
  customer.place = undefined;
  await button("Lunch").click();
  expect(button("Back to menu").query()).not.toBeNull();
});

it("requires a fresh choice if a pick sells out, and removes Add when no main is left", async () => {
  await open();
  await radio("Salad").click();
  await radio("Steak +€4.00").click();
  await expect.element(button("Add €18.00")).toBeVisible();
  const update = async (soldOut: string[]) => {
    customer.menu = { ...customer.menu!, ordering: { ...customer.menu!.ordering!, soldOut } };
    await customer.updateComplete;
  };
  await update(["large"]);
  expect(button("Add €18.00").query()).toBeNull();
  await radio("Pasta").click();
  await expect.element(button("Add €14.00")).toBeVisible();
  await update(["large", "product-Pasta"]);
  expect(customer.shadowRoot!.querySelector(".detail .order-bar")).toBeNull();
  expect(radio("Pasta").query()).toBeNull();
  await button("Back to menu").click();
  expect(button("Add Lunch").query()).toBeNull();
  expect(customer.shadowRoot!.querySelector(".set-menu .choice-caution")?.textContent).toContain(
    "Sold out",
  );
  const card = customer.shadowRoot!.querySelector(".set-menu")!;
  expect(getComputedStyle(card.querySelector(".set-price")!).color).toBe(
    getComputedStyle(card.querySelector(".description")!).color,
  );
  await expect.element(button("Lunch")).toBeVisible();
});

it("still draws the menu when a replacement lacks a chosen dish", async () => {
  await open();
  await soup().click();
  await radio("Pasta").click();
  await button("Add €14.00").click();
  customer.menu = {
    ...customer.menu!,
    members: [
      {
        ...lunch,
        name: "Dinner",
        lines: [lunch.lines[0]!, { ...lunch.lines[1]!, choices: [lunch.lines[1]!.choices[1]!] }],
      },
    ],
  };
  await customer.updateComplete;
  await expect.element(button("Dinner")).toBeVisible();
  expect(button("View order (1) €14.00").query()).toBeNull();
});

it("follows an open set into a new section and returns to the list when it goes away", async () => {
  await open();
  customer.menuChanged = true;
  customer.menu = {
    ...customer.menu!,
    ordering: { edition: "evening", maxQuantity: 4 },
    members: [{ kind: "section", name: "Specials", members: [{ ...lunch, name: "Dinner" }] }],
  };
  await expect.element(page.getByRole("heading", { name: "Dinner" })).toBeVisible();
  await expect.element(radio("Salad")).toBeVisible();
  customer.menu = {
    ...customer.menu,
    ordering: { edition: "late", maxQuantity: 4 },
    members: [
      {
        kind: "section",
        name: "Specials",
        members: [{ ...lunch, setMenuId: "other", name: "Supper" }],
      },
    ],
  };
  await expect.element(button("Add Supper")).toBeVisible();
  expect(radio("Salad").query()).toBeNull();
});

it("drops the open set on an edition change", async () => {
  await open();
  customer.menu = {
    ...customer.menu!,
    ordering: { edition: "evening", maxQuantity: 4 },
    members: [],
  };
  await customer.updateComplete;
  expect(customer.shadowRoot!.querySelector(".detail")).toBeNull();
});

it("keeps a mixed order in the order added and stays open until both kinds are removed", async () => {
  await open();
  await radio("Salad").click();
  await radio("Pasta").click();
  await button("Add €14.00").click();
  const tea = {
    kind: "product" as const,
    name: "Tea",
    description: "",
    menuItemId: "tea",
    counted: true,
    price: { min: "2.00", max: "2.00" },
    ...plain,
    image: null,
    variants: [],
    modifiers: [],
  };
  customer.menu = { ...customer.menu!, members: [lunch, tea] };
  await customer.updateComplete;
  const plus = (card: string, part = "button") => {
    const host = customer.shadowRoot!.querySelector(card + " .add-dish")!;
    return getComputedStyle(host.shadowRoot!.querySelector(part)!);
  };
  const set = plus(".set-menu");
  const dish = plus(".dish");
  expect.soft(set.boxShadow).toBe(dish.boxShadow);
  expect.soft(set.fontSize).toBe(dish.fontSize);
  expect.soft(plus(".set-menu", "wt-icon").color).toBe(plus(".dish", "wt-icon").color);
  const border = (selector: string) =>
    getComputedStyle(customer.shadowRoot!.querySelector(selector)!).borderColor;
  expect.soft(border(".set-menu")).not.toBe(border(".place"));
  await button("Add Tea").click();
  await button("View order (2) €16.00").click();
  const total = () => customer.shadowRoot!.querySelector(".guest-order strong")?.textContent;
  expect(customer.shadowRoot!.querySelector(".order-line")?.textContent).toContain("Lunch");
  await button("Change Tea").click();
  await button("Decrease Tea").click();
  await button("Remove dish").click();
  expect(total()).toContain("€14.00");
  await button("Back to menu").click();
  await button("Add Tea").click();
  await button("View order (2) €16.00").click();
  await button("Change Lunch").first().click();
  await button("Remove Lunch").click();
  expect(total()).toContain("€2.00");
});

it("keeps excluded choices out of the set", async () => {
  await open();
  await button("Back to menu").click();
  await excludeFish();
  await button("Add Lunch").click();
  expect((soup().element() as HTMLInputElement).disabled).toBe(true);
  await expect.element(radio("Salad")).toBeEnabled();
});

it("adds two separate lunches with both supplements and respects the quantity limit", async () => {
  await open();
  expect(button("Increase Lunch").query()).not.toBeNull();
  await radio("Bread +€1.50").click();
  await radio("Steak +€4.00").click();
  await expect.element(button("Add €19.50")).toBeVisible();
  await button("Increase Lunch").click();
  await button("Add €39.00").click();
  await button("View order (2) €39.00").click();
  expect(customer.shadowRoot!.querySelectorAll(".order-line")).toHaveLength(2);
  await button("Back to menu").click();
  await button("Add Lunch").click();
  await button("Increase Lunch").click();
  await button("Increase Lunch").click();
  await expect.element(button("Increase Lunch")).toBeDisabled();
  await radio("Salad").click();
  await radio("Pasta").click();
  await button("Add €42.00").click();
  await button("Add Lunch").click();
  await expect.element(button("Maximum 5")).toBeDisabled();
});

const dressing = {
  kind: "options" as const,
  listId: "dressing",
  name: "Dressing",
  labels: ["Oil", "Lemon"],
  labelIds: ["oil", "lemon"],
  defaultLabelId: null,
};
const toppings = {
  kind: "extras" as const,
  listId: "top",
  name: "Toppings",
  minPicks: 1,
  maxPicks: 2,
  items: [
    {
      ...plain,
      productId: "nuts",
      name: "Nuts",
      portion: "1",
      price: "1.25",
      maxQuantity: 2,
      preselected: false,
    },
  ],
};

it("asks again when a dressing sells out and flags the serving already in the order", async () => {
  await open(1, [], true, [dressing]);
  await radio("Salad").click();
  await radio("Pasta").click();
  await radio("Oil").click();
  await button("Add €14.00").click();
  await button("Lunch").click();
  await radio("Salad").click();
  await radio("Pasta").click();
  await radio("Oil").click();
  customer.menu = {
    ...customer.menu!,
    ordering: { ...customer.menu!.ordering!, soldOutLabels: ["oil"] },
  };
  await customer.updateComplete;
  expect(radio("Oil").element()).toBeDisabled();
  expect(radio("Oil").element().closest("li")!.textContent?.trim()).toMatch(/Oil\s*Sold out/);
  expect(button("Choose Dressing").query()).not.toBeNull();
  await radio("Lemon").click();
  await button("Add €14.00").click();
  expect(button("View order (1) €14.00").query()).not.toBeNull();
  await button("View order (1) €14.00").click();
  const lines = customer.shadowRoot!.querySelectorAll(".order-line");
  expect(lines[0]!.textContent).toContain("Sold out");
  expect(lines[0]!.querySelector(".description:last-child")?.textContent).toContain(
    "Oil: Sold out",
  );
  expect(lines[0]!.lastElementChild?.textContent?.trim()).toBe("Sold out");
  expect(customer.shadowRoot!.querySelector(".guest-order .order-summary")?.textContent).toContain(
    "€14.00",
  );
  expect(lines[1]!.textContent).not.toContain("Sold out");
});

it("keeps the divider between option groups above the set menu warning", async () => {
  await open(1, [], true, [dressing, toppings]);
  const set = customer.menu!.members[0]!;
  if (set.kind !== "set_menu") throw new Error("Expected Lunch");
  set.lines.pop();
  set.lines[0]!.choices.shift();
  customer.menu = { ...customer.menu! };
  await customer.updateComplete;
  await radio("Salad").click();
  const row = (name: string) => getComputedStyle(radio(name).element().closest("li")!);
  expect(row("Lemon").borderBlockEndWidth).toBe("1px");
  expect(row("Bread +€1.50").borderBlockEndWidth).toBe("0px");
});

it("asks separately for each serving and adds each serving’s extras once", async () => {
  await open(2, [], true, [dressing, toppings]);
  await radio("Pasta").click();
  await button("Increase Salad").click();
  await button("Increase Salad").click();
  expect(radio("Oil").all()).toHaveLength(2);
  const portions = customer.shadowRoot!.querySelectorAll(".portion");
  expect(portions[0]!.textContent).toContain("Salad · 1");
  expect(portions[1]!.textContent).toContain("Salad · 2");
  const title = portions[1]!.querySelector("div > :first-child")!;
  expect.soft(getComputedStyle(title).color).toBe(getComputedStyle(portions[1]!).color);
  const lastAnswer = portions[1]!.querySelector("ul:last-child > li:last-child")!;
  expect.soft(getComputedStyle(lastAnswer).borderBlockEndWidth).toBe("0px");
  await radio("Oil").first().click();
  await button("Increase Nuts").first().click();
  await button("Choose Dressing").click();
  expect(customer.shadowRoot!.activeElement?.textContent).toContain("Lemon");
  expect(customer.shadowRoot!.activeElement?.closest(".portion")).toBe(portions[1]);
  await radio("Lemon").last().click();
  await button("Choose Toppings").click();
  expect(customer.shadowRoot!.activeElement?.textContent).toContain("Nuts");
  expect(customer.shadowRoot!.activeElement?.closest(".portion")).toBe(portions[1]);
  await button("Increase Nuts").last().click();
  await button("Increase Nuts").last().click();
  await expect.element(button("Increase Nuts").last()).toBeDisabled();
  await expect.element(radio("Oil").first()).toBeChecked();
  await button("Add €17.75").click();
  await button("View order (1) €17.75").click();
  const row = customer.shadowRoot!.querySelector(".order-line")!.textContent!;
  expect(row).toContain("Salad (Oil, Nuts)");
  expect(row).toContain("Salad (Lemon, Nuts\u00a0×\u00a02)");
});

it("keeps the first portion’s answers and starts a replacement with the defaults", async () => {
  await open(2, [], true, [{ ...dressing, defaultLabelId: "oil" }]);
  await button("Increase Salad").click();
  expect(radio("Oil").query()).not.toBeNull();
  await radio("Lemon").click();
  await button("Increase Salad").click();
  await radio("Lemon").last().click();
  await button("Decrease Salad").click();
  await expect.element(radio("Lemon")).toBeChecked();
  await button("Increase Salad").click();
  await expect.element(radio("Oil").last()).toBeChecked();
  await radio("Pasta").click();
  await button("Add €14.00").click();
  await button("View order (1) €14.00").click();
  expect(customer.shadowRoot!.querySelector(".order-line")!.textContent).toContain(
    "Salad (Lemon)\u00a0×\u00a01, Salad (Oil)\u00a0×\u00a01, Pasta\u00a0×\u00a01",
  );
});

it("takes the guest to the course named on the button even with an unanswered starter", async () => {
  await open(1, [], true, [dressing]);
  await radio("Salad").click();
  await button("Choose Main").click();
  expect(customer.shadowRoot!.activeElement?.textContent).toContain("Pasta");
  await radio("Pasta").click();
  await button("Choose Dressing").click();
  expect(customer.shadowRoot!.activeElement?.textContent).toContain("Oil");
});

it.each([true, false])(
  "excludes a starter with a conflicting extra (preselected %s)",
  async (preselected) => {
    await open(1, [], true, [
      {
        ...toppings,
        minPicks: preselected ? 0 : 1,
        items: [{ ...toppings.items[0]!, name: "Anchovies", allergens: { fish: {} }, preselected }],
      },
    ]);
    expect.soft(customer.shadowRoot!.textContent).toContain("Anchovies: Fish");
    await button("Back to menu").click();
    await excludeFish();
    await button("Add Lunch").click();
    expect((radio("Salad").element() as HTMLInputElement).disabled).toBe(true);
    expect(radio("Salad").element().closest("li")!.textContent).toContain(
      "Contains a selected allergen",
    );
  },
);

it("shows the maximum until excess defaults are removed", async () => {
  const nuts = { ...toppings.items[0]!, preselected: true, maxQuantity: 1 };
  await open(1, [], true, [
    {
      ...toppings,
      minPicks: 0,
      maxPicks: 1,
      items: [nuts, { ...nuts, name: "Rice", productId: "rice" }],
    },
  ]);
  await radio("Salad").click();
  await radio("Pasta").click();
  expect(button("Maximum 1").query()).not.toBeNull();
  await expect.element(button("Maximum 1")).toBeDisabled();
  await page.getByRole("checkbox", { name: /Rice/ }).click();
  await button("Add €15.25").click();
});

it("names each portion’s question and counts identical answers together", async () => {
  await open(2, [], true, [{ ...dressing, defaultLabelId: "oil" }]);
  await button("Increase Salad").click();
  await button("Increase Salad").click();
  expect.soft(page.getByRole("radiogroup", { name: /Salad · 2.*Dressing/ }).query()).not.toBeNull();
  await radio("Pasta").click();
  await button("Add €14.00").click();
  await button("View order (1) €14.00").click();
  expect(customer.shadowRoot!.querySelector(".order-line")!.textContent).toContain(
    "Salad (Oil)\u00a0×\u00a02, Pasta",
  );
});

it("restores a set's choices and keeps the next serving separate after reload", async () => {
  const url = location.href;
  const state = history.state;
  onTestFinished(() => history.replaceState(state, "", url));
  history.replaceState(null, "", "/_order/collect");
  await open(1, [], true, [], true);
  await radio("Salad").click();
  await radio("Steak +€4.00").click();
  await button("Add €18.00").click();
  const menu = customer.menu;
  const key = JSON.stringify(["guest-basket", location.pathname, "day"]);
  const saved = JSON.parse(sessionStorage.getItem(key)!);
  sessionStorage.setItem(
    key,
    JSON.stringify([{ ...saved[0], set: "removed" }, { ...saved[0], picks: [[], []] }, ...saved]),
  );
  customer.remove();
  customer = document.createElement("customer-menu-page");
  customer.standalone = true;
  customer.menu = menu;
  customer.place = "Garden";
  document.body.append(customer);
  await customer.updateComplete;
  expect(button("View order (1) €18.00").query()).not.toBeNull();
  await button("Lunch").click();
  await soup().click();
  await radio("Pasta").click();
  await button("Add €14.00").click();
  await button("View order (2) €32.00").click();
  expect(button("Change Lunch").first().query()).not.toBeNull();
  await button("Change Lunch").first().click();
  await button("Remove Lunch").click();
  await button("Change Lunch").first().click();
  await button("Remove Lunch").click();
  expect(sessionStorage.getItem(key)).toBeNull();
  await expect.element(button("Add Lunch")).toBeVisible();
});

it("explains why a set dish with no dressing left is disabled", async () => {
  await open(1, [], true, [dressing]);
  customer.menu = {
    ...customer.menu!,
    ordering: { ...customer.menu!.ordering!, soldOutLabels: ["oil", "lemon"] },
  };
  await customer.updateComplete;
  expect(radio("Salad").element()).toBeDisabled();
  expect(radio("Salad").element().closest("li")!.textContent).toContain("Sold out");
  expect(radio("Pasta").element()).toBeEnabled();
});
