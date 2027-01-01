import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  DEFAULT_CUSTOMER_MENU_PRINT,
  SUPPORTED_LOCALES,
  contentLanguageDisplayName,
  guestMenuWords,
  type CustomerMenuAppearance,
  type PublicGuestMenu,
} from "@waitron/shared";
import { BASQUE_NATIVE_NAME } from "@waitron/shared/src/locales.js";
import { expectNoA11yViolations } from "@waitron/ui/src/a11y-helpers.js";
import { contrastRatio } from "@waitron/ui-core/theme";
import { WAITRON_DEFAULTS } from "@waitron/ui-core/theme/waitron";
import { menuAppearances, published } from "../test/published-menu.js";
import { prepareMenuAppearance } from "./customer-menu-appearance.js";
import { renderPrintMenu } from "./customer-menu-print.js";
import { rememberPaidCollection } from "./collection-checkout.js";
import { sendCollection } from "./collection-send.js";
import type { CustomerMenuSnapshot } from "./customer-menu-snapshot.js";
import { mountCustomerMenu } from "./main.js";
import {
  clearCustomerMenu,
  image,
  dishPhotos,
  menu,
  openMenu,
  dishId,
  shareableDish,
  atPath,
  startBasketCheck,
  emptyBill,
  checkKeyClearance,
} from "../test/customer-menu-app.js";

afterEach(clearCustomerMenu);

it("names Galician and Basque in their own languages in the guest list", () => {
  const main = openMenu("none", {}, { ...menu, languages: ["en", "gl", "eu"] });
  main.querySelector("summary")!.click();
  const galician = SUPPORTED_LOCALES.find(({ code }) => code === "gl-ES")!;
  expect.soft(main.querySelector('a[hreflang="gl"]')?.textContent).toBe(galician.label);
  expect(main.querySelector('a[hreflang="eu"]')?.textContent).toBe(BASQUE_NATIVE_NAME);
});

it.each([
  ["ca-ES-valencia", "VA"],
  ["pt-BR", "PT"],
])("shortens %s on the button and names Valencian in the list", (language, short) => {
  const valencian = SUPPORTED_LOCALES.find(({ code }) => code === "ca-ES-valencia")!;
  const main = openMenu("none", {}, { ...menu, language, languages: [valencian.code, "pt-BR"] });
  const button = main.querySelector("summary")!;
  expect.soft(button.textContent).toBe(short);
  button.click();
  expect(main.querySelector('a[hreflang="ca-ES-valencia"]')?.textContent).toBe(valencian.label);
});

it("reads the published snapshot into the page's main heading and language links", async () => {
  openMenu("large", {});
  const main = page.getByRole("main");
  await expect
    .element(main.getByRole("heading", { level: 1, name: "Lunch for guests" }))
    .toBeVisible();
  expect(document.querySelector("details")?.open).toBe(false);
  await main.getByText("EN", { exact: true }).click();
  await expect
    .element(main.getByRole("link", { name: contentLanguageDisplayName("es", "es") }))
    .toHaveAttribute("href", "/es/carta/lunch");
  await expect
    .element(main.getByRole("link", { name: "English" }))
    .toHaveAttribute("aria-current", "page");
  const current = main.getByRole("link", { name: "English" }).element();
  expect.soft(getComputedStyle(current).textDecorationLine).toBe("none");
  expect(getComputedStyle(current, "::after").content).toContain("✓");
  expect(page.getByRole("button", { name: "Add Roast pepper" }).query()).toBeNull();
  expect(document.title).toBe("Lunch for guests");
});
const dishPath = `/en/menu/lunch/dish/${dishId}`;

it("shares a dish link and returns to the listing that opened it", async () => {
  await page.viewport(390, 600);
  atPath("/en/menu/lunch");
  const section = (name: string) => ({
    kind: "section" as const,
    name,
    members: [
      shareableDish,
      ...Array.from({ length: 10 }, (_, n) => ({
        ...shareableDish,
        name: `Dish ${n}`,
        dishId: undefined,
      })),
    ],
  });
  const main = openMenu("none", {}, { ...menu, members: [section("Lunch"), section("Dinner")] });
  expect(history.scrollRestoration).toBe("manual");
  const second = page.getByText("Roast pepper", { exact: true }).nth(1);
  const opener = await second.findElement();
  opener.scrollIntoView({ block: "center" });
  const top = window.scrollY;
  expect(top).toBeGreaterThan(0);
  await second.click();
  expect(location.pathname).toBe(dishPath);
  expect(opener).toHaveAttribute("href", dishPath);
  expect(document.title).toBe("Roast pepper");
  const heading = page.getByRole("heading", { name: "Roast pepper" });
  const shadow = main.firstElementChild!.shadowRoot!;
  await expect.poll(() => shadow.activeElement).toBe(await heading.findElement());
  history.back();
  await expect.poll(() => shadow.activeElement).toBe(opener);
  expect(location.pathname).toBe("/en/menu/lunch");
  expect(scrollY).toBe(top);
  history.forward();
  await expect.poll(() => shadow.activeElement).toBe(await heading.findElement());
  const stepBack = vi.spyOn(history, "back");
  onTestFinished(() => stepBack.mockRestore());
  await page.getByRole("button", { name: "Back to menu" }).click();
  expect(stepBack).toHaveBeenCalledOnce();
  await expect.poll(() => shadow.activeElement).toBe(opener);
  expect(location.pathname).toBe("/en/menu/lunch");
  expect(scrollY).toBe(top);
});

const setMenu = {
  kind: "set_menu" as const,
  name: "Two courses",
  price: "18.50",
  lines: [{ count: 1, courses: ["Dessert"], choices: [] }],
};

it("closes an open set menu on the browser's Back and stays on the menu page", async () => {
  // Without an entry of its own, Back would leave the test page rather than fail an assertion.
  history.pushState(null, "", location.href);
  atPath("/en/menu/lunch");
  const main = openMenu("none", {}, { ...menu, members: [shareableDish, setMenu] });
  const shadow = main.firstElementChild!.shadowRoot!;
  const button = page.getByRole("button", { name: "Two courses", exact: true });
  const opener = await button.findElement();
  await button.click();
  await expect
    .poll(() => shadow.activeElement)
    .toBe(await page.getByRole("heading", { name: "Two courses" }).findElement());
  expect(location.pathname).toBe("/en/menu/lunch");
  history.back();
  await expect.poll(() => shadow.activeElement).toBe(opener);
  expect(location.pathname).toBe("/en/menu/lunch");
  expect(document.title).toBe("Lunch for guests");
});

it("steps back through a set menu's own entry from its Back to menu control", async () => {
  atPath("/en/menu/lunch");
  const main = openMenu("none", {}, { ...menu, members: [shareableDish, setMenu] });
  const shadow = main.firstElementChild!.shadowRoot!;
  const push = vi.spyOn(history, "pushState");
  const stepBack = vi.spyOn(history, "back");
  onTestFinished(() => {
    push.mockRestore();
    stepBack.mockRestore();
  });
  const opener = await page.getByRole("button", { name: "Two courses", exact: true }).findElement();
  for (const round of [1, 2]) {
    await page.getByRole("button", { name: "Two courses", exact: true }).click();
    expect(push).toHaveBeenCalledTimes(round);
    expect(location.pathname).toBe("/en/menu/lunch");
    await page.getByRole("button", { name: "Back to menu" }).click();
    expect(stepBack).toHaveBeenCalledTimes(round);
    await expect.poll(() => shadow.activeElement).toBe(opener);
    expect(history.state).toBeNull();
    expect(location.pathname).toBe("/en/menu/lunch");
  }
});

it("keeps the dish in its language links until the guest returns to the list", async () => {
  atPath("/en/menu/lunch");
  openMenu("none", {}, { ...menu, members: [shareableDish] });
  const dish = page.getByRole("link", { name: "Roast pepper" });
  const link = await dish.findElement();
  let handledByBrowser = false;
  link.addEventListener(
    "click",
    (event) => {
      handledByBrowser = !event.defaultPrevented;
      event.preventDefault();
    },
    { once: true },
  );
  link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, metaKey: true }));
  expect(handledByBrowser).toBe(true);
  expect(location.pathname).toBe("/en/menu/lunch");
  await dish.click();
  const chooser = page.getByText("EN", { exact: true });
  await expect.element(chooser).toBeVisible();
  await chooser.click();
  const spanish = page.getByRole("link", { name: contentLanguageDisplayName("es", "es") });
  await expect.element(spanish).toHaveAttribute("href", `/es/carta/lunch/dish/${dishId}`);
  await page.getByRole("button", { name: "Back to menu" }).click();
  await expect.element(chooser).toBeVisible();
  await chooser.click();
  await expect.element(spanish).toHaveAttribute("href", "/es/carta/lunch");
});

it.each([
  { name: "no other dish is shown", remaining: [] },
  {
    name: "another dish reuses its link",
    remaining: [
      { ...shareableDish, name: "House bread", dishId: "10000000-0000-4000-8000-000000000001" },
    ],
  },
])(
  "returns to the list heading after filtering out an opener when $name",
  async ({ remaining }) => {
    atPath("/en/menu/lunch");
    const main = openMenu(
      "none",
      {},
      {
        ...menu,
        members: [shareableDish, ...remaining],
      },
    );
    const shadow = main.firstElementChild!.shadowRoot!;
    const dish = page.getByRole("link", { name: "Roast pepper" });
    await dish.click();
    history.back();
    const search = page.getByRole("searchbox", { name: "Search dishes" });
    await search.fill("Bread");
    await expect.element(dish).not.toBeInTheDocument();
    history.forward();
    await page.getByRole("button", { name: "Back to menu" }).click();
    const listHeading = await page.getByRole("heading", { name: "Lunch for guests" }).findElement();
    await expect.poll(() => shadow.activeElement).toBe(listHeading);
  },
);

it.each([true, false])("opens a localized direct dish link when listed is %s", async (listed) => {
  atPath(`/es/carta/lunch/dish/${dishId}`);
  const main = openMenu(
    "none",
    {},
    {
      ...menu,
      name: "Daily menu",
      language: "es",
      members: listed ? [{ ...shareableDish, name: "Daily special" }] : [],
    },
  );
  const shadow = main.firstElementChild!.shadowRoot!;
  const heading = (name: string) => page.getByRole("heading", { level: 1, name });
  await expect
    .poll(() => shadow.activeElement)
    .toBe(await heading(listed ? "Daily special" : "Daily menu").findElement());
  if (listed) {
    expect(getComputedStyle(heading("Daily special").element()).outlineStyle).toBe("none");
    await page.getByText("ES", { exact: true }).click();
    await expect
      .element(page.getByRole("link", { name: "English" }))
      .toHaveAttribute("href", dishPath);
    await page.getByRole("button", { name: guestMenuWords("es", "en").text.backToMenu! }).click();
    await expect.poll(() => shadow.activeElement).toBe(await heading("Daily menu").findElement());
  }
  expect(shadow.querySelector("article")?.lang).toBe("es");
  expect(location.pathname).toBe("/es/carta/lunch");
  expect(document.title).toBe("Daily menu");
});

it("loads the venue’s uploaded font for the menu heading", async () => {
  const hash = "ab".repeat(32);
  const family = `Waitron-menu-${hash}`;
  const missing = "cd".repeat(32);
  const appearance = prepareMenuAppearance(WAITRON_DEFAULTS, {
    headingFontFile: { hash, name: "Menu Noto.woff2" },
    textFontFile: { hash: missing, name: "Body.woff2" },
  });
  openMenu("none", {}, menu, appearance, undefined, {
    fontUrls: { [hash]: new URL("./assets/menu-noto-sans.woff2", import.meta.url).href },
  });
  const face = [...document.fonts].find((item) => item.family === family)!;
  onTestFinished(() => {
    if (face) document.fonts.delete(face);
  });
  const heading = page.getByRole("heading", { name: menu.name });
  await expect.element(heading).toBeVisible();
  expect(getComputedStyle(heading.element()).fontFamily).toContain(family);
  await document.fonts.ready;
  expect(face.status).toBe("loaded");
  expect([...document.fonts].some((item) => item.family === `Waitron-menu-${missing}`)).toBe(false);
});

it("uses the separate snapshot URLs for the dish list, detail and logo", async () => {
  const logoUrl = "/_customer-menu/photos/brand.webp";
  const appearance = prepareMenuAppearance(WAITRON_DEFAULTS, { logoImage: image });
  const main = openMenu("small", { [image]: dishPhotos }, menu, appearance, logoUrl);
  const customer = main.querySelector("customer-menu-page")!;
  await customer.updateComplete;
  expect(customer.shadowRoot!.querySelector("header img")?.getAttribute("src")).toBe(logoUrl);
  expect(customer.shadowRoot!.querySelector(".dish img")?.getAttribute("src")).toBe(
    dishPhotos.list,
  );
  await page.getByRole("button", { name: "Roast pepper", exact: true }).click();
  expect(customer.shadowRoot!.querySelector(".detail img")?.getAttribute("src")).toBe(
    dishPhotos.detail,
  );
});

it.each([
  { photos: "large", photoUrls: {}, name: "the snapshot has no URL" },
  { photos: "none", photoUrls: { [image]: dishPhotos }, name: "Photos is None" },
] as const)("omits the photo when $name", async ({ photos, photoUrls }) => {
  const main = openMenu(photos, photoUrls);
  await expect.element(page.getByRole("button", { name: "Roast pepper" })).toBeVisible();
  expect(main.firstElementChild?.shadowRoot?.querySelector("img")).toBeNull();
});

