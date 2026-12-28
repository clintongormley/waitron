import { excludeFish } from "../test/exclude-fish.js";
import { guestMenuWords, type PublicGuestMenu } from "@waitron/shared";
import { contrastRatio, hexToRgb } from "@waitron/ui-core/theme";
import { WAITRON_DEFAULTS } from "@waitron/ui-core/theme/waitron";
import { expectNoA11yViolations } from "@waitron/ui/src/a11y-helpers.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { menuAppearances, published, publishedSections } from "../test/published-menu.js";
import { prepareMenuAppearance } from "./customer-menu-appearance.js";
import { courseLabel } from "./customer-menu-dish.js";
import "./customer-menu-page.js";

const prepared = prepareMenuAppearance.bind(null, WAITRON_DEFAULTS);
const noResults = "No dishes match your search.";
const photo = "data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'/%3E";

async function openMenu(
  menu: PublicGuestMenu,
  theme: "light" | "dark" = "light",
  standalone = false,
  canvas?: HTMLElement,
) {
  const host = document.createElement("main");
  host.id = "renderer-test";
  const customer = document.createElement("customer-menu-page");
  customer.menu = menu;
  customer.appearance = theme === "dark" ? prepared(menuAppearances.dark) : undefined;
  customer.standalone = standalone;
  customer.photoSource = () => photo;
  if (canvas) {
    canvas.attachShadow({ mode: "open" }).append(customer);
    host.append(canvas);
  } else {
    host.append(customer);
  }
  document.body.append(host);
  await customer.updateComplete;
  return { customer, host };
}

const viewport = [innerWidth, innerHeight] as const;
const pageLanguage = document.documentElement.lang;
afterEach(async () => {
  document.getElementById("renderer-test")?.remove();
  document.documentElement.lang = pageLanguage;
  if (innerWidth !== viewport[0] || innerHeight !== viewport[1]) await page.viewport(...viewport);
});

