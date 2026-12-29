import { collectionKeys } from "./collection-page.js";
import { excludeFish } from "../test/exclude-fish.js";
import { expectNoA11yViolations } from "@waitron/ui/src/a11y-helpers.js";
import { formatMoney, guestMenuWords, type PublicGuestMenu } from "@waitron/shared";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { page } from "vitest/browser";
import { published } from "../test/published-menu.js";
import "./customer-menu-page.js";
import { focusStepper } from "./customer-menu-page-basket.js";
import { lineFor, restoreBasket, type DishEntry } from "./customer-menu-basket.js";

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
    .soft(button("Change Soup").element().getBoundingClientRect().width)
    .toBeGreaterThanOrEqual(44);
  expect(button("Decrease Bread").query()).toBeNull();
  await button("Change Bread").click();
  await button("Decrease Bread").click();
  await button("Remove dish").click();
  await button("Back to menu").click();
  await button("View order (2) €8.30").click();
  await button("Change Soup").click();
  await button("Decrease Soup").click();
  await button("Decrease Soup").click();
  await button("Remove dish").click();
  await expect.element(button("Add Soup")).toBeVisible();
  expect(traffic).not.toHaveBeenCalled();
  expect(page.getByRole("button", { name: /View order/ }).query()).toBeNull();
});

it.each([370, 320])(
  "makes the whole row editable and keeps the price clear of a long name, at %s px",
  async (width) => {
    const size = [innerWidth, innerHeight] as const;
    await page.viewport(width, 800);
    onTestFinished(() => page.viewport(...size));
    const long = "Slow-roasted lamb shoulder with rosemary potatoes";
    customer.standalone = true;
    customer.menu = {
      ...menu,
      ordering: { edition: "lunch", maxQuantity: 50 },
      members: [
        { ...soup, name: long, price: { min: "6.50", max: "6.50" } },
        { ...soup, name: "Bread", menuItemId: "b", price: { min: "124.00", max: "124.00" } },
      ],
    };
    customer.place = "Table 7";
    document.body.append(customer);
    await customer.updateComplete;
    await button("Add " + long).click();
    await button("Add Bread").click();
    await button("View order (2) €130.50").click();
    const rows = [...customer.shadowRoot!.querySelectorAll(".order-line")];
    const box = (element: Element) => element.getBoundingClientRect();
    const words = (element: Element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return range.getClientRects()[0]!;
    };
    const [name, price] = [...rows[0]!.children];
    const edit = button("Change " + long).element();
    expect(name!.textContent).toMatch(/×\s1/);
    expect(box(edit).width).toBe(box(rows[0]!).width);
    expect(box(edit).height).toBeGreaterThanOrEqual(44);
    expect(box(name!).right + 8).toBeLessThanOrEqual(box(price!).left);
    expect(words(price!).right).toBeCloseTo(box(rows[0]!).right, 0);
    expect(words(price!).top).toBeCloseTo(words(name!).top, 0);
    expect(box(rows[1]!).top).toBeGreaterThanOrEqual(box(edit).bottom);
    await button("Change " + long).click();
    await expect.element(button("Save €6.50")).toBeVisible();
  },
);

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