it("opens a single-language snapshot in the built-in light palette without a language chooser", async () => {
  const main = openMenu("none", {}, { ...menu, language: "es", languages: ["es"] });
  await expect.element(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(document.documentElement.lang).toBe("es");
  expect(main.querySelector("details")).toBeNull();
  const article = main.firstElementChild!.shadowRoot!.querySelector("article")!;
  expect.soft(getComputedStyle(article).color).toBe("rgb(35, 31, 32)");
  expect(getComputedStyle(document.documentElement).colorScheme).toBe("light");
});

it.each([
  { name: "a null style", appearance: null },
  { name: "an unsupported page colour", appearance: { pageColor: "#abc" } },
  { name: "a page colour given as a list", appearance: { pageColor: ["#ffffff"] } },
  { name: "an unsupported font", appearance: { ...menuAppearances.dark, textFont: "display" } },
])(
  "keeps the built-in palette when snapshot preparation receives $name",
  async ({ appearance }) => {
    const prepared = prepareMenuAppearance(WAITRON_DEFAULTS, appearance as CustomerMenuAppearance);
    const main = openMenu("none", {}, menu, prepared);
    const customer = main.querySelector("customer-menu-page")!;
    await customer.updateComplete;
    const article = customer.shadowRoot!.querySelector("article")!;
    expect(article.querySelector("h1")).toMatchTextContent("Lunch for guests");
    expect.soft(getComputedStyle(article).backgroundColor).toBe("rgb(247, 247, 248)");
    expect(getComputedStyle(document.documentElement).colorScheme).toBe("light");
  },
);

it.each(["light", "dark"] as const)(
  "opens the language chooser in the prepared %s style",
  async (scheme) => {
    await page.viewport(390, 900);
    atPath("/en/menu/lunch");
    const longTitle = { ...menu, name: "Lunch for our guests today", members: [shareableDish] };
    const root = openMenu("none", {}, longTitle, {
      scheme,
      tokens: {
        "--wt-menu-heading-color": menuAppearances[scheme].headingColor,
        "--wt-color-bg": menuAppearances[scheme].pageColor,
      },
    });
    const heading = page.getByRole("heading", { level: 1, name: longTitle.name });
    await expect.element(heading).toBeVisible();
    expect.soft(getComputedStyle(document.documentElement).colorScheme).toBe(scheme);
    expect
      .soft(getComputedStyle(heading.element()).color)
      .toBe(scheme === "light" ? "rgb(140, 47, 27)" : "rgb(245, 185, 149)");
    await page.getByText("EN", { exact: true }).click();
    await expect.element(page.getByRole("link", { name: "English" })).toBeVisible();
    const chooser = page.getByRole("navigation", { name: "Languages" }).element();
    const bounds = chooser.getBoundingClientRect();
    expect.soft(bounds.left).toBeGreaterThanOrEqual(0);
    expect(bounds.right).toBeLessThanOrEqual(innerWidth);
    await expectNoA11yViolations(root);
    await page.getByText("EN", { exact: true }).click();
    await page.getByRole("link", { name: "Roast pepper" }).click();
    await page.getByText("EN", { exact: true }).click();
    const dishChooser = page.getByRole("navigation", { name: "Languages" });
    await expect.element(dishChooser).toBeVisible();
    expect(dishChooser.element().getBoundingClientRect().right).toBeLessThanOrEqual(innerWidth);
    await expectNoA11yViolations(root);
    await page.getByRole("button", { name: "Back to menu" }).click();
    await expect.element(heading).toBeVisible();
  },
);

const cloudOrigin = "https://cloud.example";
const reportPage = (path: string, lang: string) =>
  `${cloudOrigin}/report#menu=${encodeURIComponent(location.origin + path)}&lang=${lang}`;
const courseMenu = published().menu.members.find((member) => member.kind === "set_menu")!;
const reportMenu = (language: string): PublicGuestMenu => ({
  ...menu,
  language,
  members: [
    shareableDish,
    courseMenu,
    {
      ...courseMenu,
      name: "Plain set",
      lines: [{ ...courseMenu.lines[0]!, choices: [] }],
    },
  ],
});
const reportLinks = (root: ParentNode, name: string) =>
  [...root.querySelectorAll("a")].filter(
    (link) => link.textContent?.trim() === name && link.checkVisibility(),
  );

it.each([
  ["en", "en"],
  ["es", "es"],
  ["ca-ES", "es"],
  ["ca-ES-valencia", "es"],
  ["gl", "es"],
])("ends the menu, a dish and a set menu with the report link in %s", async (language, lang) => {
  const { text } = guestMenuWords(language, "en");
  const name = text.reportContent!;
  const back = text.backToMenu!;
  await page.viewport(390, 844);
  const menuPath = `/${language}/${language === "en" ? "menu" : "carta"}/lunch`;
  atPath(menuPath);
  const main = openMenu("none", {}, reportMenu(language), undefined, undefined, { cloudOrigin });
  const shadow = main.querySelector("customer-menu-page")!.shadowRoot!;
  const link = page.getByRole("link", { name, exact: true });
  const isLastLine = async (path: string) => {
    await expect.element(link).toHaveAttribute("href", reportPage(path, lang));
    const element = link.element() as HTMLElement;
    const box = element.getBoundingClientRect();
    expect(box.height).toBeGreaterThanOrEqual(44);
    const article = shadow.querySelector("article")!;
    const style = getComputedStyle(article);
    expect(box.left).toBe(article.getBoundingClientRect().left + parseFloat(style.paddingLeft));
    const lines = [
      ...shadow.querySelectorAll("p, li, h2, footer, .declarations, .set-menu"),
    ].filter((item) => item.checkVisibility());
    expect(lines.length).toBeGreaterThan(0);
    for (const item of lines)
      expect(item.getBoundingClientRect().bottom).toBeLessThanOrEqual(box.top);
    expect(element.closest("[lang]")).toHaveAttribute(
      "lang",
      guestMenuWords(language, "en").language,
    );
    expect(getComputedStyle(element).textDecorationLine).toBe("underline");
    expect(element).toHaveAttribute("target", "_top");
  };
  await isLastLine(menuPath);

  await page.getByRole("link", { name: "Roast pepper", exact: true }).click();
  await isLastLine(`${menuPath}/dish/${dishId}`);
  await page.getByRole("button", { name: back }).click();
  for (const set of [courseMenu.name, "Plain set"]) {
    await page.getByRole("button", { name: set, exact: true }).click();
    await expect.element(page.getByRole("heading", { level: 1, name: set })).toBeVisible();
    await isLastLine(menuPath);
    await page.getByRole("button", { name: back }).click();
    await expect.element(page.getByRole("link", { name: "Roast pepper" })).toBeVisible();
  }
});

it("opens the report form in the language of the link's words", async () => {
  atPath("/eu/carta/lunch");
  openMenu("none", {}, reportMenu("eu"), undefined, undefined, {
    cloudOrigin,
    defaultLanguage: "es",
  });
  await expect
    .element(page.getByRole("link", { name: "Denunciar contenido ilegal", exact: true }))
    .toHaveAttribute("href", reportPage("/eu/carta/lunch", "es"));
});

it("keeps a menu address that needs encoding whole in the report link", async () => {
  const path = "/en/menu/bar%20%26%20grill";
  atPath(path);
  openMenu("none", {}, reportMenu("en"), undefined, undefined, {
    address: "bar & grill",
    cloudOrigin,
  });
  const link = page.getByRole("link", { name: "Report illegal content" });
  await expect.element(link).toHaveAttribute("href", reportPage(path, "en"));
  const { hash } = new URL((link.element() as HTMLAnchorElement).href);
  expect(new URLSearchParams(hash.slice(1)).get("menu")).toBe(location.origin + path);
});

it("has no report link without a Cloud address", async () => {
  atPath("/en/menu/lunch");
  const name = "Report illegal content";
  const main = openMenu("none", {}, reportMenu("en"));
  const customer = main.querySelector("customer-menu-page")!;
  await customer.updateComplete;
  expect(reportLinks(customer.shadowRoot!, name)).toEqual([]);
  await page.getByRole("link", { name: "Roast pepper", exact: true }).click();
  await expect.element(page.getByRole("heading", { level: 1, name: "Roast pepper" })).toBeVisible();
  expect(reportLinks(customer.shadowRoot!, name)).toEqual([]);
  customer.cloudOrigin = cloudOrigin;
  await customer.updateComplete;
  expect(reportLinks(customer.shadowRoot!, name)).toHaveLength(1);
});

it("leaves the report link off the printed menu", async () => {
  atPath("/en/menu/lunch");
  const name = "Report illegal content";
  const main = openMenu("none", {}, reportMenu("en"), undefined, undefined, { cloudOrigin });
  const customer = main.querySelector("customer-menu-page")!;
  await customer.updateComplete;
  expect(customer.shadowRoot!.textContent).toContain(name);
  const frame = document.createElement("iframe");
  onTestFinished(() => frame.remove());
  document.body.append(frame);
  const paper = frame.contentDocument!;
  await renderPrintMenu(paper, {
    menuId: "lunch",
    menu: reportMenu("en"),
    defaults: WAITRON_DEFAULTS,
    preferences: DEFAULT_CUSTOMER_MENU_PRINT,
    defaultLanguage: "en",
  });
  expect(paper.body.textContent).toContain("Roast pepper");
  expect(paper.body.textContent).not.toContain(name);
  expect(paper.querySelectorAll("a")).toHaveLength(0);
});

it.each(["light", "dark"] as const)("draws an accessible report link in %s", async (theme) => {
  await page.viewport(390, 844);
  atPath("/en/menu/lunch");
  const main = openMenu(
    "none",
    {},
    reportMenu("en"),
    prepareMenuAppearance(WAITRON_DEFAULTS, menuAppearances[theme]),
    undefined,
    { cloudOrigin },
  );
  await expect.element(page.getByRole("link", { name: "Report illegal content" })).toBeVisible();
  await expectNoA11yViolations(main);
});

it("refreshes the area's sold-out dishes every ten seconds only while visible", async () => {
  atPath("/_order/t/guest");
  const key = JSON.stringify(["guest-basket", location.pathname, "lunch"]);
  onTestFinished(() => sessionStorage.removeItem(key));
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  let products: string[] = [];
  let state = "open";
  let menuVersionId = "lunch";
  const read = vi.spyOn(window, "fetch").mockImplementation(async (url) => {
    if (url === "/_order/api/menu/dinner/en" || url === "/_order/api/menu/supper/en") {
      const members =
        menuVersionId === "dinner" ? [{ ...dish, price: { min: "8.00", max: "8.00" } }] : [];
      return Response.json({
        menu: {
          ...menu,
          name: "Evening",
          members,
          ordering: { edition: menuVersionId, maxQuantity: 4 },
        },
        defaultLanguage: "en",
        photos: "none",
        photoUrls: {},
      });
    }
    return Response.json({
      menuVersionId,
      ordering: { state },
      soldOut: { products, optionLabels: ["oil"] },
    });
  });
  onTestFinished(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  const dish = { ...shareableDish, counted: true, productId: "pepper", menuItemId: "roast" };
  const main = openMenu(
    "none",
    {},
    {
      ...menu,
      members: [dish],
      ordering: { edition: "lunch", maxQuantity: 4 },
    },
    undefined,
    undefined,
    { order: { place: "garden", label: "Garden" } },
  );
  const customer = main.querySelector("customer-menu-page")!;
  await customer.updateComplete;
  expect(read.mock.calls[0]?.[0]).toBe("/_order/api/live/garden");
  const add = page.getByRole("button", { name: "Add Roast pepper" });
  await vi.advanceTimersByTimeAsync(0);
  await customer.updateComplete;
  expect(add.element()).toBeVisible();
  products = ["pepper"];
  await vi.advanceTimersByTimeAsync(9999);
  expect(read).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  await expect.element(page.getByText("Sold out", { exact: true })).toBeVisible();
  expect(customer.menu!.ordering!.soldOutLabels).toEqual(["oil"]);
  expect(add.query()).toBeNull();
  visibility.mockReturnValue("hidden");
  document.dispatchEvent(new Event("visibilitychange"));
  products = [];
  await vi.advanceTimersByTimeAsync(20000);
  expect(read).toHaveBeenCalledTimes(2);
  visibility.mockReturnValue("visible");
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.element(add).toBeVisible();
  await add.click();
  expect(read).toHaveBeenCalledTimes(4);
  products = ["pepper"];
  await page.getByRole("button", { name: /View order/ }).click();
  await expect
    .poll(() => customer.shadowRoot!.querySelector(".order-line")?.textContent)
    .toContain("Sold out");
  await expect
    .element(customer.shadowRoot!.querySelector<HTMLElement>(".order-line strong"))
    .toBeVisible();
  expect(read).toHaveBeenCalledTimes(5);

  products = [];
  state = "closed";
  await vi.advanceTimersByTimeAsync(10000);
  const closed = page.getByRole("status").getByText("Online orders are closed", { exact: true });
  await expect.element(closed, { timeout: 2500 }).toBeVisible();
  expect(customer.shadowRoot!.querySelector(".order-line")?.textContent).toContain("€6.50");
  await page.getByRole("button", { name: "Change Roast pepper" }).click();
  await expect.element(page.getByRole("button", { name: "Increase Roast pepper" })).toBeDisabled();
  await expect.element(page.getByRole("button", { name: "Decrease Roast pepper" })).toBeEnabled();
  await page.getByRole("button", { name: "Your order" }).click();
  await page.getByRole("button", { name: "Back to menu" }).click();
  await expect.element(page.getByRole("link", { name: "Roast pepper" })).toBeVisible();
  await expect.element(closed).toBeVisible();
  expect(add.query()).toBeNull();
  const bar = page.getByRole("button", { name: /View order/ });
  await expect.element(bar).toBeVisible();
  state = "open";
  menuVersionId = "dinner";
  for (const edition of ["dinner", "supper"]) {
    const key = JSON.stringify(["guest-basket", location.pathname, edition]);
    onTestFinished(() => sessionStorage.removeItem(key));
  }
  await vi.advanceTimersByTimeAsync(10000);
  await expect.poll(() => customer.menu?.name, { timeout: 2500 }).toBe("Evening");
  const notice = page.getByText("The menu has changed", { exact: true });
  await expect.element(notice).toBeVisible();
  expect(JSON.parse(document.getElementById("customer-menu-data")!.textContent!).order).toEqual({
    place: "garden",
    label: "Garden",
  });
  expect(closed.query()).toBeNull();
  await page.getByRole("button", { name: "View order (1) €8.00" }).click();
  await expect.element(page.getByRole("heading", { name: "Your order" })).toBeVisible();
  expect(notice.query()).toBeNull();
  expect(customer.shadowRoot!.querySelector(".order-line")?.textContent).toContain("€8.00");
  menuVersionId = "supper";
  await vi.advanceTimersByTimeAsync(10000);
  await expect.element(page.getByRole("status").getByText("The menu has changed")).toBeVisible();
  expect(customer.shadowRoot!.querySelector(".order-line")?.textContent).toContain("Sold out");
  expect(customer.shadowRoot!.querySelector(".guest-order")?.textContent).toContain("€0.00");
  await page.getByRole("button", { name: "Change Roast pepper" }).click();
  await page.getByRole("button", { name: "Decrease Roast pepper" }).click();
  await page.getByRole("button", { name: "Remove dish" }).click();
  await expect.element(page.getByRole("heading", { name: "Evening" })).toBeVisible();
  expect(bar.query()).toBeNull();
  expect(add.query()).toBeNull();
  const calls = read.mock.calls.length;
  main.remove();
  await vi.advanceTimersByTimeAsync(10000);
  expect(read).toHaveBeenCalledTimes(calls);
});

it.each(["missing", "outdated"])(
  "pauses ordering until the new edition arrives (%s)",
  async (problem) => {
    atPath("/_order/t/edition");
    const dish = { ...shareableDish, counted: true, productId: "pepper", menuItemId: "roast" };
    const lunch = { ...menu, members: [dish], ordering: { edition: "lunch", maxQuantity: 4 } };
    let menuVersionId = "lunch";
    let edition = "lunch";
    const read = vi.spyOn(window, "fetch").mockImplementation(async (url) =>
      url === "/_order/api/menu/dinner/en"
        ? problem === "missing" && edition !== menuVersionId
          ? new Response(null, { status: 404 })
          : Response.json({
              menu: { ...lunch, name: "Dinner", ordering: { ...lunch.ordering, edition } },
              defaultLanguage: "en",
              photos: "none",
              photoUrls: {},
            })
        : Response.json({
            menuVersionId,
            ordering: { state: "open" },
            soldOut: { products: [], optionLabels: [] },
          }),
    );
    onTestFinished(() => read.mockRestore());
    openMenu("none", {}, lunch, undefined, undefined, {
      order: { place: "garden", label: "Garden" },
    });
    const add = page.getByRole("button", { name: "Add Roast pepper" });
    await expect.element(add).toBeVisible();
    menuVersionId = "dinner";
    document.dispatchEvent(new Event("visibilitychange"));
    await expect.poll(() => add.query()).toBeNull();
    await expect.element(page.getByRole("heading", { name: menu.name })).toBeVisible();
    edition = "dinner";
    document.dispatchEvent(new Event("visibilitychange"));
    await expect.element(page.getByRole("heading", { name: "Dinner" })).toBeVisible();
    await expect.element(add).toBeVisible();
  },
);

it.each(["offline", "missing", "back"] as const)(
  "keeps the original menu when the linked language is unavailable or abandoned (%s)",
  async (reason) => {
    atPath("/_order/t/guest#es");
    const published = { ...menu, ordering: { edition: "lunch", maxQuantity: 4 } };
    const read = vi.spyOn(window, "fetch").mockImplementation(async (url) => {
      if (url !== "/_order/api/menu/lunch/es") return new Response(null, { status: 503 });
      if (reason === "offline") throw new TypeError("Offline");
      if (reason === "missing")
        return Response.json({ error: { code: "menu.not_current", params: {} } }, { status: 404 });
      return Response.json({
        menu: { ...published, language: "es", name: "Other menu" },
        photos: "none",
        photoUrls: {},
        defaultLanguage: "en",
      });
    });
    onTestFinished(() => read.mockRestore());
    openMenu("none", {}, published, undefined, undefined, {
      order: { place: "garden", label: "Garden" },
    });
    expect(read.mock.calls[0]?.[0]).toBe("/_order/api/menu/lunch/es");
    if (reason === "back") history.replaceState(null, "", "#en");
    await expect.element(page.getByRole("heading", { name: menu.name })).toBeVisible();
    expect(document.documentElement.lang).toBe("en");
  },
);

it("keeps the chosen language on reload when collection has no menu this week", async () => {
  atPath("/_order/collect#es");
  const read = vi.spyOn(window, "fetch").mockResolvedValue(new Response(null, { status: 404 }));
  onTestFinished(() => read.mockRestore());
  const main = openMenu(
    "none",
    {},
    {
      ...menu,
      members: [],
      ordering: { edition: "", maxQuantity: 0 },
    },
    undefined,
    undefined,
    { order: { place: "collect", label: "Collection" } },
  );
  await expect
    .poll(() => main.querySelector("customer-menu-page")?.menu?.language, { timeout: 1000 })
    .toBe("es");
  expect(read.mock.calls.map(([url]) => url)).not.toContain("/_order/api/menu//es");
});

it("reopens the ordering dish in the linked language without leaving its table", async () => {
  const table = "/_order/t/guest";
  atPath(table + "#es/dish/" + dishId);
  const published = {
    ...menu,
    members: [shareableDish],
    ordering: { edition: "lunch", maxQuantity: 4 },
  };
  const read = vi.spyOn(window, "fetch").mockImplementation(async (url) =>
    String(url).includes("/api/menu/")
      ? Response.json({
          address: "",
          photos: "none",
          defaultLanguage: "en",
          photoUrls: {},
          menu: {
            ...published,
            language: "es",
            members: [{ ...shareableDish, name: "Daily special" }],
          },
        })
      : Response.json({
          menuVersionId: "lunch",
          ordering: { state: "open" },
          soldOut: { products: [], optionLabels: [] },
        }),
  );
  onTestFinished(() => read.mockRestore());
  const main = openMenu("none", {}, published, undefined, undefined, {
    address: "",
    order: { place: "garden", label: "Garden" },
  });
  expect(read.mock.calls[0]?.[0]).toBe("/_order/api/menu/lunch/es");
  await expect
    .element(page.getByRole("heading", { name: "Daily special", level: 1 }))
    .toBeVisible();
  const english = main.querySelector<HTMLAnchorElement>('a[hreflang="en"]')!;
  expect(english.getAttribute("href")).toBe(table + "#en/dish/" + dishId);
  english.click();
  await expect.element(page.getByRole("heading", { name: "Roast pepper", level: 1 })).toBeVisible();
  expect(location.pathname).toBe(table);
  expect(location.hash).toBe("#en/dish/" + dishId);
});

it("keeps the newer menu when a slow edition arrives last", async () => {
  atPath("/_order/t/slow");
  const lunch = { ...menu, ordering: { edition: "lunch", maxQuantity: 4 } };
  const snapshot = (edition: string) =>
    Response.json({
      menu: { ...lunch, name: edition, ordering: { ...lunch.ordering, edition } },
      photos: "none",
      photoUrls: {},
      defaultLanguage: "en",
    });
  let finish!: (response: Response) => void;
  const slow = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  let menuVersionId = "dinner";
  const read = vi.spyOn(window, "fetch").mockImplementation(async (url) => {
    if (url === "/_order/api/menu/dinner/en") return slow;
    if (url === "/_order/api/menu/supper/en") return snapshot("supper");
    return Response.json({
      menuVersionId,
      ordering: { state: "open" },
      soldOut: { products: [], optionLabels: [] },
    });
  });
  onTestFinished(() => read.mockRestore());
  const main = openMenu("none", {}, lunch, undefined, undefined, {
    order: { place: "garden", label: "Garden" },
  });
  await expect.poll(() => read.mock.calls.at(-1)?.[0]).toBe("/_order/api/menu/dinner/en");
  menuVersionId = "supper";
  main.querySelector("customer-menu-page")!.click();
  const heading = page.getByRole("heading", { name: "supper" });
  await expect.element(heading).toBeVisible();
  const late = snapshot("dinner");
  finish(late);
  await expect.poll(() => late.bodyUsed).toBe(true);
  await new Promise(requestAnimationFrame);
  expect(heading.query()).not.toBeNull();
});

it("shows a slow availability reply while the next press is still waiting", async () => {
  atPath("/_order/t/guest");
  const pending: ((response: Response) => void)[] = [];
  const read = vi.spyOn(window, "fetch").mockImplementation(
    () =>
      new Promise<Response>((resolve) => {
        pending.push(resolve);
      }),
  );
  onTestFinished(() => read.mockRestore());
  const main = openMenu(
    "none",
    {},
    {
      ...menu,
      members: [{ ...shareableDish, counted: true, productId: "pepper", menuItemId: "roast" }],
      ordering: { edition: "lunch", maxQuantity: 4 },
    },
    undefined,
    undefined,
    { order: { place: "garden", label: "Garden" } },
  );
  const customer = main.querySelector("customer-menu-page")!;
  await customer.updateComplete;
  expect(customer.shadowRoot!.querySelector(".place")?.textContent).toContain("Garden");
  expect(page.getByRole("button", { name: "Add Roast pepper" }).query()).toBeNull();
  customer.click();
  const reply = (products: string[]) =>
    Response.json({
      menuVersionId: "lunch",
      ordering: { state: "open" },
      soldOut: { products, optionLabels: [] },
    });
  pending[0]!(reply(["pepper"]));
  await expect.element(page.getByText("Sold out", { exact: true })).toBeVisible();
  expect(read.mock.calls[1]?.[1]?.cache).toBe("no-store");
  pending[1]!(reply([]));
  await expect.element(page.getByRole("button", { name: "Add Roast pepper" })).toBeVisible();
});

async function collectionBasket(
  at: string | null,
  scheme?: keyof typeof menuAppearances,
  language = menu.language,
  entry = "/_order/collect",
  departments?: "one" | "two",
) {
  atPath(entry);
  const existing = new Set(Object.keys(sessionStorage));
  onTestFinished(() => {
    for (const key of Object.keys(sessionStorage))
      if (
        !existing.has(key) &&
        (key.startsWith('["guest-basket"') || key.startsWith("collection-"))
      )
        sessionStorage.removeItem(key);
    vi.restoreAllMocks();
  });
  const live = {
    departmentId: departments && "deli",
    departmentName: departments && "Deli",
    at: "2026-12-23T23:00:00Z",
    timeZone: "Asia/Tokyo",
    menuVersionId: "lunch",
    ordering: { state: "open" },
    soldOut: { products: [], optionLabels: [] },
    now: at === null ? { readyAt: "2026-12-23T11:45:00.000Z", menuVersionId: "lunch" } : null,
    menus: [{ menuVersionId: "lunch", names: { en: "Lunch for guests" } }],
    times: [{ at: "2026-12-23T12:00:00.000Z", menuVersionId: "lunch" }],
  };
  const lines: { key: string; price: string }[] = [];
  const differences: { key: string | null; what: string }[] = [];
  onTestFinished(() => {
    sessionStorage.removeItem("collection-checkout");
    sessionStorage.removeItem("collection-pending");
    sessionStorage.removeItem("collection-order-key");
  });
  const read = vi
    .spyOn(window, "fetch")
    .mockImplementation(async (url) =>
      url === "/_order/api/orders"
        ? Response.json(
            { error: { code: "order.changed", params: { lines, differences } } },
            { status: 409 },
          )
        : Response.json(
            departments === "two"
              ? [
                  { ...live, departmentId: "restaurant", departmentName: "Restaurant", now: null },
                  live,
                ]
              : live,
          ),
    );
  const dish = { ...shareableDish, counted: true, productId: "pepper", menuItemId: "roast" };
  const main = openMenu(
    "none",
    {},
    { ...menu, language, members: [dish], ordering: { edition: "lunch", maxQuantity: 4 } },
    scheme && prepareMenuAppearance(WAITRON_DEFAULTS, menuAppearances[scheme]),
    undefined,
    {
      order: {
        place: "collect",
        label: "Collection",
        venueName: "Terrace",
        departmentId: live.departmentId,
      },
    },
  );
  const card = () =>
    main.querySelector("customer-menu-page")!.shadowRoot!.querySelector(".place")?.textContent;
  await expect.poll(card).toContain(at ? "21:00 · Lunch for guests" : "Now · ready about 20:45");
  if (departments) {
    expect.soft(document.title).toBe("Terrace");
    expect
      .soft(
        main
          .querySelector("customer-menu-page")!
          .shadowRoot!.querySelector("header .menu-title")
          ?.textContent?.trim(),
      )
      .toBe("Terrace");
  }
  await page.getByRole("button", { name: "Add Roast pepper" }).click();
  await page.getByRole("button", { name: /View order/ }).click();
  expect(page.getByRole("button", { name: "Check order" }).query()).toBeNull();
  expect(page.getByRole("button", { name: /Pay.*6[.,]50/ }).query()).toBeTruthy();
  return { read, differences, main, lines };
}

it.each(["one", "two"] as const)(
  "sends the selected collection department with %s available",
  async (count) => {
    const { read, main } = await collectionBasket(
      null,
      undefined,
      "en",
      count === "one" ? "/order" : "/order/deli",
      count,
    );
    const card = main.querySelector("customer-menu-page")!.shadowRoot!.querySelector(".place")!;
    expect.soft(card.textContent?.includes("Order from Deli")).toBe(count === "two");
    await fillContact();
    await page.getByRole("button", { name: /Pay.*6[.,]50/ }).click();
    const request = read.mock.calls.find(([url]) => url === "/_order/api/orders")![1];
    expect(JSON.parse(String(request?.body)).collection).toMatchObject({
      departmentId: "deli",
      at: null,
    });
    if (count === "two") {
      read.mockImplementation(async () =>
        Response.json([
          { departmentId: "restaurant" },
          {
            departmentId: "deli",
            departmentName: "Deli",
            ordering: { state: "paused" },
            soldOut: { products: [], optionLabels: [] },
          },
        ]),
      );
      document.dispatchEvent(new Event("visibilitychange"));
      await expect
        .element(page.getByRole("status").getByText("No online orders right now"))
        .toBeVisible();
      expect.soft(page.getByRole("status").element().textContent).toContain("Order from Deli");
    }
    read.mockImplementation(async () =>
      Response.json({
        departmentId: "restaurant",
        ordering: { state: "open" },
        menuVersionId: "lunch",
        now: { menuVersionId: "lunch" },
        soldOut: { products: [], optionLabels: [] },
      }),
    );
    document.dispatchEvent(new Event("visibilitychange"));
    await expect
      .element(page.getByRole("status").getByText("Online orders are closed"), { timeout: 1500 })
      .toBeVisible();
    if (count === "two")
      expect(page.getByRole("status").element().textContent).toContain("Order from Deli");
    expect(page.getByRole("button", { name: /Pay/ }).query()).toBeNull();
  },
);

it("keeps the basket, contact and time with the counter across translated links", async () => {
  const { main } = await collectionBasket(null, undefined, "en", "/order/deli", "two");
  expect.soft(location.pathname).toBe("/order/deli");
  await fillContact();
  const data = document.querySelector("#customer-menu-data")!;
  const snapshot = JSON.parse(data.textContent!);
  const reopen = (address: string, departmentId: string) => {
    history.replaceState(null, "", address);
    snapshot.order.departmentId = departmentId;
    data.textContent = JSON.stringify(snapshot);
    mountCustomerMenu(document);
  };
  const card = () =>
    main.querySelector("customer-menu-page")?.shadowRoot?.querySelector(".place")?.textContent;
  reopen("/order/restaurant", "restaurant");
  await expect.poll(card, { timeout: 1500 }).toContain("21:00");
  expect(page.getByRole("button", { name: /View order/ }).query()).toBeNull();
  await page.getByRole("button", { name: "Add Roast pepper" }).click();
  await page.getByRole("button", { name: /View order/ }).click();
  const name = page.getByRole("textbox", { name: /^Name/ });
  await expect.element(name).toHaveValue("");
  await name.fill("Jo");
  snapshot.defaultLanguage = "es";
  reopen("/en/order/deli", "deli");
  await expect.poll(card).toContain("Now · ready about 20:45");
  const current = main.querySelector("customer-menu-page");
  window.dispatchEvent(new HashChangeEvent("hashchange"));
  expect(main.querySelector("customer-menu-page") === current).toBe(true);
  await page.getByRole("button", { name: /View order/ }).click();
  await expect.element(name).toHaveValue("Sam");
  await expect.element(page.getByRole("textbox", { name: /Email/ })).toHaveValue("sam@example.org");
});

async function fillContact() {
  await page.getByRole("textbox", { name: /^Name/ }).fill("Sam");
  await page.getByRole("textbox", { name: /Email/ }).fill("sam@example.org");
}

it("keeps the French menu language when collection controls are English", async () => {
  const { read } = await collectionBasket(null, undefined, "fr");
  await fillContact();
  await page.getByRole("button", { name: /Pay.*6[.,]50/ }).click();
  const request = read.mock.calls.find(([url]) => url === "/_order/api/orders")![1];
  expect(JSON.parse(String(request?.body))).toMatchObject({ collection: { language: "fr" } });
});

it.each([null, "2026-12-23T12:00:00.000Z"])(
  "checks collection at %s without a table pass",
  async (at) => {
    const { read, differences, main } = await collectionBasket(at);
    await page.getByRole("button", { name: "Change Roast pepper" }).click();
    expect(location.href).not.toContain("/dish/");
    await page.getByRole("button", { name: "Increase Roast pepper" }).click();
    await page.getByRole("button", { name: "Save €13.00" }).click();
    differences.push(
      { key: null, what: at ? "time_full" : "time_closed" },
      { key: "0", what: "sold_out" },
    );
    await fillContact();
    await page.getByRole("button", { name: /Pay.*13/ }).click();
    const request = read.mock.calls.find(([url]) => url === "/_order/api/orders")![1];
    expect(new Headers(request?.headers).has("Authorization")).toBe(false);
    expect(JSON.parse(String(request?.body))).toMatchObject({
      collection: { at, language: "en" },
      menuVersionId: "lunch",
      expectedTotal: "13.00",
    });
    const root = main.querySelector("customer-menu-page")!.shadowRoot!;
    expect
      .soft(root.textContent)
      .toContain(at ? "21:00 is now full" : "That collection time is no longer available.");
    expect(root.querySelector(".order-line strong")?.textContent).toBe("Sold out");
    expect(root.textContent).not.toContain("Online orders are closed");
  },
);

it("checks receipt details before Pay and shows all changes refused at submission", async () => {
  const at = "2026-12-23T12:00:00.000Z";
  const { read, differences, main } = await collectionBasket(at);
  const pay = page.getByRole("button", { name: /Pay.*6[.,]50/ });
  expect(pay.query()).toBeTruthy();
  const email = page.getByRole("textbox", { name: /Email/ });
  const field = (email.element().getRootNode() as ShadowRoot).querySelector(".field")!;
  expect.soft(getComputedStyle(field).borderBottomLeftRadius).toBe("0px");
  await email.fill("sam@invalid");
  await pay.click();
  await expect.element(page.getByText("Name is required.")).toBeVisible();
  await expect.element(page.getByText("Invalid email address.")).toBeVisible();
  expect(read.mock.calls.some(([url]) => url === "/_order/api/orders")).toBe(false);
  const nameInput = page.getByRole("textbox", { name: /^Name/ }).element();
  expect((nameInput.getRootNode() as ShadowRoot).activeElement).toBe(nameInput);
  await expect.element(pay).toBeDisabled();
  await page.getByRole("textbox", { name: /^Name/ }).fill(" Sam ");
  await expect.element(pay).toBeDisabled();
  await email.fill("sam@example.org");
  differences.push({ key: null, what: "time_full" }, { key: "0", what: "sold_out" });
  await pay.click();
  const sent = read.mock.calls.find(([url]) => url === "/_order/api/orders")![1];
  expect(JSON.parse(String(sent?.body))).toEqual({
    menuVersionId: "lunch",
    expectedTotal: "6.50",
    dishes: [
      {
        kind: "dish",
        key: "0",
        quantity: 1,
        menuItemId: "roast",
        variantId: null,
        options: [],
        extras: [],
      },
    ],
    collection: { at, language: "en", name: "Sam", email: "sam@example.org" },
    submissionId: expect.any(String),
  });
  const root = main.querySelector("customer-menu-page")!.shadowRoot!;
  document.dispatchEvent(new Event("visibilitychange"));
  await expect
    .poll(() => read.mock.calls.filter(([url]) => url === "/_order/api/live/collect").length)
    .toBeGreaterThan(1);
  expect(root.textContent).toContain("21:00 is now full");
  expect(root.querySelector(".place")?.textContent).toContain("Choose another time");
  expect(pay.query()).toBeNull();
  expect(root.querySelector(".order-line strong")?.textContent).toBe("Sold out");
  expect(root.textContent).not.toContain("Online orders are closed");
});

it("keeps the corrected price when Now fills up and sends it for the next time", async () => {
  const { read, lines, differences, main } = await collectionBasket(null);
  await fillContact();
  differences.push({ key: null, what: "time_closed" }, { key: null, what: "price" });
  lines.push({ key: "0", price: "9.00" });
  await page.getByRole("button", { name: /Pay.*6/ }).click();
  const root = main.querySelector("customer-menu-page")!.shadowRoot!;
  expect.soft(root.querySelector(".order-summary")?.textContent).toContain("€9.00");
  expect.soft(root.textContent).toContain("The total has changed to €9.00");
  await page.getByRole("button", { name: /^Collect / }).click();
  await page.getByRole("button", { name: "21:00" }).click();
  differences.pop();
  await page.getByRole("button", { name: /Pay.*9/ }).click({ timeout: 1500 });
  await expect.poll(() => root.textContent).not.toContain("The total has changed");
  expect(root.querySelector(".order-summary")?.textContent).toContain("€9.00");
  const sent = read.mock.calls.filter(([url]) => url === "/_order/api/orders");
  expect(JSON.parse(String(sent[1]![1]?.body)).expectedTotal).toBe("9.00");
});

it("shows a later refusal instead of repeating the accepted price change", async () => {
  const { read, lines, differences, main } = await collectionBasket(null);
  await fillContact();
  differences.push({ key: null, what: "price" });
  lines.push({ key: "0", price: "9.00" });
  await page.getByRole("button", { name: /Pay.*6/ }).click();
  const root = main.querySelector("customer-menu-page")!.shadowRoot!;
  expect(root.textContent).toContain("The total has changed to €9.00");
  const respond = read.getMockImplementation()!;
  read.mockImplementation(async (url, init) =>
    url === "/_order/api/orders" ? new Response(null, { status: 400 }) : respond(url, init),
  );
  await page.getByRole("button", { name: /Pay.*9/ }).click();
  await expect.poll(() => root.textContent, { timeout: 1000 }).toContain("Request unsuccessful");
  expect(root.textContent).not.toContain("The total has changed");
  expect(root.querySelector(".order-summary")?.textContent).toContain("€9.00");
});

it("says how many after the dish while Pay is sending", async () => {
  const { read, main } = await collectionBasket(null);
  await fillContact();
  await page.getByRole("button", { name: "Change Roast pepper" }).click();
  await page.getByRole("button", { name: "Increase Roast pepper" }).click();
  await page.getByRole("button", { name: "Save €13.00" }).click();
  let finish!: (response: Response) => void;
  const reply = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  const respond = read.getMockImplementation()!;
  read.mockImplementation((url, init) =>
    url === "/_order/api/orders" ? reply : respond(url, init),
  );
  const row = main.querySelector("customer-menu-page")!.shadowRoot!.querySelector(".order-line")!;
  const pay = page.getByRole("button", { name: /Pay.*13/ });
  await pay.click();
  try {
    await expect.poll(() => pay.query()?.getAttribute("aria-busy")).toBe("true");
    expect(row.textContent).toContain("Roast pepper\u00a0×\u00a02");
  } finally {
    finish(new Response(null, { status: 400 }));
  }
  await expect.element(page.getByText("Request unsuccessful, please try again.")).toBeVisible();
});

it.each([
  ["keeps Save and the count visible on a short screen", 4, false],
  ["keeps Save and the count visible on a short screen with a message", 4, true],
  ["keeps Save and the count visible on a taller screen", 80, false],
])("%s", async (_, gap, refused) => {
  await page.viewport(390, 844);
  const { read, main } = await collectionBasket(null);
  const root = main.querySelector("customer-menu-page")!.shadowRoot!;
  const box = (selector: string) => root.querySelector(selector)!.getBoundingClientRect();
  const foot = ".guest-order + .order-bar";
  const count = page.getByRole("button", { name: "Change Roast pepper" });
  if (refused) {
    const plain = box(foot).height;
    const respond = read.getMockImplementation()!;
    read.mockImplementation((url, init) =>
      url === "/_order/api/orders"
        ? Promise.resolve(new Response(null, { status: 400 }))
        : respond(url, init),
    );
    await fillContact();
    await page.getByRole("button", { name: /Pay.*6/ }).click();
    await expect.poll(() => box(foot).height).toBeGreaterThan(plain);
  }
  await page.viewport(
    390,
    Math.ceil(count.element().getBoundingClientRect().bottom + box(foot).height + gap),
  );
  scrollTo(0, 0);
  expect(count.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(box(foot).top);
  await count.click();
  await expect.element(page.getByRole("button", { name: "Save €6.50" })).toBeVisible();
  expect(box(".detail wt-stepper").bottom).toBeLessThanOrEqual(innerHeight);
  expect(box(".detail .order-bar").bottom).toBeLessThanOrEqual(innerHeight);
});

it("keeps contact and the Pay total visible but locked while sending", async () => {
  const { read, main } = await collectionBasket(null);
  await fillContact();
  let finish!: (response: Response) => void;
  const reply = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  const respond = read.getMockImplementation()!;
  read.mockImplementation((url, init) =>
    url === "/_order/api/orders" ? reply : respond(url, init),
  );
  const pay = page.getByRole("button", { name: /Pay.*6/ });
  const row = main.querySelector("customer-menu-page")!.shadowRoot!.querySelector(".order-line")!;
  const before = row.clientHeight;
  const name = () => row.querySelectorAll(":scope > span")[0]!;
  const start = name().getBoundingClientRect().left;
  const priceEnd = () => row.querySelector(".line-price")!.getBoundingClientRect().right;
  const end = priceEnd();
  await pay.click();
  try {
    expect(row.clientHeight).toBe(before);
    expect(name().getBoundingClientRect().left).toBe(start);
    expect(priceEnd()).toBe(end);
    expect(pay.query()?.getAttribute("aria-busy")).toBe("true");
    expect.soft(page.getByRole("button", { name: "Change Roast pepper" }).query()).toBeNull();
    await expect.element(page.getByRole("button", { name: /^Collect / })).toBeDisabled();
    window.dispatchEvent(new PopStateEvent("popstate"));
    await expect.element(pay).toBeVisible();
    for (const [label, value] of [
      ["Name", "Sam"],
      ["Email", "sam@example.org"],
    ] as const) {
      const field = page.getByRole("textbox", { name: new RegExp(label) });
      expect((field.element() as HTMLInputElement).value).toBe(value);
      expect((field.element() as HTMLInputElement).readOnly).toBe(true);
    }
  } finally {
    finish(new Response(null, { status: 400 }));
  }
  await expect.element(page.getByText("Request unsuccessful, please try again.")).toBeVisible();
  await page.getByRole("button", { name: "Change Roast pepper" }).click();
  await page.getByRole("button", { name: "Increase Roast pepper" }).click();
  await page.getByRole("button", { name: "Save €13.00" }).click();
  await expect.element(page.getByRole("button", { name: /Pay.*13/ })).toBeVisible();
});

it("starts payment when an unnamed checkout learns its department from the order", async () => {
  const { read } = await collectionBasket(null);
  await fillContact();
  const respond = read.getMockImplementation()!;
  read.mockImplementation(async (url, init) => {
    if (url === "/_order/api/orders") return Response.json({ orderKey: "private" });
    if (url === "/_order/api/order")
      return Response.json({ ...waitingOrder, departmentId: "deli" });
    if (url === "/_order/api/payments")
      return Response.json(
        { error: { code: "payment.amount_changed", params: { owed: "9.00" } } },
        { status: 409 },
      );
    return respond(url, init);
  });
  await page.getByRole("button", { name: /Pay.*6/ }).click();
  await expect
    .poll(() => read.mock.calls.some(([url]) => url === "/_order/api/payments"), { timeout: 1500 })
    .toBe(true);
});

it("loads the first menu for a saved department without replacing its basket", async () => {
  const { main, read } = await collectionBasket(null, undefined, "en", "/order/deli", "two");
  const data = document.querySelector("#customer-menu-data")!;
  const snapshot = JSON.parse(data.textContent!);
  const respond = read.getMockImplementation()!;
  read.mockImplementation(async (url, init) =>
    url === "/_order/api/menu/lunch/en" ? Response.json(snapshot) : respond(url, init),
  );
  sessionStorage.removeItem("collection-time:deli");
  sessionStorage.setItem("collection-page", "deli");
  history.replaceState(null, "", "/_order/collect");
  data.textContent = JSON.stringify({
    ...snapshot,
    order: { place: "collect", label: "Collection" },
    menu: { ...snapshot.menu, members: [], ordering: { edition: "", maxQuantity: 0 } },
  });
  mountCustomerMenu(document);
  await expect
    .element(page.getByRole("link", { name: "Roast pepper" }), { timeout: 1500 })
    .toBeVisible();
  expect(main.querySelector("customer-menu-page")!.menuChanged).toBe(false);
  await expect
    .element(page.getByRole("button", { name: /View order/ }), { timeout: 1000 })
    .toBeVisible();
});

it("opens the collection chooser from a private page without a saved department", async () => {
  atPath("/_order/collect");
  let destination: string | undefined;
  const navigation = (window as Window & { navigation: EventTarget }).navigation;
  const navigate = (event: Event) => {
    event.preventDefault();
    destination = (event as Event & { destination: { url: string } }).destination.url;
  };
  navigation.addEventListener("navigate", navigate);
  onTestFinished(() => {
    navigation.removeEventListener("navigate", navigate);
    vi.restoreAllMocks();
  });
  vi.spyOn(window, "fetch").mockImplementation(async () =>
    Response.json([{ departmentId: "deli" }, { departmentId: "restaurant" }]),
  );
  openMenu(
    "none",
    {},
    { ...menu, ordering: { edition: "", maxQuantity: 0 } },
    undefined,
    undefined,
    { order: { place: "collect", label: "Collection" } },
  );
  await expect.poll(() => destination, { timeout: 1000 }).toBe(location.origin + "/en/order");
});

it("opens checkout once and retries a lost payment after reload without another order", async () => {
  const { read } = await collectionBasket(null);
  await fillContact();
  const paymentId = crypto.randomUUID();
  onTestFinished(() => sessionStorage.removeItem("collection-payment:" + paymentId));
  const attempts: unknown[] = [];
  const respond = read.getMockImplementation()!;
  read.mockImplementation(async (url, init) => {
    if (url === "/_order/api/orders") return Response.json({ orderKey: "private" });
    if (url === "/_order/api/order") return Response.json(waitingOrder);
    if (url === "/_order/api/payments") {
      attempts.push(init?.body);
      if (attempts.length === 1) throw new TypeError("lost payment");
      if (attempts.length === 4)
        return new Response(null, { status: 429, headers: { "Retry-After": "45" } });
      if (attempts.length < 4)
        return Response.json({
          payment: {
            paymentId,
            state: attempts.length === 2 ? "starting" : "waiting",
            payUrl: null,
          },
        });
      return Response.json({ payment: { paymentId, state: "waiting", payUrl: "#en/checkout" } });
    }
    return respond(url, init);
  });
  await page.getByRole("button", { name: /Pay.*6/ }).click();
  await expect.poll(() => attempts.length, { timeout: 1000 }).toBe(1);
  await expect.element(page.getByText("Request unsuccessful, please try again.")).toBeVisible();
  await expect.element(page.getByText("Roast pepper", { exact: true })).toBeVisible();
  expect(document.querySelector("wt-foot-button-bar wt-button")?.textContent?.trim()).toBe(
    "Try again",
  );
  onTestFinished(async () => {
    await (await import("./collection-checkout.js")).releaseUnanswered("private");
    sessionStorage.removeItem("collection-menu-order");
  });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  sessionStorage.setItem("collection-menu-order", "private");
  sessionStorage.removeItem("collection-order-key");
  mountCustomerMenu(document);
  await page.getByRole("button", { name: "Your order", exact: true }).click({ timeout: 1200 });
  await expect.poll(() => attempts.length).toBe(2);
  await expect.element(page.getByText("Roast pepper", { exact: true })).toBeVisible();
  expect(document.querySelector("wt-foot-button-bar wt-button[loading]")).not.toBeNull();
  const exit = page.getByRole("button", { name: "Menu", exact: true });
  await expect.element(exit).toBeEnabled();
  expect(exit.element().getBoundingClientRect().left).toBeLessThan(
    document.querySelector(".retry-time")!.getBoundingClientRect().left + 20,
  );
  await vi.advanceTimersByTimeAsync(500);
  expect.soft(attempts).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(500);
  await expect.poll(() => attempts.length, { timeout: 500 }).toBe(3);
  await vi.advanceTimersByTimeAsync(1500);
  document.dispatchEvent(new Event("visibilitychange"));
  await vi.advanceTimersByTimeAsync(0);
  expect(attempts).toHaveLength(3);
  await vi.advanceTimersByTimeAsync(500);
  await expect.poll(() => attempts.length).toBe(4);
  await expect.element(exit, { timeout: 500 }).toBeEnabled();
  const checks = () => read.mock.calls.filter(([url]) => url === "/_order/api/order").length;
  const before = checks();
  await vi.advanceTimersByTimeAsync(44000);
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.poll(checks).toBeGreaterThan(before);
  expect(attempts).toHaveLength(4);
  await vi.advanceTimersByTimeAsync(1000);
  await expect.poll(() => location.hash, { timeout: 5000 }).toBe("#en/checkout");
  expect(document.querySelector("wt-foot-button-bar wt-button[loading]")).not.toBeNull();
  onTestFinished(() => sessionStorage.removeItem("collection-language:" + paymentId));
  expect(sessionStorage.getItem("collection-language:" + paymentId)).toBe("en");
  expect(attempts).toEqual([
    expect.any(String),
    attempts[0],
    attempts[0],
    attempts[0],
    attempts[0],
  ]);
  expect(read.mock.calls.filter(([url]) => url === "/_order/api/orders")).toHaveLength(1);
  history.replaceState(null, "", "/_order/collect");
  mountCustomerMenu(document);
  await expect.element(page.getByRole("button", { name: "Try again" })).toBeVisible();
  expect(attempts).toHaveLength(5);
  expect(location.hash).toBe("");
});

it("resumes a lost collection reply on remount and keeps Pay off the pending order", async () => {
  const { read, main } = await collectionBasket(null);
  await page.getByRole("textbox", { name: /^Name/ }).fill("Sam");
  await page.getByRole("textbox", { name: /Email/ }).fill("sam@example.org");
  const bodies: unknown[] = [];
  const pressed = Date.now();
  const clock = vi.spyOn(Date, "now").mockReturnValue(pressed);
  read.mockImplementation(async (url, init) => {
    if (url === "/_order/api/order") return Response.json(waitingOrder);
    if (url !== "/_order/api/orders") return new Response(null, { status: 503 });
    bodies.push(init?.body);
    if (bodies.length <= 2) throw new TypeError("lost");
    return Response.json({ workingOrderId: "one", orderKey: "private" });
  });
  await page.getByRole("button", { name: /Pay.*6/ }).click();
  await expect.element(page.getByText("Request unsuccessful, please try again.")).toBeVisible();
  const retry = page.getByRole("button", { name: "Try again" });
  await page.viewport(390, 844);
  const checkOrder = () => {
    expect(document.documentElement.scrollHeight).toBe(innerHeight);
    expect(retry.element().getBoundingClientRect().bottom).toBeGreaterThan(innerHeight - 60);
    expect(page.getByRole("heading", { name: "Your order" }).query()).toBeTruthy();
    expect(main.querySelector("[data-danger-icon]")!.getBoundingClientRect().width).toBeLessThan(
      40,
    );
    expect(main.textContent).toContain("Roast pepper");
    expect(main.textContent).toContain("Now · ready about 20:45 · Lunch for guests");
    expect(main.textContent).toMatch(/6[.,]50/);
    for (const [label, value] of [
      ["Name", "Sam"],
      ["Email", "sam@example.org"],
    ] as const) {
      const field = page
        .getByRole("textbox", { name: new RegExp(label) })
        .element() as HTMLInputElement;
      expect(field.value).toBe(value);
      expect(field.readOnly).toBe(true);
      expect(retry.element().getBoundingClientRect().width).toBeCloseTo(
        field.getBoundingClientRect().width,
        0,
      );
    }
    expect(page.getByRole("button", { name: /Pay/ }).query()).toBeNull();
  };
  checkOrder();
  expect(retry.query()).toBeTruthy();
  expect(page.getByRole("button", { name: "Check order" }).query()).toBeNull();
  mountCustomerMenu(document);
  await expect.element(retry).toBeVisible();
  checkOrder();
  expect(bodies).toHaveLength(2);
  clock.mockReturnValue(pressed + 300000);
  mountCustomerMenu(document);
  expect(bodies).toHaveLength(2);
  await expect.element(retry).toBeVisible();
  checkOrder();
  await retry.click();
  await expect
    .poll(() => sessionStorage.getItem("collection-order-key"), { timeout: 1000 })
    .toBe("private");
  await expect
    .poll(() => read.mock.calls.some(([url]) => url === "/_order/api/payments"))
    .toBe(true);
  expect(bodies).toEqual([expect.any(String), bodies[0], bodies[0]]);
  expect(sessionStorage.getItem("collection-contact")).toBeNull();
  expect(sessionStorage.getItem("collection-time")).toBeNull();
  await expect.element(retry).toBeVisible();
  expect(main.textContent).toContain("Request unsuccessful, please try again.");
  expect(page.getByRole("button", { name: /Pay/ }).query()).toBeNull();
  read.mockResolvedValueOnce(Response.json({ state: "expired" }));
  mountCustomerMenu(document);
  expect(main.textContent).not.toContain("Waiting for payment");
  expect(bodies).toHaveLength(3);
  await expect.element(page.getByText("Order expired")).toBeVisible();
  await page.getByRole("button", { name: "Back to menu" }).click();
  await expect
    .poll(
      () => main.querySelector("customer-menu-page")?.querySelector(".collection-status") === null,
    )
    .toBe(true);
});

it("shows a pause reported on Pay before the next menu read", async () => {
  const { read, main } = await collectionBasket(null);
  await fillContact();
  const params = { state: "paused", opensAt: "2026-12-23T23:15:00Z" };
  const live = read.getMockImplementation()!;
  read.mockImplementation(async (url) =>
    url === "/_order/api/orders"
      ? Response.json({ error: { code: "ordering.not_open", params } }, { status: 409 })
      : live(url),
  );
  await page.getByRole("button", { name: /Pay.*6[.,]50/ }).click();
  const root = main.querySelector("customer-menu-page")!.shadowRoot!;
  await expect.poll(() => root.querySelector(".place")?.textContent).toContain("Back at 08:15");
  expect(page.getByRole("button", { name: /Pay.*6[.,]50/ }).query()).toBeNull();
});

it.each([
  ["2026-12-23T16:00:00Z", "No online orders right now", "paused", null],
  ["2026-12-23T12:00:00Z", "Back tomorrow at 08:15", "paused"],
  ["2026-12-21T12:00:00Z", "Back 24 Dec at 08:15", "paused"],
  ["2026-12-23T16:00:00Z", "Open today at 08:15"],
  ["2026-12-23T12:00:00Z", "Open tomorrow at 08:15"],
  ["2026-12-21T12:00:00Z", "Open 24 Dec at 08:15"],
])(
  "keeps the menu readable and shows when collection reopens in venue time from %s",
  async (at, opening, state = "closed", opensAt: string | null = "2026-12-23T23:15:00.000Z") => {
    atPath("/_order/collect");
    onTestFinished(() => {
      vi.restoreAllMocks();
    });
    vi.spyOn(window, "fetch").mockImplementation(async () =>
      Response.json({
        timeZone: "Asia/Tokyo",
        menuVersionId: "lunch",
        at,
        ordering: { state, opensAt },
        soldOut: { products: [], optionLabels: [] },
        now: null,
        times: [],
      }),
    );
    const main = openMenu(
      "none",
      {},
      { ...menu, members: [shareableDish], ordering: { edition: "lunch", maxQuantity: 4 } },
      undefined,
      undefined,
      { order: { place: "collect", label: "Collection" } },
    );
    const root = main.querySelector("customer-menu-page")!.shadowRoot!;
    await expect.poll(() => root.querySelector(".place")?.textContent).toContain(opening);
    expect(root.querySelector(".place wt-icon")?.getAttribute("name")).toBe("bag");
    expect(root.textContent).toContain("Roast pepper");
    expect(page.getByRole("button", { name: "Add Roast pepper" }).query()).toBeNull();
  },
);

async function twoMenus(withEggs = false) {
  await page.viewport(390, 844);
  atPath("/_order/collect");
  onTestFinished(() => {
    for (const id of ["lunch", "evening"])
      sessionStorage.removeItem(JSON.stringify(["guest-basket", location.pathname, id]));
    vi.restoreAllMocks();
  });
  const dish = { ...shareableDish, counted: true, productId: "pepper", menuItemId: "roast" };
  const at = "2026-12-23T12:00:00.000Z";
  const live = {
    venue: { address: "12 Hill Road, Oxford" },
    timeZone: "Asia/Tokyo",
    menuVersionId: "lunch",
    ordering: { state: "open" },
    soldOut: { products: [], optionLabels: [] },
    menus: [
      { menuVersionId: "lunch", names: { en: "Lunch menu" } },
      { menuVersionId: "evening", names: { en: "Evening menu" } },
    ],
    now: { readyAt: "2026-12-23T11:45:00.000Z", menuVersionId: "lunch" },
    times: [
      { at: "2026-12-23T11:50:00.000Z", menuVersionId: "lunch" },
      { at, menuVersionId: "evening" },
      ...["15", "30", "45"].map((minute) => ({
        at: `2026-12-23T12:${minute}:00.000Z`,
        menuVersionId: "evening",
      })),
    ],
  };
  const lunch = { ...menu, members: [dish], ordering: { edition: "lunch", maxQuantity: 4 } };
  const evening = {
    ...lunch,
    name: "Dinner",
    members: [{ ...dish, price: { min: "8.00", max: "8.00" } }],
    ordering: { edition: "evening", maxQuantity: 4 },
  };
  if (withEggs)
    lunch.members.push({ ...dish, name: "Eggs", menuItemId: "eggs", productId: "eggs" });
  const read = vi.spyOn(window, "fetch").mockImplementation(async (url) => {
    if (url === "/_order/api/orders") return new Response(null, { status: 400 });
    if (url === "/_order/api/menu/evening/en" || url === "/_order/api/menu/lunch/en")
      return Response.json({
        menu: url.includes("evening") ? evening : lunch,
        defaultLanguage: "en",
        photos: "none",
        photoUrls: {},
      });
    return Response.json(live);
  });
  const main = openMenu("none", {}, lunch, undefined, undefined, {
    order: { place: "collect", label: "Collection" },
  });
  return { main, read, live, at };
}

it.each([true, false])(
  "keeps the refused lines after a lost reply when evening disappears: %s",
  async (lost) => {
    const { main, read, live } = await twoMenus(true);
    await page.getByRole("button", { name: "Add Eggs" }).click();
    await page.getByRole("button", { name: "Add Roast pepper" }).click();
    await page.getByRole("button", { name: /^Collect / }).click();
    await page.getByRole("button", { name: "21:00" }).click();
    await page.getByRole("button", { name: /View order.*8/ }).click();
    await fillContact();
    const respond = read.getMockImplementation()!;
    let first = true;
    read.mockImplementation(async (url, init) => {
      if (url !== "/_order/api/orders") return respond(url, init);
      if (first) {
        first = false;
        throw new TypeError("lost");
      }
      const differences = lost
        ? [{ key: null, what: "time_full" }]
        : [{ key: "1", what: "sold_out" }];
      return Response.json(
        { error: { code: "order.changed", params: { lines: [], differences } } },
        { status: 409 },
      );
    });
    await page.getByRole("button", { name: /Pay.*8/ }).click();
    if (lost) {
      live.times.splice(1);
      live.menus.pop();
    }
    await page.getByRole("button", { name: "Try again" }).click();
    const basket = () => main.querySelector("customer-menu-page")?.shadowRoot;
    if (lost) {
      await expect.poll(() => basket()?.textContent).toContain("21:00 is now full");
      expect(basket()?.querySelector(".order-summary")?.textContent).toContain("€13.00");
    } else {
      await expect
        .poll(() => basket()?.querySelectorAll(".order-line[data-sold-out]"))
        .toHaveLength(2);
    }
    expect(basket()?.querySelectorAll(".order-line")).toHaveLength(2);
    expect(basket()?.querySelector(".order-line")?.textContent).toContain("Eggs");
    expect(page.getByRole("button", { name: /Pay/ }).query()).toBeNull();
  },
);

it("switches the basket to the menu for the chosen collection time", async () => {
  const { main, read, live, at } = await twoMenus();
  const data = document.getElementById("customer-menu-data")!;
  const initial = data.textContent;
  let root = main.querySelector("customer-menu-page")!.shadowRoot!;
  await page.getByRole("button", { name: "Add Roast pepper" }).click();
  const choose = page.getByRole("button", { name: /^Collect / });
  await expect.element(choose).toHaveAccessibleName(/Collect Now · ready about 20:45 · Lunch menu/);
  expect(
    root.querySelector('.place wt-icon[name="bag"]')?.shadowRoot?.querySelector("svg path"),
  ).toBeTruthy();
  expect(root.querySelector('.place wt-icon[name="chevron-right"]')).toBeTruthy();
  await choose.click();
  await expect.element(page.getByText("When will you collect?")).toBeVisible();
  await expect.element(page.getByText("Lunch menu", { exact: true })).toBeVisible();
  await expect.element(page.getByText("Evening menu", { exact: true })).toBeVisible();
  expect(root.querySelector("wt-step-sheet")?.textContent).toContain("12 Hill Road, Oxford");
  expect
    .soft(root.querySelector(".collection-address wt-icon")?.getAttribute("name"))
    .toBe("map-pin");
  expect(
    root.querySelector(".collection-address wt-icon")?.shadowRoot?.querySelector("svg path"),
  ).toBeTruthy();
  const slots = [...root.querySelectorAll(".collection-times:nth-of-type(2) wt-choice-tile")];
  expect(slots).toHaveLength(4);
  expect(new Set(slots.map((slot) => slot.getBoundingClientRect().top)).size).toBe(1);
  expect(
    root.querySelector(".collection-times wt-choice-tile")!.getBoundingClientRect().width,
  ).toBeCloseTo(slots[0]!.getBoundingClientRect().width, 0);
  const range = document.createRange();
  range.selectNodeContents(slots[0]!.shadowRoot!.querySelector("[part=label]")!);
  expect(range.getClientRects()).toHaveLength(1);

  const box = slots[0]!.getBoundingClientRect();
  const ink = range.getBoundingClientRect();
  expect(Math.abs(ink.left + ink.width / 2 - (box.left + box.width / 2))).toBeLessThan(1);
  const now = root.querySelector("wt-step-sheet wt-choice-tile")!;
  const heading = root.querySelector("wt-step-sheet h3")!;
  expect(heading.getBoundingClientRect().top).toBeGreaterThan(now.getBoundingClientRect().bottom);
  expect(getComputedStyle(heading).color).toBe(
    getComputedStyle(root.querySelector(".menu-title")!).color,
  );
  expect(now.shadowRoot!.querySelector("[part=hint]")?.textContent?.trim()).toBe(
    "ready about 20:45",
  );
  await page.getByRole("button", { name: "21:00" }).click();
  await expect
    .poll(() => root.querySelector(".place")?.textContent)
    .toContain("21:00 · Evening menu");
  await page.getByRole("button", { name: /View order/ }).click();
  await expect.poll(() => root.querySelector(".order-summary")?.textContent).toContain("€8.00");
  await fillContact();
  data.textContent = initial;
  mountCustomerMenu(document);
  root = main.querySelector("customer-menu-page")!.shadowRoot!;
  await expect
    .poll(() => root.querySelector(".place")?.textContent, { timeout: 1500 })
    .toContain("21:00 · Evening menu");
  await page.getByRole("button", { name: /View order/ }).click();
  await expect.element(page.getByRole("textbox", { name: /^Name/ })).toHaveValue("Sam");
  await expect.element(page.getByRole("textbox", { name: /Email/ })).toHaveValue("sam@example.org");
  expect(root.querySelector(".order-summary")?.textContent).toContain("€8.00");
  await page.getByRole("button", { name: /Pay.*8/ }).click();
  const request = read.mock.calls.find(([url]) => url === "/_order/api/orders")![1];
  expect(JSON.parse(String(request?.body))).toMatchObject({
    collection: { at },
    menuVersionId: "evening",
    expectedTotal: "8.00",
  });

  await expect.element(page.getByText("Request unsuccessful, please try again.")).toBeVisible();
  live.times.splice(1);
  document.dispatchEvent(new Event("visibilitychange"));
  await expect
    .poll(() => root.querySelector(".place")?.textContent, { timeout: 1500 })
    .toContain("Choose another time");
  expect(root.textContent).toContain("That collection time is no longer available.");
  expect(root.querySelector(".order-summary")?.textContent).toContain("€8.00");
  expect(root.textContent).not.toContain("Order checked");
  expect(page.getByRole("button", { name: /Pay/ }).query()).toBeNull();
  data.textContent = initial;
  mountCustomerMenu(document);
  root = main.querySelector("customer-menu-page")!.shadowRoot!;
  await expect
    .poll(() => root.querySelector(".place")?.textContent)
    .toContain("Choose another time");
  await expect
    .element(page.getByRole("button", { name: /View order/ }), { timeout: 1500 })
    .toBeVisible();
  await page.getByRole("button", { name: /View order/ }).click();
  expect(root.querySelector(".order-summary")?.textContent).toContain("€8.00");
  await page.getByRole("button", { name: "Choose a time" }).click();
  await page.getByRole("button", { name: "20:50" }).click();
  await expect.poll(() => root.querySelector(".order-summary")?.textContent).toContain("€6.50");
  expect(page.getByRole("button", { name: /Pay/ }).query()).toBeTruthy();
});

it.each([false, true])("warns when Now fills up during a pause (reload: %s)", async (reload) => {
  const { main, live } = await twoMenus();
  await page.viewport(960, 844);
  let root = main.querySelector("customer-menu-page")!.shadowRoot!;
  const place = () => root.querySelector(".place")?.textContent;
  await expect.poll(place).toContain("Now");
  live.ordering.state = "paused";
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.poll(place).toContain("No online orders right now");
  Object.assign(live, { now: null });
  if (reload) {
    mountCustomerMenu(document);
    root = main.querySelector("customer-menu-page")!.shadowRoot!;
    await expect.poll(place).toContain("No online orders right now");
  }
  live.ordering.state = "open";
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.poll(place).toContain("Choose another time");
  expect(root.textContent).toContain("That collection time is no longer available.");
  const card = root.querySelector(".place")!.getBoundingClientRect();
  const warning = root.querySelector(".form-message")!.getBoundingClientRect();
  expect(warning.top).toBeGreaterThanOrEqual(card.bottom);
  expect(warning.left).toBe(card.left);
});

it.each([
  ["en", "/_order/o/private"],
  ["es", "/_order/o/private#es"],
  ["en", "/pedir"],
])(
  "keeps the order or chosen language %s when returning to the menu from %s",
  async (language, entry) => {
    atPath(entry);
    if (entry === "/pedir") sessionStorage.setItem("collection-order-key", "private");
    onTestFinished(() => {
      vi.restoreAllMocks();
      sessionStorage.removeItem("collection-order-key");
    });
    const ordering = { edition: "lunch", maxQuantity: 4 };
    vi.spyOn(window, "fetch").mockImplementation(async (url) => {
      if (url === "/_order/api/order") return Response.json({ state: "expired", language: "en" });
      if (url === "/_order/api/menu/lunch/en")
        return Response.json({
          menu: { ...menu, ordering },
          defaultLanguage: "es",
          photos: "none",
          photoUrls: {},
        });
      return Response.json({
        ordering: { state: "open" },
        now: { menuVersionId: "lunch", readyAt: "2026-12-23T12:00:00Z" },
        timeZone: "Asia/Tokyo",
        soldOut: { products: [], optionLabels: [] },
      });
    });
    const main = openMenu("none", {}, { ...menu, language: "es", ordering }, undefined, undefined, {
      order: { place: "collect", label: "Collection", venueName: "Terrace" },
      defaultLanguage: "es",
    });
    await page
      .getByRole("button", { name: guestMenuWords(language, "es").text.backToMenu! })
      .click();
    await expect
      .poll(() => main.querySelector("customer-menu-page")?.menu?.language, { timeout: 1500 })
      .toBe(language);
    expect(document.title).toBe("Terrace");
    expect(
      main
        .querySelector("customer-menu-page")!
        .shadowRoot!.querySelector("header .menu-title")
        ?.textContent?.trim(),
    ).toBe("Terrace");
  },
);

it("shows the paid order in venue time when payment clears after returning", async () => {
  atPath("/_order/collect");
  sessionStorage.setItem("collection-order-key", "private");
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => {
    sessionStorage.removeItem("collection-order-key");
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  let progress = "received";
  let paid = false;
  const read = vi.spyOn(window, "fetch").mockImplementation(async (url) =>
    Response.json(
      url === "/_order/api/menu/lunch/en"
        ? {
            menu: { ...menu, ordering: { edition: "lunch", maxQuantity: 4 } },
            defaultLanguage: "es",
            photos: "none",
            photoUrls: {},
          }
        : url === "/_order/api/live/collect"
          ? { timeZone: "Asia/Tokyo" }
          : paid
            ? {
                state: "received",
                progress,
                language: "en",
                number: 24,
                readyAt: "2026-12-23T12:00:00Z",
                venue: { name: "Cafe", address: "12 Hill & Park" },
                total: "23.00",
                dishes: [
                  { name: "Pizza", choices: ["Olives"], quantity: 2, price: "18.00" },
                  { name: "Ham", choices: [], quantity: 0.2, unit: "kg", price: "5.00" },
                ],
                paid: "23.00",
              }
            : {
                language: "en",
                ...waitingOrder,
              },
    ),
  );
  const main = openMenu(
    "none",
    {},
    { ...menu, language: "es", ordering: { edition: "lunch", maxQuantity: 4 } },
    undefined,
    undefined,
    { order: { place: "collect", label: "Collection" }, defaultLanguage: "es" },
  );
  await vi.advanceTimersByTimeAsync(0);
  await expect.poll(() => main.textContent).toContain("Waiting for payment");
  const requests = read.mock.calls.filter(([url]) => url === "/_order/api/order");
  expect(
    requests.map(([, init]) => {
      const headers = new Headers(init?.headers);
      return [headers.get("Authorization"), headers.get("Accept-Language")];
    }),
  ).toEqual([
    ["Bearer private", "es"],
    ["Bearer private", "en"],
  ]);
  let older!: (response: Response) => void;
  const slow = new Promise<Response>((resolve) => {
    older = resolve;
  });
  read.mockReturnValueOnce(slow);
  await vi.advanceTimersByTimeAsync(10000);
  paid = true;
  await vi.advanceTimersByTimeAsync(10000);
  older(Response.json({ state: "cancelled" }));
  await vi.advanceTimersByTimeAsync(0);
  await expect.element(page.getByText("Ready at 21:00")).toBeVisible();
  expect(page.getByText("24", { exact: true }).element()).toBeVisible();
  expect(main.querySelector('[aria-current="step"]')?.textContent).toBe("Received");
  expect(main.textContent).toMatch(/Preparing.*Ready/s);
  const rows = collectionRows(main);
  expect(rows?.textContent).toMatch(/Pizza.*2.*Olives.*€18.00.*Ham.*0.2.*kg.*€5.00/s);
  expect(rows?.querySelector("[data-pay-received]")?.textContent).toMatch(/Paid.*€23.00/s);
  expect(rows?.querySelector("[data-history],wt-lozenge")).toBeNull();
  expect(new URL(main.querySelector("a")!.href).searchParams.get("query")).toBe("12 Hill & Park");
  expect(page.getByRole("button", { name: /Pay/ }).query()).toBeNull();
  const ready = main.querySelector("h2")!;
  const number = main.querySelector("strong")!;
  const map = main.querySelector("a")!;
  expect.soft(page.getByRole("heading", { level: 1 }).element().textContent).toBe("Cafe");
  expect.soft(document.activeElement).toBe(ready);
  expect.soft(ready).toHaveAccessibleDescription(/Your number\s*24/i);
  expect.soft(getComputedStyle(ready).fontSize).toBe("34px");
  expect.soft(getComputedStyle(number).fontSize).toBe("112px");
  expect.soft(Number(getComputedStyle(number).fontWeight)).toBeGreaterThanOrEqual(600);
  expect.soft(map.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
  expect.soft(main.querySelector(".menu-languages summary")?.textContent).toBe("EN");
  expect(ready.closest("[lang]")?.getAttribute("lang")).toBe("en");
  progress = "preparing";
  map.focus();
  await vi.advanceTimersByTimeAsync(10000);
  expect(document.activeElement).toBe(map);
  expect(main.querySelector('[aria-current="step"]')?.textContent).toBe("Preparing");
  expect.soft(main.querySelector('[role="status"]')?.textContent).toBe("Preparing");
  expect.soft(main.querySelectorAll("li[data-complete]")).toHaveLength(1);
  progress = "ready";
  await vi.advanceTimersByTimeAsync(10000);
  expect(main.querySelector('[aria-current="step"]')?.textContent).toBe("Ready");
  expect.soft(main.querySelectorAll("li[data-complete]")).toHaveLength(2);
  expect(ready.textContent).toContain("Your order is ready");
  expect(ready).toHaveAttribute("aria-live", "polite");
  progress = "collected";
  await vi.advanceTimersByTimeAsync(10000);
  expect(ready.textContent).toContain("Your order has been collected");
  expect(main.querySelectorAll("ol li")).toHaveLength(3);
  expect(main.querySelectorAll("li[data-complete]")).toHaveLength(3);
  expect(main.querySelector('[aria-current="step"]')).toBeNull();
  expect(document.activeElement).toBe(map);
  read.mockRejectedValueOnce(new TypeError("offline"));
  await vi.advanceTimersByTimeAsync(10000);
  expect(main.querySelector("strong")).toBe(number);
  read.mockResolvedValueOnce(Response.json({ error: { code: "order.closed" } }, { status: 410 }));
  await vi.advanceTimersByTimeAsync(10000);
  expect(main.querySelector("strong")).toBe(number);
});

const states = ["expired", "cancelled", "offline", "overdue", "slow", "pending", "zone", "invalid"];
it.each(states)(
  "keeps an unresolved order reachable until a definite end or invalid key (%s)",
  async (state) => {
    atPath("/_order/collect");
    sessionStorage.setItem("collection-order-key", "private");
    onTestFinished(() => {
      sessionStorage.removeItem("collection-order-key");
      vi.restoreAllMocks();
    });
    const read = vi.spyOn(window, "fetch").mockImplementation(async () => {
      if (state === "offline") throw new TypeError("offline");
      if (state === "invalid")
        return Response.json({ error: { code: "pass.invalid" } }, { status: 401 });
      if (state === "pending") return Response.json({ state: "waiting_for_payment", payBy: null });
      if (state === "zone") return Response.json({ state: "received" });
      return Response.json(
        state === "overdue"
          ? {
              state: "waiting_for_payment",
              at: "2026-12-24T11:01:00Z",
              payBy: "2026-12-24T11:00:00Z",
            }
          : { state },
      );
    });
    onTestFinished(() => {
      sessionStorage.removeItem("collection-menu-order");
    });
    let timeout: () => void;
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const waiting = state === "overdue" || state === "pending";
    if (waiting) read.mockRejectedValueOnce(new TypeError("offline"));
    if (state === "slow") {
      read
        .mockReturnValueOnce(
          new Promise<Response>((_, reject) => {
            timeout = () => reject(new TypeError("timeout"));
          }),
        )
        .mockReturnValueOnce(new Promise(() => {}))
        .mockRejectedValueOnce(new TypeError("timeout"));
    }
    const main = openMenu(
      "none",
      {},
      { ...menu, ordering: { edition: "lunch", maxQuantity: 4 } },
      undefined,
      undefined,
      { order: { place: "collect", label: "Collection" } },
    );
    if (state === "slow") {
      await vi.advanceTimersByTimeAsync(299);
      expect(main.textContent).not.toContain("Waiting for payment");
      expect(main.querySelector("wt-placeholder")).toBeNull();
      await vi.advanceTimersByTimeAsync(1);
      expect(main.querySelector("wt-placeholder")).toBeVisible();
      await vi.advanceTimersByTimeAsync(4700);
      expect(main.textContent).toContain("Still waiting for the box");
      await vi.advanceTimersByTimeAsync(5000);
      timeout!();
    }
    if (waiting) {
      await vi.waitFor(() => expect(main.textContent).toContain("Order status unavailable"));
      await vi.advanceTimersByTimeAsync(10000);
    }
    await vi.waitFor(() =>
      expect(main.textContent).toContain(
        state === "cancelled"
          ? "Order cancelled"
          : state === "expired"
            ? "Order expired"
            : waiting
              ? "Waiting for payment"
              : "Order status unavailable",
      ),
    );
    expect(sessionStorage.getItem("collection-order-key")).toBe("private");
    if (state === "offline" || state === "slow") {
      expect(page.getByRole("button", { name: "Back to menu" }).query()).toBeNull();
      await vi.advanceTimersByTimeAsync(10000);
    }
    if (waiting) {
      expect(page.getByRole("button", { name: "Back to menu" }).query()).toBeNull();
      expect(sessionStorage.getItem("collection-order-key")).toBe("private");
      return;
    }
    if (state === "expired" || state === "cancelled") {
      read.mockRejectedValueOnce(new TypeError("offline"));
      await vi.advanceTimersByTimeAsync(10000);
      expect(main.textContent).toContain(state === "expired" ? "Order expired" : "Order cancelled");
    }
    await page.getByRole("button", { name: "Back to menu" }).click();
    expect(sessionStorage.getItem("collection-order-key")).toBeNull();
    expect(main.querySelector(".collection-status")).toBeNull();
    expect(read.mock.calls.some(([url]) => url === "/_order/api/live/collect")).toBe(true);
    if (["offline", "slow", "zone"].includes(state)) {
      read.mockImplementation(async () => Response.json({ state: "expired" }));
      await page.getByRole("button", { name: "Your order", exact: true }).click({ timeout: 1500 });
      await vi.waitFor(() => expect(main.textContent).toContain("Order expired"));
      expect(read).toHaveBeenLastCalledWith(
        "/_order/api/order",
        expect.objectContaining({
          headers: { Authorization: "Bearer private", "Accept-Language": "en" },
        }),
      );
    } else expect(sessionStorage.getItem("collection-menu-order")).toBeNull();
  },
);

it("shows a lost time and dish when Try again gets the refusal", async () => {
  const { read, differences, main } = await collectionBasket("2026-12-23T12:00:00.000Z");
  await fillContact();
  const respond = read.getMockImplementation()!;
  let lost = true;
  read.mockImplementation(async (url, init) => {
    if (url === "/_order/api/orders" && lost) {
      lost = false;
      throw new TypeError("lost");
    }
    return respond(url, init);
  });
  await page.getByRole("button", { name: /Pay.*6/ }).click();
  differences.push({ key: null, what: "time_full" }, { key: "0", what: "sold_out" });
  await page.getByRole("button", { name: "Try again" }).click();
  const content = () => main.querySelector("customer-menu-page")?.shadowRoot?.textContent;
  await expect.poll(content, { timeout: 1000 }).toContain("21:00 is now full");
  expect(content()).toContain("Sold out");
  expect(page.getByRole("button", { name: "Choose a time" }).query()).toBeTruthy();
});

it("keeps a set menu through a refusal and adds the next one beside it", async () => {
  const { read, differences } = await collectionBasket(null);
  const choice = {
    ...shareableDish,
    menuItemId: "flan",
    productId: "flan",
    variantId: null,
    name: "Flan",
    countsAsCourseId: "dessert",
    price: "0.00",
  };
  const set = {
    ...setMenu,
    setMenuId: "two",
    lines: [
      {
        count: 1,
        courses: ["Dessert"],
        courseIds: ["dessert"],
        choices: [choice, { ...choice, menuItemId: "fruit", productId: "fruit", name: "Fruit" }],
      },
    ],
  };
  const data = document.getElementById("customer-menu-data")!;
  const snapshot = JSON.parse(data.textContent!);
  snapshot.menu.members.push(set);
  data.textContent = JSON.stringify(snapshot);
  mountCustomerMenu(document);
  await page.getByRole("button", { name: "Add Two courses" }).click();
  await page.getByRole("radio", { name: "Flan" }).click();
  await page.getByRole("button", { name: "Increase Two courses" }).click();
  await page.getByRole("button", { name: /^Add .*37[.,]00/ }).click();
  await page.getByRole("button", { name: /View order/ }).click();
  const lines = page.getByRole("button", { name: "Change Two courses" });
  await lines.first().click();
  await page.getByRole("button", { name: "Remove Two courses" }).click();
  await expect.poll(() => lines.elements().length).toBe(1);
  await fillContact();
  const respond = read.getMockImplementation()!;
  let lost = true;
  read.mockImplementation(async (url, init) => {
    if (url === "/_order/api/orders" && lost) {
      lost = false;
      throw new TypeError("lost");
    }
    return respond(url, init);
  });
  await page.getByRole("button", { name: /Pay.*25[.,]00/ }).click();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect.element(lines).toBeVisible();
  differences.push({ key: "1", what: "sold_out" });
  await page.getByRole("button", { name: /Pay.*25[.,]00/ }).click();
  await expect.element(page.getByText("Sold out", { exact: true })).toBeVisible();
  await lines.click();
  await page.getByRole("radio", { name: "Fruit" }).click();
  const save = page.getByRole("button", { name: /Save.*18[.,]50/ });
  expect(save.element()).toBeEnabled();
  await save.click();
  await expect.element(page.getByRole("button", { name: /Pay.*25[.,]00/ })).toBeEnabled();
  await page.getByRole("button", { name: "Back to menu" }).click();
  await page.getByRole("button", { name: "Add Two courses" }).click();
  await page.getByRole("radio", { name: "Flan" }).click();
  await page.getByRole("button", { name: /^Add .*18[.,]50/ }).click();
  await page.getByRole("button", { name: /View order \(3\).*43[.,]50/ }).click();
  expect(lines.elements()).toHaveLength(2);
});

it.each(["blocked", "full", "blocked named"])(
  "keeps collection readable with %s storage and refuses an unsaved send",
  async (reason) => {
    const deny = () => {
      throw new DOMException(reason);
    };
    if (reason.startsWith("blocked"))
      vi.spyOn(Storage.prototype, "getItem").mockImplementation(deny);
    const write = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation((key, value) => {
      if (key === "collection-pending") return write.call(sessionStorage, key, value);
      deny();
    });
    const { read } =
      reason === "blocked named"
        ? await collectionBasket(null, undefined, "en", "/order/deli", "two")
        : await collectionBasket(null);
    await fillContact();
    await page.getByRole("button", { name: /Pay/ }).click();
    await expect.element(page.getByText("Request unsuccessful, please try again.")).toBeVisible();
    expect(read.mock.calls.some(([url]) => url === "/_order/api/orders")).toBe(false);
    const remove = vi.spyOn(Storage.prototype, "removeItem").mockImplementation(deny);
    await page.getByRole("button", { name: "Change Roast pepper" }).click();
    await page.getByRole("button", { name: "Decrease Roast pepper" }).click();
    await page.getByRole("button", { name: "Remove dish" }).click();
    remove.mockRestore();
    await expect
      .element(page.getByRole("button", { name: "Add Roast pepper" }), { timeout: 1000 })
      .toBeVisible();
  },
);

it("reports an offline time choice until the box confirms the new time", async () => {
  const { read } = await collectionBasket(null);
  await page.getByRole("button", { name: /^Collect / }).click();
  const live = read.getMockImplementation()!;
  read.mockRejectedValue(new TypeError("offline"));
  await page.getByRole("button", { name: "21:00" }).click();
  const failure = page.getByRole("alert").getByText("Request unsuccessful, please try again.");
  await expect.element(failure, { timeout: 1000 }).toBeVisible();
  expect(page.getByRole("button", { name: /Pay/ }).query()).toBeNull();
  read.mockImplementation(live);
  await page.getByRole("button", { name: /^Collect / }).click();
  await expect.element(failure).not.toBeInTheDocument();
  await expect
    .element(page.getByRole("button", { name: /Collect 21:00 · Lunch for guests/ }))
    .toBeVisible();
});

it("keeps the collection time when the guest closes the time sheet", async () => {
  await collectionBasket("2026-12-23T12:00:00.000Z");
  const time = page.getByRole("button", { name: /^Collect 21:00/ });
  const sheet = page.getByRole("dialog");
  await time.click();
  await expect.element(sheet).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(sheet).not.toBeInTheDocument();
  await time.click();
  await expect.element(sheet).toBeVisible();
});

it.each(["light", "dark"] as const)(
  "tints the two collection fields to match the %s menu",
  async (scheme) => {
    const { main } = await collectionBasket(null, scheme);
    const root = main.querySelector("customer-menu-page")!.shadowRoot!;
    for (const field of ["name", "email"]) {
      const box = root
        .querySelector(`wt-input[name="${field}"]`)!
        .shadowRoot!.querySelector('[part="field"]')!;
      const [red, green, blue] = getComputedStyle(box).backgroundColor.match(/\d+/g)!.map(Number);
      if (scheme === "light") {
        expect(red!).toBeGreaterThan(green!);
        expect(green!).toBeGreaterThan(blue!);
      } else {
        expect(green!).toBeGreaterThan(red!);
        expect(green!).toBeGreaterThan(blue!);
      }
    }
  },
);

it.each(["#e9e9e9", "#353535", "#e0e0e0", "#ffffff"])(
  "separates the field and its text on %s",
  (pageColor) => {
    const appearance =
      pageColor === "#ffffff" ? { pageColor, textColor: "#767676" } : { pageColor };
    const { tokens, scheme } = prepareMenuAppearance(WAITRON_DEFAULTS, appearance)!;
    const fill = tokens["--wt-color-field-fill"]!;
    expect(tokens["--wt-color-danger"]).toBe(WAITRON_DEFAULTS[scheme]["--wt-color-danger"]);
    expect.soft(contrastRatio(pageColor, fill)).toBeGreaterThan(1.1);
    expect(contrastRatio(tokens["--wt-color-field-value"]!, fill)).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(WAITRON_DEFAULTS[scheme]["--wt-color-danger"]!, fill),
    ).toBeGreaterThanOrEqual(4.5);
  },
);

it.each([
  ["ordering.not_open", 409, "Online orders are closed"],
  ["request.invalid", 400, "Order not accepted."],
] as const)("names a known collection refusal %s", async (code, statusCode, message) => {
  const { read, main } = await collectionBasket(null);
  await fillContact();
  const live = read.getMockImplementation()!;
  read.mockImplementation(async (url) =>
    url === "/_order/api/orders"
      ? Response.json({ error: { code, params: {} } }, { status: statusCode })
      : live(url),
  );
  const pay = page.getByRole("button", { name: /Pay.*6[.,]50/ });
  await pay.click();
  const root = main.querySelector("customer-menu-page")!.shadowRoot!;
  await expect.poll(() => root.textContent).toContain(message);
  if (statusCode === 409) expect(pay.query()).toBeNull();
});

it("keeps the basket and Pay after a collection refusal it has no words for", async () => {
  const { read, main } = await collectionBasket(null);
  await fillContact();
  const live = read.getMockImplementation()!;
  read.mockImplementation(async (url) =>
    url === "/_order/api/orders"
      ? Response.json({ error: { code: "order.unknown", params: {} } }, { status: 409 })
      : live(url),
  );
  const pay = page.getByRole("button", { name: /Pay.*6[.,]50/ });
  await pay.click();
  const root = main.querySelector("customer-menu-page")!.shadowRoot!;
  await expect.poll(() => root.textContent).toContain("Request unsuccessful, please try again.");
  await expect.element(pay).toBeEnabled();
  expect(root.querySelectorAll(".order-line")).toHaveLength(1);
});

const waitingOrder = {
  total: "6.50",
  dishes: [
    { name: "Roast pepper", choices: ["Hot"], quantity: 1, price: "4.50" },
    { name: "Bread", choices: [], quantity: 2, price: "2.00" },
  ],
  state: "waiting_for_payment",
  at: "2026-12-24T11:00:00Z",
  payBy: "2026-12-24T11:01:00Z",
};

function savedOrder(
  answer: (url: string, init?: RequestInit) => object,
  checkout?: { paymentId?: string; dishes?: string[] },
  language = "en",
) {
  atPath("/_order/collect");
  sessionStorage.setItem("collection-order-key", "private");
  if (checkout)
    sessionStorage.setItem(
      "collection-checkout",
      JSON.stringify({ orderKey: "private", expectedTotal: "6.50", ...checkout }),
    );
  onTestFinished(() => {
    for (const key of [
      "collection-order-key",
      "collection-checkout",
      "collection-menu-order",
      "collection-return",
      "collection-payment:own",
    ])
      sessionStorage.removeItem(key);
    vi.restoreAllMocks();
  });
  const read = vi.spyOn(window, "fetch").mockImplementation(async (url, init) => {
    const reply = answer(String(url), init);
    return reply instanceof Response ? reply : Response.json(reply);
  });
  const main = openMenu(
    "none",
    {},
    { ...menu, language, ordering: { edition: "lunch", maxQuantity: 4 } },
    undefined,
    undefined,
    { order: { place: "collect", label: "Collection" } },
  );
  const count = (url: string) => read.mock.calls.filter(([called]) => called === url).length;
  return { main, count };
}

it("offers the menu once a stopped payment's order can no longer be paid", async () => {
  savedOrder(
    (url) =>
      url === "/_order/api/order"
        ? { ...waitingOrder, at: "2026-12-24T11:01:00Z" }
        : { version: 1, state: "stopped", declined: false },
    { paymentId: "own" },
  );
  await expect.element(page.getByText("Payment cancelled")).toBeVisible();
  expect(page.getByRole("button", { name: /Pay/ }).query()).toBeNull();
  await page.getByRole("button", { name: "Back to menu" }).click();
  await expect.element(page.getByRole("button", { name: "Your order", exact: true })).toBeVisible();
  expect(sessionStorage.getItem("collection-menu-order")).toBe("private");
});

async function checkDeclinedOrder(main: HTMLElement) {
  await expect.element(page.getByText("Order from Deli")).toBeVisible();
  const details = main.querySelector("collection-details")!.shadowRoot!;
  expect(
    [...details.querySelectorAll(".order-line")].map((row) =>
      (row as HTMLElement).innerText.replace(/\s+/g, " ").trim(),
    ),
  ).toEqual(["Roast pepper × 1 Hot €4.50", "Bread × 2 €2.00"]);
  expect(
    [...details.querySelectorAll("strong.order-summary span:last-child")].map(
      (node) => node.textContent,
    ),
  ).toEqual(["€6.50"]);
}

it("describes the declined order separately from the menu action", async () => {
  const { main } = savedOrder(
    (url) =>
      url === "/_order/api/order"
        ? { ...waitingOrder, departmentName: "Deli" }
        : { version: 1, state: "waiting", declined: true },
    { paymentId: "own" },
    "es",
  );
  await expect.element(page.getByText(/Deli/)).toBeVisible();
  expect(main.textContent).not.toContain(
    guestMenuWords("es", "en").text.orderFromDepartment!.replace("{name}", "Deli"),
  );
});

it.each(["retry", "return"])(
  "a declined collection keeps its priced dishes on %s",
  async (mode) => {
    if (mode === "return") {
      sessionStorage.setItem("collection-return", "own");
      sessionStorage.setItem("collection-payment:own", "private");
    }
    const { main, count } = savedOrder(
      (url) =>
        url === "/_order/api/order"
          ? { ...waitingOrder, departmentName: "Deli" }
          : { version: 1, state: "waiting", declined: true },
      mode === "retry" ? { paymentId: "own" } : undefined,
    );
    await expect.element(page.getByText("The payment didn't go through")).toBeVisible();
    await checkDeclinedOrder(main);
    await expect
      .element(page.getByRole("button", { name: mode === "retry" ? /Pay.*6.50/ : "Back to menu" }))
      .toBeVisible();
    expect(count("/_order/api/payments")).toBe(0);
  },
);

it("keeps a declined order visible while trying again after a failed request", async () => {
  const { main } = savedOrder(
    (url) => {
      if (url === "/_order/api/order") return { ...waitingOrder, departmentName: "Deli" };
      if (url === "/_order/api/payments/own")
        return { version: 1, state: "waiting", declined: true };
      return new Response(null, { status: 503 });
    },
    { paymentId: "own" },
  );
  await page.getByRole("button", { name: /Pay.*6.50/ }).click();
  const again = page.getByRole("button", { name: "Try again" });
  await expect.element(again).toBeVisible();
  let release!: (response: Response) => void;
  vi.mocked(window.fetch).mockReturnValueOnce(
    new Promise<Response>((resolve) => (release = resolve)),
  );
  await again.click();
  try {
    expect(main.textContent).toContain("Order from Deli");
    await checkDeclinedOrder(main);
  } finally {
    release(new Response(null, { status: 503 }));
  }
});

it("shows the saved total and labels Pay with the amount sent when prices differ", async () => {
  let sent: string | undefined;
  const { main } = savedOrder(
    (url, init) => {
      if (url === "/_order/api/order")
        return { ...waitingOrder, departmentName: "Deli", total: "8.75" };
      if (url === "/_order/api/payments/own")
        return { version: 1, state: "waiting", declined: true };
      sent = JSON.parse(String(init?.body)).collection.expectedTotal;
      return new Response(null, { status: 503 });
    },
    { paymentId: "own", dishes: ["Roast pepper", "Bread"] },
  );
  await expect.element(page.getByText("The payment didn't go through")).toBeVisible();
  expect(main.querySelector(".collection-status div > span")?.textContent).toBe("€6.50");
  expect(main.textContent).toContain("Roast pepper");
  expect(main.textContent).toContain("Order from Deli");
  expect(main.querySelector("collection-details")).toBeNull();
  await page.getByRole("button", { name: /Pay.*6.50/ }).click();
  await expect.poll(() => sent).toBe("6.50");
});

it("a failed retry keeps the declined collection details", async () => {
  const { main } = savedOrder(
    (url) => {
      if (url === "/_order/api/order") return { ...waitingOrder, departmentName: "Deli" };
      if (url === "/_order/api/payments/own")
        return { version: 1, state: "waiting", declined: true };
      return Response.json(
        { error: { code: "invoice_delivery.email_unavailable", params: {} } },
        { status: 409 },
      );
    },
    { paymentId: "own" },
  );
  await page.getByRole("button", { name: /Pay.*6.50/ }).click();
  await expect.element(page.getByText("Receipt email is unavailable.")).toBeVisible();
  expect(main.textContent).toContain("Order from Deli");
  await checkDeclinedOrder(main);
});

it("says a returned payment was refunded when this tab has no checkout", async () => {
  sessionStorage.setItem("collection-return", "own");
  sessionStorage.setItem("collection-payment:own", "private");
  savedOrder((url) =>
    url === "/_order/api/order" ? waitingOrder : { version: 1, state: "refunded", declined: false },
  );
  await expect.element(page.getByText("Payment refunded")).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Back to menu" })).toBeVisible();
});

it("offers another try when the box refuses a payment for a reason without words", async () => {
  const { count } = savedOrder((url) => {
    if (url === "/_order/api/order") return waitingOrder;
    return Response.json({ error: { code: "bill.closed", params: {} } }, { status: 409 });
  }, {});
  await expect.element(page.getByText("Request unsuccessful, please try again.")).toBeVisible();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect.poll(() => count("/_order/api/payments")).toBe(2);
});

it("shows another tab's open payment instead of starting a second one", async () => {
  localStorage.setItem("collection-active-payment", "other");
  const { main, count } = savedOrder(
    (url) =>
      url === "/_order/api/order"
        ? waitingOrder
        : { version: 1, state: "waiting", declined: false },
    {},
  );
  await expect.poll(() => main.querySelector(".payment-return")).not.toBeNull();
  expect(main.textContent).toContain("Waiting for payment");
  expect(main.querySelector("h2")).toBeNull();
  expect(count("/_order/api/payments")).toBe(0);
});

it("stops a payment once when Menu is pressed twice", async () => {
  let stopped = false;
  const { main, count } = savedOrder(
    (url) => {
      if (url === "/_order/api/order") return stopped ? { state: "cancelled" } : waitingOrder;
      if (!url.endsWith("/stop"))
        return { version: 1, state: stopped ? "stopped" : "waiting", declined: !stopped };
      stopped = true;
      return { payment: { paymentId: "own", state: "stopped", declined: false, payUrl: null } };
    },
    { paymentId: "own" },
  );
  await expect.element(page.getByText("The payment didn't go through")).toBeVisible();
  const leave = main.querySelector<HTMLElement>("wt-button[icon=chevron-left]")!;
  leave.click();
  leave.click();
  await expect.poll(() => main.querySelector(".collection-status")).toBeNull();
  expect(count("/_order/api/payments/own/stop")).toBe(1);
});

it.each(["unknown state", "unreadable opening times"])(
  "keeps the way back to an order with an %s",
  async (problem) => {
    let recovered = false;
    savedOrder((url) => {
      if (url === "/_order/api/live/collect")
        return recovered || problem === "unknown state"
          ? { timeZone: "Asia/Tokyo" }
          : new Response("Busy", { status: 503 });
      return {
        state: problem === "unknown state" && !recovered ? "resting" : "received",
        number: 24,
        readyAt: "2026-12-23T12:00:00Z",
        venue: { name: "Cafe", address: "Hill" },
        total: "5.00",
        dishes: [{ name: "Soup", choices: [], quantity: 1, price: "5.00" }],
        paid: "5.00",
      };
    });
    await expect.element(page.getByText("Order status unavailable")).toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "Back to menu" }), { timeout: 3000 })
      .toBeVisible();
    expect(sessionStorage.getItem("collection-order-key")).toBe("private");
    recovered = true;
    document.dispatchEvent(new Event("visibilitychange"));
    await expect.element(page.getByText("Ready at 21:00")).toBeVisible();
  },
);

it("keeps the basket locked until Menu gets a confirmed stop", async () => {
  const { read, main } = await collectionBasket(null);
  await fillContact();
  const respond = read.getMockImplementation()!;
  const paymentId = crypto.randomUUID();
  const endpoint = "/_order/api/payments/" + paymentId;
  onTestFinished(() => sessionStorage.removeItem("collection-payment:" + paymentId));
  let state = "waiting";
  read.mockImplementation(async (url, init) => {
    if (url === "/_order/api/orders") return Response.json({ orderKey: "private" });
    if (url === "/_order/api/order") return Response.json(waitingOrder);
    if (url === "/_order/api/payments" || url === endpoint + "/stop")
      return Response.json({ payment: { paymentId, state, declined: true, payUrl: "#en/card" } });
    if (url === endpoint) return Response.json({ version: 1, state, declined: true });
    return respond(url, init);
  });
  await page.getByRole("button", { name: /Pay.*6/ }).click();
  await expect.poll(() => location.hash).toBe("#en/card");
  history.replaceState(null, "", "/_order/collect");
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  mountCustomerMenu(document);
  await expect.element(page.getByText("The payment didn't go through")).toBeVisible();
  expect.soft(document.activeElement?.textContent).toBe("Your order");
  expect(main.textContent).not.toContain("Waiting for payment");
  await userEvent.keyboard("{Shift}");
  expect(getComputedStyle(document.activeElement!).outlineStyle).toBe("none");
  await page.getByRole("button", { name: /Pay.*6.50/ }).click();
  await expect.poll(() => location.hash).toBe("#en/card");
  const spinner = () => main.querySelector("wt-foot-button-bar wt-button[loading]");
  expect.soft(spinner()).not.toBeNull();
  const checks = () => read.mock.calls.filter(([url]) => url === endpoint).length;
  const before = checks();
  await vi.advanceTimersByTimeAsync(10000);
  expect(checks()).toBe(before + 1);
  expect.soft(spinner()).not.toBeNull();
  expect.soft(main.textContent).not.toContain("The payment didn't go through");
  history.replaceState(null, "", "/_order/collect");
  window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.element(page.getByText("The payment didn't go through")).toBeVisible();
  await expect.element(page.getByText("Roast pepper × 1")).toBeVisible();
  expect(main.textContent).not.toContain("Collect from");
  expect(main.textContent).not.toContain("Order from");
  await expect.element(page.getByRole("button", { name: /Pay.*6.50/ })).toBeVisible();
  await expect.element(page.getByRole("textbox", { name: /Name/ })).toHaveValue("Sam");
  const menuButton = main.querySelector<HTMLElement>("wt-button[icon=chevron-left]")!;
  menuButton.focus();
  menuButton.click();
  await Promise.resolve();
  expect(document.activeElement).toBe(menuButton);
  expect(menuButton.hasAttribute("loading")).toBe(true);
  await expect.poll(() => read.mock.calls.some(([url]) => url === endpoint)).toBe(true);
  await expect.poll(() => main.textContent).toContain("Waiting for payment");
  expect(page.getByRole("button", { name: /Try again|Pay|View order/ }).query()).toBeNull();
  mountCustomerMenu(document);
  await expect.poll(() => main.textContent).toContain("Waiting for payment");
  expect(main.querySelector("wt-button[icon=chevron-left]")).toBeTruthy();
  state = "stopped";
  document.dispatchEvent(new Event("visibilitychange"));
  await page.getByRole("button", { name: /View order/ }).click();
  await expect.element(page.getByRole("button", { name: /Pay.*6/ })).toBeVisible();
  await expect.element(page.getByRole("textbox", { name: /Name/ })).toHaveValue("Sam");
  await expect.element(page.getByRole("textbox", { name: /Email/ })).toHaveValue("sam@example.org");
});

const leaving = ["leave delayed", "leave", "leave unavailable", "leave changed"];
it.each([...leaving, "stopped", "expired", "paid", "waiting", "pending stop", "pending retry"])(
  "checks the order during checkout (%s)",
  async (outcome) => {
    atPath("/_order/collect");
    const paymentId = crypto.randomUUID();
    const submissionId = crypto.randomUUID();
    const endpoint = "/_order/api/payments/" + paymentId;
    sessionStorage.setItem("collection-order-key", "private");
    sessionStorage.setItem(
      "collection-checkout",
      JSON.stringify({
        orderKey: "private",
        expectedTotal: "6.50",
        paymentId,
        submissionId,
      }),
    );
    onTestFinished(() => {
      sessionStorage.removeItem("collection-order-key");
      sessionStorage.removeItem("collection-checkout");
      vi.restoreAllMocks();
    });
    let pressed = false;
    let stops = 0;
    const read = vi.spyOn(window, "fetch").mockImplementation(async (url) => {
      const state =
        outcome === "stopped" ||
        (outcome.startsWith("leave") && (outcome !== "leave delayed" || stops > 0))
          ? "stopped"
          : !pressed
            ? "waiting"
            : outcome === "expired"
              ? "stopped"
              : outcome;
      if (url === endpoint)
        return Response.json({
          version: 1,
          state,
          declined: !pressed && !outcome.startsWith("pending"),
        });
      if (url === "/_order/api/payments" && outcome === "leave changed")
        return Response.json(
          { error: { code: "payment.amount_changed", params: { toBill: "8.75", owed: "8.75" } } },
          { status: 409 },
        );
      if (url === endpoint + "/stop") {
        stops++;
        if (outcome === "leave delayed" && stops === 1)
          return Response.json({
            payment: { paymentId, state: "waiting", declined: false, payUrl: null },
          });
        if (outcome === "leave unavailable") return Response.json({}, { status: 503 });
        pressed = true;
        return Response.json({
          payment: {
            paymentId,
            state: outcome === "expired" || outcome.startsWith("leave") ? "stopped" : outcome,
            declined: false,
            payUrl: null,
          },
        });
      }
      if (url === "/_order/api/order")
        return Response.json(
          pressed && (outcome === "expired" || outcome.startsWith("leave"))
            ? { state: outcome.startsWith("leave") ? "cancelled" : "expired" }
            : waitingOrder,
        );
      return Response.json({}, { status: 503 });
    });
    const main = openMenu(
      "none",
      {},
      { ...menu, ordering: { edition: "lunch", maxQuantity: 4 } },
      undefined,
      undefined,
      { order: { place: "collect", label: "Collection" } },
    );
    if (outcome.startsWith("pending")) {
      const retry = outcome === "pending retry";
      await expect.element(page.getByRole("button", { name: "Try again" })).toBeVisible();
      const action = main.querySelector<HTMLElement>(
        retry ? "wt-button[variant=primary]" : "wt-button:not([variant=primary])",
      )!;
      action.focus();
      expect(document.activeElement).toBe(action);
      action.click();
      await Promise.resolve();
      expect.soft(action.hasAttribute("loading")).toBe(true);
      expect(document.activeElement === action).toBe(true);
      await expect
        .poll(() =>
          read.mock.calls.some(
            ([url]) => url === (retry ? "/_order/api/payments" : endpoint + "/stop"),
          ),
        )
        .toBe(true);
      return;
    }
    if (outcome.startsWith("leave")) {
      await expect.element(page.getByRole("button", { name: /Pay.*6/ })).toBeVisible();
      if (outcome === "leave changed") {
        await page.getByRole("button", { name: /Pay.*6/ }).click();
        await expect.element(page.getByRole("button", { name: /Pay.*8.75/ })).toBeVisible();
        expect(main.textContent).toContain("The total has changed to");
      }
      expect(read.mock.calls.some(([url]) => url === endpoint + "/stop")).toBe(false);
      await page.getByRole("button", { name: "Menu", exact: true }).click();
      expect(read).toHaveBeenCalledWith(
        endpoint + "/stop",
        expect.objectContaining({ body: JSON.stringify({ leave: true }) }),
      );
      if (outcome === "leave unavailable") {
        await expect.poll(() => main.textContent).toContain("Request unsuccessful");
        const menuButton = page.getByRole("button", { name: "Menu", exact: true });
        await menuButton.click();
        await expect.poll(() => main.textContent).toContain("Request unsuccessful");
        await expect.element(menuButton).toBeVisible();
        expect(stops).toBe(2);
        expect(page.getByRole("button", { name: /Pay.*6.50/ }).query()).not.toBeNull();
        expect(sessionStorage.getItem("collection-order-key")).toBe("private");
        expect(main.textContent).not.toContain("Waiting for payment");
        return;
      }
      await expect.poll(() => sessionStorage.getItem("collection-order-key")).toBeNull();
      if (outcome === "leave delayed") expect(stops).toBe(2);
      return;
    }
    if (outcome !== "stopped") {
      await expect
        .poll(() => main.textContent, { timeout: 1000 })
        .toContain("The payment didn't go through");
      expect(page.getByRole("button", { name: "Back to menu" }).query()).toBeNull();
      await page.getByRole("button", { name: "Menu", exact: true }).click();
      await expect.poll(() => main.textContent).not.toContain("The payment didn't go through");
      expect(read).toHaveBeenCalledWith(endpoint + "/stop", {
        method: "POST",
        signal: expect.any(AbortSignal),
        body: JSON.stringify({ leave: true }),
        headers: { Authorization: "Bearer private", "Content-Type": "application/json" },
      });
    }
    const pay = page.getByRole("button", { name: /Pay.*6/ });
    if (outcome === "stopped") {
      sessionStorage.setItem("collection-return", paymentId);
      sessionStorage.setItem("collection-payment:" + paymentId, "private");
      onTestFinished(() => {
        sessionStorage.removeItem("collection-return");
        sessionStorage.removeItem("collection-payment:" + paymentId);
      });
      await expect.element(pay).toBeVisible();
      expect(main.querySelector("h2")?.textContent).toBe("Your order");
      expect(main.querySelector(".retry-time ~ div span")?.textContent).toContain("6.50");
      expect(main.querySelector("[role=alert], [role=status]")).toBeNull();
      await pay.click();
      const request = await vi.waitFor(() => {
        const sent = read.mock.calls.find(([url]) => url === "/_order/api/payments");
        expect(sent).toBeDefined();
        return sent;
      });
      await expect.element(page.getByRole("button", { name: "Try again" })).toBeVisible();
      mountCustomerMenu(document);
      await expect
        .poll(() => read.mock.calls.filter(([url]) => url === "/_order/api/payments").length, {
          timeout: 1000,
        })
        .toBe(2);
      expect(read.mock.calls.filter(([url]) => url === "/_order/api/payments")[1]![1]!.body).toBe(
        request![1]!.body,
      );
      expect(JSON.parse(request![1]!.body as string)).toEqual({
        submissionId: expect.not.stringMatching(submissionId),
        collection: { expectedTotal: "6.50" },
      });
    } else {
      await expect
        .poll(() => main.textContent)
        .toContain(
          outcome === "expired"
            ? "Order expired"
            : outcome === "paid"
              ? "Payment received"
              : "Waiting for payment",
        );
      expect(pay.query()).toBeNull();
      expect(read.mock.calls.some(([url]) => url === "/_order/api/payments")).toBe(false);
    }
  },
);

it.each([
  ["payment.amount_changed", { toBill: "8.75", owed: "8.75" }, "The total has changed to"],
  ["order.not_payable", { state: "paid" }, "Payment received"],
  ["order.not_payable", { state: "cancelled" }, "Order cancelled"],
  ["order.not_payable", { state: "expired" }, "Order expired"],
  ["copied_bill.unanswered", {}, "Payment unconfirmed"],
  ["invoice_delivery.email_unavailable", {}, "Receipt email is unavailable"],
  ["submission.id_reused", {}, "Request unsuccessful"],
  ["payment.in_progress", { paymentId: "other" }, "The payment didn't go through"],
] as const)("handles checkout refusal %s %j", async (code, params, message) => {
  const posts: { submissionId: string; collection: { expectedTotal: string } }[] = [];
  const { main } = savedOrder((url, init) => {
    if (url === "/_order/api/order") return { ...waitingOrder, departmentName: "Deli" };
    if (url === "/_order/api/payments/other")
      return { version: 1, state: "waiting", declined: true };
    if (url === "/_order/api/payments") {
      posts.push(JSON.parse(init!.body as string));
      return Response.json({ error: { code, params } }, { status: 409 });
    }
    return Response.json({}, { status: 503 });
  }, {});
  await expect.poll(() => main.textContent, { timeout: 1000 }).toContain(message);
  if (code === "invoice_delivery.email_unavailable")
    expect(
      Array.from(main.querySelectorAll("[role=alert]"), (line) => line.textContent?.trim()),
    ).toEqual(["The payment didn't go through", "Receipt email is unavailable."]);
  if (code === "payment.in_progress" || code === "invoice_delivery.email_unavailable")
    await checkDeclinedOrder(main);
  expect(posts).toHaveLength(1);
  if (code === "payment.in_progress")
    expect(localStorage.getItem("collection-active-payment")).toBe("other");
  expect(page.getByRole("button", { name: "Try again" }).query()).toBeNull();
  if (code === "invoice_delivery.email_unavailable" || code === "submission.id_reused") {
    await page.getByRole("button", { name: "Menu", exact: true }).click({ timeout: 1000 });
    expect(sessionStorage.getItem("collection-order-key")).toBeNull();
    return;
  }
  if (code !== "payment.amount_changed")
    expect(page.getByRole("button", { name: "Menu", exact: true }).query()).toBeNull();
  if (code === "payment.amount_changed") {
    await expect.element(page.getByRole("button", { name: "Menu", exact: true })).toBeVisible();
    expect(main.querySelector("[role=alert]")?.textContent ?? main.textContent).toContain("8.75");
    expect(main.querySelector(".retry-time ~ div span")?.textContent).toContain("8.75");
    await page.getByRole("button", { name: /Pay.*8.75/ }).click();
    await expect.poll(() => posts[1]?.collection).toEqual({ expectedTotal: "8.75" });
    expect(posts[1]?.submissionId).not.toBe(posts[0]?.submissionId);
  }
});

it.each(["missing", "different", "matching", "cancelled", "unknown version"])(
  "handles a provider return with %s payment link",
  async (kind) => {
    const id = crypto.randomUUID();
    atPath("/_order/back/" + id + "?state=paid&paymentId=other");
    const link = "collection-payment:" + (kind === "different" ? "other" : id);
    if (kind === "matching" || kind === "different") sessionStorage.setItem(link, "private");
    if (kind === "matching") sessionStorage.setItem("collection-language:" + id, "es");
    let destination: string | undefined;
    const navigate = (event: Event) => {
      event.preventDefault();
      destination = (event as Event & { destination: { url: string } }).destination.url;
    };
    const navigation = (window as Window & { navigation: EventTarget }).navigation;
    navigation.addEventListener("navigate", navigate);
    onTestFinished(() => {
      navigation.removeEventListener("navigate", navigate);
      sessionStorage.removeItem(link);
      sessionStorage.removeItem("collection-language:" + id);
      sessionStorage.removeItem("collection-return");
      sessionStorage.removeItem("collection-order-key");
      vi.restoreAllMocks();
    });
    const read = vi.spyOn(window, "fetch").mockImplementation(async () =>
      Response.json({
        version: kind === "unknown version" ? 2 : 1,
        state: kind === "cancelled" ? "stopped" : "waiting",
        declined: true,
      }),
    );
    document.body.insertAdjacentHTML(
      "beforeend",
      '<script id="customer-menu-data" type="application/json"></script><main id="customer-menu"></main>',
    );
    document.getElementById("customer-menu-data")!.textContent = JSON.stringify({
      payment: { paymentId: id, state: "starting", declined: false },
      ...(kind !== "unknown version" && {
        venue: {
          menu: { ...menu, name: "Sunny terrace" },
          defaultLanguage: "en",
          photos: "none",
          photoUrls: {},
          appearance: { scheme: "dark", tokens: {} },
        },
      }),
    });
    mountCustomerMenu(document);
    if (kind === "matching") {
      expect(destination).toBe(location.origin + "/_order/collect#es");
      expect(sessionStorage.getItem("collection-return")).toBe(id);
      expect(sessionStorage.getItem("collection-order-key")).toBe("private");
      return;
    }
    const main = document.querySelector("main#customer-menu")!;
    await vi.waitFor(() =>
      expect(main.textContent).toContain(
        kind === "unknown version"
          ? "Order status unavailable"
          : kind === "cancelled"
            ? "Payment cancelled"
            : "The payment didn't go through",
      ),
    );
    expect(read.mock.calls.map(([url]) => url)).toEqual(["/_order/api/payments/" + id]);
    if (kind !== "unknown version") {
      await expect
        .element(page.getByRole("heading", { name: "Sunny terrace" }), { timeout: 500 })
        .toBeVisible();
      expect(document.title).toBe("Sunny terrace");
      expect(document.documentElement.style.colorScheme).toBe("dark");
      const back = page.getByRole("button", { name: "Back to menu" });
      if (kind === "cancelled") {
        await back.click();
        expect(destination).toBe(location.origin + "/_order/collect");
      } else expect(back.query()).toBeNull();
    }
    expect(main.textContent).not.toContain("Payment received");
    expect(main.textContent).not.toContain("Waiting for payment");
  },
);

it.each([401, 410])("shows only payment status on a provider return after %i", async (code) => {
  atPath("/_order/collect");
  sessionStorage.setItem("collection-order-key", "private");
  sessionStorage.setItem("collection-payment:one", "private");
  sessionStorage.setItem("collection-return", "one");
  onTestFinished(() => {
    sessionStorage.removeItem("collection-order-key");
    sessionStorage.removeItem("collection-payment:one");
    sessionStorage.removeItem("collection-return");
    sessionStorage.removeItem("collection-menu-order");
    vi.restoreAllMocks();
  });
  vi.spyOn(window, "fetch").mockImplementation(async (url) =>
    url === "/_order/api/payments/one"
      ? Response.json({ version: 1, state: "paid", declined: false })
      : new Response(null, { status: code }),
  );
  const main = openMenu(
    "none",
    {},
    { ...menu, ordering: { edition: "lunch", maxQuantity: 4 } },
    undefined,
    undefined,
    { order: { place: "collect", label: "Collection" } },
  );
  await vi.waitFor(() => expect(main.textContent).toContain("Payment received"));
  expect(main.querySelector("h2")).toBeNull();
  await page.getByRole("button", { name: "Back to menu" }).click();
  expect(sessionStorage.getItem("collection-menu-order")).toBe("private");
});

it("fills a new basket from the last paid order but keeps a changed email", async () => {
  localStorage.setItem(
    "collection-last",
    JSON.stringify({ name: "Sam", email: "sam@example.org", entries: [] }),
  );
  onTestFinished(() => localStorage.removeItem("collection-last"));
  await collectionBasket(null);
  await expect.element(page.getByRole("textbox", { name: /^Name/ })).toHaveValue("Sam");
  const email = page.getByRole("textbox", { name: /Email/ });
  await expect.element(email).toHaveValue("sam@example.org");
  await email.fill("other@example.org");
  mountCustomerMenu(document);
  await page.getByRole("button", { name: /View order/ }).click();
  await expect.element(email).toHaveValue("other@example.org");
});

it("repeats only a paid collection for review at today's price without submitting it", async () => {
  const { read, main } = await collectionBasket(null);
  onTestFinished(() => localStorage.removeItem("collection-last"));
  await fillContact();
  const live = {
    timeZone: "Asia/Tokyo",
    ordering: { state: "open" },
    soldOut: { products: [], optionLabels: [] },
    now: { readyAt: "2026-12-23T12:00:00Z", menuVersionId: "lunch" },
    times: [],
  };
  let paid = false;
  read.mockImplementation(async (url) =>
    Response.json(
      url === "/_order/api/orders"
        ? { orderKey: "private" }
        : url === "/_order/api/order"
          ? paid
            ? {
                state: "received",
                number: 24,
                readyAt: live.now.readyAt,
                venue: { name: "Cafe", address: "Hill Road" },
                total: "6.50",
                dishes: [{ name: "Soup", choices: [], quantity: 1, price: "6.50" }],
                paid: "6.50",
              }
            : { state: "expired" }
          : live,
    ),
  );
  await page.getByRole("button", { name: /Pay/ }).click();
  await expect.element(page.getByText("Order expired")).toBeVisible();
  expect(localStorage.getItem("collection-last")).toBeNull();
  paid = true;
  mountCustomerMenu(document);
  await expect.element(page.getByText("Ready at 21:00")).toBeVisible();
  expect(Object.keys(JSON.parse(localStorage.getItem("collection-last") ?? "{}")).sort()).toEqual([
    "email",
    "entries",
    "name",
  ]);
  sessionStorage.removeItem("collection-order-key");
  const data = document.getElementById("customer-menu-data")!;
  data.textContent = data.textContent!.replaceAll("6.50", "8.00");
  read.mockClear();
  mountCustomerMenu(document);
  const again = page.getByRole("button", { name: /Order again.*Roast pepper.*8[.,]00/ });
  await expect.element(again).toBeVisible();
  await again.click();
  await expect.element(page.getByRole("button", { name: /Pay.*8[.,]00/ })).toBeVisible();
  expect(page.getByRole("textbox", { name: /^Name/ }).element()).toHaveValue("Sam");
  expect(page.getByRole("textbox", { name: /Email/ }).element()).toHaveValue("sam@example.org");
  expect(
    main.querySelector("customer-menu-page")!.shadowRoot!.querySelectorAll(".order-line"),
  ).toHaveLength(1);
  for (const [url, init] of read.mock.calls) {
    expect(url).toBe("/_order/api/live/collect");
    expect(init?.method ?? "GET").toBe("GET");
  }
});

it.each([false, true])(
  "mentions removed dishes once when reviewing the remaining dishes (all sold %s)",
  async (allSold) => {
    atPath("/_order/collect");
    const entry = { offer: "roast", count: 2, picks: { answers: {}, extras: {} } };
    localStorage.setItem(
      "collection-last",
      JSON.stringify({
        name: "Sam",
        email: "sam@example.org",
        entries: [
          entry,
          { set: "changed", picks: [] },
          { ...entry, offer: "gone" },
          { ...entry, offer: "sold" },
        ],
      }),
    );
    onTestFinished(() => {
      localStorage.removeItem("collection-last");
      sessionStorage.removeItem(JSON.stringify(["guest-basket", location.pathname, "lunch"]));
      vi.restoreAllMocks();
    });
    vi.spyOn(window, "fetch").mockImplementation(async () =>
      Response.json({
        timeZone: "Asia/Tokyo",
        ordering: { state: "open" },
        soldOut: { products: allSold ? ["pepper", "onion"] : ["onion"], optionLabels: [] },
        now: { readyAt: "2026-12-23T12:00:00Z", menuVersionId: "lunch" },
        times: [],
      }),
    );
    const dish = { ...shareableDish, counted: true, productId: "pepper", menuItemId: "roast" };
    openMenu(
      "none",
      {},
      {
        ...menu,
        members: [
          dish,
          { ...setMenu, setMenuId: "changed" },
          { ...dish, name: "Onion", productId: "onion", menuItemId: "sold" },
        ],
        ordering: { edition: "lunch", maxQuantity: 4 },
      },
      undefined,
      undefined,
      { order: { place: "collect", label: "Collection" } },
    );
    await expect.element(page.getByText("Onion", { exact: true })).toBeVisible();
    const again = page.getByRole("button", { name: /Order again/ });
    if (allSold) {
      await expect.element(page.getByText("Sold out").first()).toBeVisible();
      expect(again.query()).toBeNull();
      return;
    }
    await expect.element(again).toMatchTextContent(/Roast pepper × 2.*13[.,]00/);
    for (const label of again.element().querySelectorAll("strong"))
      expect(getComputedStyle(label).fontSize).toBe("16px");
    await again.click();
    const notice = page.getByText("Some dishes are no longer available.");
    await expect.element(notice).toBeVisible();
    expect(page.getByRole("button", { name: /Pay.*13[.,]00/ }).query()).toBeTruthy();
    await page.getByRole("button", { name: "Back to menu" }).click();
    await expect.element(page.getByRole("button", { name: /View order/ })).toBeVisible();
    expect(notice.query()).toBeNull();
  },
);

it("offers no repeat when the saved order cannot be read in full", async () => {
  const picks = { answers: {}, extras: {} };
  localStorage.setItem(
    "collection-last",
    JSON.stringify({
      name: "Sam",
      email: "sam@example.org",
      entries: [
        { offer: "roast", count: 1, picks },
        { offer: "chips", count: 1, picks: { extras: {} } },
      ],
    }),
  );
  onTestFinished(() => localStorage.removeItem("collection-last"));
  const { read } = await collectionBasket(null);
  const data = document.getElementById("customer-menu-data")!;
  const snapshot = JSON.parse(data.textContent!);
  const sauce = {
    kind: "options",
    listId: "sauce",
    name: "Sauce",
    labels: ["Aioli"],
    labelIds: ["aioli"],
    defaultLabelId: "aioli",
  };
  snapshot.menu.members.push({
    ...snapshot.menu.members[0],
    name: "Chips",
    productId: "chips",
    menuItemId: "chips",
    modifiers: [sauce],
  });
  data.textContent = JSON.stringify(snapshot);
  sessionStorage.removeItem(JSON.stringify(["guest-basket", location.pathname, "lunch"]));
  read.mockClear();
  mountCustomerMenu(document);
  await expect.element(page.getByRole("button", { name: /^Collect / })).toBeVisible();
  await expect.element(page.getByText("Chips", { exact: true })).toBeVisible();
  expect(page.getByRole("button", { name: /Order again/ }).query()).toBeNull();
});

it("opens an emailed order in a fresh tab and removes the key before reading it", async () => {
  const key = "a".repeat(22) + "." + "b".repeat(43);
  atPath("/_order/o/" + key + "?key=other#en");
  expect(sessionStorage.getItem("collection-order-key")).toBeNull();
  onTestFinished(() => {
    sessionStorage.removeItem("collection-order-key");
    vi.restoreAllMocks();
  });
  const addresses: string[] = [];
  const read = vi.spyOn(window, "fetch").mockImplementation(async (url) => {
    addresses.push(location.pathname);
    if (url === "/_order/api/live/collect") return Response.json({ timeZone: "Asia/Tokyo" });
    return Response.json({
      state: "received",
      number: 24,
      readyAt: "2026-12-23T12:00:00Z",
      venue: { name: "Cafe", address: "Hill" },
      total: "5.00",
      dishes: [{ name: "Soup", choices: [], quantity: 1, price: "5.00" }],
      paid: "5.00",
    });
  });
  openMenu(
    "none",
    {},
    { ...menu, ordering: { edition: "lunch", maxQuantity: 4 } },
    undefined,
    undefined,
    { order: { place: "collect", label: "Collection" } },
  );
  expect(location.pathname + location.search + location.hash).toBe("/_order/collect#en");
  expect(sessionStorage.getItem("collection-order-key")).toBe(key);
  await expect.element(page.getByText("Ready at 21:00")).toBeVisible();
  expect(new Set(addresses)).toEqual(new Set(["/_order/collect"]));
  expect(
    new Headers(read.mock.calls.find(([url]) => url === "/_order/api/order")?.[1]?.headers).get(
      "Authorization",
    ),
  ).toBe("Bearer " + key);
});

it("opens only public payment status in another collection tab while the bank is checking", async () => {
  atPath("/_order/collect");
  const id = crypto.randomUUID();
  localStorage.setItem("collection-active-payment", id);
  sessionStorage.setItem("collection-menu-order", "previous");
  onTestFinished(() => sessionStorage.removeItem("collection-menu-order"));
  onTestFinished(() => {
    vi.restoreAllMocks();
  });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const read = vi
    .spyOn(window, "fetch")
    .mockImplementationOnce(
      () => new Promise((resolve) => setTimeout(() => resolve(Response.error()), 500)),
    )
    .mockImplementationOnce(
      () =>
        new Promise((resolve) =>
          setTimeout(
            () => resolve(Response.json({ version: 1, state: "waiting", declined: false })),
            500,
          ),
        ),
    )
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(Response.json({ version: 1, state: "stopped", declined: false }));
  const main = openMenu(
    "none",
    {},
    { ...menu, ordering: { edition: "lunch", maxQuantity: 4 } },
    undefined,
    undefined,
    { order: { place: "collect", label: "Collection" } },
  );
  await vi.advanceTimersByTimeAsync(300);
  expect.soft(main.querySelector("customer-menu-page wt-placeholder")).toBeTruthy();
  await vi.advanceTimersByTimeAsync(200);
  expect(main.textContent).toContain("Order status unavailable");
  const message = main.querySelector("customer-menu-page [role=status]");
  expect.soft(message).toBeTruthy();
  await vi.advanceTimersByTimeAsync(2300);
  expect.soft(message?.isConnected).toBe(true);
  expect.soft(main.textContent).toContain("Order status unavailable");
  await vi.advanceTimersByTimeAsync(200);
  await expect.poll(() => main.textContent).toContain("Waiting for payment");
  expect(main.querySelector("customer-menu-page")).toBeTruthy();
  expect(main.querySelector("customer-menu-page")!.shadowRoot!.querySelector(".dish")).toBeNull();
  await vi.advanceTimersByTimeAsync(10000);
  expect(main.textContent).toContain("Order status unavailable");
  await vi.advanceTimersByTimeAsync(10000);
  await expect
    .poll(() => main.querySelector("wt-foot-button-bar wt-button")?.textContent)
    .toBe("Back to menu");
  expect(read.mock.calls.map(([url]) => url)).toEqual(Array(4).fill("/_order/api/payments/" + id));
});

it("opens the menu after another tab closed while starting its payment", async () => {
  localStorage.setItem("collection-starting", "1");
  onTestFinished(() => localStorage.removeItem("collection-starting"));
  await collectionBasket(null);
  expect(localStorage.getItem("collection-starting")).toBeNull();
});

it("leaves a newer page alone when an older payment check answers, and stops checking once removed", async () => {
  atPath("/_order/collect");
  localStorage.setItem("collection-active-payment", "other");
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  onTestFinished(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  const replies: ((response: Response) => void)[] = [];
  const read = vi
    .spyOn(window, "fetch")
    .mockImplementation(() => new Promise((resolve) => replies.push(resolve)));
  const main = openMenu(
    "none",
    {},
    { ...menu, ordering: { edition: "lunch", maxQuantity: 4 } },
    undefined,
    undefined,
    { order: { place: "collect", label: "Collection" } },
  );
  mountCustomerMenu(document);
  const newer = main.querySelector("customer-menu-page");
  await expect.poll(() => replies.length).toBe(2);
  const older = Response.json({ version: 1, state: "waiting", declined: false });
  replies[0]!(older);
  await expect.poll(() => older.bodyUsed).toBe(true);
  await vi.advanceTimersByTimeAsync(100);
  expect(main.querySelector("customer-menu-page")).toBe(newer);
  replies[1]!(new Response("{}", { status: 503 }));
  await expect.poll(() => main.textContent).toContain("Order status unavailable");
  main.remove();
  await vi.advanceTimersByTimeAsync(2000);
  expect(read).toHaveBeenCalledTimes(2);
});

function collectionRows(main: ParentNode) {
  return main.querySelector("collection-details")?.shadowRoot;
}

function returnsOnOrder(main: ParentNode) {
  return [...(collectionRows(main)?.querySelectorAll("wt-menu-row") ?? [])]
    .slice(1)
    .map((row) => [row.label, row.value]);
}

const pick = (menuItemId: string) => ({ menuItemId, options: [], extras: [] });
const dish = (id: string, quantity = 1) => ({ quantity, setMenuId: null, picks: [pick(id)] });

it("clears the entire changed basket after paying for everything except sold-out eggs", async () => {
  const { main, read, live } = await twoMenus(true);
  const draft = JSON.stringify(["guest-basket", "/_order/collect", "lunch"]);
  const mark = "collection-changed:" + draft;
  onTestFinished(() => {
    for (const key of [mark, "collection-order-key", "collection-checkout", "collection-pending"])
      sessionStorage.removeItem(key);
    localStorage.removeItem("collection-last");
  });
  await readyToOrder();
  Object.assign(live.soldOut, { products: ["eggs"] });
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.element(page.getByText("Sold out").first()).toBeVisible();
  read.mockResolvedValueOnce(
    Response.json({ lines: [{ key: "0", price: "6.50" }], differences: [] }),
  );
  main.querySelector("customer-menu-page")!.showBasket([dish("roast"), dish("eggs")]);
  await expect.element(page.getByText("Nothing is ordered until you pay.")).toBeVisible();
  await fillContact();
  read.mockImplementation(async (url) =>
    Response.json(url === "/_order/api/orders" ? { orderKey: "paid-rest" } : live),
  );
  await page.getByRole("button", { name: /Pay.*6.50/ }).click();
  await expect.poll(() => sessionStorage.getItem("collection-order-key")).toBe("paid-rest");
  rememberPaidCollection("paid-rest");
  expect(JSON.parse(localStorage.getItem("collection-last")!).entries).toHaveLength(1);
  expect(sessionStorage.getItem(draft)).toBeNull();
  expect(sessionStorage.getItem(mark)).toBeNull();
});

it("merges returned collection dishes into the draft without replacing cuts or set courses", async () => {
  const { main, read } = await twoMenus();
  await page.getByRole("button", { name: "Add Roast pepper" }).click();
  const customer = main.querySelector("customer-menu-page")!;
  const choice = {
    ...shareableDish,
    variantId: null,
    price: "0.00",
    countsAsCourseId: "side",
    productId: "peas",
    menuItemId: "peas",
    name: "Peas",
  };
  const course = { count: 2, courses: ["Side"], courseIds: ["side"], choices: [choice] };
  customer.menu = {
    ...customer.menu!,
    members: [
      ...customer.menu!.members,
      {
        ...setMenu,
        setMenuId: "two",
        lines: [
          course,
          { ...course, count: 1, choices: [{ ...choice, menuItemId: "cake", name: "Cake" }] },
        ],
      },
      {
        ...shareableDish,
        name: "Ham",
        menuItemId: "ham",
        unit: "kg",
        measure: { id: "mass", precision: 3, hardwareUnit: "kg" },
      },
      {
        ...shareableDish,
        counted: true,
        name: "Soup",
        menuItemId: "soup",
        modifiers: [
          {
            kind: "options",
            listId: "heat",
            name: "Heat",
            labels: ["Mild", "Hot"],
            labelIds: ["a", "b"],
            defaultLabelId: "a",
          },
        ],
      },
    ],
  };
  await customer.updateComplete;
  read.mockResolvedValueOnce(Response.json({ lines: [], differences: [] }));
  customer.showBasket([
    dish("roast", 2),
    dish("roast", 3),
    {
      ...dish("roast", 1),
      picks: [{ ...pick("roast"), options: [{ listId: "heat", labelId: "b" }] }],
    },
    {
      ...dish("roast", 1),
      picks: [
        {
          ...pick("roast"),
          extras: [{ listId: "side", picks: [{ productId: "peas", quantity: 1 }] }],
        },
      ],
    },
    dish("ham", 0.2),
    dish("ham", 0.2),
    ...Array.from({ length: 5 }, () => ({
      quantity: 1,
      setMenuId: "two",
      picks: [pick("peas"), pick("peas"), pick("cake")],
    })),
    {
      quantity: 1,
      setMenuId: null,
      picks: [{ ...pick("soup"), options: [{ listId: "heat", labelId: "b" }] }],
    },
  ]);
  await expect.element(page.getByRole("button", { name: "Change Soup" })).toBeVisible();
  const rows = [...customer.shadowRoot!.querySelectorAll(".order-line")].map((row) =>
    row.textContent!.replace(/\s+/g, " ").trim(),
  );
  expect(rows).toEqual([
    "Roast pepper × 4 Maximum 4 €26.00",
    "Ham 200 g €1.30",
    "Ham 200 g €1.30",
    "Two courses × 1 Peas × 2, Cake × 1 Maximum 4 €18.50",
    ...Array<string>(3).fill("Two courses × 1 Peas × 2, Cake × 1 €18.50"),
    "Soup × 1 Hot €6.50",
  ]);
  expect(customer.shadowRoot!.textContent).toContain("Some dishes are no longer available.");
});

it("moves the unpaid change notice when choosing dinner instead of lunch", async () => {
  const { main, read } = await twoMenus();
  await readyToOrder();
  read.mockResolvedValueOnce(Response.json({ lines: [], differences: [] }));
  main.querySelector("customer-menu-page")!.showBasket([dish("roast")]);
  const notice = page.getByText("Nothing is ordered until you pay.");
  await expect.element(notice).toBeVisible();
  await page.getByRole("button", { name: "Back to menu" }).click();
  await page.getByRole("button", { name: /^Collect / }).click();
  await page.getByRole("button", { name: "21:00" }).click();
  await page.getByRole("button", { name: /View order.*8/ }).click();
  await expect.element(notice).toBeVisible();
});

it.each(["direct", "lost", "reload", "busy", "closed", "gone", "deli", "new", "pause", "full"])(
  "changes an emailed order on its evening menu, %s",
  async (scenario) => {
    let interrupted = false;
    const deli = scenario === "deli";
    const { main, order } = collectionCancellation(undefined, deli);
    if (deli) {
      Object.assign(order, { departmentId: "deli", departmentName: "Deli" });
      onTestFinished(() => {
        for (const key of Object.keys(sessionStorage))
          if (
            key.endsWith(":deli") ||
            key.includes('"deli"') ||
            key === "collection-page" ||
            key === "collection-department:private"
          )
            sessionStorage.removeItem(key);
      });
    }
    const draft = JSON.stringify(["guest-basket", "/_order/collect", "evening"]);
    onTestFinished(() => sessionStorage.removeItem(draft));
    const original = vi.mocked(window.fetch).getMockImplementation()!;
    const requests: string[] = [];
    const wantedAt = "2026-12-24T11:30:00.000Z";
    const menuVersionId = "evening";
    const replaced = scenario === "new";
    Object.assign(order, {
      basket: {
        menuVersionId: replaced ? "old-evening" : menuVersionId,
        wantedAt,
        lines: [dish("roast", 2)],
      },
    });
    let checked: string | undefined;
    let checkedDepartment: string | undefined;
    const pause = scenario === "pause" || scenario === "full";
    let reads = 0;
    let closed = scenario === "closed";
    document.dispatchEvent(new Event("visibilitychange"));
    vi.mocked(window.fetch).mockImplementation(async (url, init) => {
      if (url === "/_order/api/live/collect") {
        if (scenario === "gone" && requests.length) return Response.json([{}, {}]);
        const off = closed || (pause && requests.length && ++reads === 2);
        const lost = replaced || (scenario === "full" && reads > 2);
        const live = {
          timeZone: "Europe/Madrid",
          menuVersionId: replaced ? menuVersionId : "lunch",
          ordering: { state: off ? "closed" : "open" },
          soldOut: { products: [], optionLabels: [] },
          menus: [{ menuVersionId, names: { en: "Dinner" } }],
          now: off ? null : { readyAt: order.at, menuVersionId },
          times: off || lost ? [] : [{ at: wantedAt, menuVersionId }],
        };
        return Response.json(
          deli
            ? [
                { ...live, departmentId: "restaurant", ordering: { state: "closed" } },
                { ...live, departmentId: "deli", departmentName: "Deli" },
              ]
            : live,
        );
      }
      if (url === "/_order/api/menu/evening/en" && scenario === "reload" && !interrupted) {
        interrupted = true;
        mountCustomerMenu(document);
        throw new TypeError("Interrupted");
      }
      if (url === "/_order/api/menu/evening/en")
        return Response.json({
          menu: {
            ...menu,
            language: "en",
            ordering: { edition: menuVersionId, maxQuantity: 4 },
            members: [
              {
                ...shareableDish,
                counted: true,
                menuItemId: "roast",
                productId: "pepper",
                price: { min: "7.50", max: "7.50" },
              },
            ],
          },
          defaultLanguage: "en",
          photos: "none",
          photoUrls: {},
        });
      if (url === "/_order/api/check") {
        const { collection, expectedTotal } = JSON.parse(String(init?.body));
        checked = expectedTotal;
        checkedDepartment = collection?.departmentId;
        if (collection?.at === wantedAt && collection.language === "en")
          return Response.json({
            lines: [{ key: "0", price: "15.00" }],
            differences: expectedTotal === "15.00" ? [] : [{ key: null, what: "price" }],
          });
      }
      if (url === "/_order/api/cancel") {
        requests.push(String(init?.body));
        order.state = "cancelled";
        if (closed) order.refunded = order.paid;
        if (scenario === "busy" && requests.length === 2) return Response.json({}, { status: 429 });
        if (["lost", "busy", "closed"].includes(scenario) && requests.length === 1)
          throw new TypeError("Lost reply");
        return Response.json({ ...order, basket: undefined });
      }
      return original(url, init);
    });
    const click = (name: string | RegExp) =>
      page.getByRole("button", { name, exact: true }).click();
    await expect
      .element(page.getByRole("button", { name: "Change order", exact: true }), { timeout: 1500 })
      .toBeVisible();
    if (deli) expect(main.textContent).toContain("Collect from Deli");
    await click("Change order");
    const question = main.querySelector(".cancel-question")!;
    expect(document.activeElement).toBe(question);
    expect(
      document.getElementById(question.getAttribute("aria-describedby")!)?.textContent,
    ).toContain("refund €23.00 to your card");
    await click("Yes, change order");
    if (pause) {
      await expect.poll(() => main.querySelector("customer-menu-page")?.orderState).toBe("closed");
      document.dispatchEvent(new Event("visibilitychange"));
    }
    if (closed || scenario === "busy" || scenario === "gone") {
      await expect
        .element(page.getByText("Order cancelled", { exact: true }).first(), { timeout: 1500 })
        .toBeVisible();
      if (scenario === "gone") return;
      if (closed) {
        await click("Back to menu");
        closed = false;
        await click("Your order");
      } else document.dispatchEvent(new Event("visibilitychange"));
    }
    const customer = () => main.querySelector("customer-menu-page")!;
    await expect
      .poll(() => customer().shadowRoot?.querySelector(".order-line")?.textContent)
      .toMatch(/Roast pepper.*×\s+2/s);
    if (replaced || scenario === "full") {
      expect(customer().shadowRoot?.textContent).toContain(
        "That collection time is no longer available.",
      );
      await click("Change Roast pepper");
      await click("Increase Roast pepper");
      await click("Save €22.50");
      await click(/Choose another time/);
      await click(/^Now/);
      await expect.poll(() => checked).toBe("22.50");
      return;
    }
    expect(customer().collectionAt).toBe(wantedAt);
    if (deli) await expect.poll(() => checkedDepartment).toBe("deli");
    expect(JSON.parse(requests[0]!)).toEqual({ submissionId: expect.any(String), change: true });
    expect(requests).toEqual(
      Array(
        ["direct", "pause", "deli"].includes(scenario)
          ? 1
          : ["busy", "closed"].includes(scenario)
            ? 3
            : 2,
      ).fill(requests[0]),
    );
    expect(main.textContent).toContain("Your order 24");
    expect(customer().shadowRoot?.textContent).toContain("Nothing is ordered until you pay.");
    await expect
      .poll(() => customer().shadowRoot?.textContent)
      .toContain("The total has changed to €15.00.");
  },
);

it("keeps Cancel when ordering pauses during the Change question", async () => {
  const { main, order, cancel } = collectionCancellation();
  Object.assign(order, { basket: { lines: [] } });
  document.dispatchEvent(new Event("visibilitychange"));
  await page.getByRole("button", { name: "Change order", exact: true }).click({ timeout: 1500 });
  Object.assign(order, { basket: undefined });
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.poll(() => main.textContent).toContain("The order could not be changed.");
  await expect.element(cancel).toBeVisible();
  expect(main.querySelector(".cancel-question")).toBeNull();
  Object.assign(order, { basket: { lines: [] } });
  document.dispatchEvent(new Event("visibilitychange"));
  await expect
    .element(page.getByRole("button", { name: "Change order", exact: true }), { timeout: 1000 })
    .toBeVisible();
  expect(main.textContent).not.toContain("The order could not be changed.");
});

it("returns focus to Cancel after Keep when Change is also offered", async () => {
  const { order, cancel } = collectionCancellation();
  Object.assign(order, { basket: { lines: [] } });
  document.dispatchEvent(new Event("visibilitychange"));
  await expect
    .element(page.getByRole("button", { name: "Change order", exact: true }), { timeout: 1000 })
    .toBeVisible();
  await cancel.click();
  await page.getByRole("button", { name: "Keep order" }).click();
  expect(document.activeElement?.textContent?.trim()).toBe("Cancel order");
});

it("shows a paid order with Cancel only when two departments collect", async () => {
  const { main, order, cancel } = collectionCancellation(undefined, true);
  Object.assign(order, { basket: { lines: [] } });
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.element(cancel, { timeout: 1500 }).toBeVisible();
  expect(main.querySelector("#collection-number strong")?.textContent).toBe("24");
  expect(main.textContent).toContain("12:30");
  expect(page.getByRole("button", { name: "Change order", exact: true }).query()).toBeNull();
  await page.getByRole("button", { name: "Back to menu" }).click();
  await expect.element(page.getByText("Online orders are closed"), { timeout: 1500 }).toBeVisible();
});

it("withdraws Pay and the chosen time when a second department starts collecting", async () => {
  const { read, main } = await collectionBasket(null);
  const live = { timeZone: "Asia/Tokyo" };
  read.mockImplementation(async () => Response.json([live, live]));
  document.dispatchEvent(new Event("visibilitychange"));
  await expect
    .element(page.getByRole("status").getByText("Online orders are closed"), { timeout: 1500 })
    .toBeVisible();
  expect(page.getByRole("button", { name: /Pay/ }).query()).toBeNull();
  expect(main.querySelector("customer-menu-page")!.shadowRoot!.textContent).not.toContain("20:45");
  expect(sessionStorage.getItem("collection-time")).toBeNull();
});

function collectionCancellation(
  cancelUntil: string | null = "2026-12-24T11:15:00Z",
  several = false,
) {
  atPath("/_order/o/private");
  onTestFinished(() => {
    vi.restoreAllMocks();

    sessionStorage.removeItem("collection-checkout");
    sessionStorage.removeItem("collection-menu-order");
    sessionStorage.removeItem("collection-order-key");
  });
  const order = {
    state: "received",
    language: "en",
    number: 24,
    at: "2026-12-24T11:00:00Z",
    cancelUntil,
    readyAt: "2026-12-24T11:30:00Z",
    venue: { name: "Cafe", address: "Hill" },
    total: "23.00",
    dishes: [{ name: "Soup", quantity: 2, choices: [], price: "23.00" }],
    refundedCash: null as string | null,
    paid: "23.00",
    refunded: null as string | null,
    refundDeclined: null as { phone: string | null } | null,
  };
  const writes: RequestInit[] = [];
  const response = {
    unavailable: undefined as string | null | undefined,
    refuse: false,
    offline: false,
    newState: "received",
  };
  vi.spyOn(window, "fetch").mockImplementation(async (url, init) => {
    if (url === "/_order/api/menu/lunch/es")
      return Response.json({
        menu: { ...menu, language: "es", ordering: { edition: "lunch", maxQuantity: 4 } },
        defaultLanguage: "en",
        photos: "none",
        photoUrls: {},
      });
    if (url === "/_order/api/live/collect") {
      const live = { timeZone: "Europe/Madrid" };
      return Response.json(several ? [live, live] : live);
    }
    if (url === "/_order/api/orders") return Response.json({ orderKey: "new" });
    if (new Headers(init?.headers).get("Authorization") === "Bearer new")
      return Response.json({ ...order, state: response.newState, number: 25 });
    if (url === "/_order/api/cancel") {
      writes.push(init!);
      if (response.offline) throw new TypeError("Offline");
      if (response.unavailable !== undefined)
        return Response.json(
          { error: { code: "order.refund_unavailable", params: { phone: response.unavailable } } },
          { status: 409 },
        );
      if (response.refuse)
        return Response.json({ error: { code: "order.cannot_cancel" } }, { status: 409 });
      order.state = "cancelled";
    }
    const refunds = [order.refunded, order.refundedCash].flatMap((amount, i) =>
      amount
        ? [
            {
              state: "completed",
              method: i ? "cash" : "card",
              appliedAmount: amount,
              tipAmount: "0.00",
              createdAt: order.at,
              completedAt: order.at,
            },
          ]
        : [],
    );
    return Response.json({
      ...order,
      history: {
        timeZone: "Europe/Madrid",
        total: order.state === "cancelled" ? "0.00" : order.total,
        tips: "0.00",
        payments: [
          {
            state: "received",
            method: "card",
            applied: order.paid,
            tip: "0.00",
            createdAt: order.at,
            receivedAt: order.at,
            refunds,
          },
        ],
      },
    });
  });
  const main = openMenu(
    "none",
    {},
    several
      ? {
          ...menu,
          name: "Cafe",
          language: "en",
          members: [],
          ordering: { edition: "", maxQuantity: 0 },
        }
      : { ...menu, language: "en", ordering: { edition: "lunch", maxQuantity: 4 } },
    undefined,
    undefined,
    { order: { place: "collect", label: "Collection" } },
  );
  const cancel = page.getByRole("button", { name: "Cancel order", exact: true });
  return { main, order, writes, response, cancel };
}

it("confirms collection cancellation and shows only a confirmed card return", async () => {
  const { main, order, writes, cancel } = collectionCancellation();
  await expect.element(cancel, { timeout: 1500 }).toBeVisible();
  await cancel.click();
  expect.soft(document.activeElement?.textContent?.trim()).toBe("Cancel this order?");
  expect(getComputedStyle(document.activeElement!).fontSize).toBe(
    getComputedStyle(main.querySelector("#collection-number")!).fontSize,
  );
  await page.getByRole("button", { name: "Keep order" }).click();
  expect.soft(document.activeElement).toBe(main.querySelector("wt-foot-button-bar wt-button"));
  expect(writes).toHaveLength(0);
  await cancel.click();
  await page.getByRole("button", { name: "Yes, cancel order" }).click();
  await expect.poll(() => main.textContent).toContain("Order cancelled");
  expect.soft(document.activeElement?.tagName).toBe("H2");
  expect.soft(main.querySelector("#collection-number strong")?.textContent).toBe("24");
  expect(returnsOnOrder(main)).toEqual([]);
  expect(collectionRows(main)?.querySelector(".payments")?.getAttribute("role")).toBe("status");
  const rows = collectionRows(main);
  expect(rows?.querySelector(".order-line")?.textContent).toMatch(/Soup.*2/s);
  expect(rows?.querySelector(".dish-state")?.textContent).toMatch(/€0.00.*Cancelled/s);
  expect(rows?.querySelector("[data-pay-total] dd")?.textContent).toBe("€0.00");
  expect(rows?.querySelector("[data-pay-overpaid] dd")?.textContent).toBe("€23.00");
  expect(writes).toHaveLength(1);
  expect(writes[0]?.method).toBe("POST");
  expect(new Headers(writes[0]?.headers).get("Authorization")).toBe("Bearer private");
  expect(JSON.parse(String(writes[0]?.body))).toEqual({
    submissionId: expect.stringMatching(/^[\da-f-]{36}$/),
  });
  order.refunded = "22.50";
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.poll(() => returnsOnOrder(main)).toEqual([["Refunded to the card", "−€22.50"]]);
  expect(main.textContent).toContain("€22.50 refunded to your card");
  expect(main.querySelector("section[role=status] p")).toBeNull();
});

it.each(["+34 123", null])(
  "keeps the order when refunds are unavailable, phone %s",
  async (phone) => {
    const { main, cancel, response, order } = collectionCancellation();
    response.unavailable = phone;
    await cancel.click();
    await page.getByRole("button", { name: "Yes, cancel order" }).click();
    await expect
      .poll(() => main.textContent, { timeout: 1500 })
      .toContain("The order could not be cancelled.");
    await expect.element(cancel).toBeVisible();
    expect(main.querySelector("#collection-number strong")?.textContent).toBe("24");
    order.cancelUntil = null;
    document.dispatchEvent(new Event("visibilitychange"));
    await expect.poll(() => cancel.query()).toBeNull();
    expect(main.textContent).toContain("The order could not be cancelled.");
    if (phone)
      await expect
        .element(page.getByRole("link", { name: "Call +34 123" }))
        .toHaveAttribute("href", "tel:+34 123");
    else expect(main.querySelector('wt-button[href^="tel:"]')).toBeNull();
  },
);

it("stops offering a retry when a failed cancellation reaches the cutoff", async () => {
  const { main, order, cancel, response } = collectionCancellation();
  await cancel.click();
  response.offline = true;
  await page.getByRole("button", { name: "Yes, cancel order" }).click();
  await expect.poll(() => main.textContent).toContain("Request unsuccessful");
  order.cancelUntil = null;
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.poll(() => cancel.query()).toBeNull();
  expect(main.textContent).toContain("This order can no longer be cancelled.");
});

it("keeps the refusal when the first reply shows the kitchen started", async () => {
  const { main, cancel, response, order } = collectionCancellation();
  await cancel.click();
  response.refuse = true;
  Object.assign(order, { progress: "preparing", cancelUntil: null });
  await page.getByRole("button", { name: "Yes, cancel order" }).click();
  await expect
    .poll(() => main.querySelector(".collection-progress")?.textContent)
    .toBe("Preparing");
  expect(main.textContent).toContain("This order can no longer be cancelled.");
});

it("shows both parts of a collection refund", async () => {
  const { main, order } = collectionCancellation();
  Object.assign(order, { state: "cancelled", refunded: "13.00", refundedCash: "10.00" });
  document.dispatchEvent(new Event("visibilitychange"));
  await expect
    .poll(() => returnsOnOrder(main))
    .toEqual([
      ["Refunded to the card", "−€13.00"],
      ["Refunded in cash", "−€10.00"],
    ]);
  expect(main.textContent).toContain("€13.00 refunded to your card");
  expect(main.textContent).toContain("€10.00 returned by the restaurant");
  expect(collectionRows(main)?.querySelector("[data-pay-received] dd")?.textContent).toBe("€23.00");
  expect(collectionRows(main)?.querySelector("[data-pay-refund-total] dd")?.textContent).toBe(
    "−\u2060€23.00",
  );
});

it("reports a collection cancellation refusal", async () => {
  const { main, cancel, response, order } = collectionCancellation();
  await expect.element(cancel, { timeout: 1500 }).toBeVisible();
  await cancel.click();
  response.refuse = true;
  await page.getByRole("button", { name: "Yes, cancel order" }).click();
  await expect.poll(() => main.textContent).toContain("This order can no longer be cancelled.");
  expect(cancel.query()).toBeNull();
  expect.soft(document.activeElement).toBe(main.querySelector(".collection-status h2"));
  Object.assign(order, { progress: "preparing", cancelUntil: null });
  document.dispatchEvent(new Event("visibilitychange"));
  await expect
    .poll(() => main.querySelector(".collection-progress")?.textContent)
    .toBe("Preparing");
  expect(main.textContent).not.toContain("can no longer");
});

it("shows the restaurant phone only while a declined collection refund is owed", async () => {
  const { main, order } = collectionCancellation();
  Object.assign(order, { state: "cancelled", refundDeclined: { phone: "+34 123" } });
  document.dispatchEvent(new Event("visibilitychange"));
  await expect
    .poll(() => collectionRows(main)?.querySelector("[data-pay-overpaid]")?.textContent, {
      timeout: 1500,
    })
    .toMatch(/To be returned.*€23.00/s);
  expect(main.textContent).toContain("The restaurant will return your money.");
  const call = page.getByRole("link", { name: "Call +34 123" });
  await expect.element(call).toHaveAttribute("href", "tel:+34 123");
  order.refundDeclined = { phone: null };
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.element(call).not.toBeInTheDocument();
  expect(collectionRows(main)?.querySelector("[data-pay-overpaid] dd")?.textContent).toBe("€23.00");
  expect(main.textContent).toContain("The restaurant will return your money.");
  order.refundDeclined = null;
  order.refunded = order.paid;
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.poll(() => collectionRows(main)?.querySelector("[data-pay-overpaid]")).toBeNull();
});

it("keeps a collection cancelled through an older read and its cutoff", async () => {
  const { main, order, cancel } = collectionCancellation();
  await cancel.click();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  order.cancelUntil = "2026-12-24T11:00:02Z";
  document.dispatchEvent(new Event("visibilitychange"));
  await new Promise((resolve) => requestAnimationFrame(resolve));
  const old = { ...order };
  let deliver!: () => void;
  const delayed = new Promise<void>((resolve) => {
    deliver = resolve;
  });
  const reply = vi.mocked(window.fetch).getMockImplementation()!;
  vi.mocked(window.fetch).mockImplementation((url, init) =>
    url === "/_order/api/order" ? delayed.then(() => Response.json(old)) : reply(url, init),
  );
  document.dispatchEvent(new Event("visibilitychange"));
  await page.getByRole("button", { name: "Yes, cancel order" }).click();
  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(main.textContent).toContain("Order cancelled");
  deliver();
  await new Promise((resolve) => requestAnimationFrame(resolve));
  await vi.advanceTimersByTimeAsync(2000);
  expect(main.textContent).toContain("Order cancelled");
});

it("closes collection cancellation at the box deadline even between reads", async () => {
  const { order, cancel } = collectionCancellation();
  await expect.element(cancel).toBeVisible();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  order.cancelUntil = "2026-12-24T11:00:02Z";
  document.dispatchEvent(new Event("visibilitychange"));
  await new Promise((resolve) => requestAnimationFrame(resolve));
  await vi.advanceTimersByTimeAsync(1999);
  expect(cancel.query()).toBeTruthy();
  await vi.advanceTimersByTimeAsync(1);
  expect(cancel.query()).toBeNull();
});

it.each([null, "2026-12-24T11:00:00Z"])(
  "omits Cancel for Now or at the deadline (%s)",
  async (until) => {
    const { main, cancel } = collectionCancellation(until);
    await expect.poll(() => main.textContent).toContain("Ready at 12:30");
    expect(cancel.query()).toBeNull();
  },
);

it("reuses the collection cancellation request after a missing reply", async () => {
  const { main, cancel, response, writes } = collectionCancellation();
  response.offline = true;
  await cancel.click();
  const confirm = page.getByRole("button", { name: "Yes, cancel order" });
  await confirm.click();
  await expect.poll(() => main.textContent).toContain("Request unsuccessful, please try again.");
  expect(document.activeElement).toBe(main.querySelector("wt-foot-button-bar wt-button"));
  response.offline = false;
  await cancel.click();
  await confirm.click();
  await expect.poll(() => main.textContent).toContain("Order cancelled");
  expect(writes).toHaveLength(2);
  expect(writes[1]?.body).toBe(writes[0]?.body);
});

it("sends one cancellation for two presses and leaves the order unread meanwhile", async () => {
  const { main, cancel, writes } = collectionCancellation();
  await cancel.click();
  let finish!: () => void;
  const held = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const read = vi.mocked(window.fetch);
  const reply = read.getMockImplementation()!;
  read.mockImplementation(async (url, init) => {
    const response = await reply(url, init);
    if (url === "/_order/api/cancel") await held;
    return response;
  });
  const orderReads = () => read.mock.calls.filter(([url]) => url === "/_order/api/order").length;
  const confirm = Array.from(main.querySelectorAll<HTMLElement>("wt-button")).find(
    (button) => button.textContent?.trim() === "Yes, cancel order",
  )!;
  await new Promise((resolve) => requestAnimationFrame(resolve));
  confirm.click();
  const before = orderReads();
  confirm.click();
  document.dispatchEvent(new Event("visibilitychange"));
  finish();
  await expect.poll(() => main.textContent).toContain("Order cancelled");
  expect(writes).toHaveLength(1);
  expect(orderReads()).toBe(before);
});

it.each(["pending", "declined", "partial", "returned"])(
  "Back keeps a cancelled collection only while money is due (%s)",
  async (state) => {
    const { main, order } = collectionCancellation();
    order.state = "cancelled";
    if (state === "declined") order.refundDeclined = { phone: null };
    if (state === "partial")
      Object.assign(order, { refundedCash: "10.00", refundDeclined: { phone: null } });
    if (state === "returned") order.refunded = order.paid;
    document.dispatchEvent(new Event("visibilitychange"));
    await page.getByRole("button", { name: "Back to menu" }).click();
    expect(sessionStorage.getItem("collection-menu-order")).toBe(
      state === "returned" ? null : "private",
    );
    if (state !== "returned") {
      await page.getByRole("button", { name: "Your order", exact: true }).click();
      await expect.element(page.getByRole("heading", { name: "Order cancelled" })).toBeVisible();
      if (state === "partial")
        expect(main.textContent).toContain("The restaurant will return the rest of your money.");
      if (state === "partial")
        expect(collectionRows(main)?.querySelector("[data-pay-overpaid] dd")?.textContent).toBe(
          "€13.00",
        );
    }
  },
);

it.each([false, true])(
  "closes collection cancellation when preparation starts (failed request %s)",
  async (failed) => {
    const { main, order, cancel, response } = collectionCancellation();
    await cancel.click();
    if (failed) {
      response.offline = true;
      await page.getByRole("button", { name: "Yes, cancel order" }).click();
      await expect.poll(() => main.textContent).toContain("Request unsuccessful");
    }
    Object.assign(order, { progress: "preparing", cancelUntil: null });
    document.dispatchEvent(new Event("visibilitychange"));
    await expect
      .poll(() => main.querySelector(".collection-progress")?.textContent)
      .toBe("Preparing");
    expect(main.textContent).not.toContain("Request unsuccessful");
    expect(main.textContent).not.toContain("Cancel this order?");
    if (!failed)
      expect(main.querySelector("wt-foot-button-bar")?.textContent).toContain("can no longer");
  },
);

it("forgets a collection settled by the restaurant without claiming a card return", async () => {
  const { main, order } = collectionCancellation();
  Object.assign(order, { state: "cancelled", refundedCash: "23.00" });
  document.dispatchEvent(new Event("visibilitychange"));
  const back = page.getByRole("button", { name: "Back to menu" });
  await expect.element(back).toBeVisible();
  expect(page.getByRole("heading", { level: 1 }).element().textContent).toBe("Cafe");
  expect(returnsOnOrder(main)).toEqual([["Refunded in cash", "−€23.00"]]);
  expect(main.textContent).toContain("€23.00 returned by the restaurant");
  expect(main.textContent).not.toContain("card");
  await back.click();
  expect(sessionStorage.getItem("collection-menu-order")).toBeNull();
});

it("lists earlier collection orders in number order", async () => {
  const { main, cancel } = collectionCancellation();
  await expect.element(cancel).toBeVisible();
  for (const n of [21, 19, 3, 18]) sessionStorage.setItem("collection-number:key" + n, String(n));
  await page.getByRole("button", { name: "Back to menu" }).click();
  expect(
    [...main.querySelectorAll('[slot="header-actions"]')]
      .map((button) => button.textContent)
      .filter((label) => label?.startsWith("Your order ")),
  ).toEqual(["Your order 3", "Your order 18", "Your order 19", "Your order 21"]);
});

it("keeps both paid collections reachable from the menu and the earlier order", async () => {
  const { main, cancel, order } = collectionCancellation();
  const number = () => main.querySelector("#collection-number strong")?.textContent;
  const back = page.getByRole("button", { name: "Back to menu" });
  const latest = page.getByRole("button", { name: "Your order", exact: true });
  const earlier = page.getByRole("button", { name: "Your order 24" });
  await expect.element(cancel).toBeVisible();
  expect(back.query()).toBeTruthy();
  await back.click();
  await latest.click();
  await expect.poll(number).toBe("24");
  await back.click();
  await sendCollection({
    expectedTotal: "23.00",
    collection: { name: "Sam", email: "sam@example.org" },
  });
  Object.assign(order, { progress: "ready", cancelUntil: null });
  mountCustomerMenu(document);
  await expect.poll(number).toBe("25");
  expect(cancel.query()).toBeNull();
  await earlier.click();
  await expect.poll(number).toBe("24");
  await latest.click();
  await expect.poll(number).toBe("25");
  await earlier.click();
  await expect.poll(number).toBe("24");
  await back.click();
  expect(number()).toBeUndefined();
  mountCustomerMenu(document);
  await earlier.click();
  await expect.poll(number).toBe("24");
  Object.assign(order, { progress: "collected" });
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.element(page.getByText("Your order has been collected")).toBeVisible();
  await back.click();
  expect(earlier.query()).toBeNull();
  await latest.click();
  await expect.poll(number).toBe("25");
});

it("opens an outstanding refund beside a new collection and returns to the new order", async () => {
  const { main, order, cancel } = collectionCancellation();
  await cancel.click();
  await page.getByRole("button", { name: "Yes, cancel order" }).click();
  await page.getByRole("button", { name: "Back to menu" }).click();
  await sendCollection({
    expectedTotal: "23.00",
    collection: { name: "Sam", email: "sam@example.org" },
  });
  mountCustomerMenu(document);
  const number = () => main.querySelector("#collection-number strong")?.textContent;
  await expect.poll(number).toBe("25");
  const previous = page.getByRole("button", { name: "Your order 24" });
  expect(previous.query()).toBeTruthy();
  await previous.click();
  await expect.poll(number).toBe("24");
  location.hash = "es";
  await expect
    .poll(() => main.querySelector(".collection-status")?.getAttribute("lang"))
    .toBe("es");
  await expect.poll(number).toBe("24");
  location.hash = "en";
  await expect
    .poll(() => main.querySelector(".collection-status")?.getAttribute("lang"))
    .toBe("en");
  await expect.poll(number).toBe("24");
  order.refunded = order.paid;
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.poll(() => returnsOnOrder(main)).toEqual([["Refunded to the card", "−€23.00"]]);
  await page.getByRole("button", { name: "Your order", exact: true }).click();
  await expect.poll(number).toBe("25");
  expect(previous.query()).toBeNull();
});

it("keeps the unpaid refund on the menu when the newer order expires", async () => {
  const { order, response } = collectionCancellation();
  order.state = "cancelled";
  document.dispatchEvent(new Event("visibilitychange"));
  const back = page.getByRole("button", { name: "Back to menu" });
  await back.click();
  response.newState = "expired";
  sessionStorage.setItem("collection-order-key", "new");
  mountCustomerMenu(document);
  await back.click();
  const previous = page.getByRole("button", { name: "Your order 24" });
  expect(previous.query()).toBeTruthy();
  await previous.click();
  await expect.element(page.getByRole("heading", { name: "Order cancelled" })).toBeVisible();
});

const sharedEdits = [
  ["1.60", ""],
  ["3.74", ""],
  ["13.00", "", "main"],
  ["13.00", "", "none"],
  ["13.00", "", "last"],
  ["13.00", "", "now"],
  ["13.00", "", "sent"],
  ["7.00", ""],
  ["7.01", ""],
  ["7.02", ""],
  ["7.03", ""],
  ["7.04", ""],
  ["7.05", ""],
  ["13.00", ""],
  ["12.00", ""],
  ["6.50", ""],
  ["6.49", ""],
  ["15.00", "egg"],
  ["13.00", "pepper"],
  ["13.00", "option"],
] as const;
it.each(sharedEdits)("edits a shared dish %s %s %s", async (owed, sold, initial = undefined) => {
  const rounded = owed === "3.74";
  const weighed = rounded || owed === "1.60";
  const single = weighed || owed.startsWith("7.");
  const extras =
    sold === "egg" ? [{ listId: "side", picks: [{ productId: "egg", quantity: 1 }] }] : [];
  const code = crypto.randomUUID();
  atPath("/_order/t/" + code);
  vi.spyOn(PerformanceNavigationTiming.prototype, "type", "get").mockReturnValue("navigate");
  onTestFinished(() => {
    vi.restoreAllMocks();
    for (const prefix of ["guest-visit:", "guest-bill:", "guest-dish:"])
      sessionStorage.removeItem(prefix + code);
  });
  const dish = {
    ...shareableDish,
    counted: !weighed,
    ...(weighed && {
      unit: "kg",
      measure: { id: "mass", precision: 3, hardwareUnit: "kg" as const },
    }),
    price: { min: "8.00", max: "8.00" },
    productId: "pepper",
    menuItemId: "roast",
    modifiers: [
      {
        kind: "options" as const,
        listId: "heat",
        name: "Heat",
        labels: ["Mild", "Hot"],
        labelIds: ["a", "b"],
        defaultLabelId: "a",
      },
      ...(extras.length || owed === "12.00"
        ? [
            {
              kind: "extras" as const,
              listId: "side",
              name: "Sides",
              minPicks: 0,
              maxPicks: 1,
              items: [
                {
                  name: "Egg",
                  unit: "",
                  productId: "egg",
                  price: "1.00",
                  portion: "1",
                  maxQuantity: 1,
                  preselected: false,
                  allergens: {},
                  dietary: [],
                },
              ],
            },
          ]
        : []),
    ],
  };
  const ordering = { state: "open" };
  let courseId = initial === "none" ? null : "main";
  const line = {
    moveTo: initial
      ? [
          ...(courseId ? [{ courseId, name: "Main" }] : []),
          { courseId: "sweet", name: "Dessert" },
          ...(initial === "last" ? [] : [{ courseId: "bar", name: "Drinks" }]),
        ]
      : [],
    ...dish,
    lineId: "line",
    canChange: true,
    variantId: null,
    options: [{ listId: "heat", labelId: "b" }],
    extras,
    choices: ["Hot"],
    quantity: rounded ? 0.15 : weighed ? 0.2 : single ? 1 : 2,
    ...(weighed && { unitPriceGross: rounded ? "24.95" : "8.00" }),
    cancelledQuantity: 0,
    state: initial && initial !== "sent" ? "held" : "not_started",
    price: single ? owed : extras.length ? "15.00" : "13.00",
    setMenu: null,
  };
  const label = { billId: "ours", number: 1, name: null };
  let cancelled = false;
  let finish!: (response: Response) => void;
  const cancellation = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  const writes: unknown[] = [];
  vi.spyOn(window, "fetch").mockImplementation(async (url, init) => {
    if (url === "/_order/api/visits") return Response.json({ pass: code });
    if (url === "/_order/api/live/garden")
      return Response.json({
        menuVersionId: "lunch",
        ordering,
        soldOut: { products: sold ? [sold] : [], optionLabels: sold ? ["b"] : [] },
      });
    if (url === "/_order/api/dishes/line") {
      writes.push(JSON.parse(String(init?.body)));
      if (initial) {
        if (initial === "now" || initial === "sent") return Response.json({ table: {} });
        if (writes.length === 1)
          return Response.json({ error: { code: "course.sent" } }, { status: 409 });
        courseId = JSON.parse(String(init?.body)).change.courseId ?? courseId;
        return Response.json({ table: {} });
      }
      if (owed === "12.00" && writes.length > 1) {
        if (writes.length > 3) return cancellation;
        const params = { differences: [], warnings: [{ key: "line", allergens: ["eggs"] }] };
        return Response.json({ error: { code: "order.changed", params } }, { status: 409 });
      }
      if (owed === "12.00" || (weighed && writes.length === 1)) {
        const params = {
          total: "7.25",
          lines: [{ key: "line", price: "7.25" }],
          differences: [{ key: "line", what: "price", now: "7.25" }],
        };
        return Response.json({ error: { code: "order.changed", params } }, { status: 409 });
      }
      if (owed === "7.02" || owed === "7.03")
        return Response.json(
          {
            error: {
              code: "order.changed",
              params:
                owed === "7.02" ? { stale: true } : { differences: [{ what: "time_closed" }] },
            },
          },
          { status: 409 },
        );
      if (owed === "7.05") return cancellation;
      if (owed === "7.04")
        return Response.json({ error: { code: "ordering.not_open" } }, { status: 409 });
      if (writes.length === 1)
        return Response.json(
          {
            error: single
              ? { code: owed === "7.00" ? "bill.closed" : "bill.payment_in_progress" }
              : {
                  code: "order.changed",
                  params: { differences: [{ what: "choice", key: "line" }] },
                },
          },
          { status: 409 },
        );
      if (sold && writes.length === 2)
        return new Promise<Response>((_, reject) => {
          init!.signal!.addEventListener("abort", () => reject(new TypeError("timeout")));
        });
      return cancellation;
    }
    return Response.json({
      table: { name: "Patio", area: "Garden" },
      ordering,
      bills: [label],
      call: "none",
      bill: {
        ...label,
        ...emptyBill,
        total: cancelled ? "0.00" : line.price,
        owed,
        courses: cancelled
          ? []
          : [
              {
                courseId,
                name: courseId === "sweet" ? "Dessert" : courseId ? "Main" : "",
                after: null,
                dishes: [line],
              },
            ],
      },
    });
  });
  const bread = { ...dish, name: "Bread", productId: "bread", menuItemId: "bread", modifiers: [] };
  openMenu(
    "none",
    {},
    {
      ...menu,
      members: sold === "option" ? [dish, bread] : [dish],
      ordering: { edition: "lunch", maxQuantity: 4 },
    },
    undefined,
    undefined,
    { order: { place: "garden", label: "Patio", visit: true } },
  );
  if (sold === "option")
    await page.getByRole("button", { name: "Add Bread" }).click({ timeout: 1500 });
  await page.getByRole("tab", { name: "Our order" }).click();
  const button = (name: string | RegExp) => page.getByRole("button", { name });
  await expect.element(button("Change Roast pepper"), { timeout: 1500 }).toBeVisible();
  const target = button("Change Roast pepper").element();
  const row = document
    .querySelector("customer-menu-page")!
    .shadowRoot!.querySelector(".order-line")!;
  expect(row.querySelector('wt-icon[name="pencil"]')).toBeTruthy();
  if (!weighed) expect(target.getAttribute("aria-description")).toContain(String(line.quantity));
  expect(target.getBoundingClientRect().width).toBeGreaterThanOrEqual(row.clientWidth);
  expect(target.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  if (!weighed) expect(row.textContent).toContain(`Roast pepper\u00a0×\u00a0${line.quantity}`);
  const push = vi.spyOn(history, "pushState");
  await button("Change Roast pepper").click();
  if (weighed) {
    const input = page.getByRole("textbox", { name: /Weight/ });
    const maximum = rounded ? "150" : "200";
    expect(input.element()).toHaveValue(maximum);
    const root = document.querySelector("customer-menu-page")!.shadowRoot!;
    expect(button("Remove dish").query()).toBeTruthy();
    await button("Save €" + owed).click();
    await expect.element(page.getByText("The total has changed to €7.25.")).toBeVisible();
    for (const raw of ["", "201", "5001"]) {
      await input.fill(raw);
      expect(root.querySelector(".detail")!.textContent).not.toContain("The total has changed");
      expect(root.querySelector(".detail")!.textContent).not.toContain("€");
      if (!raw) continue;
      expect(page.getByText("Maximum weight is " + maximum + " g").query()).toBeTruthy();
      await expect.element(button("Save")).toBeDisabled();
    }
    const expectedPrice = rounded ? "2.50" : "1.20";
    await input.fill(rounded ? "100" : "150");
    await button("Save €" + expectedPrice).click({ timeout: 1500 });
    const quantity = rounded ? 0.1 : 0.15;
    const change = { quantity, expectedPrice, saved: { quantity: line.quantity } };
    await expect.poll(() => writes[1]).toMatchObject({ change });
    return;
  }
  if (initial) {
    const dessert = page.getByRole("radio", { name: "Dessert" });
    const main = page.getByRole("radio", { name: "Main" });
    const now = page.getByRole("radio", { name: "Now" });
    await expect.element(page.getByRole("heading", { name: "When to bring it" })).toBeVisible();
    const rows = page.getByRole("radiogroup", { name: "When to bring it" }).getByRole("radio");
    expect(rows.first().element()).toBe(now.element());
    expect(now.element().closest("li")!.getAttribute("lang")).toBe("en");
    if (initial === "now" || initial === "sent") {
      const [first, other] = initial === "sent" ? [now, main] : [main, now];
      for (const target of [undefined, first, other]) {
        await expect.element(first).toBeChecked();
        await expect.element(other).not.toBeChecked();
        if (target) await other.click();
        if (target === first) await first.click();
        await button("Save €13.00").click();
        await button("Change Roast pepper").click();
      }
      const sent = [null, null, initial === "sent" ? "main" : "now"];
      expect(writes).toMatchObject(sent.map((courseId) => ({ change: { courseId } })));
      return;
    }
    await expect.element(now).not.toBeChecked();
    if (initial === "main")
      await expect.element(page.getByRole("radio", { name: "Main" })).toBeChecked();
    await expect.element(dessert).not.toBeChecked();
    await dessert.click();
    await button("Decrease Roast pepper").click();
    await button(/Save.*6.50/).click();
    await expect
      .element(page.getByRole("alert"))
      .toMatchTextContent("That course is no longer waiting.");
    expect(writes[0]).toMatchObject({ change: { courseId: "sweet", quantity: 1 } });
    expect(dessert.query()).toBeNull();
    await expect.element(now).not.toBeChecked();
    if (initial === "last") await expect.element(main).toBeChecked();
    else {
      const drinks = page.getByRole("radio", { name: "Drinks" });
      await expect.element(drinks).not.toBeChecked();
      if (initial === "main") {
        await expect.element(page.getByRole("radio", { name: "Main" })).toBeChecked();
        await drinks.click();
        await expect.element(page.getByRole("alert")).not.toBeInTheDocument();
      }
    }
    await button(/Save.*6.50/).click();
    await expect.poll(() => writes.length).toBe(2);
    expect(writes[1]).toMatchObject({
      change: { courseId: initial === "main" ? "bar" : null, quantity: 1 },
    });
    await button("Change Roast pepper").click();
    if (initial === "main")
      await expect.element(page.getByRole("radio", { name: "Drinks" })).toBeChecked();
    return;
  }
  expect(page.getByText("When to bring it").query()).toBeNull();
  if (single) {
    await button("Decrease Roast pepper").click({ timeout: 1000 });
    await expect.element(button("Decrease Roast pepper")).toBeDisabled();
    await expect.element(button("Remove dish")).toBeEnabled();
    expect(writes).toHaveLength(0);
    await button("Increase Roast pepper").click();
    await button("Save €" + owed).click();
    if (owed === "7.05") {
      history.back();
      await expect.element(page.getByRole("tab", { name: "Our order" })).toBeVisible();
      const differences = [{ what: "price", key: "line", now: "8.00" }];
      const error = { code: "order.changed", params: { differences } };
      finish(Response.json({ error }, { status: 409 }));
      await expect
        .element(page.getByRole("alert"), { timeout: 1000 })
        .toMatchTextContent("The total has changed to €8.00.");
      return;
    }
    await expect
      .element(page.getByRole("alert"))
      .toMatchTextContent(
        owed === "7.00"
          ? "This bill can no longer be changed."
          : owed === "7.01"
            ? "This dish can no longer be changed."
            : owed === "7.02"
              ? "This dish has changed."
              : "Online orders are closed",
      );
    await expect.element(button("Decrease Roast pepper")).toBeDisabled();
    await expect.element(button("Save €" + owed)).toBeDisabled();
    return;
  }
  await expect
    .element(button(extras.length ? /Save.*15.00/ : /Save.*13.00/), { timeout: 1000 })
    .toBeVisible();
  await button("Decrease Roast pepper").click();
  await expect.element(button("Decrease Roast pepper"), { timeout: 500 }).toBeEnabled();
  const bar = document
    .querySelector("customer-menu-page")!
    .shadowRoot!.querySelector(".detail wt-foot-button-bar")!;
  expect(bar.textContent).not.toContain("Cancel");
  expect(bar.textContent).toContain("Save");
  expect(bar.textContent).toContain(extras.length ? "€7.50" : "€6.50");
  expect(push).toHaveBeenCalledOnce();
  await expect.element(button("Our order")).toBeVisible();
  if (owed !== line.price) {
    await button("Decrease Roast pepper").click();
    await expect.element(button("Remove dish")).toBeDisabled();
    await button("Increase Roast pepper").click();
    if (owed === "6.49") {
      await expect.element(button(/Save.*6.50/), { timeout: 1500 }).toBeDisabled();
      return;
    }
  }
  if (owed === "12.00") {
    const egg = page.getByRole("checkbox", { name: /Egg/ });
    await egg.click();
    await button(/Save.*7.50/).click();
    await expect
      .element(page.getByRole("alert"))
      .toMatchTextContent("The total has changed to €7.25.");
    expect(writes).toHaveLength(1);
    await egg.click();
    await expect.element(button(/Save.*6.50/)).toBeVisible();
    await egg.click();
    await button(/Save.*7.25/).click();
    await expect.poll(() => writes[1]).toMatchObject({ change: { expectedPrice: "7.25" } });
    await expect
      .element(page.getByText("Contains a selected allergen"), { timeout: 1000 })
      .toBeVisible();
    await expect.element(button("Call waiter")).toBeVisible();
    await expect.element(page.getByRole("alert")).toMatchTextContent("Eggs");
    await userEvent.keyboard("{Escape}");
    await expect.element(button(/Save.*7.25/)).toBeVisible();
    const save = button(/Save.*7.25/).element();
    await expect.poll(() => (save.getRootNode() as ShadowRoot).activeElement).toBe(save);
    expect(page.getByRole("alert").query()).toBeNull();
    await button(/Save.*7.25/).click();
    await expect.element(page.getByText("Contains a selected allergen")).toBeVisible();
    expect(writes[2]).toMatchObject({ change: { expectedPrice: "7.25" } });
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect
      .poll(() => writes[3])
      .toMatchObject({
        change: { expectedPrice: "7.25", warnings: [{ key: "line", allergens: ["eggs"] }] },
      });
    await expect.element(page.getByRole("checkbox", { name: /Egg/ })).toBeDisabled();
    return;
  }
  await button(extras.length ? /Save.*7.50/ : /Save.*6.50/).click();
  await expect
    .element(page.getByRole("alert"))
    .toMatchTextContent("That choice is no longer available.");
  expect(writes[0]).toMatchObject({
    billId: "ours",
    change: {
      kind: "edit",
      saved: { quantity: 2, options: line.options, extras },
      quantity: 1,
      options: line.options,
      extras,
      expectedPrice: extras.length ? "7.50" : "6.50",
      courseId: null,
    },
  });
  if (owed !== "13.00") return;
  await button("Decrease Roast pepper").click();
  await expect.element(button("Remove dish")).toBeEnabled();
  expect(bar.textContent).not.toContain("€");
  expect(bar.closest(".detail")!.querySelector(".set-price")!.textContent).toBe("€8.00");
  if (sold) vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    (button("Remove dish").element() as HTMLElement).click();
    if (sold) {
      await vi.advanceTimersByTimeAsync(9999);
      expect(button("Try again").query()).toBeNull();
      await vi.advanceTimersByTimeAsync(1);
    }
  } finally {
    if (sold) vi.useRealTimers();
  }
  if (sold) {
    await expect.element(button("Try again"), { timeout: 1000 }).toBeVisible();
    await expect
      .element(page.getByRole("radio", { name: /Mild/ }), { timeout: 500 })
      .toBeDisabled();
    if (sold === "option") {
      history.back();
      await expect.element(page.getByRole("tab", { name: "Our order" })).toBeVisible();
      await expect.element(button("Try again"), { timeout: 1000 }).toBeVisible();
      await expect.element(button("Ask for the bill"), { timeout: 500 }).toBeVisible();
      const retry = document
        .querySelector("customer-menu-page")!
        .shadowRoot!.querySelector("[data-dish-retry]")!;
      expect(getComputedStyle(retry!.parentElement!).position).toBe("sticky");
      await page.viewport(390, 600);
      await page.getByRole("tab", { name: "Menu" }).click();
      await expect.element(button(/View order/), { timeout: 1000 }).toBeVisible();
      await checkKeyClearance(".table-foot");
      await page.getByRole("tab", { name: "Our order" }).click();
    }
    await button("Try again").click();
    expect(writes).toHaveLength(3);
    expect(writes[2]).toEqual(writes[1]);
  }
  if (sold === "pepper") history.back();
  if (!sold) await button("Our order").click();
  await expect.element(page.getByRole("tab", { name: "Our order" })).toBeVisible();
  await expect.element(button("Change Roast pepper"), { timeout: 1000 }).toBeDisabled();
  if (sold) {
    finish(Response.json({ error: { code: "dish.started" } }, { status: 409 }));
    await expect
      .element(page.getByRole("alert"))
      .toMatchTextContent("This dish can no longer be changed.");
    await expect.element(button("Change Roast pepper")).toBeEnabled();
    await expect.element(button("Close"), { timeout: 750 }).toBeVisible();
    await button("Close").click();
    expect(page.getByRole("alert").query()).toBeNull();
    return;
  }
  cancelled = true;
  finish(Response.json({ table: {} }));
  await expect.element(page.getByText("Nothing ordered yet")).toBeVisible();
  expect(writes[1]).toMatchObject({
    billId: "ours",
    change: { kind: "cancel", saved: { quantity: 2, options: line.options, extras } },
  });
});

type VenueKind = NonNullable<CustomerMenuSnapshot["order"]>["environment"];

/** A phone that opens the same address again, once the box behind it may have gone live. */
function returningPhone(path = "/_order/collect") {
  atPath(path);
  localStorage.clear();
  sessionStorage.clear();
  onTestFinished(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });
  const dish = { ...shareableDish, counted: true, productId: "pepper", menuItemId: "roast" };
  const published = { ...menu, members: [dish], ordering: { edition: "lunch", maxQuantity: 4 } };
  const sent: unknown[] = [];
  const fetched = vi.spyOn(window, "fetch").mockImplementation(async (url, init) => {
    if (url === "/_order/api/orders") {
      sent.push(init?.body);
      return Response.json({ error: { code: "other", params: {} } }, { status: 503 });
    }
    if (url === "/_order/api/menu/lunch/es")
      return Response.json({
        menu: { ...published, language: "es", name: "Other menu" },
        photos: "none",
        photoUrls: {},
        defaultLanguage: "en",
      });
    return Response.json({
      at: "2026-12-23T23:00:00Z",
      timeZone: "Asia/Tokyo",
      menuVersionId: "lunch",
      ordering: { state: "open" },
      soldOut: { products: [], optionLabels: [] },
      now: { readyAt: "2026-12-23T11:45:00.000Z", menuVersionId: "lunch" },
      menus: [{ menuVersionId: "lunch", names: { en: "Lunch for guests" } }],
      times: [],
    });
  });
  const open = (environment: VenueKind, visit?: boolean) => {
    document.querySelector("#customer-menu")?.remove();
    document.querySelector("#customer-menu-data")?.remove();
    return openMenu("none", {}, published, undefined, undefined, {
      order: {
        place: visit ? "garden" : "collect",
        label: "Collection",
        ...(environment && { environment }),
        ...(visit && { visit }),
      },
    });
  };
  return { open, sent, fetched };
}

const pendingBody = JSON.stringify({
  submissionId: "77777777-7777-4777-8777-777777777777",
  menuVersionId: "lunch",
  expectedTotal: "6.50",
  collection: { at: null, name: "Sam", email: "sam@example.org", language: "en" },
  lines: [],
});
/** What the page saves when it sends an order and no answer comes. */
function leaveOrderUnanswered() {
  const contact = { name: "Sam", email: "sam@example.org", until: Date.now() + 300_000 };
  sessionStorage.setItem("collection-contact", JSON.stringify(contact));
  sessionStorage.setItem("collection-pending", pendingBody);
}
const viewOrder = () => page.getByRole("button", { name: /View order/ });
const readyToOrder = () =>
  expect.element(page.getByRole("button", { name: "Add Roast pepper" })).toBeVisible();

it.each(["preproduction", undefined] as const)(
  "a basket from practice is not shown on live (saved by a page saying %s)",
  async (practice) => {
    const { open } = returningPhone();
    open(practice);
    await page.getByRole("button", { name: "Add Roast pepper" }).click();
    await expect.element(viewOrder()).toBeVisible();
    localStorage.setItem(
      "collection-last",
      JSON.stringify({ name: "Sam", email: "", entries: [] }),
    );
    open("production");
    await readyToOrder();
    expect(viewOrder().query()).toBeNull();
    expect(localStorage.getItem("collection-last")).toBeNull();
  },
);

it("an unanswered practice order is not sent to live", async () => {
  const { open, sent } = returningPhone();
  open("preproduction");
  leaveOrderUnanswered();
  open("production");
  expect(sent).toEqual([]);
  await readyToOrder();
  expect(sent).toEqual([]);
});

it("a second tab drops its own practice order after the first tab opened live", async () => {
  const { open, sent } = returningPhone();
  open("preproduction");
  leaveOrderUnanswered();
  const secondTab = Object.entries(sessionStorage);
  open("production");
  sessionStorage.clear();
  for (const [key, value] of secondTab) sessionStorage.setItem(key, value);
  open("production");
  expect(sent).toEqual([]);
  await readyToOrder();
  expect(sent).toEqual([]);
});

it("a practice tab that changes language keeps what a live tab saved", async () => {
  const { open } = returningPhone();
  open("preproduction");
  await readyToOrder();
  localStorage.setItem("venue-environment", "production");
  localStorage.setItem("collection-active-payment", "live-payment");
  location.hash = "es";
  await expect.poll(() => document.documentElement.lang).toBe("es");
  expect(localStorage.getItem("collection-active-payment")).toBe("live-payment");
  expect(localStorage.getItem("venue-environment")).toBe("production");
});

it("drops a practice change notice before a live order", async () => {
  const { open } = returningPhone();
  const customer = open("preproduction").querySelector("customer-menu-page")!;
  await readyToOrder();
  customer.showBasket([
    { quantity: 1, setMenuId: null, picks: [{ menuItemId: "roast", options: [], extras: [] }] },
  ]);
  await expect.element(page.getByText("Nothing is ordered until you pay.")).toBeVisible();
  open("production");
  await page.getByRole("button", { name: "Add Roast pepper" }).click();
  await viewOrder().click();
  await expect.element(page.getByRole("textbox", { name: /^Name/ })).toBeVisible();
  expect(page.getByText("Nothing is ordered until you pay.").query()).toBeNull();
});

it("keeps the basket when the venue is the same", async () => {
  const { open } = returningPhone();
  open("production");
  await page.getByRole("button", { name: "Add Roast pepper" }).click();
  await expect.element(viewOrder()).toBeVisible();
  open("production");
  await expect.element(viewOrder()).toBeVisible();
});

it("sends an unanswered order again when the venue is the same", async () => {
  const { open, sent } = returningPhone();
  open("production");
  leaveOrderUnanswered();
  open("production");
  await expect.poll(() => sent[0]).toBe(pendingBody);
});

it("leaves a saved table visit alone", async () => {
  const code = "a".repeat(22);
  const { open, fetched } = returningPhone("/_order/t/" + code);
  vi.spyOn(PerformanceNavigationTiming.prototype, "type", "get").mockReturnValue("reload");
  sessionStorage.setItem("guest-visit:" + code, "practice-pass");
  open("preproduction", true);
  open("production", true);
  await expect.poll(() => fetched.mock.calls.length).toBeGreaterThan(0);
  expect(sessionStorage.getItem("guest-visit:" + code)).toBe("practice-pass");
  expect(fetched.mock.calls.map(([url]) => url)).not.toContain("/_order/api/visits");
});

it("changes nothing on a page with no stamp", async () => {
  const { open } = returningPhone();
  open("preproduction");
  await page.getByRole("button", { name: "Add Roast pepper" }).click();
  await expect.element(viewOrder()).toBeVisible();
  for (const environment of [undefined, "preproduction"] as const) {
    open(environment);
    await expect.element(viewOrder()).toBeVisible();
  }
});

it("keeps the order of an emailed link opened on live after practice", async () => {
  const { open } = returningPhone();
  open("preproduction");
  history.replaceState(null, "", "/_order/o/live-order-key");
  open("production");
  expect(sessionStorage.getItem("collection-order-key")).toBe("live-order-key");
});

it("still opens the menu when the browser refuses storage", async () => {
  const { open } = returningPhone();
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new DOMException("denied", "SecurityError");
  });
  open("production");
  await readyToOrder();
});