describe("Customer menu page", () => {
  it("keeps the menu but removes Add while a table restriction applies", async () => {
    const menu = published().menu;
    const product = menu.members
      .find((m) => m.kind === "section")!
      .members.find((m) => m.kind === "product")!;
    const dish = {
      ...product,
      variants: [],
      modifiers: [],
      counted: true,
      productId: "pepper",
      menuItemId: "roast",
      price: { min: "6.50", max: "6.50" },
    };
    const { customer } = await openMenu(
      { ...menu, members: [dish], ordering: { edition: "lunch", maxQuantity: 4 } },
      "light",
      true,
    );
    customer.place = "Patio";
    const table = {
      table: { name: "Patio", area: "Garden" },
      bills: [],
      guests: null,
      movedAlone: false,
    };
    const add = page.getByRole("button", { name: "Add Roast pepper" });
    await expect.element(add).toBeVisible();
    await page.viewport(390, 320);
    window.scrollTo(0, 240);
    for (const [state, reason] of Object.entries({
      booked_soon: "Reserved for 13:25",
      to_clear: "This table is waiting to be cleared",
      area_closed: "This area is closed",
      outside_hours: "Online orders are closed",
      menu_only: null,
    })) {
      customer.table = { ...table, ordering: { state, bookedFor: "13:25" } };
      await customer.updateComplete;
      expect(add.query(), state).toBeNull();
      expect(window.scrollY).toBe(0);
      if (reason) {
        await expect.element(page.getByText(reason)).toBeVisible();
        expect(page.getByText("Patio").query()).toBeVisible();
      }
      await expect.element(page.getByText("Roast pepper", { exact: true })).toBeVisible();
    }
    customer.table = { ...table, ordering: { state: "open" } };
    await expect.element(add).toBeVisible();
  });

  it("switches between the menu and the shared bill with one price per set", async () => {
    const { customer } = await openMenu(
      { ...published("en-GB").menu, ordering: { edition: "lunch", maxQuantity: 4 } },
      "light",
      true,
    );
    customer.place = "Patio";
    const search = page.getByRole("searchbox", { name: "Search dishes" });
    await search.fill("pepper");
    const label = { billId: "a", number: 1, name: null };
    const one = { quantity: 1, cancelledQuantity: 0, price: "0.00", choices: [], setMenu: "set" };
    const owed = { ...one, mine: false, money: "owed" as const };
    const dish = (name: string) => ({ ...owed, name, lineId: name });
    customer.table = {
      table: { name: "Patio", area: "Garden" },
      bills: [label],
      guests: 4,
      movedAlone: false,
      ordering: { state: "open" },
      bill: {
        ...label,
        total: "19.00",
        discount: "0.00",
        setMenus: [{ id: "set", name: "Lunch special", price: "14.00" }],
        courses: [
          {
            name: "Starters",
            after: null,
            dishes: [
              {
                ...dish("Salad"),
                state: "preparing",
                choices: ["Salt"],
                breakdown: { dish: "0.00", extras: [{ name: "Salt", quantity: 1, price: "0.00" }] },
              },
              { ...dish("Soup"), state: "not_started" },
              { ...dish("Bread"), state: "sent" },
              { ...dish("Olives"), state: "ready" },
              {
                ...dish("Water"),
                state: "served",
                quantity: 2,
                price: "5.00",
                setMenu: null,
              },
            ],
          },
          {
            name: "Mains",
            after: "Starters",
            dishes: [{ ...dish("Steak"), choices: ["Medium"], state: "held" }],
          },
        ],
      },
    };
    await customer.updateComplete;
    await expect.element(search).toHaveValue("pepper");
    await search.fill("");
    const order = page.getByRole("tab", { name: "Our order" });
    expect(order.query()).toBeTruthy();
    expect(page.getByRole("tablist", { name: "Patio" }).query()).toBeVisible();
    await order.click();
    await expect.element(page.getByText("Salad × 1", { exact: true })).toBeVisible();
    const salad = page.getByText("Salad × 1", { exact: true }).element();
    const item = salad.closest("li");
    expect(item?.parentElement?.tagName).toBe("UL");
    expect(item).toMatchTextContent("In Lunch special");
    expect(salad.closest("[lang]")).toHaveAttribute("lang", "en-GB");
    expect(item?.querySelector("wt-lozenge")?.closest("[lang]")).toHaveAttribute("lang", "en");
    for (const [name, state] of [
      ["Soup × 1", "Not started"],
      ["Bread × 1", "Sent"],
      ["Olives × 1", "Ready"],
    ] as const) {
      const row = page.getByText(name, { exact: true }).element().closest(".order-line");
      expect(row?.querySelector("wt-lozenge")).toBeVisible();
      expect(row).toMatchTextContent(state);
    }
    for (const word of [
      "Being prepared",
      "Served",
      "Water × 2",
      "Steak × 1",
      "Medium",
      "Lunch special",
      "€14.00",
      "€5.00",
      "€19.00",
    ])
      await expect.element(page.getByText(word, { exact: true })).toBeVisible();
    const mains = page.getByRole("heading", { name: /Mains.*After Starters/ });
    await expect.element(mains).toBeVisible();
    expect(page.getByText("€0.00").query()).toBeNull();
    await expect.element(page.getByText("Roast pepper", { exact: true })).not.toBeVisible();
    expect(page.getByText("Discount", { exact: true }).query()).toBeNull();
    const bill = customer.table.bill!;
    customer.sendDish = vi.fn();
    const product = customer
      .menu!.members.find((m) => m.kind === "section")!
      .members.find((m) => m.kind === "product")!;
    customer.menu = {
      ...customer.menu!,
      members: [
        ...customer.menu!.members,
        {
          ...product,
          menuItemId: "water",
          name: "Water",
          counted: true,
          variants: [],
          modifiers: [],
        },
      ],
    };
    const water = bill.courses[0]!.dishes.find((row) => row.name === "Water")!;
    const plain = {
      ...water,
      canChange: true,
      menuItemId: "water",
      variantId: null,
      options: [],
      extras: [],
    };
    customer.table = {
      ...customer.table,
      bill: {
        ...bill,
        courses: [
          {
            ...bill.courses[0]!,
            dishes: [
              {
                ...plain,
                choices: ["Cold", "Mint", "Lemon"],
                breakdown: {
                  dish: "3.50",
                  extras: [
                    { name: "Mint", quantity: 0.12, unit: "kg", hardwareUnit: "kg", price: "0.50" },
                    { name: "Lemon", quantity: 2, price: "1.00" },
                  ],
                },
              },
            ],
          },
        ],
      },
    };
    await customer.updateComplete;
    const line = page.getByText("Water × 2", { exact: true }).element().closest(".order-line")!;
    expect(line).toMatchTextContent("Cold");
    expect(line).toMatchTextContent("€3.50");
    expect(line).toMatchTextContent(/Mint 120 g\s*€0.50/);
    expect(line).toMatchTextContent(/Lemon × 2\s*€1.00/);
    expect(line).not.toMatchTextContent("€5.00");
    const right = (price: string) => {
      const range = document.createRange();
      range.selectNodeContents(page.getByText(price, { exact: true }).element());
      return range.getBoundingClientRect().right;
    };
    expect(Math.abs(right("€3.50") - right("€1.00"))).toBeLessThan(1);
    expect(line.querySelector(".extra-name")!.getBoundingClientRect().top).toBeCloseTo(
      line.querySelector(".extra-price")!.getBoundingClientRect().top,
      0,
    );
    const change = page.getByRole("button", { name: "Change Water" }).element();
    const hit = change.getBoundingClientRect();
    const extras = line.querySelectorAll(".extra-name");
    expect(hit.top).toBeLessThanOrEqual(extras[0]!.getBoundingClientRect().top);
    expect(hit.bottom).toBeGreaterThanOrEqual(extras[1]!.getBoundingClientRect().bottom);
    expect(hit.width).toBeGreaterThanOrEqual(line.clientWidth);
    customer.table = {
      ...customer.table,
      bill: { ...bill, courses: [{ ...bill.courses[0]!, dishes: [plain] }] },
    };
    await customer.updateComplete;
    const labelBox = page.getByText("Water × 2", { exact: true }).element();
    expect(labelBox.querySelector('wt-icon[name="pencil"]')).toBeVisible();
    expect(labelBox.querySelector(".edit-dish")).toHaveAttribute("aria-label", "Change Water");
    const dishes = [
      { ...dish("Steak"), price: "2.00", state: "ready" as const, cancelledQuantity: 1 },
      {
        ...dish("Soup"),
        setMenu: null,
        price: "6.00",
        quantity: 2,
        cancelledQuantity: 1,
        state: "sent" as const,
      },
    ];
    const courses = [{ name: "", after: null, dishes }];
    const updated = { ...bill, total: "19.00", discount: "3.00", courses };
    customer.table = { ...customer.table, bill: updated };
    await customer.updateComplete;
    const amounts = ["+€2.00", "€6.00", "Discount", "−\u2060€3.00", "€19.00"];
    for (const word of [...amounts, "Cancelled, charged", "1 cancelled, charged", "Sent"])
      await expect.element(page.getByText(word, { exact: true })).toBeVisible();
    expect(page.getByText("Ready", { exact: true }).query()).toBeNull();
    Object.assign(dishes[1]!, {
      quantity: 0.35,
      cancelledQuantity: 0.1,
      unit: "kg",
      hardwareUnit: "kg",
    });
    customer.menu = { ...customer.menu!, language: "es-ES" };
    await customer.updateComplete;
    await expect.element(page.getByText("Soup\u00a0350\u00a0g", { exact: true })).toBeVisible();
    const part = page.getByText(/100\sg/);
    await expect.element(part).toBeVisible();
    expect(part.element().textContent).toContain("100\u00a0g");
    customer.menu = { ...customer.menu!, language: "en-GB" };
    customer.table = {
      ...customer.table,
      bill: { ...bill, courses: [], setMenus: [], total: "0.00" },
    };
    await customer.updateComplete;
    await expect.element(page.getByText("Nothing ordered yet")).toBeVisible();
    expect(page.getByText("€0.00").query()).toBeNull();
    await page.getByRole("tab", { name: "Menu" }).click();
    await expect.element(page.getByText("Roast pepper", { exact: true })).toBeVisible();
  });

  it.each([
    ["en-GB", "0.2", "1.25"],
    ["es-ES", "0,2", "1,25"],
    ["ca-ES", "0,2", "1,25"],
    ["gl-ES", "0,2", "1,25"],
  ])("writes each amount of Our order after its dish in %s", async (language, half, kilos) => {
    const { customer } = await openMenu({ ...published().menu, language }, "light", true);
    customer.place = "Patio";
    const dish = {
      lineId: "dish",
      mine: false,
      money: "owed" as const,
      cancelledQuantity: 0,
      price: "5.00",
      choices: [],
      setMenu: null,
      state: "sent" as const,
    };
    const kg = { unit: "kg", hardwareUnit: "kg" as const };
    const label = { billId: "a", number: 1, name: null };
    customer.table = {
      table: { name: "Patio", area: "Garden" },
      bills: [label],
      guests: 4,
      movedAlone: false,
      ordering: { state: "open" },
      bill: {
        ...label,
        total: "30.00",
        discount: "0.00",
        setMenus: [],
        courses: [
          {
            name: "",
            after: null,
            dishes: [
              { ...dish, name: "Soup", quantity: 1 },
              { ...dish, name: "Water", quantity: 2 },
              { ...dish, name: "Ham", quantity: 0.2, ...kg },
              { ...dish, name: "Hake", quantity: 1, ...kg },
              { ...dish, name: "Bass", quantity: 1.25, ...kg },
              { ...dish, name: "Wine", quantity: 1, unit: "bot" },
              { ...dish, name: "Oil", quantity: 0.2, unit: "sp" },
            ],
          },
        ],
      },
    };
    await customer.updateComplete;
    await page.getByRole("tab").last().click();
    const names = [...customer.shadowRoot!.querySelectorAll(".order-line")].map((row) =>
      row.firstElementChild!.textContent!.trim(),
    );
    expect(names).toEqual([
      "Soup\u00a0×\u00a01",
      "Water\u00a0×\u00a02",
      "Ham\u00a0200\u00a0g",
      "Hake\u00a01\u00a0kg",
      `Bass\u00a0${kilos}\u00a0kg`,
      "Wine\u00a01\u00a0bot",
      `Oil\u00a0${half}\u00a0sp`,
    ]);
  });

  it("writes the amount after each dish of a table order being sent", async () => {
    const { customer } = await openMenu(published().menu, "light", true);
    customer.append(
      Object.assign(document.createElement("div"), { className: "collection-status" }),
    );
    const row = { price: "€5.00", description: "" };
    customer.waitingOrder = {
      table: { name: "Patio", area: "Garden" },
      rows: [
        { ...row, name: "Soup", count: 1 },
        { ...row, name: "Water", count: 2 },
      ],
      total: "€10.00",
      draftKey: "",
    };
    customer.requestUpdate();
    await customer.updateComplete;
    const rows = [...customer.shadowRoot!.querySelectorAll(".order-line")];
    expect(rows.map((line) => line.firstElementChild!.textContent)).toEqual([
      "Soup",
      "Water\u00a0×\u00a02",
    ]);
    for (const line of rows) expect(line.querySelector(".description")).toBeNull();
  });

  it.each([
    ["en-GB", "(Dessert or Coffee)"],
    ["es-ES", "(Dessert o Coffee)"],
    ["ca-ES", "(Dessert o Coffee)"],
    ["gl-ES", "(Dessert ou Coffee)"],
  ])("brackets either of two courses taken twice in %s", (language, either) => {
    const label = (count: number, courses: string[]) =>
      courseLabel({ count, courses } as Parameters<typeof courseLabel>[0], language);
    expect(label(2, ["Dessert", "Coffee"])).toBe(`${either}\u00a0×\u00a02`);
    expect(label(1, ["Dessert", "Coffee"])).toBe(either.slice(1, -1));
    expect(label(2, ["Dessert"])).toBe("Dessert\u00a0×\u00a02");
  });

  it("joins the choices for a set-menu course in Galician", async () => {
    await openMenu({ ...published().menu, language: "gl-ES" });
    await page.getByRole("button", { name: "Two courses", exact: true }).click();
    await expect
      .element(page.getByRole("heading", { name: /House vegetarian main course/ }), {
        timeout: 2000,
      })
      .toMatchTextContent("(House vegetarian main course ou Classic garden salad) × 2");
  });

  it("leaves the browser history alone when the preview opens and closes a set menu", async () => {
    await openMenu(published().menu);
    const push = vi.spyOn(history, "pushState");
    const stepBack = vi.spyOn(history, "back");
    try {
      await page.getByRole("button", { name: "Two courses", exact: true }).click();
      await page.getByRole("button", { name: "Back to menu" }).click();
      await expect
        .element(page.getByRole("button", { name: "Two courses", exact: true }))
        .toBeVisible();
      expect(push).not.toHaveBeenCalled();
      expect(stepBack).not.toHaveBeenCalled();
    } finally {
      push.mockRestore();
      stepBack.mockRestore();
    }
  });

  it("joins picked allergens in the filter dialog's language", async () => {
    document.documentElement.lang = "ja";
    await openMenu(published().menu);
    await page.getByRole("button", { name: "Allergies and diets" }).click();
    const allergens = page.getByRole("combobox", { name: "Exclude allergens" });
    await allergens.click();
    await page.getByRole("option", { name: "Fish", exact: true }).click();
    await page.getByRole("option", { name: "Eggs", exact: true }).click();
    await userEvent.keyboard("{Escape}");
    await expect
      .element(allergens, { timeout: 1000 })
      .toHaveAccessibleName("Exclude allergens Eggs, Fish");
  });

  it("keeps the filter dialog the same width as allergens are picked", async () => {
    await page.viewport(390, 680);
    await openMenu(published().menu);
    await page.getByRole("button", { name: "Allergies and diets" }).click();
    const dialog = page.getByRole("dialog", { name: "Allergies and diets" }).element();
    const width = dialog.getBoundingClientRect().width;
    await page.getByRole("combobox", { name: "Exclude allergens" }).click();
    for (const name of ["Eggs", "Fish", "Molluscs", "Peanuts", "Sesame seeds"]) {
      await page.getByRole("option", { name, exact: true }).click();
    }
    await userEvent.keyboard("{Escape}");
    expect(dialog.getBoundingClientRect().width).toBe(width);
  });

  it("applies optional capitals to dish names without changing their text", async () => {
    const { customer } = await openMenu(published().menu);
    const name = customer.shadowRoot!.querySelector(".dish .entry-name")!;
    customer.appearance = prepared({ uppercaseNames: true });
    await customer.updateComplete;
    expect(name.textContent?.trim()).toBe("Roast pepper");
    expect(getComputedStyle(name).textTransform).toBe("uppercase");
    customer.appearance = prepared({ uppercaseNames: false });
    await customer.updateComplete;
    expect(getComputedStyle(name).textTransform).toBe("none");
  });

  it("wraps a dish's final word with its allergen in a narrow column", async () => {
    const offer = published();
    const section = offer.menu.members[1]!;
    if (section.kind !== "section") throw new Error("Missing dish section");
    section.members[0]!.name = "Wood-fired pepper";
    const canvas = document.createElement("div");
    canvas.style.inlineSize = "700px";
    const { customer } = await openMenu(offer.menu, "light", false, canvas);
    customer.photos = "none";
    customer.appearance = prepared({ uppercaseNames: true });
    await customer.updateComplete;
    const name = page.getByRole("button", { name: "Wood-fired pepper", exact: true });
    await expect.element(name, { timeout: 1000 }).toHaveAccessibleDescription("Fish");
    const fish = customer.shadowRoot!.querySelector(".dish wt-icon[name='allergen-fish']")!;
    const text = document.createTreeWalker(name.element(), NodeFilter.SHOW_TEXT);
    while (text.nextNode() && !text.currentNode.textContent?.includes("pepper")) continue;
    const word = document.createRange();
    const start = text.currentNode.textContent!.indexOf("pepper");
    word.setStart(text.currentNode, start);
    word.setEnd(text.currentNode, start + "pepper".length);
    const wordBox = word.getBoundingClientRect();
    const iconBox = fish.getBoundingClientRect();
    expect(iconBox.top).toBeLessThan(wordBox.bottom);
    expect(iconBox.left).toBeGreaterThanOrEqual(wordBox.right - 1);
  });

  it("draws lines only between adjacent dishes in a narrow menu", async () => {
    await page.viewport(390, 650);
    const { customer } = await openMenu(published().menu);
    const [row, last] = customer.shadowRoot!.querySelectorAll(".dish");
    expect(getComputedStyle(row!).borderBlockEndStyle).toBe("none");
    customer.appearance = prepared({ dishLines: true });
    await customer.updateComplete;
    expect(getComputedStyle(row!).borderBlockEndStyle).toBe("solid");
    const lightLine = getComputedStyle(row!).borderBlockEndColor;
    customer.appearance = prepared({ ...menuAppearances.dark, dishLines: true });
    await customer.updateComplete;
    expect(getComputedStyle(row!).borderBlockEndColor).not.toBe(lightLine);
    const article = customer.shadowRoot!.querySelector("article")!;
    expect(getComputedStyle(row!).borderBlockEndColor).not.toBe(
      getComputedStyle(article).borderBlockEndColor,
    );
    expect(getComputedStyle(last!).borderBlockEndStyle).toBe("none");
  });

  it("draws matching lines under the dishes in a wide row", async () => {
    await page.viewport(1200, 650);
    const { customer } = await openMenu(published().menu);
    customer.appearance = prepared({ dishLines: true });
    await customer.updateComplete;
    const dishes = [...customer.shadowRoot!.querySelectorAll(".dish")];
    expect(dishes.map((dish) => getComputedStyle(dish).borderBlockEndStyle)).toEqual([
      "solid",
      "solid",
    ]);
    expect(dishes[0]!.getBoundingClientRect().bottom).toBeCloseTo(
      dishes[1]!.getBoundingClientRect().bottom,
    );
  });

  it.each(["light", "dark"] as const)(
    "uses the %s menu's dish divider for set-menu and dish choices",
    async (scheme) => {
      await page.viewport(390, 650);
      const { customer } = await openMenu(published().menu);
      customer.appearance = prepared({ ...menuAppearances[scheme], dishLines: true });
      await customer.updateComplete;
      const dish = customer.shadowRoot!.querySelector(".dish")!;
      const divider = getComputedStyle(dish).borderBlockEndColor;

      await page.getByRole("button", { name: "Two courses", exact: true }).click();
      const choice = page.getByText("Side salad", { exact: true }).element().closest("li")!;
      expect(getComputedStyle(choice).borderBlockEndColor).toBe(divider);

      await page.getByRole("button", { name: "Back to menu" }).click();
      await page.getByRole("button", { name: "Roast pepper", exact: true }).click();
      const detailDividers = ["Variants", "Sides"].map((name) => {
        const heading = page.getByRole("heading", { name, exact: true }).element();
        const row = heading.nextElementSibling!.firstElementChild!;
        return getComputedStyle(row).borderBlockEndColor;
      });
      expect(detailDividers).toEqual([divider, divider]);
    },
  );

  it("loads the bundled Noto Sans only where it was chosen", async () => {
    const { customer } = await openMenu(published().menu);
    customer.appearance = prepared({ textFont: "noto-sans", headingFont: "serif" });
    await customer.updateComplete;
    const article = customer.shadowRoot!.querySelector("article")!;
    expect(getComputedStyle(article).fontFamily).toContain("Waitron Menu Noto Sans");
    expect(getComputedStyle(article.querySelector("h2")!).fontFamily).toContain("Georgia");
    const sample = guestMenuWords("es", "en").text.noDishes!;
    const fonts = await document.fonts.load('600 16px "Waitron Menu Noto Sans"', sample);
    expect(fonts.map(({ status }) => status)).toEqual(["loaded"]);
  });

  it("draws the selected header logo even when dish photos are off", async () => {
    const { customer } = await openMenu(published().menu);
    const logoImage = `${"cd".repeat(32)}.png`;
    customer.photos = "none";
    customer.appearance = prepared({ logoImage });
    await customer.updateComplete;
    const logo = customer.shadowRoot!.querySelector("header img");
    expect(logo?.getAttribute("src")).toBe(photo);
    expect(logo?.getAttribute("alt")).toBe("Lunch for guests");
    const heading = page.getByRole("heading", { name: "Lunch for guests", exact: true });
    await expect.element(heading).toBeVisible();
    expect(heading.element().textContent?.trim()).toBe("");
    expect(getComputedStyle(logo!).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(customer.shadowRoot!.querySelector(".dish img")).toBeNull();
    customer.appearance = prepared({});
    await customer.updateComplete;
    expect(customer.shadowRoot!.querySelector("header img")).toBeNull();
    await expect.element(heading).toMatchTextContent("Lunch for guests");
  });

  it("uses the supplied heading and text fonts independently and clears them with the style", async () => {
    const { customer } = await openMenu(published().menu);
    const article = customer.shadowRoot!.querySelector("article")!;
    const title = article.querySelector("h2")!;
    const section = article.querySelector(".section-title")!;
    const fallbackFont = getComputedStyle(article).fontFamily;
    expect.soft(getComputedStyle(article).backgroundColor).toBe("rgb(247, 247, 248)");
    expect.soft(getComputedStyle(article).color).toBe("rgb(35, 31, 32)");

    customer.appearance = prepared(menuAppearances.light);
    await customer.updateComplete;
    expect.soft(getComputedStyle(title).fontFamily).toContain("Georgia");
    expect.soft(getComputedStyle(section).fontFamily).toBe(getComputedStyle(title).fontFamily);
    expect.soft(getComputedStyle(section).fontWeight).toBe("400");
    expect.soft(getComputedStyle(title).fontWeight).toBe("400");
    expect.soft(getComputedStyle(article).fontFamily).toBe(fallbackFont);

    customer.appearance = prepared(menuAppearances.dark);
    await customer.updateComplete;
    expect.soft(getComputedStyle(title).fontFamily).toBe(fallbackFont);
    expect.soft(getComputedStyle(title).fontWeight).toBe("600");
    expect.soft(getComputedStyle(article).fontFamily).toContain("Georgia");
    expect.soft(getComputedStyle(article.querySelector(".entry-name")!).fontWeight).toBe("500");

    customer.appearance = prepared({ headingFont: "serif" });
    await customer.updateComplete;
    expect.soft(getComputedStyle(title).fontFamily).toContain("Georgia");
    expect.soft(getComputedStyle(article).fontFamily).toBe(fallbackFont);
    expect.soft(getComputedStyle(article).backgroundColor).toBe("rgb(247, 247, 248)");
    expect.soft(getComputedStyle(article).color).toBe("rgb(35, 31, 32)");

    customer.appearance = prepared({ textFont: "serif" });
    await customer.updateComplete;
    expect.soft(getComputedStyle(title).fontFamily).toBe(fallbackFont);
    expect.soft(getComputedStyle(article).fontFamily).toContain("Georgia");

    customer.appearance = undefined;
    await customer.updateComplete;
    expect(getComputedStyle(title).fontFamily).toBe(fallbackFont);
  });
  it("uses regular serif detail headings and keeps the built-in weight for system headings", async () => {
    const { customer } = await openMenu(published().menu);
    await page.getByRole("button", { name: "Roast pepper", exact: true }).click();
    const heading = page.getByRole("heading", { name: "Cooking", exact: true }).element();
    expect.soft(getComputedStyle(heading).fontWeight).toBe("700");
    customer.appearance = prepared(menuAppearances.light);
    await customer.updateComplete;
    expect(getComputedStyle(heading).fontWeight).toBe("400");
  });

  it("keeps the chosen heading ink and derives a contrasting action colour", async () => {
    const { customer } = await openMenu(published().menu);
    const article = customer.shadowRoot!.querySelector("article")!;
    const defaultAction = getComputedStyle(article).getPropertyValue("--wt-color-primary").trim();
    customer.appearance = prepared({ ...menuAppearances.light, headingColor: "#d6d4d0" });
    await customer.updateComplete;
    const action = getComputedStyle(article).getPropertyValue("--wt-color-primary").trim();
    expect(getComputedStyle(article.querySelector("h2")!).color).toBe("rgb(214, 212, 208)");
    expect.soft(action).not.toBe("#d6d4d0");
    expect(action).not.toBe(defaultAction);
    expect(contrastRatio(action, "#fbf7ef")).toBeGreaterThanOrEqual(3);
    const accent = `rgb(${hexToRgb(action)
      .map((channel) => Math.round(channel * 255))
      .join(", ")})`;
    expect.soft(getComputedStyle(article.querySelector(".set-menu")!).borderTopColor).toBe(accent);
    const selected = article.querySelector("nav [aria-current=location]")!;
    expect(getComputedStyle(selected).borderBlockEndColor).toBe(accent);
  });

  it.each(["light", "dark"] as const)(
    "makes secondary menu text warm and readable in %s",
    async (scheme) => {
      const { customer } = await openMenu(published().menu);
      customer.appearance = prepared(menuAppearances[scheme]);
      await customer.updateComplete;
      const description = customer.shadowRoot!.querySelector(".description")!;
      const channels = getComputedStyle(description).color.match(/\d+/g)!.map(Number);
      expect.soft(channels[0]).toBeGreaterThan(channels[2]!);
      const hex = `#${channels.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
      expect(contrastRatio(hex, menuAppearances[scheme].pageColor)).toBeGreaterThanOrEqual(4.5);
    },
  );

  it("paints the light menu's fields, pills and cards with its page colour", async () => {
    const { customer } = await openMenu(published().menu);
    customer.appearance = prepared(menuAppearances.light);
    await customer.updateComplete;
    const article = customer.shadowRoot!.querySelector("article")!;
    const search = article.querySelector("wt-input")!.shadowRoot!.querySelector(".field")!;
    const filters = article.querySelector(".filter-button")!.shadowRoot!.querySelector("button")!;
    const setMenu = article.querySelector(".set-menu")!;
    expect.soft(getComputedStyle(search).backgroundColor).toBe("rgb(251, 247, 239)");
    expect.soft(getComputedStyle(filters).backgroundColor).toBe("rgb(251, 247, 239)");
    expect(getComputedStyle(setMenu).backgroundColor).toBe("rgb(251, 247, 239)");
  });

  it("centres the standalone menu on computer screens and keeps its page edge unframed", async () => {
    await page.viewport(1440, 900);
    const { customer } = await openMenu(published().menu, "light", true);
    const article = customer.shadowRoot!.querySelector("article")!;
    const frame = article.getBoundingClientRect();
    const header = article.querySelector("header")!.getBoundingClientRect();
    expect.soft(getComputedStyle(article).borderTopWidth).toBe("0px");
    expect.soft(getComputedStyle(article).borderTopLeftRadius).toBe("0px");
    expect.soft(header.width).toBeGreaterThanOrEqual(1000);
    expect.soft(header.width).toBeLessThanOrEqual(1100);
    expect.soft(header.left - frame.left).toBeCloseTo(frame.right - header.right, 0);
    const search = article.querySelector("wt-input")!.shadowRoot!.querySelector(".field")!;
    expect.soft(getComputedStyle(search).boxShadow).toBe("none");
    const dish = page.getByRole("button", { name: "Roast pepper", exact: true }).element();
    expect.soft(getComputedStyle(dish).color).toBe(getComputedStyle(article).color);
    const image = article.querySelector("img")!;
    expect.soft(getComputedStyle(image).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
  });

  it.each([
    { width: 390, size: "small", listWidth: 60, detailWidth: (160 * 4) / 3 },
    { width: 390, size: "large", listWidth: 94, detailWidth: 390 },
    { width: 1440, size: "small", listWidth: 60, detailWidth: (160 * 4) / 3 },
    { width: 1440, size: "large", listWidth: 240, detailWidth: (320 * 4) / 3 },
  ] as const)(
    "shows a square list photo and the whole $size dish photo at $width px",
    async ({ width, size, listWidth, detailWidth }) => {
      await page.viewport(width, 900);
      const { menu } = published();
      const section = menu.members[1]!;
      if (section.kind !== "section" || section.members[0]?.kind !== "product") {
        throw new Error("Missing photographed dish");
      }
      const photographed = section.members[0];
      photographed.name = "Galician-style octopus with smoked paprika";
      photographed.price = { min: "16.50", max: "28.50" };
      const { customer } = await openMenu(menu, "light", true);
      customer.photos = size;
      customer.photoSource = (_, use) =>
        use === "detail"
          ? "data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20width='1200'%20height='900'/%3E"
          : "data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20width='480'%20height='480'/%3E";
      await customer.updateComplete;
      const dishes = customer.shadowRoot!.querySelectorAll(".dish");
      const [pepper, bread] = dishes;
      const list = pepper!.querySelector("img")!.getBoundingClientRect();
      const heading = pepper!.querySelector(".dish-heading")!.getBoundingClientRect();
      expect.soft(list.width).toBeCloseTo(listWidth, 0);
      expect.soft(list.height).toBeCloseTo(list.width, 0);
      if (width === 1440) {
        expect
          .soft(heading.top)
          .toBeCloseTo(bread!.querySelector(".dish-heading")!.getBoundingClientRect().top, 0);
        const name = pepper!.querySelector(".dish-name")!.getBoundingClientRect();
        const description = pepper!.querySelector(".description")!.getBoundingClientRect();
        const price = document.createRange();
        price.selectNodeContents(pepper!.querySelector(".price")!);
        expect.soft(name.width).toBeCloseTo(heading.width, 0);
        expect.soft(description.top).toBeGreaterThanOrEqual(name.bottom);
        expect.soft(price.getBoundingClientRect().top).toBeGreaterThanOrEqual(description.bottom);
        expect.soft(price.getBoundingClientRect().left).toBeCloseTo(name.left, 0);
      }
      if (width === 1440 && size === "large") {
        expect.soft(heading.width).toBeCloseTo(pepper!.getBoundingClientRect().width, 0);
        expect.soft(heading.top).toBeGreaterThan(list.bottom);
      } else {
        expect.soft(list.left).toBeGreaterThan(heading.right);
        expect.soft(list.top).toBeCloseTo(heading.top, 0);
      }
      const dish = page.getByRole("button", { name: photographed.name, exact: true });
      await dish.click();
      const photo = customer.shadowRoot!.querySelector<HTMLImageElement>(".detail-lead img")!;
      await photo.decode();
      const detail = photo.getBoundingClientRect();
      const back = page.getByRole("button", { name: "Back to menu" });
      const pill = back.element().getBoundingClientRect();
      expect.soft(detail.width).toBeCloseTo(detailWidth, 0);
      expect.soft(detail.height).toBeCloseTo((detail.width * 3) / 4, 0);
      expect.soft(pill.left).toBeGreaterThanOrEqual(detail.left);
      expect.soft(pill.right).toBeLessThanOrEqual(detail.right);
      if (size === "small") {
        expect.soft(pill.bottom).toBeLessThan(detail.top);
        if (width === 390) {
          const title = page.getByRole("heading", { name: photographed.name }).element();
          expect.soft(detail.left).toBeCloseTo(title.getBoundingClientRect().left, 0);
        }
        expect.soft(parseFloat(getComputedStyle(photo).borderTopLeftRadius)).toBeGreaterThan(0);
      } else {
        expect.soft(pill.top).toBeGreaterThan(detail.top);
        expect.soft(pill.bottom).toBeLessThan(detail.bottom);
      }
      await back.click();
      await expect.element(dish).toBeVisible();
    },
  );

  it("gives a dish the whole caption in a desktop Large section without photos", async () => {
    await page.viewport(1440, 900);
    const { customer } = await openMenu(publishedSections().menu, "light", true);
    customer.photos = "large";
    await customer.updateComplete;
    const name = page
      .getByRole("button", { name: "Bread for From the oven", exact: true })
      .element();
    const heading = name.closest(".dish-heading")!;
    const caption = heading.getBoundingClientRect();
    const nameBox = heading.querySelector(".dish-name")!.getBoundingClientRect();
    const price = document.createRange();
    price.selectNodeContents(heading.querySelector(".price")!);
    expect(nameBox.width).toBeCloseTo(caption.width, 0);
    expect(price.getBoundingClientRect().left).toBeCloseTo(nameBox.left, 0);
  });

  it("keeps space for the wide preview's dish photo before its size is known", async () => {
    await page.viewport(1440, 900);
    const { customer } = await openMenu(published().menu);
    const path = "/delayed-dish-photo.webp";
    customer.photoSource = (_, use) => (use === "detail" ? path : photo);
    const session = cdp();
    await session.send("Fetch.enable", { patterns: [{ urlPattern: `*${path}` }] });
    try {
      await page.getByRole("button", { name: "Roast pepper", exact: true }).click();
      const image = customer.shadowRoot!.querySelector<HTMLImageElement>(".detail-lead img")!;
      expect(image.complete).toBe(false);
      const bounds = image.getBoundingClientRect();
      expect.soft(bounds.width).toBeCloseTo((320 * 4) / 3, 0);
      expect.soft(bounds.height).toBeCloseTo(320, 0);
      const style = getComputedStyle(image);
      expect.soft(parseFloat(style.borderBottomLeftRadius)).toBeGreaterThan(0);
      expect.soft(style.borderBottomRightRadius).toBe(style.borderBottomLeftRadius);
    } finally {
      await session.send("Fetch.disable");
    }
  });

  it("keeps normal row spacing when a desktop Large row has no photos", async () => {
    await page.viewport(1440, 900);
    const { menu } = published();
    const section = menu.members[1]!;
    if (section.kind !== "section") throw new Error("Expected a menu section");
    section.members.push(
      ...["Salad", "Rice", "Beans", "Olives"].map((name) => ({ ...section.members[1]!, name })),
    );
    const { customer } = await openMenu(menu, "light", true);
    const dishes = customer.shadowRoot!.querySelectorAll(".dish");
    const rowGap = () =>
      dishes[3]!.querySelector(".dish-heading")!.getBoundingClientRect().top -
      dishes[2]!.getBoundingClientRect().bottom;
    const withPhotos = rowGap();
    customer.photos = "none";
    await customer.updateComplete;
    expect(withPhotos).toBeCloseTo(rowGap(), 0);
  });

  it.each([true, false])(
    "shows the dish allergy warning once on an unfiltered set menu (declared allergens: %s)",
    async (declared) => {
      const menu = published().menu;
      const set = menu.members[0];
      if (set?.kind !== "set_menu") throw new Error("Expected a set menu");
      if (!declared)
        for (const line of set.lines) for (const choice of line.choices) choice.allergens = {};
      const { customer } = await openMenu(menu);
      await page.getByRole("button", { name: "Two courses", exact: true }).click();
      const detail = customer.shadowRoot!.querySelector(".detail")!;
      const notices = detail.querySelectorAll(".allergen-notice");
      expect(notices).toHaveLength(1);
      const notice = notices[0]!;
      expect(notice).toBeVisible();
      expect(notice.textContent?.trim()).toBe(guestMenuWords("en", "en").text.askAboutAllergens);
      expect(parseFloat(getComputedStyle(notice).borderBlockStartWidth)).toBeGreaterThan(0);
      const heading = page.getByRole("heading", { name: "Allergens", exact: true }).query();
      expect(Boolean(heading)).toBe(declared);
      const list = heading?.nextElementSibling ?? [...detail.querySelectorAll(".choices")].at(-1)!;
      expect(list.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        notice.getBoundingClientRect().y,
      );
    },
  );

  it("shows the declared-allergen notice below a divider on a dish without a photo", async () => {
    const { customer } = await openMenu(published().menu);
    await page.getByRole("button", { name: "House bread", exact: true }).click();
    const notice = customer.shadowRoot!.querySelector(".detail p:last-child")!;
    expect
      .soft(notice.textContent?.trim())
      .toBe(
        "Icons show declared allergens. No icon does not mean allergen-free. Tell staff about allergies.",
      );
    expect(parseFloat(getComputedStyle(notice).borderBlockStartWidth)).toBeGreaterThan(0);
  });

  it("keeps the wide standalone dish photo at its original size inside the menu column", async () => {
    await page.viewport(1440, 900);
    const { customer } = await openMenu(published().menu, "light", true);
    customer.photoSource = () =>
      "data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20width='240'%20height='180'/%3E";
    await page.getByRole("button", { name: "Roast pepper", exact: true }).click();
    const heading = page.getByRole("heading", { level: 1, name: "Roast pepper", exact: true });
    await expect.element(heading).toBeVisible();
    const photo = customer.shadowRoot!.querySelector<HTMLImageElement>(".detail-lead img")!;
    await photo.decode();
    const bounds = photo.getBoundingClientRect();
    const column = heading.element().getBoundingClientRect();
    expect.soft(bounds.width).toBe(photo.naturalWidth);
    expect.soft(bounds.height).toBe(photo.naturalHeight);
    expect.soft(bounds.left).toBeGreaterThanOrEqual(column.left);
    expect.soft(bounds.right).toBeLessThanOrEqual(column.right);
    expect.soft(parseFloat(getComputedStyle(photo).borderTopLeftRadius)).toBeGreaterThan(0);
  });

  it.each(["light", "dark"] as const)(
    "filters the published menu and marks choices in %s",
    async (theme) => {
      await page.viewport(1200, 800);
      const preview = published();
      const [setMenu, oven] = preview.menu.members;
      if (setMenu?.kind !== "set_menu" || oven?.kind !== "section")
        throw new Error("Expected the set menu and oven section");
      const [pepper, bread] = oven.members;
      if (pepper?.kind !== "product" || bread?.kind !== "product")
        throw new Error("Expected two dishes");
      pepper.dietary = ["vegan"];
      pepper.allergens = {};
      pepper.variants.push({ name: "Small", price: "6.50", unit: "", allergens: {}, dietary: [] });
      bread.dietary = ["vegan"];
      bread.allergens = {};
      const sides = pepper.modifiers[1]!;
      if (sides.kind !== "extras") throw new Error("Expected an extras list");
      bread.modifiers = [
        { ...sides, items: [{ ...sides.items[0]!, allergens: null, preselected: true }] },
      ];
      setMenu.lines[0]!.choices[0]!.allergens = null;
      oven.members = [pepper];
      preview.menu.members.push({ kind: "section", name: "Bakery", members: [bread] });
      const { host } = await openMenu(preview.menu, theme);
      const filters = page.getByRole("button", { name: "Allergies and diets" });
      const dialog = page.getByRole("dialog", { name: "Allergies and diets" });
      const allergens = page.getByRole("combobox", { name: "Exclude allergens" });
      const diet = page.getByRole("combobox", { name: "Diet" });
      const close = page.getByRole("button", { name: "Close", exact: true });
      const search = page.getByRole("searchbox", { name: "Search dishes" });
      const dish = page.getByRole("button", { name: "Roast pepper", exact: true });
      const set = page.getByRole("button", { name: "Two courses", exact: true });
      const back = page.getByRole("button", { name: "Back to menu" });

      await expect.element(filters, { timeout: 1500 }).toBeVisible();
      (filters.element() as HTMLElement).focus();
      await userEvent.keyboard("{Enter}");
      await expect.element(dialog).toBeVisible();
      await expectNoA11yViolations(host);
      const allergensControl = allergens.element();
      expect((allergensControl.getRootNode() as ShadowRoot).activeElement).toBe(allergensControl);
      await userEvent.keyboard("{Enter}{Home}{ArrowDown}{Enter}");
      await expect
        .element(page.getByRole("option", { name: "Cereals containing gluten", selected: true }), {
          timeout: 1500,
        })
        .toBeVisible();
      await page.getByRole("option", { name: "Nuts", exact: true }).click();
      await page.getByRole("option", { name: "Eggs" }).click();
      await userEvent.keyboard("{Escape}");
      await diet.click();
      await page.getByRole("option", { name: "Vegetarian", exact: true }).click();
      await close.click();

      const filtersControl = filters.element();
      expect((filtersControl.getRootNode() as ShadowRoot).activeElement).toBe(filtersControl);
      await expect.element(dish).toBeVisible();
      await expect.element(set).toBeVisible();
      await expect.element(page.getByRole("link", { name: "Bakery" })).not.toBeInTheDocument();
      await expect.element(page.getByRole("status")).toMatchTextContent(/^$/);
      const caution = page.getByText("Check the choices for allergens.");
      await expect.element(caution).toBeVisible();
      const price = dish.element().closest(".dish")!.querySelector(".price")!;
      expect(price.getBoundingClientRect().top).toBeGreaterThanOrEqual(
        caution.element().getBoundingClientRect().bottom,
      );
      await expectNoA11yViolations(host);

      await dish.click();
      for (const name of ["Large", "Almond dressing · 0.2 kg"]) {
        expect(page.getByText(name, { exact: true }).element().closest("li")).toMatchTextContent(
          "Contains a selected allergen",
        );
      }
      expect(page.getByText("Large", { exact: true }).element().closest("li")).toMatchTextContent(
        "Cereals containing gluten (Wheat)",
      );
      await expectNoA11yViolations(host);
      await back.click();
      const dishControl = dish.element();
      expect((dishControl.getRootNode() as ShadowRoot).activeElement).toBe(dishControl);

      const setNote = "Ask staff about the choices in this set menu.";
      expect(set.element().closest(".set-menu")).toMatchTextContent(setNote);
      await set.click();
      const setTitle = page.getByRole("heading", { name: "Two courses", exact: true });
      await expect.element(setTitle, { timeout: 1500 }).toBeVisible();
      expect(setTitle.element().parentElement).toMatchTextContent(setNote);
      expect(
        page.getByText("Noodles (Large)", { exact: true }).element().closest("li"),
      ).toMatchTextContent("Contains a selected allergen");
      expect(
        page.getByText("Side salad", { exact: true }).element().closest("li"),
      ).toMatchTextContent("Allergens not reviewed");
      await expectNoA11yViolations(host);
      await back.click();

      await filters.click();
      await diet.click();
      await page.getByRole("option", { name: "Halal", exact: true }).click();
      await close.click();
      const empty = page.getByRole("status").filter({ hasText: "No dishes match these filters." });
      await expect.element(empty).toBeVisible();
      await expect.element(empty).toMatchTextContent(/^No dishes match these filters\.$/);
      expect(parseFloat(getComputedStyle(empty.element()).marginBlockStart)).toBeGreaterThan(0);
      await expect.element(set).toBeVisible();

      await search.fill("two courses");
      await expect.element(set).toBeVisible();
      await expect
        .element(page.getByText("No dishes match your search and filters."))
        .toBeVisible();
      const filterStatus = page.getByRole("status").filter({
        hasText: "No dishes match your search and filters.",
      });
      await expect
        .element(filterStatus)
        .toMatchTextContent(/^No dishes match your search and filters\.$/);
      await expectNoA11yViolations(host);

      await filters.click();
      await page.getByRole("button", { name: "Clear filters" }).click();
      await close.click();
      await expect.element(search).toHaveValue("two courses");
      await search.fill("");
      await expect.element(page.getByRole("button", { name: "House bread" })).toBeVisible();
    },
    30_000,
  );

  it("puts dish allergens and diets under their own headings", async () => {
    const preview = published();
    const section = preview.menu.members[1]!;
    if (section.kind !== "section") throw new Error("Expected the oven section");
    const dish = section.members[0]!;
    if (dish.kind !== "product") throw new Error("Expected a dish");
    dish.allergens = { fish: {}, eggs: {} };
    dish.dietary = ["halal"];
    await openMenu(preview.menu);
    await page.getByRole("button", { name: dish.name, exact: true }).click();

    const allergens = page.getByRole("heading", { name: "Allergens", exact: true });
    const diets = page.getByRole("heading", { name: "Dietary declarations", exact: true });
    const allergenLine = allergens.element().nextElementSibling!;
    expect
      .soft(Array.from(allergenLine.children, (entry) => entry.textContent?.trim()))
      .toEqual(["Eggs", "Fish", "Almond dressing: Almonds"]);
    const [first, second] = Array.from(allergenLine.children);
    const icon = first!.querySelector("wt-icon")!.getBoundingClientRect();
    const label = document.createRange();
    label.selectNode(first!.lastChild!);
    const labelStart = label.getBoundingClientRect().left;
    const betweenEntries =
      second!.getBoundingClientRect().left - first!.getBoundingClientRect().right;
    expect.soft(betweenEntries).toBeGreaterThanOrEqual(14);
    expect.soft(betweenEntries).toBeLessThanOrEqual(18);
    expect.soft(betweenEntries).toBeGreaterThan(1.8 * (labelStart - icon.right));
    await expect.element(diets, { timeout: 1000 }).toBeVisible();
    expect(diets.element().nextElementSibling?.textContent?.trim()).toBe("Halal");
  });

  it("shows an extra's allergen beside its name and again in Allergens", async () => {
    await openMenu(published().menu);
    await page.getByRole("button", { name: "Roast pepper", exact: true }).click();
    const sides = page.getByRole("heading", { name: "Sides" }).element().nextElementSibling!;
    const allergen = page.getByRole("img", { name: "Nuts (Almonds)", exact: true });
    await expect.element(allergen, { timeout: 1000 }).toBeVisible();
    const extraName = allergen.element().closest("li")!.firstElementChild!;
    expect(extraName.textContent).toContain("Almond dressing");
    expect(extraName.contains(allergen.element())).toBe(true);
    const summaryEntry = page.getByText("Almond dressing: Almonds", { exact: true });
    await expect.element(summaryEntry).toBeVisible();
    const summaryIcon = summaryEntry.getByRole("img", { name: "Nuts", exact: true });
    await expect.element(summaryIcon, { timeout: 1000 }).toBeVisible();
    const muted = getComputedStyle(summaryEntry.element()).color;
    const extraGlyph = allergen.element().shadowRoot!.querySelector("path")!;
    const summaryGlyph = summaryIcon.element().shadowRoot!.querySelector("path")!;
    expect.soft(getComputedStyle(extraGlyph).fill).toBe(muted);
    expect.soft(getComputedStyle(summaryGlyph).fill).toBe(muted);
    expect.soft(muted).not.toBe(getComputedStyle(extraName).color);
    const baseline = document.createElement("span");
    baseline.style.cssText = "display:inline-block;width:0;height:0";
    allergen.element().parentElement!.before(baseline);
    const glyph = extraGlyph.getBoundingClientRect();
    const line = baseline.getBoundingClientRect();
    expect.soft(Math.abs(glyph.bottom - line.bottom)).toBeLessThanOrEqual(1.5);
    const name = Array.from(extraName.childNodes).find((node) =>
      node.textContent?.includes("Almond dressing"),
    )!;
    const nameRange = document.createRange();
    nameRange.selectNodeContents(name);
    const gap = glyph.left - nameRange.getBoundingClientRect().right;
    expect.soft(gap).toBeGreaterThanOrEqual(8);
    expect(gap).toBeLessThanOrEqual(12);
    expect(sides.textContent).toContain("Vegetarian");
  });

  it("writes out multiple servings and keeps explicit measured amounts", async () => {
    const preview = published("es");
    const section = preview.menu.members[1]!;
    if (section.kind !== "section") throw new Error("Expected the oven section");
    const dish = section.members[0]!;
    if (dish.kind !== "product") throw new Error("Expected a dish");
    const sides = dish.modifiers[1]!;
    if (sides.kind !== "extras") throw new Error("Expected extras");
    const extra = sides.items[0]!;
    sides.items = [
      { ...extra, name: "Bread", portion: "1.000", unit: "ptn", servingUnit: "Portion" },
      { ...extra, name: "Salad", portion: "2.000", unit: "ptn", servingUnit: "Portion" },
      { ...extra, portion: "1.000" },
      { ...extra, name: "Oil", portion: "0.250", unit: "l" },
    ];

    await openMenu(preview.menu);
    await page.getByRole("button", { name: dish.name, exact: true }).click();
    const names = page.getByRole("heading", { name: sides.name }).element().nextElementSibling!;
    expect(Array.from(names.children, (row) => row.firstElementChild?.textContent?.trim())).toEqual(
      ["Bread", "Salad · 2 × Portion", "Almond dressing · 1 kg", "Oil · 0,25 l"],
    );
  });

  it("focuses the set-menu heading without a ring and restores the menu button's keyboard ring", async () => {
    const { customer } = await openMenu(published().menu, "dark");
    const cardTitle = page.getByRole("button", { name: "Two courses", exact: true });
    const detailTitle = page.getByRole("heading", { name: "Two courses", exact: true });
    const back = page.getByRole("button", { name: "Back to menu" });
    await expect.element(cardTitle).toBeVisible();
    await cardTitle.click();
    await back.click();
    await expect.element(cardTitle).toBeVisible();
    const button = cardTitle.element();
    expect(customer.shadowRoot!.activeElement).toBe(button);
    expect.soft(getComputedStyle(button).outlineStyle).toBe("none");

    await userEvent.keyboard("{Enter}");
    await expect.element(detailTitle).toBeVisible();
    expect(customer.shadowRoot!.activeElement).toBe(detailTitle.element());
    expect(getComputedStyle(detailTitle.element()).outlineStyle).toBe("none");
    await userEvent.tab({ shift: true });
    await userEvent.keyboard("{Enter}");
    await expect.element(cardTitle, { timeout: 1000 }).toBeVisible();
    expect(customer.shadowRoot!.activeElement).toBe(button);
    expect(getComputedStyle(button).outlineStyle).toBe("solid");

    await cardTitle.click();
    await expect.element(detailTitle).toBeVisible();
    expect(customer.shadowRoot!.activeElement).toBe(detailTitle.element());
    expect(getComputedStyle(detailTitle.element()).outlineStyle).toBe("none");
  });

  it.each(["House bread", "Two courses"])(
    "keeps Menu aligned and close to the photo-free %s heading",
    async (entry) => {
      await openMenu(published().menu);
      await page.getByRole("button", { name: entry, exact: true }).click();

      const title = page.getByRole("heading", { name: entry, exact: true }).element();
      const menu = page.getByRole("button", { name: "Back to menu" }).element();
      const chevron = menu.querySelector("wt-icon")!.shadowRoot!.querySelector("path")!;
      const chevronLeft = chevron.getBoundingClientRect().left;
      expect
        .soft(Math.abs(chevronLeft - title.getBoundingClientRect().left))
        .toBeLessThanOrEqual(3);
      expect(chevronLeft - menu.getBoundingClientRect().left).toBeGreaterThan(8);

      await document.fonts.ready;
      const menuText = document.createRange();
      menuText.selectNodeContents(menu.querySelector("slot")!.assignedNodes()[0]!);
      const titleText = document.createRange();
      titleText.selectNodeContents(title);
      const gap = titleText.getBoundingClientRect().top - menuText.getBoundingClientRect().bottom;
      expect.soft(gap).toBeGreaterThanOrEqual(10);
      expect(gap).toBeLessThanOrEqual(25);
    },
  );

  it("paints allergen and diet icons in the same muted colour as the dish description", async () => {
    const preview = published();
    const section = preview.menu.members[1]!;
    if (section.kind !== "section") throw new Error("Expected a section");
    const pepper = section.members[0]!;
    if (pepper.kind !== "product") throw new Error("Expected a dish");
    pepper.allergens = { gluten: { kinds: ["wheat"] } };
    pepper.dietary = ["vegan"];
    const { customer } = await openMenu(preview.menu);
    const allergen = page.getByRole("img", { name: "Cereals containing gluten (Wheat)" });
    const diet = page.getByRole("img", { name: "Vegan" });
    await expect.element(allergen).toBeVisible();
    await expect.element(diet).toBeVisible();
    const description = page.getByText("Wood-fired with olive oil", { exact: true }).first();
    const muted = getComputedStyle(description.element()).color;
    const dish = page.getByRole("button", { name: "Roast pepper", exact: true }).element();
    expect(muted).not.toBe(getComputedStyle(dish).color);
    expect(getComputedStyle(allergen.element()).color).toBe(muted);
    expect(getComputedStyle(diet.element()).color).toBe(muted);

    await page.getByRole("button", { name: "Roast pepper", exact: true }).click();
    await expect.element(page.getByRole("heading", { name: "Dietary declarations" })).toBeVisible();
    const detail = customer.shadowRoot!.querySelector(".detail")!;
    const detailDiet = detail.querySelector("div.declarations wt-icon[name='diet-vegan']")!;
    expect(getComputedStyle(detailDiet).color).toBe(getComputedStyle(detail).color);
  });

  it("keeps the open key heading below the section strip at 200% text", async () => {
    await page.viewport(390, 700);
    const root = document.documentElement;
    const original = root.style.fontSize;
    try {
      root.style.fontSize = "200%";
      const { customer } = await openMenu(publishedSections().menu, "light", true);
      const fold = customer.shadowRoot!.querySelector("wt-disclosure")!;
      const strip = customer.shadowRoot!.querySelector("nav")!;
      root.scrollTop = root.scrollHeight;
      fold.shadowRoot!.querySelector("button")!.click();
      await fold.whenSettled();
      expect(fold.getBoundingClientRect().top).toBeCloseTo(strip.getBoundingClientRect().bottom, 0);
    } finally {
      root.style.fontSize = original;
    }
  });

  it("starts each visit with the allergen and diet key closed", async () => {
    const { customer, host } = await openMenu(publishedSections().menu);
    customer.publicMenuPath = "/menu";
    customer.cloudOrigin = "https://example.com";
    const key = page.getByRole("button", { name: "Allergen and diet key" });
    const diets = page.getByRole("heading", { name: "Dietary declarations" });
    await expect.element(key, { timeout: 1000 }).toHaveAttribute("aria-expanded", "false");
    expect(diets.query()).toBeNull();
    expect(customer.shadowRoot!.querySelector("footer + .report-link")).toBeTruthy();
    await key.click();
    const fold = customer.shadowRoot!.querySelector("wt-disclosure")!;
    await fold.whenSettled();
    await expect.element(diets).toBeVisible();
    expect([...fold.querySelectorAll("ul")].map((list) => list.children.length)).toEqual([14, 6]);
    await excludeFish();
    await page.getByRole("searchbox", { name: "Search dishes" }).fill("unmatched");
    await expect.element(page.getByText("No dishes match your search and filters.")).toBeVisible();
    await expect.element(key).toHaveAttribute("aria-expanded", "true");
    await key.click();
    await fold.whenSettled();
    expect(diets.query()).toBeNull();
    await key.click();
    host.remove();
    await openMenu(publishedSections().menu);
    await expect.element(key).toHaveAttribute("aria-expanded", "false");
  });

  it("searches displayed dish and set-menu names without losing focus or the allergen key", async () => {
    await openMenu(publishedSections().menu);
    const search = page.getByRole("searchbox", { name: "Search dishes" });
    await expect.element(search, { timeout: 1000 }).toBeVisible();
    await search.fill("  ROAST  ");
    await expect.element(page.getByText("Roast pepper", { exact: true })).toBeVisible();
    await expect.element(page.getByRole("heading", { name: "Vegetables" })).toBeVisible();
    await expect.element(page.getByText("House bread", { exact: true })).not.toBeInTheDocument();
    await expect.element(page.getByRole("link", { name: "From the oven" })).toBeVisible();
    await expect
      .element(page.getByRole("link", { name: "From the garden" }))
      .not.toBeInTheDocument();
    expect((search.element().getRootNode() as ShadowRoot).activeElement).toBe(search.element());
    await search.fill("courses");
    await expect.element(page.getByText("Two courses", { exact: true })).toBeVisible();
    await expect
      .element(page.getByRole("navigation", { name: "Menu sections" }))
      .not.toBeInTheDocument();
    await search.fill("olive oil");
    await expect
      .element(page.getByText(noResults, { exact: true }), { timeout: 1000 })
      .toHaveRole("status");
    await search.fill("roas");
    await expect.element(page.getByText("Roast pepper", { exact: true })).toBeVisible();
    await search.fill("roas ");
    await expect.element(page.getByText(noResults, { exact: true })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Allergen and diet key" })).toBeVisible();
    await page.getByRole("button", { name: "Clear search", exact: true }).click({ timeout: 1000 });
    await expect.element(search).toHaveValue("");
    await expect.element(page.getByText("House bread", { exact: true })).toBeVisible();
    await expect.element(page.getByText("Two courses", { exact: true })).toBeVisible();
  });

  it.each(["document", "preview"] as const)(
    "jumps and tracks the active section in the %s scroll area",
    async (surface) => {
      const preview = surface === "preview";
      await page.viewport(preview ? 390 : 1200, 650);
      const canvas = preview ? document.createElement("div") : undefined;
      if (canvas) canvas.style.cssText = "height: 590px; overflow-y: auto";
      const { customer } = await openMenu(publishedSections().menu, "light", !preview, canvas);
      const scroller = canvas ?? document.scrollingElement!;
      const first = page.getByRole("link", { name: "From the oven", exact: true }).first();
      await expect.element(first).toHaveAttribute("aria-current", "location");
      const rail = first.element().closest("nav")!;
      const second = page.getByRole("link", { name: "From the oven", exact: true }).nth(1);
      const heading = page.getByRole("heading", { name: "From the oven", exact: true }).nth(1);
      const address = location.href;
      second.element().focus();
      const docTop = document.scrollingElement!.scrollTop;
      await userEvent.keyboard("{Enter}");
      expect(customer.shadowRoot!.activeElement).toBe(heading.element());
      expect(scroller.scrollTop).toBeGreaterThan(0);
      if (preview) expect(document.scrollingElement!.scrollTop).toBe(docTop);
      expect(location.href).toBe(address);
      const gap =
        heading.element().getBoundingClientRect().top - rail.getBoundingClientRect().bottom;
      expect(Math.abs(gap - parseFloat(getComputedStyle(rail).marginBlockEnd))).toBeLessThanOrEqual(
        1,
      );
      await expect.element(second).toHaveAttribute("aria-current", "location");

      scroller.scrollTop = scroller.scrollHeight;
      const last = page.getByRole("link", { name: "Desserts and coffee" });
      await expect.element(last).toHaveAttribute("aria-current", "location");
      if (preview) expect(rail.scrollWidth).toBeGreaterThan(rail.clientWidth);
      const bounds = rail.getBoundingClientRect();
      const active = last.element().getBoundingClientRect();
      expect(active.left).toBeGreaterThanOrEqual(bounds.left - 1);
      expect(active.right).toBeLessThanOrEqual(bounds.left + rail.clientWidth + 1);

      scroller.scrollTop = 0;
      await expect.element(first).toHaveAttribute("aria-current", "location");
      const garden = page.getByRole("link", { name: "From the garden" });
      garden.element().focus({ preventScroll: true });
      await userEvent.keyboard("{Enter}");
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      expect.soft(garden.element()).toHaveAttribute("aria-current", "location");
      scroller.scrollTop = 0;
      await expect.element(first).toHaveAttribute("aria-current", "location");
    },
  );

  it("returns to a dish without a description in the preview scroll area", async () => {
    await page.viewport(390, 650);
    const { menu } = publishedSections();
    const section = menu.members.at(-1)!;
    if (section.kind !== "section") throw new Error("Expected a section");
    const bread = section.members[0]!;
    if (bread.kind !== "product") throw new Error("Expected a dish");
    bread.description = "";
    const canvas = document.createElement("div");
    canvas.style.cssText = "height: 400px; overflow-y: auto";
    const { customer } = await openMenu(menu, "light", false, canvas);
    const dish = page.getByRole("button", { name: bread.name, exact: true }).element();
    dish.scrollIntoView({ block: "center" });
    dish.focus({ preventScroll: true });
    const top = canvas.scrollTop;
    expect(top).toBeGreaterThan(0);
    await userEvent.keyboard("{Enter}");
    const title = page.getByRole("heading", { name: bread.name, exact: true });
    await expect.element(title).toBeVisible();
    expect(canvas.scrollTop).toBeLessThan(top);
    expect(
      Array.from(title.element().parentElement!.querySelectorAll("p.description")).map(
        (description) => description.textContent?.trim(),
      ),
    ).not.toContain("");
    await page.getByRole("button", { name: "Back to menu" }).click();
    await expect.element(page.getByRole("button", { name: bread.name, exact: true })).toBeVisible();
    expect(canvas.scrollTop).toBe(top);
    expect(customer.shadowRoot!.activeElement).toBe(dish);
  });

  it("keeps the current underline distinct with forced colours", async () => {
    const session = cdp();
    await session.send("Emulation.setEmulatedMedia", {
      features: [{ name: "forced-colors", value: "active" }],
    });
    try {
      await openMenu(publishedSections().menu);
      const links = page.getByRole("link", { name: "From the oven", exact: true });
      await expect.element(links.first()).toHaveAttribute("aria-current", "location");
      expect(getComputedStyle(links.first().element()).borderBottomColor).not.toBe(
        getComputedStyle(links.nth(1).element()).borderBottomColor,
      );
    } finally {
      await session.send("Emulation.setEmulatedMedia", { features: [] });
    }
  });

  it("shows the unit for a price range and prioritises the first dish photo", async () => {
    const answer = published();
    if (answer.state !== "published") throw new Error("Expected a published menu");
    const section = answer.menu.members[1]!;
    if (section.kind !== "section") throw new Error("Expected a section");
    const [first, second] = section.members;
    if (first?.kind !== "product" || second?.kind !== "product")
      throw new Error("Expected two dishes");
    first.unit = "kg";
    second.image = `${"b".repeat(64)}.webp`;

    const { customer } = await openMenu(answer.menu);
    await vi.waitFor(() => {
      const dishes = customer.shadowRoot?.querySelectorAll(".dish");
      expect(dishes).toHaveLength(2);
      expect(dishes![0]!.textContent?.replace(/\s+/g, "")).toContain("€6.50–€8.50/kg");
      const firstPhoto = dishes![0]!.querySelector("img");
      const secondPhoto = dishes![1]!.querySelector("img");
      expect(firstPhoto?.getAttribute("fetchpriority")).toBe("high");
      expect(firstPhoto?.hasAttribute("loading")).toBe(false);
      expect(secondPhoto?.getAttribute("loading")).toBe("lazy");
      expect(secondPhoto?.hasAttribute("fetchpriority")).toBe(false);
    });
  });

  it("shows a single dish price and names an allergen without a subtype", async () => {
    const answer = published();
    if (answer.state !== "published") throw new Error("Expected a published menu");
    const section = answer.menu.members[1]!;
    if (section.kind !== "section") throw new Error("Expected a section");
    const dish = section.members[0]!;
    if (dish.kind !== "product") throw new Error("Expected a dish");
    Object.assign(dish, {
      description: "",
      price: { min: "6.50", max: "6.50" },
      allergens: { milk: {} },
    });

    const { customer } = await openMenu(answer.menu);
    await expect.element(page.getByRole("img", { name: "Milk", exact: true })).toBeVisible();
    const row = customer.shadowRoot!.querySelector(".dish")!;
    expect(row.querySelector(".price")?.textContent?.trim()).toBe("€6.50");
    expect(row.querySelector(".description")).toBeNull();
  });

  it.each(["light", "dark"] as const)(
    "keeps the standalone menu and its details accessible in %s",
    async (theme) => {
      const { customer, host } = await openMenu(published().menu, theme, true);
      customer.appearance = prepared({
        ...menuAppearances[theme],
        uppercaseNames: true,
        dishLines: true,
        logoImage: `${"cd".repeat(32)}.png`,
      });
      await customer.updateComplete;
      const canvas = customer.shadowRoot!.querySelector<HTMLElement>("article")!;
      await expectNoA11yViolations(host);
      await page.getByRole("button", { name: "Roast pepper", exact: true }).click();
      const dish = customer.shadowRoot!.querySelector("[data-detail]")!;
      const detailText = () => dish.textContent?.replace(/\s+/g, " ").trim();
      expect(detailText()).toContain("Wood-fired with olive oil");
      expect(detailText()).toContain("Large €8.50 Cereals containing gluten (Wheat), Vegan");
      expect(detailText()).toContain("Almond dressing · 0.2 kg €1.00 Vegetarian");
      const cooking = page.getByRole("heading", { name: "Cooking", exact: true }).element();
      expect.soft(cooking.nextElementSibling?.textContent?.trim()).toBe("Wood-fired · Roasted");
      expect
        .soft(getComputedStyle(cooking).color)
        .toBe(getComputedStyle(dish.querySelector("h1")!).color);
      const allergens = page.getByRole("heading", { name: "Allergens", exact: true });
      await expect.element(allergens, { timeout: 1000 }).toBeVisible();
      expect(
        Array.from(allergens.element().nextElementSibling!.children, (entry) =>
          entry.textContent?.trim(),
        ),
      ).toEqual(["Fish", "Almond dressing: Almonds"]);
      const photo = dish.querySelector("img")!;
      const name = dish.querySelector("h1")!.getBoundingClientRect();
      const image = photo.getBoundingClientRect();
      const back = page.getByRole("button", { name: "Back to menu" });
      const pill = back.element().getBoundingClientRect();
      expect(photo).toBeVisible();
      expect.soft(image.bottom).toBeLessThanOrEqual(name.top);
      expect.soft(image.width).toBeCloseTo(canvas.clientWidth, 0);
      expect.soft(pill.top).toBeGreaterThan(image.top);
      expect.soft(pill.bottom).toBeLessThan(image.bottom);
      expect.soft(dish.querySelector("strong")?.textContent).toBe("€6.50–€8.50");
      await expectNoA11yViolations(host);
      await back.click();
      await page.getByRole("button", { name: "Two courses", exact: true }).click();
      await expect.element(page.getByText("€18.50 per person", { exact: true })).toBeVisible();
      await expect
        .element(
          page.getByRole("heading", {
            name: "(House vegetarian main course or Classic garden salad)\u00a0×\u00a02",
          }),
        )
        .toBeVisible();
      const included = page.getByText("Side salad", { exact: true });
      await expect.element(included).toBeVisible();
      expect(included.element().closest("li")!.textContent?.trim()).toBe("Side salad");
      const surcharge = page.getByText("+€2.50", { exact: true });
      await expect.element(surcharge).toBeVisible();
      const row = surcharge.element().closest("li")!;
      const choice = page.getByText("Noodles (Large)", { exact: true });
      await expect
        .element(choice.getByRole("img", { name: "Eggs", exact: true }), { timeout: 1000 })
        .toBeVisible();
      expect(row.textContent?.replace(/\s+/g, " ").trim()).toBe("Noodles (Large) +€2.50");
      expect(getComputedStyle(row).borderBottomWidth).toBe("1px");
      expect(surcharge.element().getBoundingClientRect().right).toBeCloseTo(
        row.getBoundingClientRect().right,
        0,
      );
      const dessert = page.getByRole("heading", { name: "Dessert", exact: true });
      await expect.element(dessert).toBeVisible();
      const setAllergens = page.getByRole("heading", { name: "Allergens", exact: true });
      await expect.element(setAllergens, { timeout: 1000 }).toBeVisible();
      expect(dessert.element().nextElementSibling).toBe(setAllergens.element().parentElement);
      expect(
        Array.from(setAllergens.element().nextElementSibling!.children, (entry) =>
          entry.textContent?.trim(),
        ),
      ).toEqual(["Noodles (Large): Wheat", "Noodles (Large): Eggs"]);
      await expectNoA11yViolations(host);
      await page.getByRole("button", { name: "Back to menu" }).click();
      const search = page.getByRole("searchbox", { name: "Search dishes" });
      await search.fill("pepper");
      await expect.element(page.getByText("Roast pepper", { exact: true })).toBeVisible();
      await expectNoA11yViolations(host);
      await search.fill("missing");
      await expect.element(page.getByText(noResults, { exact: true })).toBeVisible();
      await expectNoA11yViolations(host);
    },
  );
});

it.each(["list", "detail"])(
  "retries the same %s photo with spaced waits and stops after four attempts",
  async (use) => {
    const { customer } = await openMenu(published().menu, "light", true);
    if (use === "detail")
      await page.getByRole("button", { name: "Roast pepper", exact: true }).click();
    const image = customer.shadowRoot!.querySelector<HTMLImageElement>(
      use === "detail" ? ".detail-lead img" : ".dish-photo img",
    )!;
    await image.decode();
    const random = vi.spyOn(Math, "random").mockReturnValue(0.5);
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    try {
      let loads = 0;
      image.addEventListener("load", () => loads++);
      for (const wait of [1500, 2500, 4500, 8500]) {
        const before = loads;
        image.dispatchEvent(new Event("error"));
        vi.advanceTimersByTime(wait - 1);
        expect(vi.getTimerCount()).toBe(1);
        vi.advanceTimersByTime(1);
        await image.decode();
        expect(loads).toBe(before + 1);
        expect(image.getAttribute("src")).toBe(photo);
      }
      image.dispatchEvent(new Event("error"));
      expect(vi.getTimerCount()).toBe(0);
      image.src = photo + "#other";
      await image.decode();
      image.dispatchEvent(new Event("error"));
      vi.advanceTimersByTime(1500);
      await image.decode();
      expect(loads).toBe(6);
    } finally {
      vi.useRealTimers();
      random.mockRestore();
    }
  },
);

it.each(["removed", "replaced"])("does not retry a %s dish photo", async (reason) => {
  const { customer } = await openMenu(published().menu, "light", true);
  const image = customer.shadowRoot!.querySelector<HTMLImageElement>(".dish-photo img")!;
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  const changes = new MutationObserver(() => {});
  try {
    image.dispatchEvent(new Event("error"));
    if (reason === "removed") image.remove();
    else image.src = photo + "#other";
    changes.observe(image, { attributeFilter: ["src"] });
    vi.runAllTimers();
    expect(changes.takeRecords()).toHaveLength(0);
  } finally {
    vi.useRealTimers();
    changes.disconnect();
  }
});

it("shows a dish photo refused twice without reloading the menu", async ({ onTestFinished }) => {
  const { customer } = await openMenu(published().menu, "light", true);
  const image = customer.shadowRoot!.querySelector<HTMLImageElement>(".dish-photo img")!;
  await image.decode();
  const session = cdp();
  const url = new URL("/refused-dish.svg", location.href).href;
  let requests = 0;
  const reply = ({ requestId }: { requestId: string }) => {
    void session.send("Fetch.fulfillRequest", {
      requestId,
      ...(++requests <= 2
        ? { responseCode: 429, responseHeaders: [{ name: "Retry-After", value: "1" }] }
        : {
            responseCode: 200,
            responseHeaders: [{ name: "Content-Type", value: "image/svg+xml" }],
            body: btoa('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"/>'),
          }),
    });
  };
  session.on("Fetch.requestPaused", reply);
  onTestFinished(async () => {
    vi.useRealTimers();
    session.off("Fetch.requestPaused", reply);
    await session.send("Fetch.disable");
  });
  await session.send("Fetch.enable", { patterns: [{ urlPattern: url }] });
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  image.src = url;
  // An image error can precede the first intercepted request.
  while (requests < 2) {
    await new Promise((resolve) => image.addEventListener("error", resolve, { once: true }));
    vi.advanceTimersToNextTimer();
  }
  await image.decode();
  expect(image.naturalWidth).toBe(32);
  expect(requests).toBe(3);
}, 10000);