it("offers no shortcut for weighted dishes, choices without IDs or shared links", async () => {
  customer.place = "Terrace";
  customer.menu = {
    ...menu,
    ordering: { edition: "lunch", maxQuantity: 10 },
    members: [
      { ...soup, unit: "kg", counted: false, description: "Seasonal" },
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
  expect(page.getByText("Not available online").elements()).toHaveLength(1);
  await button("Soup").first().click();
  await expect
    .poll(() => customer.shadowRoot!.querySelector("[data-detail]")?.textContent, { timeout: 1500 })
    .toContain("Not available online");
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
    expect.soft(bounds(".order-line > span").top).toBe(bounds(".order-line > span:last-child").top);
    await button("Back to menu").click();
    await page.viewport(390, 800);
    customer.standalone = true;
    await button("Soup").click();
    expect.soft(bounds(".detail-lead img").width).toBe(innerWidth);
    await button("Back to menu").click();
    customer.standalone = false;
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
  await button("Change Soup").click();
  await button("Decrease Soup").click();
  await button("Remove dish").click();
  customer.requestUpdate();
  await customer.updateComplete;
  expect(back).toHaveBeenCalledTimes(1);
  window.dispatchEvent(new PopStateEvent("popstate"));
  expect(back).toHaveBeenCalledTimes(2);
  vi.spyOn(history, "state", "get").mockReturnValue(null);
  window.dispatchEvent(new PopStateEvent("popstate"));
  await expect.element(button("Add Soup")).toBeVisible();
});

it("removes the plus for unknown allergens when the guest excludes fish", async () => {
  customer.menu = { ...menu, ordering: { edition: "lunch", maxQuantity: 4 } };
  customer.place = "Table 7";
  document.body.append(customer);
  await customer.updateComplete;
  await expect.element(button("Add Soup")).toBeVisible();
  await excludeFish();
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

it("keeps View order at the foot of a short standalone menu", async () => {
  const size = [innerWidth, innerHeight] as const;
  try {
    await page.viewport(1024, 1000);
    customer.standalone = true;
    customer.menu = { ...menu, ordering: { edition: "lunch", maxQuantity: 4 } };
    customer.place = "Table 7";
    document.body.append(customer);
    await customer.updateComplete;
    await button("Add Soup").click();
    const bar = customer.shadowRoot!.querySelector(".order-bar")!.getBoundingClientRect();
    expect(bar.bottom).toBe(innerHeight);
    const gap = (above: string) =>
      customer.shadowRoot!.querySelector(".members")!.getBoundingClientRect().top -
      customer.shadowRoot!.querySelector(above)!.getBoundingClientRect().bottom;
    const menuGap = gap("header");
    expect(menuGap).toBeGreaterThan(0);
    const label = { billId: "a", number: 1, name: null };
    customer.table = {
      table: { name: "Table 7", area: "Garden" },
      bills: [label],
      guests: 4,
      movedAlone: false,
      ordering: { state: "open" },
      bill: { ...label, total: "0.00", discount: "0.00", setMenus: [], courses: [] },
    };
    await customer.updateComplete;
    expect(gap("search")).toBe(menuGap);
    const foot = customer.shadowRoot!.querySelector(".order-bar")!;
    expect(foot.getBoundingClientRect().bottom).toBe(innerHeight);
    await page.getByRole("tab", { name: "Our order" }).click();
    expect(foot).not.toBeVisible();
    await page.getByRole("tab", { name: "Menu" }).click();
    expect(foot.getBoundingClientRect().bottom).toBe(innerHeight);
  } finally {
    await page.viewport(...size);
  }
});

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
    expect(Math.abs(innerHeight - bar.bottom)).toBeLessThan(1);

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

it("returns to the basket when the menu changes during an edit", async () => {
  await showDish(choices);
  await button("Add €4.50").click();
  await button("View order (1) €4.50").click();
  await button("Change Soup").click();
  await page.getByRole("radio", { name: "Large" }).click();
  customer.menuChanged = true;
  customer.menu = { ...customer.menu!, ordering: { edition: "dinner", maxQuantity: 5 } };
  await customer.updateComplete;
  expect(customer.shadowRoot!.querySelector(".order-line")?.textContent).toContain("Small, Hot");
});

it("updates the price of an open dish when the menu changes", async () => {
  customer.menu = { ...menu, ordering: { edition: "lunch", maxQuantity: 3 } };
  customer.place = "Garden";
  document.body.append(customer);
  await button("Soup").click();
  await expect.element(button("Add €4.15")).toBeVisible();
  customer.menuChanged = true;
  customer.menu = {
    ...menu,
    ordering: { edition: "dinner", maxQuantity: 3 },
    members: [{ ...soup, price: { min: "5.00", max: "5.00" } }],
  };
  await button("Add €5.00").click();
  await expect.element(button("View order (1) €5.00")).toBeVisible();
});

it("discards the draft on Back and adds only the quantity confirmed on the dish", async () => {
  customer.menu = { ...menu, ordering: { edition: "lunch", maxQuantity: 3 } };
  customer.place = "Garden";
  document.body.append(customer);
  await customer.updateComplete;
  await button("Soup").click();
  expect(button("Add €4.15").query()).toBeTruthy();
  await button("Increase Soup").click();
  await button("Back to menu").click();
  expect(page.getByRole("button", { name: /View order/ }).query()).toBeNull();
  await button("Add Soup").click();
  await button("Soup").click();
  await button("Increase Soup").click();
  await expect.element(button("Increase Soup")).toBeDisabled();
  await button("Add €8.30").click();
  await expect.element(button("View order (3) €12.45")).toBeVisible();
  await button("Soup").click();
  await expect.element(button("Maximum 3")).toBeDisabled();
});

const small = {
  variantId: "small",
  price: "4.00",
  name: "Small",
  unit: "",
  allergens: {},
  dietary: [],
};
const topping = {
  productId: "herbs",
  name: "Herbs",
  price: "0.50",
  portion: "1",
  unit: "",
  allergens: {},
  dietary: [],
  preselected: true,
  maxQuantity: 1,
};
const heat = {
  kind: "options" as const,
  listId: "heat",
  name: "Heat",
  labels: ["Hot", "Cold"],
  labelIds: ["hot", "cold"],
  defaultLabelId: "hot",
};
const choices = {
  ...soup,
  variants: [small, { ...small, variantId: "large", name: "Large", price: "6.00" }],
  modifiers: [
    heat,
    {
      kind: "extras",
      listId: "extras",
      name: "Toppings",
      minPicks: 1,
      maxPicks: 3,
      items: [
        topping,
        { ...topping, productId: "bread", name: "Bread", preselected: false, maxQuantity: 2 },
        { ...topping, productId: "salt", name: "Salt", preselected: false },
      ],
    },
  ],
} satisfies PublicGuestMenu["members"][number];

async function showDish(dish: PublicGuestMenu["members"][number]) {
  customer.menu = { ...menu, members: [dish], ordering: { edition: "lunch", maxQuantity: 5 } };
  customer.place = "Garden";
  document.body.append(customer);
  await customer.updateComplete;
  expect(button("Add Soup").query()).toBeTruthy();
  await button("Add Soup").click();
}

it("starts from the till defaults, bounds picks and keeps distinct choices on the order", async () => {
  await showDish(choices);
  expect(page.getByRole("radiogroup", { name: "Variants" }).query()).toBeTruthy();
  const toppings = page.getByRole("group", { name: "Toppings" });
  expect(toppings.query()).toBeTruthy();
  expect(page.getByRole("heading", { name: "Toppings Choose 1 to 3" }).query()).toBeTruthy();
  await expectNoA11yViolations(customer);
  const radio = (name: string) => page.getByRole("radio", { name });
  const tick = (name: string) => page.getByRole("checkbox", { name });
  expect(page.getByRole("radiogroup", { name: "Heat" }).query()).toBeTruthy();
  await expect.element(radio("Small")).toBeChecked();
  await expect.element(radio("Hot")).toBeChecked();
  await expect.element(tick("Herbs €0.50")).toBeChecked();
  await button("Add €4.50").click();
  await button("Add Soup").click();
  await radio("Large").click();
  await radio("Cold").click();
  await tick("Herbs").click();
  await button("Choose Toppings").click();
  expect(customer.shadowRoot!.activeElement).toBe(toppings.element());
  await button("Increase Bread").click();
  await button("Increase Bread").click();
  await expect.element(button("Increase Bread")).toBeDisabled();
  await tick("Salt").click();
  await expect.element(tick("Herbs")).toBeDisabled();
  await button("Increase Soup").click();
  await button("Add €15.00").click();
  await button("View order (3) €19.50").click();
  const lines = customer.shadowRoot!.querySelectorAll(".order-line");
  expect(lines).toHaveLength(2);
  const [name, price] = lines[0]!.querySelectorAll(":scope > span");
  expect(name!.getBoundingClientRect().top).toBe(price!.getBoundingClientRect().top);
  expect(lines[0]!.textContent).toContain("Small, Hot, Herbs");
  expect(lines[1]!.textContent).toContain("Large, Cold, Bread\u00a0×\u00a02, Salt");
  const edit = button("Change Soup");
  expect(edit.elements()).toHaveLength(2);
  await edit.last().click();
  await expect.element(radio("Large")).toBeChecked();
  await expect.element(radio("Cold")).toBeChecked();
  await expect.element(tick("Salt")).toBeChecked();
  await button("Decrease Soup").click();
  await button("Save €7.50").click();
  expect(customer.shadowRoot!.activeElement).toBe(edit.last().element());
  await expect
    .element(customer.shadowRoot!.querySelector<HTMLElement>(".guest-order strong")!)
    .toMatchTextContent("€12.00");
  await edit.last().click();
  for (let i = 1; i < 5; i++) await button("Increase Soup").click();
  await radio("Small").click();
  await radio("Hot").click();
  await tick("Salt").click();
  await button("Decrease Bread").click();
  await button("Decrease Bread").click();
  await tick("Herbs").click();
  await expect.element(button("Maximum 5")).toBeDisabled();
  for (let i = 5; i > 1; i--) await button("Decrease Soup").click();
  await button("Save €4.50").click();
  expect(edit.element()).toHaveAccessibleDescription("Soup\u00a0×\u00a02, Small, Hot, Herbs");
  expect(edit.elements()).toHaveLength(1);
  expect(customer.shadowRoot!.querySelector(".order-line")?.textContent).toMatch(
    /Soup\s×\s2.*€9.00/s,
  );
});

it("requires an unanswered option and rounds each extra before adding", async () => {
  await showDish({
    ...soup,
    modifiers: [
      { ...heat, defaultLabelId: null },
      {
        kind: "extras",
        listId: "extras",
        name: "Toppings",
        minPicks: 0,
        maxPicks: null,
        items: [
          { ...topping, price: "0.005" },
          { ...topping, productId: "salt", name: "Salt", price: "0.005" },
        ],
      },
    ],
  });
  const question = page.getByRole("radiogroup", { name: "Heat" });
  await button("Choose Heat").click();
  expect(customer.shadowRoot!.activeElement).toBe(question.element());
  expect(button("Choose Heat").query()).toBeTruthy();
  await page.getByRole("radio", { name: "Hot" }).click();
  await button("Add €4.17").click();
  await expect.element(button("View order (1) €4.17")).toBeVisible();
});

const side = { kind: "extras" as const, listId: "side", name: "Side", minPicks: 1, maxPicks: 1 };

it("lets a guest tap the name to replace a required single extra", async () => {
  await showDish({
    ...soup,
    modifiers: [
      {
        ...side,
        items: [
          topping,
          { ...topping, name: "Rice", productId: "rice", price: "1.50", preselected: false },
        ],
      },
    ],
  });
  await page.getByText("Rice", { exact: true }).click();
  expect((page.getByRole("radio", { name: "Rice" }).element() as HTMLInputElement).checked).toBe(
    true,
  );
  await expect.element(page.getByRole("radio", { name: "Herbs" })).not.toBeChecked();
  await button("Add €5.65").click();
});

it("keeps the quantity and Add aligned at the foot of a short standalone dish", async () => {
  customer.standalone = true;
  customer.menu = { ...menu, ordering: { edition: "lunch", maxQuantity: 4 } };
  customer.place = "Table 7";
  document.body.append(customer);
  await customer.updateComplete;
  await button("Soup").click();
  const add = button("Add €4.15").element().getBoundingClientRect();
  const stepper = customer
    .shadowRoot!.querySelector(".detail wt-stepper")!
    .shadowRoot!.querySelector('[part="stepper"]')!
    .getBoundingClientRect();
  expect.soft(stepper.bottom).toBe(add.bottom);
  expect(add.bottom).toBeGreaterThan(innerHeight - 48);
});

it("starts on a variant without the excluded allergen and keeps cautioned choices out of the order", async () => {
  customer.menu = {
    ...menu,
    ordering: { edition: "lunch", maxQuantity: 4 },
    members: [
      {
        ...choices,
        allergens: {},
        variants: [
          { ...small, name: "Anchovy", allergens: { fish: {} } },
          { ...small, variantId: "tomato", name: "Tomato", price: "6.00" },
        ],
      },
    ],
  };
  customer.place = "Table 7";
  document.body.append(customer);
  await customer.updateComplete;
  await excludeFish();
  await button("Add Soup").click();
  expect((page.getByRole("radio", { name: "Tomato" }).element() as HTMLInputElement).checked).toBe(
    true,
  );
  await expect.element(page.getByRole("radio", { name: "Anchovy" })).toBeDisabled();
  await button("Add €6.50").click();
});

it("allows a guest to remove excess defaults on an optional list", async () => {
  await showDish({
    ...soup,
    modifiers: [
      {
        ...side,
        minPicks: 0,
        items: [topping, { ...topping, name: "Rice", productId: "rice" }],
      },
    ],
  });
  expect(button("Maximum 1").query()).toBeTruthy();
  const rice = page.getByRole("checkbox", { name: "Rice" });
  expect((rice.element() as HTMLInputElement).disabled).toBe(false);
  await rice.click();
  expect((rice.element() as HTMLInputElement).disabled).toBe(false);
  await rice.click();
  await expect.element(page.getByRole("checkbox", { name: "Herbs" })).not.toBeChecked();
  await button("Add €4.65").click();
});

it("uses the unanswered question itself when a list is named as a question", async () => {
  await showDish({ ...soup, modifiers: [{ ...heat, name: "How hot?", defaultLabelId: null }] });
  expect(button("How hot?").query()).toBeTruthy();
});

it("takes a tap near the price edge and keeps lines differing in just one choice", async () => {
  await showDish(choices);
  const large = page.getByRole("radio", { name: "Large" }).element();
  const box = large.closest("li")!.getBoundingClientRect();
  (customer.shadowRoot!.elementFromPoint(box.right - 5, box.top + 4) as HTMLElement).click();
  expect((large as HTMLInputElement).checked).toBe(true);
  await button("Add €6.50").click();
  await button("Add Soup").click();
  await button("Add €4.50").click();
  await button("Add Soup").click();
  await page.getByRole("radio", { name: "Cold" }).click();
  await button("Add €4.50").click();
  await button("Add Soup").click();
  await page.getByRole("checkbox", { name: "Salt" }).click();
  await button("Add €5.00").click();
  await button("View order (4) €20.50").click();
  expect(customer.shadowRoot!.querySelectorAll(".order-line")).toHaveLength(4);
});

it("hides a dish when exclusions make a required list impossible", async () => {
  const sauce = { ...topping, preselected: false, allergens: { fish: {} } };
  customer.menu = {
    ...menu,
    ordering: { edition: "lunch", maxQuantity: 4 },
    members: [
      {
        ...soup,
        allergens: {},
        modifiers: [
          {
            ...side,
            items: [sauce],
          },
        ],
      },
    ],
  };
  customer.place = "Table 7";
  document.body.append(customer);
  await customer.updateComplete;
  expect(button("Add Soup").query()).toBeTruthy();
  await excludeFish();
  expect(button("Add Soup").query()).toBeNull();
});
it("explains the remaining limit after changing variant", async () => {
  await showDish(choices);
  for (let n = 1; n < 4; n++) await button("Increase Soup").click();
  await button("Add €18.00").click();
  await button("Add Soup").click();
  await page.getByRole("radio", { name: "Large" }).click();
  await button("Increase Soup").click();
  await page.getByRole("radio", { name: "Small" }).click();
  expect(button("Maximum 5").query()).toBeTruthy();
});

it("keeps the photo button behind the section strip when scrolling", async () => {
  customer.menu = {
    ...menu,
    ordering: { edition: "lunch", maxQuantity: 10 },
    members: [
      {
        kind: "section",
        name: "Lunch",
        members: [{ ...soup, image: "a".repeat(64) + ".webp" }],
      },
    ],
  };
  customer.place = "Garden";
  customer.photoSource = () => "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E";
  document.body.append(customer);
  await customer.updateComplete;
  const bounds = (selector: string) =>
    customer.shadowRoot!.querySelector(selector)!.getBoundingClientRect();
  expect(bounds("nav").right).toBeGreaterThanOrEqual(bounds(".dish-photo .add-dish").right);
});

it.each([390, 1280])(
  "runs the ordering strip to both edges at %i px without photos",
  async (width) => {
    customer.standalone = true;
    customer.style.width = width + "px";
    customer.place = "Garden";
    customer.menu = {
      ...menu,
      ordering: { edition: "lunch", maxQuantity: 10 },
      members: [{ kind: "section", name: "Lunch", members: [soup] }],
    };
    document.body.append(customer);
    await customer.updateComplete;
    const bounds = (selector: string) =>
      customer.shadowRoot!.querySelector(selector)!.getBoundingClientRect();
    expect(bounds("nav").left).toBe(bounds("article").left);
    expect(bounds("nav").right).toBe(bounds("article").right);
    expect(bounds("nav a").left).toBe(bounds("header").left);
  },
);

it("marks a dish sold out in the menu and an existing order, still allowing removal", async () => {
  const members = [{ ...soup, productId: "pot" }, menu.members[1]!];
  const update = async (soldOut: string[]) => {
    customer.menu = { ...menu, members, ordering: { edition: "lunch", maxQuantity: 4, soldOut } };
    await customer.updateComplete;
  };
  customer.place = "Table 7";
  document.body.append(customer);
  await update([]);
  await button("Add Soup").click();
  expect(button("View order (1) €4.15").query()).not.toBeNull();
  await update(["pot"]);
  expect(button("View order (0) €0.00").query()).not.toBeNull();
  await button("View order (0) €0.00").click();
  expect(
    customer.shadowRoot!.querySelector(".order-line[data-sold-out]")?.textContent,
  ).not.toContain("€4.15");
  expect(customer.shadowRoot!.querySelector(".order-line")?.textContent).toContain("Sold out");
  await button("Change Soup").click();
  await button("Decrease Soup").click();
  await button("Remove dish").click();
  await expect.element(button("Add Bread")).toBeVisible();
  expect(button("Add Soup").query()).toBeNull();
  expect(customer.shadowRoot!.querySelector(".dish[data-sold-out]")?.textContent).toContain(
    "Sold out",
  );
  await update([]);
  await expect.element(button("Add Soup")).toBeVisible();
  expect(customer.shadowRoot!.textContent).not.toContain("Sold out");
});

it("restores this tab's dishes only for the same ordering address and menu edition", async () => {
  const original = location.href;
  const state = history.state;
  const mount = async (address = "/_order/t/first", edition = "lunch") => {
    customer.remove();
    history.replaceState(null, "", address);
    customer = document.createElement("customer-menu-page");
    customer.standalone = true;
    customer.menu = { ...menu, ordering: { edition, maxQuantity: 5 } };
    customer.place = "Garden";
    document.body.append(customer);
    await customer.updateComplete;
  };
  try {
    await mount();
    await button("Add Soup").click();
    await mount("/_order/t/second");
    expect(button("Add Soup").query()).not.toBeNull();
    await mount(undefined, "evening");
    expect(button("Add Soup").query()).not.toBeNull();
    await mount("/_order/t/first/dish/soup");
    expect(button("Soup (1)").query()).not.toBeNull();
    await button("Soup (1)").click();
    await button("Decrease Soup").click();
    await mount();
    expect(button("Add Soup").query()).not.toBeNull();
    await button("Add Soup").click();
    customer.menuChanged = true;
    customer.menu = { ...menu, ordering: { edition: "evening", maxQuantity: 5 } };
    await customer.updateComplete;
    await mount(undefined, "evening");
    await button("Soup (1)").click();
    await button("Decrease Soup").click();
    await mount();
    expect(button("Add Soup").query()).not.toBeNull();
  } finally {
    history.replaceState(state, "", original);
  }
});

it("names the sold-out size and takes its price off the order", async () => {
  await showDish(choices);
  await button("Add €4.50").click();
  customer.menu = {
    ...customer.menu!,
    ordering: { ...customer.menu!.ordering!, soldOut: ["small"] },
  };
  await button("View order (0) €0.00").click();
  expect(customer.shadowRoot!.querySelector(".order-line")?.textContent).toContain(
    "Small: Sold out",
  );
  await button("Change Soup").click();
  await expect.element(page.getByRole("radio", { name: /Small/ })).toBeChecked();
  await page.getByRole("radio", { name: "Large" }).click();
  await button("Your order").click();
  expect(customer.shadowRoot!.querySelector(".order-line")?.textContent).toContain(
    "Small: Sold out",
  );
  await button("Change Soup").click();
  await page.getByRole("radio", { name: "Large" }).click();
  await button("Save €6.50").click();
  expect(customer.shadowRoot!.querySelector(".order-line")?.textContent).toContain(
    "Large, Hot, Herbs",
  );
});

it("clears sold-out defaults and keeps the remaining choices usable", async () => {
  await showDish(choices);
  customer.menu = {
    ...customer.menu!,
    ordering: { ...customer.menu!.ordering!, soldOut: ["small", "herbs"], soldOutLabels: ["hot"] },
  };
  await customer.updateComplete;
  const radio = (name: string) => page.getByRole("radio", { name });
  expect(radio("Small").element()).toBeDisabled();
  expect(radio("Hot").element()).toBeDisabled();
  expect(page.getByRole("checkbox", { name: /Herbs/ }).element()).toBeDisabled();
  await radio("Large").click();
  await radio("Cold").click();
  await button("Increase Bread").click();
  await button("Add €6.50").click();
  await expect.element(button("View order (1) €6.50")).toBeVisible();
  customer.menu = {
    ...customer.menu!,
    ordering: { ...customer.menu!.ordering!, soldOutLabels: ["cold"] },
  };
  await button("View order (0) €0.00").click();
  const details = customer.shadowRoot!.querySelectorAll(".order-line .description");
  expect([...details].map((line) => line.textContent)).toEqual(["Large, Bread", "Cold: Sold out"]);
});

it.each([
  { soldOut: ["small", "large"], soldOutLabels: [] },
  { soldOut: [], soldOutLabels: ["hot", "cold"] },
  { soldOut: ["herbs", "bread", "salt"], soldOutLabels: [] },
])(
  "marks the whole dish sold out when required choices run out $soldOut $soldOutLabels",
  async (stock) => {
    await showDish(choices);
    customer.menu = { ...customer.menu!, ordering: { ...customer.menu!.ordering!, ...stock } };
    await customer.updateComplete;
    expect(customer.shadowRoot!.querySelector(".detail .order-bar")).toBeNull();
    expect(customer.shadowRoot!.querySelector(".detail .choice-caution")?.textContent).toContain(
      "Sold out",
    );
    await button("Back to menu").click();
    expect(button("Add Soup").query()).toBeNull();
    expect(customer.shadowRoot!.querySelector(".dish[data-sold-out]")?.textContent).toContain(
      "Sold out",
    );
  },
);

it("takes the guest back to variants when their size sells out", async () => {
  await showDish(choices);
  customer.menu = {
    ...customer.menu!,
    ordering: { ...customer.menu!.ordering!, soldOut: ["small"] },
  };
  await customer.updateComplete;
  expect(button("Choose one").query()).not.toBeNull();
  await button("Choose one").click();
  expect(customer.shadowRoot!.activeElement?.getAttribute("aria-label")).toBe("Variants");
});

const kilogramHam = {
  ...soup,
  name: "Ham",
  menuItemId: "ham",
  counted: false,
  unit: "kg",
  price: { min: "90.00", max: "90.00" },
  measure: { id: "mass", precision: 3, hardwareUnit: "kg" as const },
};
const hamMenu = {
  ...menu,
  members: [kilogramHam],
  ordering: { edition: "lunch", maxQuantity: 50 },
};

it.each([3, 2])("combines lunch portions up to the dinner limit of %i", (limit) => {
  const dinner = {
    ...menu,
    ordering: { edition: "dinner", maxQuantity: limit },
    members: [{ ...soup, productId: "tomato" }],
  };
  const entry = {
    offer: "lunch-soup",
    productId: "tomato",
    name: "Lunch soup",
    count: 1,
    picks: { answers: {}, extras: {} },
  };
  const removed: string[] = [];
  const counts = new Map<string, DishEntry>();
  const second = { ...entry, offer: "special", count: 2, name: "Special soup" };
  restoreBasket(dinner, [entry, second], counts, false, removed);
  expect([...counts.values()].map((dish) => dish.count)).toEqual([limit]);
  expect([...counts.values()][0]!.limited).toBe(limit === 2 ? 2 : undefined);
  expect(removed).toEqual([]);
});

it("caps lunch portions and names a dish whose choices cannot carry over to dinner", () => {
  const dinner = {
    ...menu,
    ordering: { edition: "dinner", maxQuantity: 2 },
    members: [{ ...soup, productId: "tomato" }],
  };
  const entry = {
    offer: "lunch-soup",
    productId: "tomato",
    name: "Lunch soup",
    count: 1,
    picks: { answers: {}, extras: {} },
  };
  const portions = new Map<string, DishEntry>();
  restoreBasket(dinner, [{ ...entry, count: 3 }], portions);
  expect([...portions.values()]).toMatchObject([{ count: 2, limited: 2 }]);
  const changes: Partial<DishEntry>[] = [
    { picks: { answers: { side: "bread" }, extras: {} } },
    { picks: { answers: {}, extras: { "side/cheese": 1 } } },
  ];
  for (const change of changes) {
    const removed: string[] = [];
    const counts = new Map<string, DishEntry>();
    restoreBasket(dinner, [{ ...entry, ...change }], counts, false, removed);
    expect(removed).toEqual(["Lunch soup"]);
    expect(counts.size).toBe(0);
  }
});

const cut = { offer: "ham", count: 0.2, unitId: "mass", picks: { answers: {}, extras: {} } };

it.each([false, true])(
  "restores separate cuts only in the same selling unit (repeat %s)",
  (repeat) => {
    const counts = new Map<string, DishEntry>();
    const cuts = [0.2, 0.2, 0.0001, 5.001, 5].map((count) => ({ ...cut, count }));
    restoreBasket(hamMenu, [...cuts, { ...cut, count: 1, unitId: "grams" }], counts, repeat);
    expect(
      [...counts.values()].map(({ picks, count }) => {
        const line = lineFor(kilogramHam, picks, count);
        return [line.selection.quantity, Number(line.amount)];
      }),
    ).toEqual([
      [0.2, 18],
      [0.2, 18],
      [5, 450],
    ]);
  },
);

it("prices a cut sold in grams before adding and counts each cut once", async () => {
  const ham = {
    ...kilogramHam,
    unit: "g",
    measure: { id: "grams", precision: 0, hardwareUnit: "g" as const },
    price: { min: "0.09", max: "0.09" },
  };
  customer.menu = { ...hamMenu, members: [ham] };
  customer.place = "Garden";
  document.body.append(customer);
  await customer.updateComplete;
  expect(page.getByText("Not available online").query()).toBeNull();
  for (const grams of ["200", "100"]) {
    await button("Add Ham").click();
    await button("Enter the weight").click();
    const weight = page.getByRole("textbox", { name: /Weight/ });
    expect(customer.shadowRoot!.activeElement?.shadowRoot?.activeElement).toBe(weight.element());
    await weight.fill("5001");
    await expect.element(page.getByText("Maximum weight is 5 kg")).toBeVisible();
    await weight.fill("0.5");
    await expect.element(page.getByText("The amount must be a whole number over 0.")).toBeVisible();
    await expect.element(button("Add")).toBeDisabled();
    expect(page.getByRole("button", { name: /Add €/ }).query()).toBeNull();
    await weight.fill(grams);
    await button(grams === "200" ? "Add €18.00" : "Add €9.00").click();
  }
  await button("View order (2) €27.00").click();
  await button("Change Ham").first().click();
  const input = page.getByRole("textbox", { name: /Weight/ });
  await expect.element(input).toHaveValue("200");
  await input.fill("150");
  await button("Save €13.50").click();
  expect(customer.shadowRoot!.querySelector(".guest-order strong")?.textContent).toContain(
    "€22.50",
  );
  await button("Change Ham").first().click();
  await button("Remove Ham").click();
  expect(customer.shadowRoot!.querySelector(".guest-order strong")?.textContent).toContain("€9.00");
  await expect.element(page.getByText(/Ham\s100\sg/)).toBeVisible();
  expect(page.getByText(/Ham\s200\sg/).query()).toBeNull();
});

it("prices grams at the kilogram rate and reopens a kilo and a quarter in grams", async () => {
  customer.menu = hamMenu;
  customer.place = "Garden";
  document.body.append(customer);
  await customer.updateComplete;
  await button("Add Ham").click();
  const input = page.getByRole("textbox", { name: /Weight/ });
  await input.fill("200");
  await button("Add €18.00").click();
  await button("View order (1) €18.00").click();
  await button("Change Ham").first().click();
  await input.fill("1250");
  await button("Save €112.50").click();
  expect(customer.shadowRoot!.querySelector(".guest-order strong")?.textContent).toContain(
    "€112.50",
  );
  await button("Change Ham").first().click();
  await expect.element(input).toHaveValue("1250");
});

const mass = kilogramHam.measure;
const weighedSizes = {
  ...soup,
  counted: false,
  unit: "kg",
  measure: mass,
  variants: choices.variants.map((v) => ({ ...v, unit: "kg" })),
};

it("keeps grams between sizes sold by the kilo and prices the new size", async () => {
  await showDish(weighedSizes);
  const input = page.getByRole("textbox", { name: /Weight/ });
  await input.fill("200");
  await page.getByRole("radio", { name: "Large" }).click();
  await expect.element(input).toHaveValue("200");
  await expect.element(button("Add €1.20")).toBeEnabled();
});

it("keeps the price above the keyboard while entering grams", async () => {
  customer.standalone = true;
  const size = [innerWidth, innerHeight] as const;
  await page.viewport(390, 844);
  onTestFinished(() => page.viewport(...size));
  customer.photoSource = () => "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E";
  await showDish({ ...weighedSizes, image: "a".repeat(64) + ".webp" });
  const input = page.getByRole("textbox", { name: /Weight/ });
  await input.fill("200");
  const viewport = window.visualViewport!;
  vi.spyOn(viewport, "height", "get").mockReturnValue(340);
  viewport.dispatchEvent(new Event("resize"));
  await expect
    .poll(() => button("Add €0.80").element().getBoundingClientRect().bottom)
    .toBeLessThanOrEqual(340);
  await expect
    .poll(() => input.element().getBoundingClientRect().bottom)
    .toBeLessThan(button("Add €0.80").element().getBoundingClientRect().top);
});

it("shows each weight when repeating a collection and paying for it", async () => {
  const original = location.href;
  const state = history.state;
  history.replaceState(null, "", "/_order/collect");
  onTestFinished(() => {
    localStorage.removeItem("collection-last");
    sessionStorage.removeItem(JSON.stringify(["guest-basket", "/_order/collect", "lunch"]));
    sessionStorage.removeItem("collection-contact");
    history.replaceState(state, "", original);
  });
  const entries = [cut, { ...cut, count: 1.25 }];
  localStorage.setItem(
    "collection-last",
    JSON.stringify({ name: "Sam", email: "sam@example.org", entries }),
  );
  customer.menu = hamMenu;
  customer.standalone = true;
  customer.place = "Collection";
  customer.collectionKeys = collectionKeys();
  customer.chooseTime = () => {};
  customer.collectionAt = null;
  document.body.append(customer);
  await customer.updateComplete;
  const again = page.getByRole("button", { name: /Order again/ });
  expect(again.element()).toMatchTextContent(/Ham\s200\sg, Ham\s1\.25\skg/);
  await again.click();
  vi.spyOn(window, "fetch").mockResolvedValue(new Response(null, { status: 400 }));
  onTestFinished(() => sessionStorage.removeItem("collection-pending"));
  await button("Pay €130.50").click();
  expect(
    JSON.parse(sessionStorage.getItem("collection-contact")!).dishes.map((s: string) =>
      s.replaceAll("\u00a0", " "),
    ),
  ).toEqual(["Ham 200 g", "Ham 1.25 kg"]);
});

it("limits a dish priced per litre to five litres", async () => {
  const measure = { id: "volume", hardwareUnit: "l" as const, precision: 3 };
  await showDish({ ...soup, counted: false, unit: "l", measure });
  const input = page.getByRole("textbox", { name: /Amount/ });
  await input.fill("5000");
  await expect.element(button("Add €20.75")).toBeEnabled();
  await input.fill("5001");
  await expect.element(page.getByText("Maximum 5 l", { exact: true })).toBeVisible();
  await expect.element(button("Add")).toBeDisabled();
});

it("keeps a saved cut unavailable when a live menu changes its unit", async () => {
  await showDish({
    ...soup,
    counted: false,
    unit: "g",
    measure: { id: "grams", hardwareUnit: "g", precision: 0 },
  });
  await page.getByRole("textbox", { name: /Weight/ }).fill("3");
  await button("Add €12.45").click();
  await button("View order (1) €12.45").click();
  customer.menuChanged = true;
  customer.menu = {
    ...menu,
    ordering: { edition: "dinner", maxQuantity: 5 },
    members: [{ ...soup, counted: false, unit: "kg", measure: mass }],
  };
  await customer.updateComplete;
  expect(customer.shadowRoot!.querySelector(".order-line")?.textContent).toContain("Sold out");
});

it("returns to the order on Back from a cut with a dish address", async () => {
  const original = location.href;
  const state = history.state;
  onTestFinished(() => history.replaceState(state, "", original));
  customer.publicMenuPath = "/table/en";
  history.replaceState(null, "", customer.publicMenuPath);
  await showDish({ ...soup, counted: false, dishId: "soup", unit: "kg", measure: mass });
  const input = page.getByRole("textbox", { name: /Weight/ });
  expect.soft(input.element()).toHaveAttribute("aria-invalid", "false");
  await input.fill("200");
  expect.soft(input.element()).toHaveAttribute("aria-invalid", "false");
  await button("Add €0.83").click();
  await button("View order (1) €0.83").click();
  await button("Change Soup").click();
  await expect.element(input).toBeVisible();
  expect.soft(button("Your order").query()).toBeTruthy();
  history.back();
  await expect.element(page.getByRole("heading", { name: "Your order" })).toBeVisible();
  await button("Change Soup").click();
  await button("Remove Soup").click();
  await expect.element(button("Add Soup"), { timeout: 1500 }).toBeVisible();
});

it.each([
  [390, "en", "10.00"],
  [320, "ca", "124.50"],
] as const)(
  "keeps words and the whole price inside View order at 200% text at %i px",
  async (width, language, amount) => {
    const size = [innerWidth, innerHeight] as const;
    const root = document.documentElement.style;
    const original = root.fontSize;
    onTestFinished(() => {
      root.fontSize = original;
      return page.viewport(...size);
    });
    await page.viewport(390, 844);
    customer.standalone = true;
    customer.place = "Table 7";
    customer.menu = {
      ...menu,
      language,
      ordering: { edition: "lunch", maxQuantity: 10 },
      members: [{ ...soup, price: { min: amount, max: amount } }],
    };
    document.body.append(customer);
    const words = guestMenuWords(language, "en").text;
    await button(words.addDish!.replace("{dish}", "Soup")).click();
    const total = formatMoney(amount, language);
    const summary = customer.shadowRoot!.querySelector(".order-bar .order-summary")!;
    const label = summary.firstElementChild!;
    const range = document.createRange();
    range.selectNodeContents(label);
    expect(range.getBoundingClientRect().left).toBeCloseTo(summary.getBoundingClientRect().left, 0);
    await page.viewport(width, 844);
    root.fontSize = "200%";
    const bounds = button(words.viewOrder! + " (1) " + total)
      .element()
      .getBoundingClientRect();
    const price = customer.shadowRoot!.querySelector(".order-bar .order-summary span:last-child")!;
    expect(price.textContent).toBe(total);

    const text = [...label.childNodes].find((node) => node.textContent === words.viewOrder)!;
    for (const word of words.viewOrder!.matchAll(/\S+/g)) {
      range.setStart(text, word.index);
      range.setEnd(text, word.index + word[0].length);
      expect(range.getClientRects(), word[0]).toHaveLength(1);
    }
    range.selectNodeContents(price);
    expect(range.getClientRects()).toHaveLength(1);
    const rect = range.getBoundingClientRect();
    expect(rect.right).toBeLessThanOrEqual(Math.min(innerWidth, bounds.right));
    expect(rect.left).toBeGreaterThanOrEqual(bounds.left);
    expect(rect.bottom).toBeLessThanOrEqual(bounds.bottom);
    expect(rect.top).toBeGreaterThanOrEqual(bounds.top);
  },
);

it("leaves room for the basket's foot below a dish's stepper", () => {
  const host = document.body.appendChild(document.createElement("div"));
  onTestFinished(() => host.remove());
  host.innerHTML = `<div class="guest-order"><p><wt-stepper></wt-stepper></p></div><footer style="height: 90px"></footer>`;
  focusStepper(host.querySelector("p"));
  expect(host.querySelector("wt-stepper")!.style.scrollMarginBlockEnd).toContain("90px");
});