const moreCases = ["send", "choice", "course", "price", "ask", "sold", "wait", "refused"];
const moreReplies = ["retry", "limit", "late", "pick", "back", "first", "withdraw", "paid"];
it.each([...moreCases, ...moreReplies, "declined", "changed", "closed", "gone", "stock"])(
  "orders more of a sent dish: %s",
  async (mode) => {
    const code = crypto.randomUUID();
    const { read, order } = startBasketCheck(code);
    vi.spyOn(PerformanceNavigationTiming.prototype, "type", "get").mockReturnValue("navigate");
    const key = (edition: string) => JSON.stringify(["guest-basket", location.pathname, edition]);
    const picks = { answers: { heat: "b" }, extras: {} };
    const draft = JSON.stringify([
      { offer: "roast", picks, count: 1 },
      { offer: "bread", picks: { answers: {}, extras: {} }, count: 1 },
    ]);
    sessionStorage.setItem(key("lunch"), draft);
    onTestFinished(() => {
      for (const prefix of ["guest-visit:", "guest-bill:", "guest-dish:"])
        sessionStorage.removeItem(prefix + code);
      sessionStorage.removeItem("guest-send:" + location.pathname);
      sessionStorage.removeItem(key("supper"));
    });
    const dish = {
      ...shareableDish,
      counted: true,
      productId: "pepper",
      menuItemId: "roast",
      price: { min: "8.00", max: "8.00" },
      modifiers: [
        {
          kind: "options" as const,
          listId: "heat",
          name: "Heat",
          labels: ["Mild", "Hot"],
          labelIds: ["a", "b"],
          defaultLabelId: "a",
        },
      ],
    };
    const line = {
      ...dish,
      moveTo: [{ courseId: "sweet", name: "Dessert" }],
      lineId: "line",
      canChange: true,
      variantId: null,
      options: [{ listId: "heat", labelId: "b" }],
      extras: [],
      choices: ["Hot"],
      quantity: 2,
      cancelledQuantity: 0,
      state: "not_started",
      price: "13.00",
      setMenu: null,
    };
    const bill = { billId: "ours", number: 1, name: null, paid: false };
    const ordering = { state: "open" };
    const sends: string[] = [];
    const edits: unknown[] = [];
    const waiting = ["wait", "refused", "withdraw"].includes(mode);
    const retry = ["retry", "declined", "changed"].includes(mode);
    const what = { pick: "choice", closed: "time_closed", gone: "not_on_menu", stock: "sold_out" }[
      mode
    ];
    let release!: () => void;
    const pending = new Promise<void>((resolve) => (release = resolve));
    let checked!: () => void;
    let reply!: () => void;
    const basketCheck = new Promise<void>((resolve) => (checked = resolve));
    const basketReply = new Promise<void>((resolve) => (reply = resolve));
    let updated = false;
    let edition = "lunch";
    const decision = () => (edition === "lunch" ? "waiting" : mode === "wait" ? "sent" : "refused");
    const warnings = [{ key: "0", allergens: ["milk"] }];
    read.mockImplementation(async (url, init) => {
      const body = String(init?.body);
      const products = updated && mode === "late" ? ["pepper"] : [];
      if (url === "/_order/api/visits") return Response.json({ pass: code });
      if (url === "/_order/api/live/garden")
        return Response.json({
          menuVersionId: edition,
          ordering,
          soldOut: { products, optionLabels: mode === "sold" ? ["b"] : [] },
        });
      if (url === "/_order/api/check") {
        const { expectedTotal: price, table, dishes } = JSON.parse(body);
        if (mode === "back" && dishes.length === 2) {
          checked();
          await basketReply;
        }
        return Response.json({
          lines: [{ key: "0", price }],
          differences: [],
          warnings: table.party ? warnings : [],
        });
      }
      if (url === "/_order/api/dishes/line") {
        edits.push(JSON.parse(body).change);
        return Response.json({ table: {} });
      }
      if (url === "/_order/api/orders") {
        sends.push(body);
        if (mode === "back") await pending;
        if (what || (mode === "price" && sends.length === 1)) {
          const lines = what ? [] : [{ key: "0", price: "9.00" }];
          const differences = [{ key: what ? "0" : null, what: what ?? "price" }];
          const error = { code: "order.changed", params: { lines, differences } };
          return Response.json({ error }, { status: 409 });
        }
        if (retry && sends.length === 1)
          return new Response(null, { status: 429, headers: { "Retry-After": "61" } });
        if (retry && mode !== "retry") {
          const code = mode === "changed" ? "order.changed" : "table.waiting";
          return Response.json({ error: { code } }, { status: 409 });
        }
        if (waiting)
          return Response.json({ state: "waiting", submissionId: JSON.parse(body).submissionId });
        return Response.json({ table: {}, lineIds: ["extra"] });
      }
      if (String(url).startsWith("/_order/api/orders/"))
        return Response.json({
          submissionId: JSON.parse(sends[0]!).submissionId,
          state: String(url).endsWith("/withdraw") ? "withdrawn" : decision(),
          reason: "order.changed",
        });
      return Response.json({
        table: { name: "Garden", area: "Outside" },
        ordering,
        payFirst: mode === "first",
        askGuests: mode === "ask",
        guests: 4,
        call: "none",
        bills: [
          { ...bill, billId: "other", number: 2 },
          { ...bill, paid: updated && mode === "paid" },
        ],
        bill: {
          ...bill,
          ...emptyBill,
          total: "13.00",
          owed: "13.00",
          courses: [{ courseId: "main", name: "Main", after: null, dishes: [line] }],
        },
      });
    });
    const members = [
      dish,
      { ...dish, menuItemId: "bread", productId: "bread", name: "Bread", modifiers: [] },
    ];
    const publishedMenu = () => ({ ...menu, members, ordering: { edition, maxQuantity: 4 } });
    openMenu("none", {}, publishedMenu(), undefined, undefined, { order });
    const button = (name: string | RegExp) => page.getByRole("button", { name });
    const our = page.getByRole("tab", { name: "Our order" });
    if (mode === "back") await basketCheck;
    await our.click();
    await button("Change Roast pepper").click();
    const plus = button("Increase Roast pepper");
    if (mode === "sold") expect(page.getByRole("alert").query()).toBeNull();
    if (mode === "sold" || mode === "first")
      return void (await expect.element(plus).toBeDisabled());
    await expect.element(plus, { timeout: 800 }).toBeEnabled();
    const mild = page.getByRole("radio", { name: "Mild" });
    const dessert = page.getByRole("radio", { name: "Dessert" });
    if (mode === "choice" || mode === "course") {
      await (mode === "choice" ? mild : dessert).click();
      await expect.element(plus, { timeout: 500 }).toBeDisabled();
      await button("Save €13.00").click();
      await expect.element(our).toHaveAttribute("aria-selected", "true");
      expect(edits).toMatchObject([
        {
          quantity: 2,
          expectedPrice: "13.00",
          options: [{ labelId: mode === "choice" ? "a" : "b" }],
          courseId: mode === "course" ? "sweet" : null,
        },
      ]);
      expect(sends).toEqual([]);
      return;
    }
    await plus.click();
    if (mode === "send") {
      await expect.element(mild, { timeout: 500 }).toBeDisabled();
      expect(dessert.query()).toBeNull();
      expect(plus.element().matches(":focus")).toBe(true);
      const minus = button("Decrease Roast pepper");
      await minus.click();
      expect(minus.element().matches(":focus")).toBe(true);
      await expect.element(mild).toBeEnabled();
      await expect.element(dessert).toBeEnabled();
      await plus.click();
    }
    if (mode === "limit") {
      for (let i = 0; i < 3; i++) await plus.click();
      await expect.element(plus).toBeDisabled();
      await expect.element(button("Save €45.00")).toBeEnabled();
      return;
    }
    const save = button("Save €21.00");
    if (mode === "late" || mode === "paid" || what) {
      if (!what) {
        updated = true;
        document.dispatchEvent(new Event("visibilitychange"));
      } else await save.click();
      await expect.element(plus, { timeout: 1200 }).toBeDisabled();
      await expect.element(button("Save €13.00"), { timeout: 500 }).toBeVisible();
      const message = {
        late: "Sold out",
        paid: "This bill can no longer be changed.",
        closed: "Online orders are closed",
        gone: "The menu has changed",
        stock: "The order has changed.",
        pick: "That choice is no longer available.",
      }[mode]!;
      const alert = page.getByRole("alert").getByText(message);
      await expect.element(alert, { timeout: 600 }).toBeVisible();
      await mild.click();
      expect(alert.query()).toBeNull();
      return;
    }
    await save.click();
    if (mode === "back") {
      const root = document.querySelector("customer-menu-page")!;
      try {
        expect(root.shadowRoot!.querySelector(".order-bar wt-button[loading]")).toBeTruthy();
        reply();
        await new Promise(requestAnimationFrame);
        expect(root.inert).toBe(true);
        const popped = new Promise((resolve) =>
          window.addEventListener("popstate", resolve, { once: true }),
        );
        history.back();
        await popped;
        await root.updateComplete;
        expect(history.state?.customerMenuEdit).toBe(true);
        expect(root.shadowRoot!.querySelector(".order-bar wt-button[loading]")).toBeTruthy();
      } finally {
        release();
      }
    }
    if (mode === "ask") {
      await page.getByRole("button", { name: "No", exact: true }).click();
      const send = button("Send to the kitchen");
      await send.click();
      const warning = page.getByRole("dialog", { name: "Contains a selected allergen" });
      await expect.element(warning).toBeVisible();
      await send.click();
    }
    if (mode === "price") await button("Save €22.00").click();
    if (retry) {
      await expect.element(button("Send to the kitchen")).toBeEnabled();
      edition = "supper";
      const data = document.querySelector("#customer-menu-data")!;
      data.textContent = data.textContent!.replace('"edition":"lunch"', '"edition":"supper"');
      mountCustomerMenu(document);
      await button("Send to the kitchen").click();
      await expect.poll(() => sends.length).toBe(2);
      expect(sends[1]).toEqual(sends[0]);
    }
    if (waiting) {
      await expect.element(button("Change order")).toBeVisible();
      if (mode === "withdraw") await button("Change order").click();
      else edition = "supper";
      document.querySelector("customer-menu-page")!.menu = publishedMenu();
      document.dispatchEvent(new Event("visibilitychange"));
      await expect.element(button("Change order")).not.toBeInTheDocument();
    }
    await expect.element(our).toHaveAttribute("aria-selected", "true");
    const sent = JSON.parse(sends.at(-1)!);
    expect(sent.dishes).toMatchObject([
      { quantity: 1, menuItemId: "roast", options: [{ labelId: "b" }] },
    ]);
    expect(sent.expectedTotal).toBe(mode === "price" ? "9.00" : "8.00");
    expect(sent.table.bill).toEqual({ billId: "ours" });
    if (mode === "ask")
      expect(sent.table).toMatchObject({ party: { guests: 4, allergies: [] }, warnings });
    expect(edits).toEqual([]);
    expect(sessionStorage.getItem(key(edition))).toEqual(draft);
    const reason = {
      withdraw: "Order not sent.",
      changed: "The order has changed.",
      refused: "The order has changed.",
      declined: "Another order at this table is waiting for a waiter to accept it.",
    }[mode];
    const screen = page.elementLocator(document.querySelector("customer-menu-page")!);
    if (reason) await expect.element(screen.getByText(reason), { timeout: 800 }).toBeVisible();
    await page.getByRole("tab", { name: "Menu", exact: true }).click();
    if (reason) expect(screen.getByText(reason).query()).toBeNull();
    await expect.element(button(/View order \(2\)/)).toBeVisible();
  },
);

it.each(["en", "es", "ca", "ca-ES-valencia", "gl"])(
  "uses the house colours and type on the list and ends it with the localised report link in %s",
  async (language) => {
    await page.viewport(390, 844);
    const data = document.createElement("script");
    data.type = "application/json";
    data.id = "customer-menu-data";
    const main = document.createElement("main");
    main.id = "customer-menu";
    document.body.append(data, main);
    const reportUrl = "https://cloud.example/report#lang=" + (language === "en" ? "en" : "es");
    const appearance = prepareMenuAppearance(WAITRON_DEFAULTS, {
      pageColor: "#fff1dd",
      headingColor: "#881122",
      headingFont: "serif",
    });
    data.textContent = JSON.stringify({
      front: {
        name: "House",
        language,
        languages: [language],
        defaultLanguage: language,
        menus: [{ address: "lunch", name: "Lunch" }],
        appearance,
        reportUrl,
      },
    });
    mountCustomerMenu(document);
    const title = main.querySelector("h1")!;
    expect(getComputedStyle(title).color).toBe("rgb(136, 17, 34)");
    expect(getComputedStyle(title).fontFamily).toBe(
      getComputedStyle(title).getPropertyValue("--wt-menu-heading-font").trim(),
    );
    expect(getComputedStyle(main.querySelector("article")!).backgroundColor).toBe(
      "rgb(255, 241, 221)",
    );
    expect(document.documentElement.style.colorScheme).toBe("light");
    const report = main.querySelector<HTMLAnchorElement>("article > a:last-child")!;
    expect(report.textContent).toBe(guestMenuWords(language, "en").text.reportContent);
    expect(report.target).toBe("_top");
    expect(report.href).toBe(reportUrl);
    await expect.element(page.getByRole("link", { name: "Lunch" })).toBeVisible();
    const menu = page.getByRole("link", { name: "Lunch" }).element();
    expect(report.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    expect(getComputedStyle(report).textDecorationLine).toBe("underline");
    expect(parseFloat(getComputedStyle(report).fontSize)).toBeLessThan(
      parseFloat(getComputedStyle(menu).fontSize),
    );
    expect(getComputedStyle(report).color).not.toBe(getComputedStyle(menu).color);
    expect(report.getBoundingClientRect().left).toBe(title.getBoundingClientRect().left);
  },
);

it("keeps English ordering, menus named en and comida, and the language root distinct", async () => {
  await page.viewport(390, 844);
  const data = document.createElement("script");
  data.type = "application/json";
  data.id = "customer-menu-data";
  let main = document.createElement("main");
  main.id = "customer-menu";
  document.body.append(data, main);
  const front = {
    language: "en",
    defaultLanguage: "es",
    languages: ["en", "es"],
    name: "Terrace",
    address: "Main Street",
    ordering: { state: "open" },
    timeZone: "Europe/Madrid",
    at: "2026-12-27T12:00:00Z",
    readyAt: "2026-12-27T12:20:00Z",
    menus: [
      { address: "en", name: "Lunch" },
      { address: "comida", name: "Dinner" },
    ],
    cloudOrigin: "https://cloud.example",
  };
  data.textContent = JSON.stringify({ front });
  mountCustomerMenu(document);
  expect(main.querySelector("h1")?.textContent).toBe("Terrace");
  expect(main.querySelectorAll("wt-menu-row")).toHaveLength(3);
  const link = (name: RegExp) => page.getByRole("link", { name });
  await expect.element(link(/Order to collect.*13:20/)).toHaveAttribute("href", "/en/order");
  expect(main.textContent).toContain("Main Street");
  await expect.element(link(/Lunch/)).toHaveAttribute("href", "/en/menu/en");
  await expect.element(link(/Dinner/)).toHaveAttribute("href", "/en/menu/comida");
  expect(main.querySelector<HTMLAnchorElement>('a[href="/es"]')?.hreflang).toBe("es");
  expect(main.querySelector('a[href="/en"]')?.getAttribute("aria-current")).toBe("page");
  expect(main.textContent).toContain("Report illegal content");
  expect(main.scrollWidth).toBeLessThanOrEqual(390);
  data.textContent = JSON.stringify({
    front: { ...front, readyAt: null, firstTime: "2026-12-27T14:00:00Z" },
  });
  mountCustomerMenu(document);
  await expect
    .element(link(/Order to collect.*Ready at 15:00/))
    .toHaveAttribute("href", "/en/order");
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const refresh = vi.spyOn(window, "fetch");
  onTestFinished(() => {
    refresh.mockRestore();
    vi.useRealTimers();
  });
  const update = async (answer: unknown) => {
    refresh.mockResolvedValueOnce(Response.json(answer));
    await vi.advanceTimersByTimeAsync(10_000);
  };
  data.textContent = JSON.stringify({
    front: {
      ...front,
      language: "es",
      menus: [],
      readyAt: null,
      ordering: { state: "closed", opensAt: "2026-12-28T08:00:00Z" },
    },
  });
  mountCustomerMenu(document);
  await expect.element(link(/09:00/)).toHaveAttribute("aria-disabled", "true");
  const single = link(/09:00/).element();
  expect(single.hasAttribute("href")).toBe(false);
  expect(single.querySelector('[part="chevron"]')).toBeNull();
  await update({
    ...front,
    departmentName: "Deli",
    departmentAddress: "deli",
    now: null,
    times: [{ at: "2026-12-27T14:00:00Z" }],
  });
  await expect.element(link(/Pedir para recoger.*15:00/)).toHaveAttribute("href", "/es/pedir");
  expect(main.querySelectorAll("h2")).toHaveLength(1);
  main.remove();
  main = document.createElement("main");
  main.id = "customer-menu";
  document.body.append(main);
  const departments = [
    {
      ...front,
      departmentName: "Deli",
      departmentAddress: "deli",
      readyAt: null,
      ordering: { state: "closed", opensAt: "2026-12-28T08:00:00Z" },
    },
    { ...front, departmentName: "Restaurant", departmentAddress: "dining" },
  ];
  data.textContent = JSON.stringify({
    front: { ...front, departments: [...departments].reverse(), collectionOnly: true, menus: [] },
  });
  mountCustomerMenu(document);
  expect.soft(main.querySelector("h2")?.textContent?.trim()).toBe("Order from");
  expect.soft(main.querySelector("wt-menu-row")?.getAttribute("label")).toBe("Deli");
  await expect.element(link(/Deli.*09:00/)).toBeVisible();
  const closed = link(/Deli.*09:00/).element();
  expect.soft(closed.getAttribute("aria-disabled")).toBe("true");
  expect.soft(closed.hasAttribute("href")).toBe(false);
  expect(getComputedStyle(closed).opacity).toBe("1");
  expect(getComputedStyle(closed).color).toBe(
    getComputedStyle(closed.querySelector("small")!).color,
  );
  expect.soft(closed.querySelector('[part="chevron"]')).toBeNull();
  await expect.element(link(/Restaurant.*13:20/)).toHaveAttribute("href", "/en/order/dining");
  expect(main.querySelector('a[hreflang="es"]')?.getAttribute("href")).toBe("/es/pedir");
  const restaurant = { ...departments[1], now: { readyAt: "2026-12-27T12:30:00Z" }, times: [] };
  const paused = { ...departments[0], ordering: { state: "paused" }, now: null, times: [] };
  await update([paused, { ...restaurant, ordering: { state: "closed" }, now: null }]);
  await expect.poll(() => main.querySelectorAll("wt-menu-row[disabled]").length).toBe(2);
  await update([
    { ...paused, ordering: { state: "open" }, times: [{ at: "2026-12-27T14:00:00Z" }] },
    restaurant,
  ]);
  await expect.element(link(/Deli.*15:00/)).toHaveAttribute("href", "/en/order/deli");
  const dining = link(/Restaurant.*13:30/).element() as HTMLElement;
  dining.focus();
  await update([restaurant]);
  await expect.poll(() => main.querySelectorAll("wt-menu-row").length).toBe(1);
  expect.soft(dining.matches(":focus")).toBe(true);
  refresh.mockResolvedValueOnce(Response.json({ ordering: { state: "off" }, times: [] }));
  document.dispatchEvent(new Event("visibilitychange"));
  await expect
    .element(link(/Online orders are closed/), { timeout: 1000 })
    .toHaveAttribute("aria-disabled", "true");
  await update({ ...restaurant, departmentAddress: undefined });
  await expect
    .element(link(/Restaurant.*13:30/), { timeout: 1000 })
    .toHaveAttribute("href", "/en/order");
  vi.useRealTimers();
  refresh.mockRestore();
  data.textContent = JSON.stringify({ front: { ...front, departments } });
  mountCustomerMenu(document);
  expect(main.querySelector("h2")?.textContent?.trim()).toBe("Order for collection");
  expect(main.querySelectorAll("wt-menu-row")).toHaveLength(4);
  await expect.element(link(/Lunch/)).toHaveAttribute("href", "/en/menu/en");
  expect(main.querySelector('a[hreflang="es"]')?.getAttribute("href")).toBe("/es");
  data.textContent = JSON.stringify({
    front: { ...front, departments, language: "eu", languages: ["eu", "es"], menus: [] },
  });
  mountCustomerMenu(document);
  expect(main.querySelector("h2")?.closest("[lang]")?.getAttribute("lang")).toBe("es");
  expect(main.querySelector("wt-menu-row")?.lang).toBe("es");
  expect(link(/Lunch|Dinner/).query()).toBeNull();
  data.textContent = JSON.stringify({
    front: { ...front, language: "es", ordering: undefined, readyAt: undefined },
  });
  mountCustomerMenu(document);
  expect(main.querySelectorAll("h2")).toHaveLength(1);
  await expect.element(link(/Lunch/)).toHaveAttribute("href", "/es/carta/en");
  expect(main.querySelector('a[hreflang="en"]')?.getAttribute("href")).toBe("/en/menu");
  expect(link(/Pedir/).query()).toBeNull();
});

it("uses the same collection basket from a translated ordering address", async () => {
  await collectionBasket(null, undefined, "en", "/en/order");
  expect(location.pathname).toBe("/_order/collect");
  expect(location.hash).toBe("#en");
});

it("opens a dish in comida with its Spanish link and a menu named en as a menu", async () => {
  atPath(`/en/menu/comida/dish/${dishId}`);
  const main = openMenu("none", {}, { ...menu, members: [shareableDish] }, undefined, undefined, {
    address: "comida",
  });
  await expect.element(page.getByRole("button", { name: "Back to menu" })).toBeVisible();
  expect(main.querySelector('a[hreflang="es"]')?.getAttribute("href")).toBe(
    `/es/carta/comida/dish/${dishId}`,
  );
});

it("opens the menu named en under carta", () => {
  atPath("/es/carta/en");
  const main = openMenu("none", {}, { ...menu, language: "es" }, undefined, undefined, {
    address: "en",
    defaultLanguage: "es",
  });
  expect(main.querySelector('a[hreflang="en"]')?.getAttribute("href")).toBe("/en/menu/en");
});
