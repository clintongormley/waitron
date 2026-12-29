import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  DEFAULT_CUSTOMER_MENU_PRINT,
  SUPPORTED_LOCALES,
  contentLanguageDisplayName,
  guestMenuWords,
  formatMoney,
  type CustomerMenuAppearance,
  type CustomerMenuPhotoSize,
  type PublicGuestMenu,
} from "@waitron/shared";
import { BASQUE_NATIVE_NAME } from "@waitron/shared/src/locales.js";
import { expectNoA11yViolations } from "@waitron/ui/src/a11y-helpers.js";
import { contrastRatio } from "@waitron/ui-core/theme";
import { WAITRON_DEFAULTS } from "@waitron/ui-core/theme/waitron";
import { menuAppearances, published } from "../test/published-menu.js";
import { four } from "../test/split-bill.js";
import { prepareMenuAppearance } from "./customer-menu-appearance.js";
import { renderPrintMenu } from "./customer-menu-print.js";
import { rememberPaidCollection } from "./collection-checkout.js";
import { sendCollection } from "./collection-send.js";
import type { CustomerMenuSnapshot } from "./customer-menu-snapshot.js";
import { mountCustomerMenu } from "./main.js";
import "./main.css";

const image = `${"a".repeat(64)}.webp`;
const dishPhotos = {
  list: "/_customer-menu/photos/roast-pepper-square.webp",
  detail: "/_customer-menu/photos/roast-pepper-detail.webp",
};
const menu: PublicGuestMenu = {
  name: "Lunch for guests",
  language: "en",
  languages: ["en", "es"],
  members: [
    {
      kind: "product",
      name: "Roast pepper",
      description: "",
      image,
      price: { min: "6.50", max: "6.50" },
      unit: "",
      allergens: {},
      dietary: [],
      variants: [],
      modifiers: [],
    },
  ],
};

function openMenu(
  photos: CustomerMenuPhotoSize,
  photoUrls: Record<string, typeof dishPhotos>,
  published = menu,
  appearance?: unknown,
  logoUrl?: string,
  {
    order,
    address = "lunch",
    cloudOrigin,
    fontUrls,
    defaultLanguage = "en",
  }: {
    order?: NonNullable<CustomerMenuSnapshot["order"]>;
    address?: string;
    cloudOrigin?: string;
    fontUrls?: Record<string, string>;
    defaultLanguage?: string;
  } = {},
) {
  const data = document.createElement("script");
  data.type = "application/json";
  data.id = "customer-menu-data";
  data.textContent = JSON.stringify({
    address,
    order,
    defaultLanguage,
    photos,
    menu: published,
    photoUrls,
    logoUrl,
    fontUrls,
    appearance,
    cloudOrigin,
  });
  const main = document.createElement("main");
  main.id = "customer-menu";
  document.body.append(data, main);
  mountCustomerMenu(document);
  return main;
}

const viewport = [innerWidth, innerHeight] as const;
afterEach(async () => {
  for (const entry of Object.keys(sessionStorage))
    if (entry.startsWith("collection-number:") || entry.startsWith("collection-changed:"))
      sessionStorage.removeItem(entry);
  localStorage.removeItem("collection-active-payment");
  sessionStorage.removeItem("collection-time");
  sessionStorage.removeItem("collection-contact");
  document.querySelector("#customer-menu")?.remove();
  document.querySelector("#customer-menu-data")?.remove();
  document.documentElement.lang = "en";
  document.documentElement.style.removeProperty("color-scheme");
  document.title = "";
  if (innerWidth !== viewport[0] || innerHeight !== viewport[1]) await page.viewport(...viewport);
});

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

const dishId = "e63762b0-da86-4f4e-920b-23de0e97ab33";
const dishPath = `/en/menu/lunch/dish/${dishId}`;
const shareableDish = { ...menu.members[0]!, dishId, kind: "product" } as Extract<
  PublicGuestMenu["members"][number],
  { kind: "product" }
>;

function atPath(path: string) {
  const url = location.href;
  const state = history.state;
  const scrollRestoration = history.scrollRestoration;
  onTestFinished(() => {
    history.replaceState(state, "", url);
    expect(history.scrollRestoration).toBe(scrollRestoration);
  });
  history.replaceState(null, "", path);
}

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

function startBasketCheck(table: string) {
  atPath("/_order/t/" + table);
  const key = JSON.stringify(["guest-basket", location.pathname, "lunch"]);
  onTestFinished(() => {
    sessionStorage.removeItem(key);
    vi.restoreAllMocks();
  });
  const read = vi.spyOn(window, "fetch").mockImplementation(async () =>
    Response.json({
      menuVersionId: "lunch",
      ordering: { state: "open" },
      soldOut: { products: [], optionLabels: [] },
    }),
  );
  const order = { place: "garden", label: "Garden", visit: true };
  return { read, order };
}

const emptyBill = { courses: [], setMenus: [], discount: "0.00", total: "0.00" };

it("opens the only bill and follows its move and merge through reload until the visit ends", async () => {
  const code = crypto.randomUUID();
  atPath("/_order/t/" + code);
  const pass = crypto.randomUUID();
  const navigation = vi
    .spyOn(PerformanceNavigationTiming.prototype, "type", "get")
    .mockReturnValue("navigate");
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    sessionStorage.removeItem("guest-visit:" + code);
    sessionStorage.removeItem("guest-bill:" + code);
  });
  const reads: string[] = [];
  let ended = false;
  const read = vi.spyOn(window, "fetch").mockImplementation(async (url) => {
    if (url === "/_order/api/visits") return Response.json({ pass });
    if (url === "/_order/api/live/garden")
      return Response.json({
        menuVersionId: "lunch",
        ordering: { state: "open" },
        soldOut: { products: [], optionLabels: [] },
      });
    reads.push(String(url));
    if (ended) return Response.json({ error: { code: "visit.ended" } }, { status: 410 });
    const selected = url !== "/_order/api/table";
    return Response.json({
      table: { name: selected ? "Window" : "Patio", area: "Garden" },
      ordering: { state: "open" },
      place: "garden",
      bills: [{ billId: "first", number: 1, name: null }],
      ...(selected && {
        bill: { ...emptyBill, billId: "merged", number: 1, name: null },
      }),
    });
  });
  const open = () =>
    openMenu(
      "none",
      {},
      {
        ...menu,
        members: [{ ...shareableDish, counted: true, productId: "pepper", menuItemId: "roast" }],
        ordering: { edition: "lunch", maxQuantity: 4 },
      },
      undefined,
      undefined,
      { order: { place: "garden", label: "Original", visit: true } },
    );
  const main = open();
  await vi.advanceTimersByTimeAsync(0);
  await expect.poll(() => reads).toEqual(["/_order/api/table", "/_order/api/table/first"]);
  expect(read).toHaveBeenCalledWith(
    "/_order/api/table/first",
    expect.objectContaining({
      cache: "no-store",
      headers: { Authorization: "Bearer " + pass, "Accept-Language": "en" },
    }),
  );
  await expect.element(page.getByText("Window")).toBeVisible();
  main.remove();
  document.querySelector("#customer-menu-data")!.remove();
  navigation.mockReturnValue("reload");
  const second = open();
  await vi.advanceTimersByTimeAsync(0);
  await expect.poll(() => reads.slice(2)).toEqual(["/_order/api/table/merged"]);
  await expect.element(page.getByText("Window")).toBeVisible();
  const add = page.getByRole("button", { name: "Add Roast pepper" });
  expect(add.query()).toBeTruthy();
  ended = true;
  await vi.advanceTimersByTimeAsync(10000);
  await expect.poll(() => page.getByText("Window").query()).toBeNull();
  await vi.advanceTimersByTimeAsync(10000);
  expect(add.query()).toBeNull();
  expect(reads).toHaveLength(4);
  second.remove();
  document.querySelector("#customer-menu-data")!.remove();
  ended = false;
  open();
  await expect.poll(() => reads.slice(4)).toEqual(["/_order/api/table/merged"]);
  await expect.element(page.getByText("Window")).toBeVisible();
  expect(read.mock.calls.filter(([url]) => url === "/_order/api/visits")).toHaveLength(1);
});

it("chooses by number and name, reopens from the table and follows a moved bill alone", async () => {
  const code = crypto.randomUUID();
  atPath("/_order/t/" + code);
  vi.spyOn(PerformanceNavigationTiming.prototype, "type", "get").mockReturnValue("navigate");
  onTestFinished(() => {
    vi.restoreAllMocks();
    sessionStorage.removeItem("guest-visit:" + code);
    sessionStorage.removeItem("guest-bill:" + code);
  });
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const replies: (() => void)[] = [];
  let delayedRead = false;
  let movedName = "Window";
  const bills = [
    { billId: "a", number: 1, name: "Alex" },
    { billId: "b", number: 2, name: "Sam" },
  ];
  const reads: string[] = [];
  let call = "none";
  let billRequested = false;
  const posts: RequestInit[] = [];
  vi.spyOn(window, "fetch").mockImplementation(async (url, init) => {
    if (url === "/_order/api/call") {
      posts.push(init!);
      if (posts.length <= 2)
        await new Promise<void>((resolve) => {
          replies.push(resolve);
        });
      if (posts.length === 1 || posts.length === 3) return new Response(null, { status: 503 });
      if (posts.length === 2) call = "calling";
      else billRequested = true;
      url = "/_order/api/table/a";
    }
    if (url === "/_order/api/visits") return Response.json({ pass: code });
    if (url === "/_order/api/live/garden")
      return Response.json({
        menuVersionId: "lunch",
        ordering: { state: "open" },
        soldOut: { products: [], optionLabels: [] },
      });
    reads.push(String(url));
    const delayed = reads.length === 3;
    if (reads.length === 2 || delayed)
      await new Promise<void>((resolve) => {
        replies.push(resolve);
      });
    const bill = bills.find((b) => url === "/_order/api/table/" + b.billId);
    const movedAlone = bill?.billId === "a";
    const snapshot = {
      table: { name: movedAlone ? movedName : "Patio", area: "Garden" },
      ordering: { state: "open" },
      place: "garden",
      bills: movedAlone ? [bill] : bills,
      movedAlone,
      call,
      billRequested,
      bill: bill && {
        ...bill,
        ...emptyBill,
        setMenus: [{ id: "lunch", name: "Lunch", price: "12.00" }],
        total: "12.00",
        paid: "2.50",
        waiting: "3.50",
        owed: "6.00",
        payments: [],
      },
    };
    const response = Response.json(init?.method === "POST" ? { table: snapshot } : snapshot);
    if (delayed) {
      const read = response.json.bind(response);
      response.json = async () => {
        const body: unknown = await read();
        delayedRead = true;
        return body;
      };
    }
    return response;
  });
  openMenu(
    "none",
    {},
    { ...menu, ordering: { edition: "lunch", maxQuantity: 4 } },
    undefined,
    undefined,
    { order: { place: "garden", label: "Original", visit: true } },
  );
  const question = page.getByText("Which bill is yours?");
  await expect.element(page.getByText("Patio")).toBeVisible();
  expect(question.query()).not.toBeNull();
  expect(question.element().tagName).toBe("H2");
  expect(page.getByRole("button", { name: /Patio/ }).query()).toBeNull();
  expect(reads).toEqual(["/_order/api/table"]);
  await expect.element(page.getByText("Bill 2")).toBeVisible();
  const firstChoice = page.getByRole("button", { name: /Sam/ }).element();
  expect(firstChoice).not.toHaveAttribute("aria-pressed");
  expect(firstChoice.querySelector('[part="chevron"]')).not.toBeNull();
  await page.getByText("Sam", { exact: true }).click();
  await expect.poll(() => reads.at(-1)).toBe("/_order/api/table/b");
  await vi.advanceTimersByTimeAsync(10000);
  expect(reads.at(2)).toBe("/_order/api/table/b");
  replies[0]!();
  await expect.element(question).not.toBeInTheDocument();
  const picker = page.getByRole("button", { name: /Patio/ });
  await expect.element(page.getByRole("button", { name: /Patio.*Sam/ })).toBeVisible();
  expect(picker.element()).toHaveAttribute("aria-expanded", "false");
  await picker.click();
  await expect.element(picker).toHaveAttribute("aria-expanded", "true");
  expect(page.getByRole("button", { name: /Bill 2.*Sam/ }).element()).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(page.getByRole("button", { name: /Alex/ }).element()).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await page.getByText("Alex").click();
  await expect.element(page.getByText("Window")).toBeVisible();
  replies[1]!();
  await expect.poll(() => delayedRead).toBe(true);
  expect(sessionStorage.getItem("guest-bill:" + code)).toBe(code + ":a");
  await expect.element(page.getByText("Window")).toBeVisible();
  expect(page.getByRole("button", { name: /Window/ }).query()).toBeNull();
  expect(question.query()).toBeNull();
  const waiter = page.getByRole("button", { name: "Call waiter" });
  await expect.element(waiter, { timeout: 2000 }).toBeVisible();
  await waiter.click();
  await page.getByRole("tab", { name: "Our order" }).click();
  await expect.element(waiter, { timeout: 1000 }).toHaveAttribute("aria-busy", "true");
  const before = reads.length;
  movedName = "Terrace";
  await vi.advanceTimersByTimeAsync(10000);
  expect(reads.length).toBeGreaterThan(before);
  await expect.element(page.getByText("Terrace", { exact: true })).toBeVisible();
  await expect.element(waiter).toHaveAttribute("aria-busy", "true");
  replies[2]!();
  const failed = page.getByRole("alert").getByText("Request unsuccessful, please try again.");
  await expect.element(failed).toBeVisible();
  movedName = "Window";
  await vi.advanceTimersByTimeAsync(10000);
  await expect.element(page.getByText("Window", { exact: true })).toBeVisible();
  await expect.element(failed).toBeVisible();
  await waiter.click();
  await vi.advanceTimersByTimeAsync(10000);
  const root = page.getByText("Garden", { exact: true }).element().getRootNode() as ShadowRoot;
  expect(root.querySelector("[data-pay-received]")?.textContent ?? "").toMatch(/Paid.*2\.50/s);
  expect(root.querySelector("[data-pay-reserved]")?.textContent ?? "").toMatch(/3\.50/s);
  expect(root.querySelector("[data-pay-outstanding]")?.textContent ?? "").toMatch(
    /Still to pay.*6\.00/s,
  );
  const live = root.querySelector('article > .order-announcement[role="status"]');
  expect(live).toMatchTextContent(/^$/);
  const tab = page.getByRole("tab", { name: "Our order" });
  (tab.element() as HTMLElement).focus();
  expect(tab.element().matches(":focus")).toBe(true);
  replies[3]!();
  await expect.element(page.getByText("Calling a waiter", { exact: true }).first()).toBeVisible();
  expect(live).toMatchTextContent("Calling a waiter");
  expect(tab.element().matches(":focus")).toBe(true);
  expect(posts[1]?.method).toBe("POST");
  expect(new Headers(posts[1]?.headers).get("Authorization")).toBe("Bearer " + code);
  expect(JSON.parse(String(posts[1]?.body))).toEqual({ what: "waiter", billId: "a" });
  call = "coming";
  await page.getByRole("tab", { name: "Our order" }).click();
  await expect.element(page.getByText("A waiter is on the way").first()).toBeVisible();
  expect(live).toMatchTextContent("A waiter is on the way");
  const ask = page.getByRole("button", { name: "Ask for the bill" });
  expect(
    (ask.element().getRootNode() as ShadowRoot).host.closest("wt-foot-button-bar"),
  ).not.toBeNull();
  await ask.click();
  await expect.element(failed).toBeVisible();
  expect(failed.element().closest("wt-foot-button-bar")).toBe(
    (ask.element().getRootNode() as ShadowRoot).host.closest("wt-foot-button-bar"),
  );
  await ask.click();
  await expect.element(page.getByText("Bill requested").first()).toBeVisible();
  expect(live).toMatchTextContent("Bill requested");
  expect(JSON.parse(String(posts[3]?.body))).toEqual({ what: "bill", billId: "a" });
  expect(page.getByRole("button", { name: "Pay" }).query()).toBeNull();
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

async function seatedBasket(
  questions: { payFirst?: boolean; askGuests: boolean; guests?: number },
  refusal?: string,
  extras: string[] = [],
  recheck?: () => Response,
  unanswered = false,
  paid: boolean | "another-open" = false,
) {
  const code = crypto.randomUUID();
  const { read, order } = startBasketCheck(code);
  vi.spyOn(PerformanceNavigationTiming.prototype, "type", "get").mockReturnValue("navigate");
  onTestFinished(() => {
    sessionStorage.removeItem("guest-visit:" + code);
    sessionStorage.removeItem("guest-bill:" + code);
  });
  const bill = { billId: "first", number: 1, name: null };
  let inFlight: string | null = null;
  const sends: RequestInit[] = [];
  const checks: RequestInit[] = [];
  let release!: (response: Response) => void;
  const first = new Promise<Response>((resolve) => {
    release = resolve;
  });
  const quote = (price: string) =>
    Response.json({
      lines: [{ key: "0", price }],
      differences: [{ key: null, what: "price" }],
      total: price,
    });
  read.mockImplementation(async (url, init) => {
    if (url === "/_order/api/visits") return Response.json({ pass: "signed" });
    if (url === "/_order/api/orders") {
      inFlight = sessionStorage.getItem("guest-send:" + location.pathname);
      sends.push(init!);
      if (refusal === "wait" || (unanswered && sends.length === 1))
        return new Response(null, { status: 429, headers: { "Retry-After": "61" } });
      if (refusal === "table.seated" && sends.length > 1)
        return Response.json({ table: {}, lineIds: ["pepper"] });
      if (refusal === "table.waiting" && sends.length === 2)
        return Response.json(
          { error: { code: "order.changed", params: await quote("8.00").json() } },
          { status: 409 },
        );
      if (refusal && !refusal.startsWith("allergy")) {
        if (refusal === "bill.closed") bill.billId = "merged";
        return Response.json({ error: { code: refusal, params: {} } }, { status: 409 });
      }
      if (sends.length === 1) {
        const params = refusal === "allergy" ? newAllergy : await quote("8.00").json();
        if (refusal === "allergy-price") params.warnings = newAllergy.warnings;
        return Response.json({ error: { code: "order.changed", params } }, { status: 409 });
      }
      return Response.json({ table: {}, lineIds: ["pepper"] });
    }
    if (url === "/_order/api/check") {
      checks.push(init!);
      return checks.length === 1 ? first : (recheck?.() ?? quote("14.00"));
    }
    if (url === "/_order/api/live/garden")
      return Response.json({
        menuVersionId: "lunch",
        ordering: { state: "open" },
        soldOut: { products: [], optionLabels: [] },
      });
    const second = { billId: "second", number: 2, name: null, paid: false };
    const free = refusal === "table.seated" && !sends.length;
    const view = {
      table: { name: "Garden", area: "Outside" },
      ordering: { state: "open" },
      payFirst: false,
      call: "none",
      ...questions,
      bills: free
        ? []
        : [
            { ...bill, paid: !!paid },
            ...(paid === "another-open" && url !== "/_order/api/table" ? [second] : []),
          ],
      bill:
        free || url === "/_order/api/table"
          ? undefined
          : { ...emptyBill, ...(url === "/_order/api/table/second" ? second : bill) },
    };
    return Response.json(
      url === "/_order/api/call" ? { table: { ...view, call: "calling" } } : view,
    );
  });
  const dish = { ...shareableDish, counted: true, productId: "pepper", menuItemId: "roast" };
  openMenu(
    "none",
    {},
    {
      ...menu,
      members: [
        dish,
        ...extras.map((name) => ({ ...dish, name, productId: name, menuItemId: name })),
      ],
      ordering: { edition: "lunch", maxQuantity: 4 },
    },
    undefined,
    undefined,
    {
      order: { ...order, tablePay: questions.payFirst },
    },
  );
  await page.getByRole("button", { name: "Add Roast pepper" }).click();
  for (const name of extras) await page.getByRole("button", { name: "Add " + name }).click();
  await page.getByRole("button", { name: /View order/ }).click();
  if (paid !== "another-open") await expect.poll(() => checks.length).toBe(1);
  return { checks, release, quote, sends, read, inFlight: () => inFlight };
}

it.each([true, false])(
  "pay-first basket uses the quoted waiter decision %s on both buttons",
  async (needsWaiter) => {
    const { release, quote } = await seatedBasket({ askGuests: true, payFirst: true });
    release(Response.json({ ...(await quote("7.00").json()), needsWaiter }));
    await expect.element(page.getByText("The total has changed to €7.00.")).toBeVisible();
    expect(page.getByRole("button", { name: /Garden Outside Bill/ }).query()).toBeNull();
    const name = needsWaiter ? "Send order" : "Pay €7.00";
    await page.getByRole("button", { name }).click();
    await expect.element(page.getByRole("dialog", { name: "Before we send it" })).toBeVisible();
    await expect.element(page.getByRole("button", { name })).toBeDisabled();
  },
);

it("uses the staff count and checks an explicit No without asking for the count", async () => {
  const { checks } = await seatedBasket({ askGuests: true, guests: 4 });
  await page.getByRole("button", { name: "Send to the kitchen" }).click();
  await expect
    .element(page.getByRole("dialog", { name: "Before we send it" }), { timeout: 1000 })
    .toBeVisible();
  expect(page.getByText("How many are you?").query()).toBeNull();
  await expect.element(page.getByText("Any allergies?"), { timeout: 1000 }).toBeVisible();
  await page.getByRole("button", { name: "No", exact: true }).click();
  await expect.poll(() => checks.length).toBe(2);
  expect(JSON.parse(String(checks[1]!.body)).table.party).toEqual({ guests: 4, allergies: [] });
});

it("checks an unknown count with the guest's broad allergy choices", async () => {
  await page.viewport(390, 844);
  const { checks, release, quote } = await seatedBasket({ askGuests: true });
  release(quote("7.00"));
  await expect.element(page.getByText("The total has changed to €7.00.")).toBeVisible();
  await page.getByRole("button", { name: "Send to the kitchen" }).click();
  await expect
    .element(page.getByRole("dialog", { name: "Before we send it" }), { timeout: 1000 })
    .toBeVisible();
  await expect.element(page.getByText("How many are you?"), { timeout: 1000 }).toBeVisible();
  await expect.element(page.getByRole("group", { name: "How many are you?" })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Send to the kitchen" })).toBeDisabled();
  const ten = page.getByRole("button", { name: "10+" }).element();
  const label = new Range();
  label.selectNodeContents(ten.querySelector('[part="label"]')!);
  const box = ten.getBoundingClientRect();
  const digits = label.getBoundingClientRect();
  expect(Math.abs(digits.left + digits.right - box.left - box.right)).toBeLessThan(2);
  await page.getByRole("button", { name: "10+" }).click();
  await page.getByRole("button", { name: "Increase Guests" }).click();
  await page.getByRole("button", { name: "Yes", exact: true }).click();
  await page.getByRole("button", { name: "Molluscs", exact: true }).click();
  await expect.poll(() => checks.length).toBe(2);
  expect(JSON.parse(String(checks[1]!.body)).table.party).toEqual({
    guests: 11,
    allergies: ["molluscs"],
  });
  const send = page.getByRole("button", { name: "Send to the kitchen" });
  expect.soft(send.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => send.element().matches(":focus"), { timeout: 1000 }).toBe(true);
});

it("checks the seated guest's basket on opening and ignores an earlier price after edits", async () => {
  const { checks, release, quote } = await seatedBasket({ askGuests: false });
  expect(page.getByText("Any allergies?").query()).toBeNull();
  expect(new Headers(checks[0]!.headers).get("Authorization")).toBe("Bearer signed");
  expect(new Headers(checks[0]!.headers).get("Accept-Language")).toBe("en");
  expect(JSON.parse(String(checks[0]!.body))).toEqual({
    table: { bill: { billId: "first" }, party: null },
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
  });
  await page.getByRole("button", { name: "Change Roast pepper" }).click();
  await page.getByRole("button", { name: "Increase Roast pepper" }).click();
  await page.getByRole("button", { name: "Save €13.00" }).click();
  await expect.element(page.getByRole("alert")).toMatchTextContent("€14.00");
  expect(JSON.parse(String(checks[1]!.body)).expectedTotal).toBe("13.00");
  const old = quote("7.00");
  release(old);
  await expect.poll(() => old.bodyUsed).toBe(true);
  await expect.element(page.getByRole("alert")).toMatchTextContent("€14.00");
  await page.getByRole("button", { name: "Back to menu" }).click();
  await expect.element(page.getByRole("button", { name: "View order (2) €14.00" })).toBeVisible();
  expect(checks).toHaveLength(2);
});

it("retries only the current seated basket after editing during a busy spell", async () => {
  const busy = () => new Response(null, { status: 429, headers: { "Retry-After": "1" } });
  let again = true;
  const { checks, release, quote } = await seatedBasket({ askGuests: false }, undefined, [], () => {
    if (again) {
      again = false;
      return busy();
    }
    return quote("14.00");
  });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    release(busy());
    await vi.advanceTimersByTimeAsync(1);
    // A locator's click can move the fake clock while it waits.
    const dish = page.getByRole("button", { name: "Change Roast pepper" });
    await expect.element(dish).toBeVisible();
    (dish.element() as HTMLElement).click();
    const increase = page.getByRole("button", { name: "Increase Roast pepper" });
    await expect.element(increase).toBeVisible();
    (increase.element() as HTMLElement).click();
    const save = page.getByRole("button", { name: "Save €13.00" });
    await expect.element(save).toBeVisible();
    (save.element() as HTMLElement).click();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(1199);
    expect(checks).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
  } finally {
    vi.useRealTimers();
  }
  for (const check of checks)
    expect(new Headers(check.headers).get("Authorization")).toBe("Bearer signed");
  await expect.element(page.getByRole("alert")).toMatchTextContent("€14.00");
  expect(checks.map((check) => JSON.parse(String(check.body)).dishes[0].quantity)).toEqual([
    1, 2, 2,
  ]);
});

it.each(["page", "basket"])("drops the pending retry when the %s goes away", async (what) => {
  const { checks, release } = await seatedBasket({ askGuests: false });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    release(new Response(null, { status: 429, headers: { "Retry-After": "1" } }));
    await vi.advanceTimersByTimeAsync(1);
    const customer = document.querySelector("customer-menu-page")!;
    if (what === "page") customer.remove();
    else {
      customer.place = undefined;
      await customer.updateComplete;
    }
    await vi.advanceTimersByTimeAsync(1000);
    expect(checks).toHaveLength(1);
  } finally {
    vi.useRealTimers();
  }
});

it("keeps the signed basket when the box asks for more than a minute", async () => {
  const { checks, release, sends } = await seatedBasket({ askGuests: false });
  release(new Response(null, { status: 429, headers: { "Retry-After": "61" } }));
  await expect.element(page.getByRole("alert")).toMatchTextContent("Request unsuccessful");
  await expect.element(page.getByRole("button", { name: "Change Roast pepper" })).toBeVisible();
  expect(checks).toHaveLength(1);
  expect(sends).toHaveLength(0);
});

it.each(["sold_out", "time_closed"])(
  "sets a %s dish aside and keeps the available price",
  async (what) => {
    const available = { lines: [{ key: "1", price: "7.00" }], total: "7.00" };
    const { release, checks } = await seatedBasket({ askGuests: false }, undefined, ["Bread"], () =>
      Response.json({ ...available, differences: [] }),
    );
    release(Response.json({ ...available, differences: [{ key: "0", what }] }));
    const root = document.querySelector("customer-menu-page")!.shadowRoot!;
    await expect.poll(() => checks.length).toBe(2);
    expect(JSON.parse(String(checks[1]!.body)).dishes).toMatchObject([
      { key: "1", menuItemId: "Bread" },
    ]);
    await expect
      .poll(() => root.querySelector(".order-line[data-sold-out]")?.textContent)
      .toContain("Roast pepper");
    await expect.poll(() => root.querySelector(".order-summary")?.textContent).toContain("€7.00");
  },
);

it("checks again after a failed price check without placing an order", async () => {
  const { release, sends, checks } = await seatedBasket({ askGuests: false });
  release(new Response(null, { status: 503 }));
  await expect.element(page.getByRole("alert")).toMatchTextContent("Request unsuccessful");
  const send = page.getByRole("button", { name: "Send to the kitchen" });
  await expect.element(send, { timeout: 1000 }).toBeEnabled();
  await send.click();
  await expect.element(page.getByRole("alert")).toMatchTextContent("€14.00");
  expect(checks).toHaveLength(2);
  expect(sends).toHaveLength(0);
});

it("keeps the second of two warned dishes in view until removed", async () => {
  await page.viewport(390, 844);
  const quote = (count: number) =>
    Response.json({
      lines: Array.from({ length: count }, (_, i) => ({ key: String(i), price: "6.50" })),
      differences: [],
      warnings: Array.from({ length: count - 2 }, (_, i) => ({
        key: String(i),
        allergens: ["milk"],
      })),
    });
  let count = 4;
  const extras = ["Soup", "Bread", "Rice"];
  const { release } = await seatedBasket({ askGuests: false }, undefined, extras, () =>
    quote(--count),
  );
  release(quote(4));
  const send = page.getByRole("button", { name: "Send to the kitchen" });
  await send.click();
  const remove = page.getByRole("button", { name: "Remove Roast pepper" });
  await expect.element(remove).toBeVisible();
  expect.soft(remove.element().getBoundingClientRect().left).toBeGreaterThan(innerWidth / 2);
  await remove.click();
  const soup = page.getByRole("button", { name: "Remove Soup" });
  await expect
    .element(page.getByRole("dialog", { name: "Contains a selected allergen" }), { timeout: 800 })
    .toBeVisible();
  await expect.element(send).toBeEnabled();
  expect(soup.element().matches(":focus")).toBe(true);
  await soup.click();
  await expect.poll(() => send.element().matches(":focus")).toBe(true);
});

const newAllergy = {
  lines: [{ key: "0", price: "7.00" }],
  total: "7.00",
  differences: [],
  warnings: [{ key: "0", allergens: ["milk"] }],
};

it.each(["allergy", "allergy-price"])(
  "opens the new warning on Send refusal (%s)",
  async (reason) => {
    const { release, quote, sends } = await seatedBasket({ askGuests: false }, reason);
    release(quote("7.00"));
    await expect.element(page.getByText("The total has changed to €7.00.")).toBeVisible();
    const send = page.getByRole("button", { name: "Send to the kitchen" });
    await send.click();
    const alerts = page.getByRole("alert");
    await expect
      .element(alerts.getByText("Milk", { exact: true }), { timeout: 1200 })
      .toBeVisible();
    if (reason === "allergy-price")
      await expect.element(page.getByText("The total has changed to €8.00.")).toBeVisible();
    expect(alerts.elements()).toHaveLength(reason === "allergy-price" ? 2 : 1);
    await send.click();
    await expect.poll(() => sends.length).toBe(2);
    expect(JSON.parse(String(sends[1]!.body))).toMatchObject({
      expectedTotal: reason === "allergy-price" ? "8.00" : "7.00",
      table: { warnings: newAllergy.warnings },
    });
  },
);

it("sends only the allergy warnings shown for the checked dishes", async () => {
  const { release, sends, checks } = await seatedBasket({ askGuests: false });
  const shown = { key: "0", allergens: ["milk", "sesame"] };
  release(
    Response.json({
      lines: [{ key: "0", price: "6.50" }],
      differences: [],
      warnings: [shown, { key: "1", allergens: ["eggs"] }],
    }),
  );
  const send = page.getByRole("button", { name: "Send to the kitchen" });
  await send.click();
  await expect.element(page.getByRole("alert")).toMatchTextContent("Milk, Sesame");
  await send.click();
  await expect.poll(() => sends.length).toBe(1);
  expect(JSON.parse(String(checks[0]!.body)).table).not.toHaveProperty("warnings");
  expect(JSON.parse(String(sends[0]!.body)).table.warnings).toEqual([shown]);
});

it("shows only the checked dish's allergens and removes the warned dish", async () => {
  const { release, sends } = await seatedBasket({ askGuests: false });
  release(
    Response.json({
      lines: [{ key: "0", price: "6.50" }],
      differences: [],
      warnings: [
        { key: "1", allergens: ["eggs"] },
        { key: "0", allergens: ["milk", "sesame"] },
      ],
    }),
  );
  await page.getByRole("button", { name: "Send to the kitchen" }).click();
  await expect
    .element(page.getByRole("dialog", { name: "Contains a selected allergen" }), { timeout: 1200 })
    .toBeVisible();
  expect(sends).toHaveLength(0);
  await expect
    .element(page.getByRole("alert"), { timeout: 1200 })
    .toMatchTextContent("Milk, Sesame");
  expect(page.getByRole("alert").element()).not.toMatchTextContent("Eggs");
  const send = page.getByRole("button", { name: "Send to the kitchen" }).element();
  const waiter = page.getByRole("button", { name: "Call waiter" });
  await expect.element(waiter, { timeout: 1000 }).toBeVisible();
  expect(waiter.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(
    send.getBoundingClientRect().bottom,
  );
  await waiter.click();
  await expect.element(page.getByText("Calling a waiter", { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "Remove Roast pepper" }).click();
  await expect.element(page.getByRole("button", { name: "Add Roast pepper" })).toBeVisible();
  expect(page.getByRole("button", { name: /View order/ }).query()).toBeNull();
});

it.each([
  ["ordering.not_open", "Online orders are closed"],
  ["bill.limit_reached", "This order can't be added: the bill has reached its limit."],
  ["bill.payment_in_progress", "A card payment is in progress on this bill."],
  ["bill.refund_in_progress", "A refund is in progress on this bill."],
])("keeps the dish and explains %s on a table check", async (code, message) => {
  const { release } = await seatedBasket({ askGuests: false });
  release(Response.json({ error: { code, params: {} } }, { status: 409 }));
  await expect.element(page.getByRole("alert")).toMatchTextContent(message);
  await expect.element(page.getByRole("button", { name: "Change Roast pepper" })).toBeVisible();
});

it("sends the checked table order only at the price the guest accepted", async () => {
  const { release, quote, sends, checks } = await seatedBasket({ askGuests: false });
  release(quote("7.00"));
  await expect.element(page.getByText("The total has changed to €7.00.")).toBeVisible();
  const send = page.getByRole("button", { name: "Send to the kitchen" });
  await expect.element(send, { timeout: 1000 }).toBeVisible();
  await send.click();
  await expect.element(page.getByText("The total has changed to €8.00.")).toBeVisible();
  await expect.poll(() => send.element().matches(":focus"), { timeout: 1000 }).toBe(true);
  expect(sends).toHaveLength(1);
  expect(new Headers(sends[0]!.headers).get("Authorization")).toBe("Bearer signed");
  const first = JSON.parse(String(sends[0]!.body));
  expect(first).toEqual({
    ...JSON.parse(String(checks[0]!.body)),
    expectedTotal: "7.00",
    submissionId: expect.any(String),
  });
  await send.click();
  await expect
    .element(page.getByRole("tab", { name: "Our order" }))
    .toHaveAttribute("aria-selected", "true");
  await expect
    .poll(() => page.getByRole("tab", { name: "Our order" }).element().matches(":focus"), {
      timeout: 1000,
    })
    .toBe(true);
  expect(JSON.parse(String(sends[1]!.body))).toEqual({
    ...first,
    expectedTotal: "8.00",
    submissionId: expect.not.stringMatching(first.submissionId),
  });
  await page.getByRole("tab", { name: "Menu" }).click();
  await expect.element(page.getByRole("button", { name: "Add Roast pepper" })).toBeVisible();
  expect(page.getByRole("button", { name: /View order/ }).query()).toBeNull();
});

it("checks a merged bill without resending the guest's dishes", async () => {
  const { release, quote, sends, checks } = await seatedBasket({ askGuests: false }, "bill.closed");
  release(quote("7.00"));
  await expect.element(page.getByText("The total has changed to €7.00.")).toBeVisible();
  await page.getByRole("button", { name: "Send to the kitchen" }).click();
  await expect.poll(() => checks.length, { timeout: 2000 }).toBe(2);
  expect(JSON.parse(String(checks[1]!.body)).table.bill.billId).toBe("merged");
  expect(sends).toHaveLength(1);
});

it.each([
  ["bill.closed", 409],
  ["bill.presented", 409],
  ["table.guests_needed", 409],
  ["pass.invalid", 401],
  ["visit.ended", 410],
] as const)("says the order was refused on %s", async (code, statusCode) => {
  const { read, release, quote } = await seatedBasket({ askGuests: false });
  release(quote("7.00"));
  const presented = code === "bill.presented";
  const error = presented
    ? { code: "bill.closed", params: { billId: "first", reason: code } }
    : { code, params: {} };
  const original = read.getMockImplementation()!;
  read.mockImplementation((url, init) =>
    url === "/_order/api/orders"
      ? Promise.resolve(Response.json({ error }, { status: statusCode }))
      : original(url, init),
  );
  await page.getByRole("button", { name: "Send to the kitchen" }).click();
  const refusal = page.getByText(
    presented ? "This bill is ready for payment, so it cannot be changed." : "Order not accepted.",
  );
  await expect.element(refusal, { timeout: 1000 }).toBeVisible();
  expect(!!refusal.element().closest("wt-foot-button-bar")).toBe(statusCode === 409);
  if (statusCode === 410 || statusCode === 401)
    expect(page.getByRole("button", { name: "Send to the kitchen" }).query()).toBeNull();
});

it("shows one refusal when the bill was paid before Send", async () => {
  const { read, release, quote } = await seatedBasket({ askGuests: false });
  release(quote("7.00"));
  const menuPage = document.querySelector("customer-menu-page")!;
  const original = read.getMockImplementation()!;
  read.mockImplementation(async (url, init) => {
    if (url === "/_order/api/orders")
      return Response.json(
        { error: { code: "bill.closed", params: { billId: "first" } } },
        { status: 409 },
      );
    if (String(url).startsWith("/_order/api/table"))
      return Response.json({
        ...menuPage.table,
        bills: [{ billId: "first", number: 1, name: null, paid: true }],
      });
    return original(url, init);
  });
  const send = page.getByRole("button", { name: "Send to the kitchen" });
  await send.click();
  await expect.poll(() => menuPage.table?.bills[0]?.paid).toBe(true);
  await menuPage.updateComplete;
  expect(send.query()).toBeNull();
  expect(page.getByRole("alert").elements()).toHaveLength(1);
  await expect.element(page.getByText("Order not accepted.")).toBeVisible();
});

it("keeps a payment refusal outside the warning the guest already saw", async () => {
  const { release } = await seatedBasket({ askGuests: false }, "bill.payment_in_progress");
  release(Response.json(newAllergy));
  const send = page.getByRole("button", { name: "Send to the kitchen" });
  await send.click();
  await expect.element(page.getByRole("alert")).toMatchTextContent("Milk");
  await send.click();
  await expect.element(page.getByText("A card payment is in progress on this bill.")).toBeVisible();
  expect(page.getByRole("dialog", { name: "Contains a selected allergen" }).query()).toBeNull();
});

it("sends on the next press after a payment refusal", async () => {
  const { release, quote, sends } = await seatedBasket(
    { askGuests: false },
    "bill.payment_in_progress",
  );
  release(quote("7.00"));
  const send = page.getByRole("button", { name: "Send to the kitchen" });
  await send.click();
  await expect.element(page.getByRole("alert")).toMatchTextContent("A card payment is in progress");
  await send.click();
  await expect.poll(() => sends.length, { timeout: 1000 }).toBe(2);
});

it.each([
  ["visit.ended", 410],
  ["bill.closed", 409],
] as const)("says an order sent again was refused on %s", async (code, statusCode) => {
  const { read, release, quote } = await seatedBasket({ askGuests: false }, "wait");
  release(quote("7.00"));
  const key = "guest-send:" + location.pathname;
  onTestFinished(() => sessionStorage.removeItem(key));
  const send = page.getByRole("button", { name: "Send to the kitchen" });
  await send.click();
  await expect.element(page.getByRole("alert"), { timeout: 1200 }).toBeVisible();
  const original = read.getMockImplementation()!;
  let tableReads = 0;
  read.mockImplementation(async (url, init) => {
    if (url === "/_order/api/orders")
      return Response.json({ error: { code, params: {} } }, { status: statusCode });
    if (String(url).startsWith("/_order/api/table")) {
      tableReads++;
      return new Response(null, { status: 503 });
    }
    return original(url, init);
  });
  await send.click();
  const refusal = page.getByText("Order not accepted.");
  await expect.element(refusal, { timeout: 1200 }).toBeVisible();
  expect(sessionStorage.getItem(key)).toBeNull();
  if (statusCode === 410) {
    const before = tableReads;
    const reads = read.mock.calls.length;
    document.dispatchEvent(new Event("visibilitychange"));
    await expect.poll(() => read.mock.calls.length).toBeGreaterThan(reads);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(tableReads).toBe(before);
    return;
  }
  expect(page.getByRole("heading", { name: "Your order" }).query()).toBeNull();
  read.mockImplementation(original);
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.element(page.getByRole("heading", { name: "Your order" })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Change Roast pepper" })).toBeVisible();
});

async function payFirstBasket(refusal?: string, extras: string[] = []) {
  const options = { askGuests: false, payFirst: true };
  const { read, release, quote, sends } = await seatedBasket(options, refusal, extras);
  const original = read.getMockImplementation()!;
  const key = "guest-send:" + location.pathname;
  onTestFinished(() => {
    sessionStorage.removeItem(key);
    sessionStorage.removeItem("guest-pay:signed");
  });
  const show = async (needsWaiter: boolean) =>
    release(
      Response.json({
        ...(await quote("7.00").json()),
        needsWaiter,
        lines: ["Roast pepper", ...extras].map((_, i) => ({ key: String(i), price: "7.00" })),
        total: ((1 + extras.length) * 7).toFixed(2),
      }),
    );
  const order = { submissionId: "", state: "pay" };
  const respond = (url: RequestInfo | URL, init?: RequestInit) => {
    if (url === "/_order/api/orders")
      order.submissionId = JSON.parse(String(init!.body)).submissionId;
    if (url === "/_order/api/orders" || url === "/_order/api/orders/" + order.submissionId)
      return Response.json(order);
    return original(url, init);
  };
  return { key, read, respond, show, sends, order };
}

it("closes direct Pay while staff review again and keeps the remaining dish through reload", async () => {
  const { read, respond, show, order } = await payFirstBasket(undefined, ["Soup", "Bread"]);
  read.mockImplementation(async (url, init) => respond(url, init));
  await show(false);
  await page.getByRole("button", { name: "Pay €21.00" }).click();
  await expect.element(page.getByRole("textbox")).toBeVisible();
  const soup = { key: "1", price: "8.00" };
  Object.assign(order, {
    state: "waiting",
    revision: {
      lines: [soup, { key: "2", price: "7.00" }],
      total: "15.00",
    },
  });
  document.dispatchEvent(new Event("visibilitychange"));
  const article = page.getByRole("article");
  await expect.element(article.getByText("Then you pay."), { timeout: 1500 }).toBeVisible();
  await expect.element(article.getByText("No longer available"), { timeout: 800 }).toBeVisible();
  expect(article.element().querySelector(".paid-list")).toMatchTextContent("Roast pepper");
  await expect.element(article.getByText("The total has changed to €15.00.")).toBeVisible();
  expect(article.getByText("No longer available").element()).toHaveAttribute("lang", "en");
  expect(article.getByText("The total has changed to €15.00.").element()).toHaveAttribute(
    "lang",
    "en",
  );
  expect(page.getByRole("textbox").query()).toBeNull();
  expect(page.getByRole("button", { name: /^Pay/ }).query()).toBeNull();
  await expect.element(article.getByText("€15.00", { exact: true })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Change order" })).toBeVisible();
  order.state = "pay";
  document.dispatchEvent(new Event("visibilitychange"));
  await page.getByRole("button", { name: "Pay €15.00" }).click();
  await expect.element(page.getByRole("textbox")).toBeVisible();
  Object.assign(order, { state: "waiting", revision: { lines: [soup], total: "8.00" } });
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.element(article.getByText("Then you pay.")).toBeVisible();
  reloadBasket();
  await expect.element(article.getByText("Then you pay.")).toBeVisible();
  expect(article.element().querySelector(".paid-list")).toMatchTextContent("Roast pepper, Bread");
  await expect.element(article.getByText("The total has changed to €8.00.")).toBeVisible();
  const dishes = article.element().querySelectorAll(".waiting-dish");
  expect(dishes).toHaveLength(1);
  expect(dishes[0]).toMatchTextContent("Soup");
  expect(dishes[0]).toMatchTextContent("€8.00");
  order.state = "pay";
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.element(article.getByText("Order accepted.")).toBeVisible();
  expect(document.querySelector('#customer-menu > [role="status"]')).toMatchTextContent(
    "No longer available Roast pepper, Bread",
  );
  await page.getByRole("button", { name: "Pay €8.00" }).click();
  await expect.element(page.getByRole("textbox")).toBeVisible();
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.element(page.getByRole("button", { name: "Pay €8.00" })).toBeVisible();
});

it("replaces an open payment form for a new price accepted between polls", async () => {
  const { read, respond, show, order } = await payFirstBasket();
  read.mockImplementation(async (url, init) => respond(url, init));
  await show(false);
  await page.getByRole("button", { name: "Pay €7.00" }).click();
  await expect.element(page.getByRole("textbox")).toBeVisible();
  Object.assign(order, { revision: { lines: [{ key: "0", price: "8.00" }], total: "8.00" } });
  document.dispatchEvent(new Event("visibilitychange"));
  await expect
    .element(page.getByRole("button", { name: "Pay €8.00" }), { timeout: 1500 })
    .toBeVisible();
  expect(page.getByRole("textbox").query()).toBeNull();
  expect(document.querySelector('#customer-menu > [role="status"]')).toHaveTextContent(
    "Order accepted. Pay to send it to the kitchen. The total has changed to €8.00.",
  );
});

it("restores the missed milk warning on a free table after reload without sending again", async () => {
  const { key, read, respond, show, order } = await payFirstBasket("table.seated", ["Soup"]);
  let sends = 0;
  let checked;
  read.mockImplementation(async (url, init) => {
    if (url === "/_order/api/orders") sends++;
    if (url === "/_order/api/check") {
      checked = JSON.parse(String(init!.body));
      return Response.json({
        ...newAllergy,
        lines: [...newAllergy.lines, { key: "1", price: "7.00" }],
        total: "14.00",
      });
    }
    return respond(url, init);
  });
  await show(false);
  await page.getByRole("button", { name: "Pay €14.00" }).click();
  await expect.element(page.getByRole("textbox")).toBeVisible();
  const pending = JSON.parse(sessionStorage.getItem(key)!);
  const body = JSON.parse(pending.body);
  body.table.party = { guests: 2, allergies: ["milk"] };
  sessionStorage.setItem(key, JSON.stringify({ ...pending, body: JSON.stringify(body) }));
  Object.assign(order, { state: "refused", reason: "allergy" });
  reloadBasket();
  const sheet = page.getByRole("dialog", { name: "Contains a selected allergen" });
  await expect.element(sheet, { timeout: 1800 }).toBeVisible();
  await expect.element(page.getByRole("alert").getByText("Milk", { exact: true })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Remove Roast pepper" })).toBeVisible();
  expect(page.getByRole("button", { name: "Remove Soup" }).query()).toBeNull();
  expect(checked).toMatchObject({ table: { party: body.table.party }, dishes: body.dishes });
  expect(sends).toBe(1);
});

function reloadBasket() {
  document.querySelector("#customer-menu")!.replaceChildren();
  mountCustomerMenu(document);
}

it.each(["unique", "ambiguous", "changed unit"])(
  "changes to dinner with the basket open, %s",
  async (match) => {
    const { read, respond, show } = await payFirstBasket();
    await show(false);
    await expect.element(page.getByRole("button", { name: "Pay €7.00" })).toBeEnabled();
    const root = document.querySelector("customer-menu-page")!.shadowRoot!;
    const total = () => root.querySelector(".guest-order .order-summary");
    expect(total()).not.toBeNull();
    const data = JSON.parse(document.getElementById("customer-menu-data")!.textContent!);
    data.menu.ordering.edition = "dinner";
    const dish = data.menu.members[0];
    if (match === "changed unit") dish.measure = { id: "mass" };
    else dish.menuItemId = "dinner-pepper";
    if (match === "ambiguous") data.menu.members.push({ ...dish, menuItemId: "another-pepper" });
    read.mockImplementation(async (url, init) => {
      if (url === "/_order/api/menu/dinner/en") return Response.json(data);
      if (url === "/_order/api/live/garden")
        return Response.json({
          menuVersionId: "dinner",
          ordering: { state: "open" },
          soldOut: { products: [], optionLabels: [] },
        });
      if (url === "/_order/api/check")
        return Response.json({ ...(await (await respond(url, init)).json()), needsWaiter: false });
      return respond(url, init);
    });
    document.dispatchEvent(new Event("visibilitychange"));
    await expect.element(page.getByText("The menu has changed", { exact: true })).toBeVisible();
    if (match === "changed unit")
      return expect(root.querySelector(".basket-line .line-price")).toHaveTextContent("Sold out");
    if (match === "unique") {
      await expect
        .element(page.getByRole("button", { name: "Pay €14.00" }), { timeout: 1500 })
        .toBeVisible();
      return;
    }
    const lost = page.getByText("Roast pepper · No longer available");
    await expect.element(lost, { timeout: 1500 }).toBeVisible();
    expect(total()).toBeNull();
    await page.getByRole("button", { name: "Back to menu" }).click();
    await expect.element(lost).toBeVisible();
  },
);

it("keeps Pay disabled with the current amount while checking a changed order", async () => {
  const { read, respond, show } = await payFirstBasket();
  await show(false);
  await expect.element(page.getByRole("button", { name: "Pay €7.00" })).toBeEnabled();
  read.mockImplementation(async (url, init) =>
    url === "/_order/api/check" ? new Promise<Response>(() => {}) : respond(url, init),
  );
  await page.getByRole("button", { name: "Change Roast pepper" }).click();
  await page.getByRole("button", { name: "Increase Roast pepper" }).click();
  await page.getByRole("button", { name: "Save €13.00" }).click();
  await expect
    .element(page.getByRole("button", { name: "Pay €13.00" }), { timeout: 1000 })
    .toBeDisabled();
});

it("opens direct Pay without waiting for a second answer or announcing a waiter", async () => {
  const { read, respond, show } = await payFirstBasket();
  read.mockImplementation(async (url, init) => {
    if (String(url).startsWith("/_order/api/orders/")) throw new TypeError();
    return respond(url, init);
  });
  await show(false);
  await page.getByRole("button", { name: "Pay €7.00" }).click();
  await expect.element(page.getByRole("textbox"), { timeout: 1500 }).toBeVisible();
  expect(document.querySelector('#customer-menu > [role="status"]')?.textContent).toBe("");
});

it("shows an empty pay-first bill on Our order before sending", async () => {
  const { show } = await payFirstBasket();
  await show(false);
  await page.getByRole("button", { name: "Back to menu" }).click();
  await page.getByRole("tab", { name: "Our order" }).click();
  await expect.element(page.getByText("Nothing ordered yet"), { timeout: 1000 }).toBeVisible();
});

for (const exit of ["Back", "Decline", "Reload", "offline withdrawal"]) {
  it(exit + " from direct checkout keeps the basket", async () => {
    const { key, read, respond, show, order } = await payFirstBasket();
    let declined = exit === "Decline";
    read.mockImplementation(async (url, init) => {
      if (url === "/_order/api/payments")
        return Response.json({
          payment: { paymentId: "abc", state: "waiting", declined, payUrl: "#en/card" },
        });
      if (url === "/_order/api/payments/abc")
        return Response.json({ version: 1, state: "waiting", declined });
      if (url === "/_order/api/payments/abc/stop")
        return Response.json({ payment: { paymentId: "abc", state: "stopped" } });
      const withdraw = "/_order/api/orders/" + order.submissionId + "/withdraw";
      if (url === withdraw) expect(JSON.parse(String(init?.body))).toEqual({ approved: true });
      if (url === withdraw && exit === "offline withdrawal") throw new TypeError();
      if (url === withdraw) return Response.json({ ...order, state: "withdrawn" });
      return respond(url, init);
    });
    await show(false);
    await page.getByRole("button", { name: "Pay €7.00" }).click();
    await expect.element(page.getByRole("textbox")).toBeVisible();
    if (exit === "offline withdrawal") {
      await page.getByRole("button", { name: "Your order", exact: true }).click();
      await expect
        .element(page.getByText("Request unsuccessful, please try again."), { timeout: 1000 })
        .toBeVisible();
      return;
    }
    if (exit === "Back")
      await page.getByRole("button", { name: "Your order", exact: true }).click();
    else {
      await page.getByRole("textbox").fill("a@example.org");
      await page.getByRole("button", { name: "Pay €7.00" }).click();
      if (!declined) {
        await expect.poll(() => sessionStorage.getItem("guest-pay:signed")).toContain("abc");
        declined = true;
        reloadBasket();
      }
      await expect.element(page.getByText("The payment didn't go through")).toBeVisible();
      await expect.element(page.getByText("Order not sent.", { exact: true })).toBeVisible();
      expect(
        Number(
          getComputedStyle(page.getByText("Order not sent.", { exact: true }).element()).fontWeight,
        ),
      ).toBeGreaterThanOrEqual(600);
      await expect
        .element(page.getByRole("link", { name: "Pay", exact: true }))
        .toHaveAttribute("href", "#en/card");
      await page.getByRole("button", { name: /^(Your|Our) order$/ }).click();
    }
    await expect
      .element(page.getByRole("heading", { name: "Your order" }), { timeout: 1000 })
      .toBeVisible();
    expect(page.getByText("Order not sent.").query()).toBeNull();
    await page.getByRole("button", { name: "Back to menu" }).click();
    await expect.element(page.getByRole("button", { name: "Roast pepper (1)" })).toBeVisible();
    expect(sessionStorage.getItem(key)).toBeNull();
  });
}

it.each(["0.00", "2.00", "3.00", "7.00"])(
  "restores dishes sold out during payment with %s held",
  async (held) => {
    const { key, read, respond, show, order } = await payFirstBasket();
    const empty = held === "7.00";
    const sent = !empty && held !== "3.00";
    read.mockImplementation(async (url, init) =>
      url === "/_order/api/payments"
        ? Response.json({ payment: { paymentId: "payment", state: "paid", emailQueued: !empty } })
        : respond(url, init),
    );
    await show(false);
    const pay = page.getByRole("button", { name: "Pay €7.00" });
    await pay.click();
    await page.getByRole("textbox").fill("a@example.org");
    await pay.click();
    await expect.poll(() => sessionStorage.getItem("guest-pay:signed")).toContain('"paid"');
    Object.assign(order, {
      state: sent ? "sent" : "paid",
      billId: "first",
      changes: {
        kept: empty ? [] : [{ names: { en: "Soup" }, quantity: 1 }],
        unavailable: [
          {
            names: { en: "Hake", es: "Fish", fr: "Fresh hake" },
            quantity: empty ? 0.2 : 2,
            ...(empty && { hardwareUnit: "kg" }),
          },
        ],
        held,
      },
    });
    document.dispatchEvent(new Event("visibilitychange"));
    await expect.poll(() => sessionStorage.getItem(key)).toBeNull();
    for (const reload of [false, true]) {
      if (reload) reloadBasket();
      const result = page.getByRole("status").filter({ hasText: "No longer available" });
      await expect.element(result, { timeout: 1500 }).toBeVisible();
      expect(result.element().textContent!.replace(/\s+/g, " ")).toContain(
        empty ? "Hake 200 g" : "Hake × 2",
      );
      expect(result.element().textContent).toContain(empty ? "Order not sent" : "Paid €7.00");
      expect(result.element().textContent!.includes("Soup")).toBe(sent);
      expect(result.element().textContent!.includes("Sent to the kitchen")).toBe(sent);
      expect(result.element().textContent!.includes("a@example.org")).toBe(!empty);
      if (held === "0.00") expect(result.element().textContent).not.toContain("will return");
      else
        expect(result.element().textContent).toContain("The restaurant will return €" + held + ".");
    }
    if (empty) {
      const host = document.querySelector("customer-menu-page")!;
      host.menu = { ...host.menu!, language: "es" };
      await host.updateComplete;
      expect(host.shadowRoot!.textContent!.replace(/\s+/g, " ")).toContain("Fish 200 g");
      expect(host.shadowRoot!.textContent).toContain(
        guestMenuWords("es", "en").text.unavailableOne,
      );
      host.menu = { ...host.menu!, language: "fr" };
      await host.updateComplete;
      expect(host.shadowRoot!.textContent!.replace(/\s+/g, " ")).toContain("Fresh hake 200 g");
      host.menu = { ...host.menu!, language: "en" };
      await host.updateComplete;
    }
    if (empty) {
      await page.getByRole("button", { name: "Back to menu" }).click();
      await expect
        .element(page.getByRole("link", { name: "Roast pepper", exact: true }), { timeout: 1500 })
        .toBeVisible();
    }
  },
);

async function refreshGuestBill() {
  const bill = () => document.querySelector("customer-menu-page")!.table?.bill;
  const before = bill();
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.poll(bill).not.toBe(before);
  return bill();
}

it.each(["sent", "paid"])("keeps the basket until the paid order result is %s", async (state) => {
  const { key, read, respond, show, order } = await payFirstBasket();
  const charges: unknown[] = [];
  read.mockImplementation(async (url, init) => {
    if (url === "/_order/api/payments") {
      charges.push(JSON.parse(String(init!.body)).table);
      return Response.json({ payment: { paymentId: "payment", state: "paid" } });
    }
    return respond(url, init);
  });
  await show(false);
  const pay = page.getByRole("button", { name: "Pay €7.00" });
  await pay.click();
  await page.getByRole("textbox", { name: "Email, for your receipt" }).fill("a@example.org");
  await pay.click();
  await expect.poll(() => sessionStorage.getItem("guest-pay:signed")).toContain('"paid"');
  await expect.element(page.getByText("Being paid online"), { timeout: 1000 }).toBeVisible();
  expect(page.getByText("Paid €7.00").query()).toBeNull();
  expect(charges).toEqual([
    {
      orderId: order.submissionId,
      what: { kind: "everything" },
      toBill: "7.00",
      tip: "0.00",
      receipt: { kind: "email", email: "a@example.org", language: "en" },
    },
  ]);
  expect(sessionStorage.getItem(key)).not.toBeNull();
  Object.assign(order, { state, billId: "first" });
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.poll(() => sessionStorage.getItem(key)).toBeNull();
  const paid = page.getByRole("status").filter({ hasText: "Paid €7.00" });
  if (state === "sent")
    await expect.element(paid.getByText("Sent to the kitchen", { exact: true })).toBeVisible();
  else await expect.element(paid).toHaveTextContent("Paid €7.00");
  await refreshGuestBill();
  read.mockImplementation(async (url, init) => {
    if (url !== "/_order/api/table/first") return respond(url, init);
    const view = await (await respond(url, init)).json();
    view.bill.paid = "7.00";
    return Response.json(view);
  });
  expect((await refreshGuestBill())?.paid).toBe("7.00");
  if (state === "sent") expect(paid.element()).toMatchTextContent("Sent to the kitchen");
  await page.getByRole("button", { name: "Back to our order" }).click();
  await expect
    .element(page.getByRole("tab", { name: "Our order" }))
    .toHaveAttribute("aria-selected", "true");
});

for (const scenario of [
  "sold",
  "period",
  "refused",
  "gone",
  "price",
  "dinner",
  "republished",
  "new offer",
  "ambiguous offer",
  "new variant",
]) {
  it("keeps an accepted order across reload and restores the basket: " + scenario, async () => {
    const changedOffer = ["new offer", "ambiguous offer", "new variant"].includes(scenario);
    const reason = changedOffer ? "republished" : scenario;
    const { key, read, respond, show, order } = await payFirstBasket();
    order.state = "waiting";
    let offline = false;
    let dinner: unknown;
    read.mockImplementation(async (url, init) => {
      if (offline && String(url).startsWith("/_order/api/orders/")) throw new TypeError();
      if (reason === "republished" && dinner && url === "/_order/api/check")
        return Response.json({ ...(await (await respond(url, init)).json()), needsWaiter: false });
      if (dinner && url === "/_order/api/menu/dinner/en") return Response.json(dinner);
      if (dinner && url === "/_order/api/live/garden")
        return Response.json({
          menuVersionId: "dinner",
          ordering: { state: "open" },
          soldOut: { products: [], optionLabels: [] },
        });
      if (url === "/_order/api/payments") {
        if (reason === "gone") {
          order.state = "withdrawn";
          return Response.json({ error: { code: "order.not_waiting" } }, { status: 409 });
        }
        if (reason === "refused")
          return Response.json({ error: { code: "payment.not_offered" } }, { status: 409 });
        order.state = "withdrawn";
        const params = {
          differences:
            reason === "republished"
              ? [{ key: null, what: "not_on_menu", now: null }]
              : [
                  {
                    key: "0",
                    what:
                      dinner || reason === "price"
                        ? "price"
                        : reason === "period"
                          ? "time_closed"
                          : "sold_out",
                  },
                ],
        };
        return Response.json({ error: { code: "order.changed", params } }, { status: 409 });
      }
      return respond(url, init);
    });
    await show(true);
    await page.getByRole("button", { name: "Send order" }).click();
    await expect.element(page.getByRole("article").getByText("Then you pay.")).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Call waiter" })).toBeVisible();
    expect(page.getByText("Nothing ordered yet").query()).toBeNull();
    expect(page.getByRole("button", { name: /Garden Outside Bill/ }).query()).toBeNull();
    order.state = "pay";
    document.dispatchEvent(new Event("visibilitychange"));
    await expect
      .element(
        page.getByRole("article").getByText("Order accepted. Pay to send it to the kitchen."),
      )
      .toBeVisible();
    await page.getByRole("button", { name: "Pay €7.00" }).click();
    await expect.element(page.getByRole("textbox")).toBeVisible();
    await page.getByRole("button", { name: "Our order", exact: true }).click();
    await expect.element(page.getByRole("button", { name: "Change order" })).toBeVisible();
    const announcement = () => document.querySelector('#customer-menu > [role="status"]');
    expect(announcement()).toHaveTextContent("Order accepted. Pay to send it to the kitchen.");
    offline = true;
    reloadBasket();
    await expect
      .element(
        page.getByRole("article").getByText("Order accepted. Pay to send it to the kitchen."),
        { timeout: 1500 },
      )
      .toBeVisible();
    expect(announcement()).toHaveTextContent("Order accepted. Pay to send it to the kitchen.");
    offline = false;
    await page.getByRole("button", { name: "Pay €7.00" }).click();
    await expect.element(page.getByRole("textbox")).toBeVisible();

    if (reason === "dinner" || reason === "republished") {
      const data = JSON.parse(document.getElementById("customer-menu-data")!.textContent!);
      data.menu.ordering.edition = "dinner";
      const dish = data.menu.members[0];
      if (changedOffer) dish.menuItemId = "dinner-pepper";
      if (scenario === "ambiguous offer")
        data.menu.members.push({ ...dish, menuItemId: "another-pepper" });
      if (scenario === "new variant")
        dish.variants = [{ variantId: "large", name: "Large", price: "15.00" }];
      dinner = data;
      document.dispatchEvent(new Event("visibilitychange"));
      await expect
        .poll(() => document.querySelector("customer-menu-page")?.menu?.ordering?.edition)
        .toBe("dinner");
    }
    await page.getByRole("textbox").fill("a@example.org");
    await page.getByRole("button", { name: "Pay €7.00" }).click();
    if (reason === "refused") {
      await expect.element(page.getByText("Phone payment is unavailable.")).toBeVisible();
      return;
    }
    if (reason === "gone")
      await expect.element(page.getByRole("article").getByText("Order not sent.")).toBeVisible();
    else if (reason === "republished") {
      await expect
        .element(page.getByText("The menu has changed", { exact: true }), { timeout: 1000 })
        .toBeVisible();
      if (scenario === "ambiguous offer" || scenario === "new variant") {
        await expect.element(page.getByText("Roast pepper · No longer available")).toBeVisible();
        expect(page.getByRole("button", { name: "Change Roast pepper" }).query()).toBeNull();
        return;
      }
      await expect.element(page.getByRole("button", { name: "Pay €14.00" })).toBeVisible();
    } else if (reason === "price" || dinner)
      await expect.element(page.getByText("The total has changed to €14.00.")).toBeVisible();
    else
      await expect
        .element(page.getByText("A dish in your order is no longer available."))
        .toBeVisible();
    await expect
      .element(
        page.getByRole("button", {
          name: reason === "gone" ? "Roast pepper (1)" : "Change Roast pepper",
        }),
      )
      .toBeVisible();
    expect(document.querySelector("customer-menu-page")!.checkout?.active).toBe(false);
    expect(sessionStorage.getItem(key)).toBeNull();
  });
}
it.each([true, false])(
  "keeps the pay-first retry button after reload (waiter %s)",
  async (needsWaiter) => {
    const { show, sends } = await payFirstBasket("wait");
    await show(needsWaiter);
    await expect.element(page.getByText("The total has changed to €7.00.")).toBeVisible();
    const button = page.getByRole("button", { name: needsWaiter ? "Send order" : "Pay €7.00" });
    await button.click();
    await expect.element(page.getByRole("alert")).toBeVisible();
    expect(button.query()).toBeVisible();
    reloadBasket();
    await expect.element(page.getByRole("alert")).toBeVisible();
    await button.click();
    await expect.poll(() => sends.length).toBe(2);
    expect(sends[1]!.body).toBe(sends[0]!.body);
  },
);

it.each(["automatic", "manual", "reused", "changed", "payment", "allergy", "warned payment"])(
  "recovers before reading the table, retry %s",
  async (mode) => {
    const changed = mode === "changed";
    const allergy = mode === "allergy";
    const payment = mode === "payment" || mode === "warned payment";
    const { read, release, quote, checks, inFlight } = await seatedBasket(
      { askGuests: changed },
      "wait",
      [],
      allergy || mode === "warned payment" ? () => Response.json(newAllergy) : undefined,
    );
    release(quote("7.00"));
    await expect.element(page.getByText("The total has changed to €7.00.")).toBeVisible();
    const send = page.getByRole("button", { name: "Send to the kitchen" });
    if (changed) {
      await send.click();
      await page.getByRole("button", { name: "3", exact: true }).click();
      await page.getByRole("button", { name: "Yes", exact: true }).click();
      await page.getByRole("button", { name: "Molluscs", exact: true }).click();
      await expect.element(page.getByText("The total has changed to €14.00.")).toBeVisible();
    }
    const key = "guest-send:" + location.pathname;
    onTestFinished(() => sessionStorage.removeItem(key));
    const tapped = Date.now();
    await send.click();
    await expect.element(page.getByRole("alert"), { timeout: 1200 }).toBeVisible();
    await expect.element(page.getByText("Garden", { exact: true })).toBeVisible();
    expect(page.getByRole("button", { name: "Change Roast pepper" }).query()).toBeNull();
    const first = read.mock.calls.find(([url]) => url === "/_order/api/orders")![1]!;
    const saved = JSON.parse(sessionStorage.getItem(key)!);
    expect(saved.body).toBe(first.body);
    if (mode === "automatic") {
      sessionStorage.setItem(key, inFlight()!);
      vi.spyOn(Date, "now").mockReturnValue(tapped + 299000);
      vi.spyOn(PerformanceNavigationTiming.prototype, "type", "get").mockReturnValue("reload");
    } else if (mode !== "manual")
      sessionStorage.setItem(key, JSON.stringify({ ...saved, retryUntil: Date.now() + 10000 }));
    document
      .querySelector("#customer-menu")!
      .replaceWith(Object.assign(document.createElement("main"), { id: "customer-menu" }));
    const error =
      changed || allergy
        ? { code: "order.changed", params: allergy ? newAllergy : await quote("9.00").json() }
        : {
            code: payment ? "bill.payment_in_progress" : "submission.id_reused",
            params: {},
          };
    read
      .mockClear()
      .mockResolvedValueOnce(
        changed || allergy || mode === "reused" || payment
          ? Response.json({ error }, { status: 409 })
          : Response.json({ table: {}, lineIds: ["pepper"] }),
      );
    localStorage.setItem("collection-active-payment", crypto.randomUUID());
    mountCustomerMenu(document);
    if (mode === "manual") {
      await expect.element(page.getByText("Roast pepper", { exact: true })).toBeVisible();
      expect(page.getByText("1", { exact: true }).query()).toBeNull();
      await expect
        .element(page.getByText("Garden", { exact: true }), { timeout: 1000 })
        .toBeVisible();
      expect(page.getByText("€7.00", { exact: true }).elements()).toHaveLength(2);
      expect(page.getByRole("button", { name: /Roast pepper/ }).query()).toBeNull();
      expect(read).not.toHaveBeenCalled();
      expect.soft(send.element().getBoundingClientRect().bottom).toBeGreaterThan(innerHeight - 50);
      await expect.poll(() => send.element().matches(":focus"), { timeout: 800 }).toBe(true);
      await send.click();
    }
    await expect.poll(() => read.mock.calls[0]?.[0], { timeout: 1000 }).toBe("/_order/api/orders");
    expect(read.mock.calls[0]![1]!.body).toBe(first.body);
    if (allergy) {
      await expect.element(page.getByRole("alert"), { timeout: 1500 }).toMatchTextContent("Milk");
      return;
    }
    if (payment) {
      await expect
        .element(page.getByText("A card payment is in progress on this bill."), { timeout: 1200 })
        .toBeVisible();
      await expect.poll(() => checks.length).toBe(2);
      await expect.element(send).toBeEnabled();
      expect(page.getByRole("alert").elements()).toHaveLength(1);
      await send.click();
      if (mode === "warned payment") {
        await expect.element(page.getByRole("alert")).toMatchTextContent("Milk");
        await send.click();
      }
      await expect
        .poll(() => read.mock.calls.filter(([url]) => url === "/_order/api/orders").length, {
          timeout: 1000,
        })
        .toBe(2);
      return;
    }
    if (changed) {
      await expect.poll(() => checks.length, { timeout: 1500 }).toBe(3);
      expect(read.mock.calls.map(([url]) => url)).not.toContain("/_order/api/visits");
      expect(JSON.parse(String(checks[2]!.body)).table.party).toEqual({
        guests: 3,
        allergies: ["molluscs"],
      });
      await expect.element(page.getByText("The total has changed to €14.00.")).toBeVisible();
      return;
    }
    await expect
      .element(page.getByRole("tab", { name: "Our order" }), { timeout: 1200 })
      .toHaveAttribute("aria-selected", "true");
    const tab = page.getByRole("tab", { name: "Our order" });
    if (mode === "manual") await expect.poll(() => tab.element().matches(":focus")).toBe(true);
    await page.getByRole("tab", { name: "Menu" }).click();
    expect(!!page.getByRole("button", { name: /View order/ }).query()).toBe(mode === "reused");
  },
);

it("still opens the table menu when storage is blocked", async () => {
  const { order } = startBasketCheck("blocked");
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new DOMException("blocked", "SecurityError");
  });
  openMenu(
    "none",
    {},
    { ...menu, members: [shareableDish], ordering: { edition: "lunch", maxQuantity: 4 } },
    undefined,
    undefined,
    { order },
  );
  await expect.element(page.getByRole("heading", { name: menu.name })).toBeVisible();
});

it("keeps the basket when the phone cannot save the table summary", async () => {
  const { sends, release, quote } = await seatedBasket({ askGuests: false });
  release(quote("7.00"));
  await expect.element(page.getByText("The total has changed to €7.00.")).toBeVisible();
  const write = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
    if (key === "table-summary") throw new DOMException("full", "QuotaExceededError");
    write.call(this, key, value);
  });
  await page.getByRole("button", { name: "Send to the kitchen" }).click();
  await expect
    .element(page.getByRole("alert"), { timeout: 1000 })
    .toMatchTextContent(guestMenuWords("en", "en").text.checkFailed!);
  expect(sends).toHaveLength(0);
  expect(page.getByRole("button", { name: "Change Roast pepper" }).query()).toBeTruthy();
});

it("locks edits until a reused submission opens Our order without losing the basket", async () => {
  const { read, release, quote } = await seatedBasket({ askGuests: false });
  release(quote("7.00"));
  await expect.element(page.getByText("The total has changed to €7.00.")).toBeVisible();
  let respond!: (result: Response) => void;
  const reply = new Promise<Response>((resolve) => {
    respond = resolve;
  });
  const original = read.getMockImplementation()!;
  read.mockImplementation((url, init) =>
    url === "/_order/api/orders" ? reply : original(url, init),
  );
  await page.getByRole("button", { name: "Send to the kitchen" }).click();
  const menuPage = document.querySelector("customer-menu-page")!;
  expect(menuPage.inert).toBe(true);
  const live = Response.json({
    menuVersionId: "lunch",
    ordering: { state: "open" },
    soldOut: { products: ["pepper"], optionLabels: [] },
  });
  const billKey = "guest-bill:" + location.pathname.split("/").at(-1);
  const merged = Response.json({
    ...menuPage.table,
    bills: [{ billId: "joined", paid: false }],
    bill: { ...menuPage.table?.bill, billId: "joined" },
  });
  read.mockImplementation((url, init) =>
    url === "/_order/api/live/garden"
      ? Promise.resolve(live)
      : String(url).startsWith("/_order/api/table")
        ? Promise.resolve(merged)
        : original(url, init),
  );
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.poll(() => live.bodyUsed && merged.bodyUsed).toBe(true);
  await menuPage.updateComplete;
  expect.soft(sessionStorage.getItem(billKey)).toBe("signed:first");
  expect.soft(menuPage.table?.bill?.billId).toBe("first");
  expect.soft(menuPage.inert).toBe(true);
  read.mockImplementation(original);
  respond(Response.json({ error: { code: "submission.id_reused", params: {} } }, { status: 409 }));
  await expect
    .element(page.getByRole("tab", { name: "Our order" }), { timeout: 1200 })
    .toHaveAttribute("aria-selected", "true");
  expect(menuPage.inert).toBe(false);
  await page.getByRole("tab", { name: "Menu" }).click();
  await expect.element(page.getByRole("button", { name: /View order/ })).toBeVisible();
  expect(read.mock.calls.filter(([url]) => url === "/_order/api/orders")).toHaveLength(1);
});

it.each([false, true, "waiting", "refused at acceptance"])(
  "keeps a free table order until a bill choice and a fresh Send (reload %s)",
  async (reload) => {
    await page.viewport(390, 844);
    const { checks, sends, read } = await seatedBasket(
      { askGuests: true },
      "table.seated",
      [],
      undefined,
      reload === "waiting",
    );
    const bill = { newBill: { name: null, knownSeated: false } };
    expect(JSON.parse(String(checks[0]!.body)).table.bill).toEqual(bill);
    await page.getByRole("button", { name: "Send to the kitchen" }).click();
    await page.getByRole("button", { name: "3", exact: true }).click();
    await page.getByRole("button", { name: "Yes", exact: true }).click();
    await page.getByRole("button", { name: "Molluscs", exact: true }).click();
    const send = page.getByRole("button", { name: "Send to the kitchen" });
    await expect.element(send).toBeEnabled();
    if (reload === "refused at acceptance") {
      const original = read.getMockImplementation()!;
      let submissionId = "";
      read.mockImplementation(async (url, init) => {
        if (url === "/_order/api/orders" && !submissionId) {
          sends.push(init!);
          submissionId = JSON.parse(String(init!.body)).submissionId;
          return Response.json({ state: "waiting", submissionId });
        }
        if (url === "/_order/api/orders/" + submissionId)
          return Response.json({ state: "refused", submissionId, reason: "table.seated" });
        return original(url, init);
      });
    }
    await send.click();
    if (reload === "waiting") {
      await expect.element(page.getByRole("alert")).toBeVisible();
      const original = read.getMockImplementation()!;
      read.mockImplementation((url, init) => {
        if (url !== "/_order/api/orders") return original(url, init);
        read.mockImplementation(original);
        return Promise.resolve(
          Response.json({ error: { code: "table.seated", params: {} } }, { status: 409 }),
        );
      });
      await send.click();
    }
    const question = page.getByRole("heading", { name: "Which bill is yours?" });
    await expect.element(question).toBeVisible();
    await expect.poll(() => question.element().matches(":focus"), { timeout: 800 }).toBe(true);
    await expect
      .element(page.getByRole("heading", { name: "Your order" }), { timeout: 1000 })
      .toBeVisible();
    const refusal = page.getByRole("alert");
    await expect
      .element(refusal, { timeout: 1000 })
      .toMatchTextContent("Order not sent: this table already has a bill.");
    const party = { guests: 3, allergies: ["molluscs"] };
    const first = JSON.parse(String(sends[0]!.body));
    expect(first.table).toEqual({ bill, party });
    if (reload === true) {
      vi.spyOn(PerformanceNavigationTiming.prototype, "type", "get").mockReturnValue("reload");
      document
        .querySelector("#customer-menu")!
        .replaceWith(Object.assign(document.createElement("main"), { id: "customer-menu" }));
      mountCustomerMenu(document);
      await expect.element(question).toBeVisible();
    }
    await page.getByRole("button", { name: "Bill 1", exact: true }).click();
    await expect.element(question).not.toBeInTheDocument();
    await expect.element(refusal).not.toBeInTheDocument();
    if (reload === true) await page.getByRole("button", { name: /View order/ }).click();
    await expect.element(send).toBeEnabled();
    expect(page.getByRole("dialog").query()).toBeNull();
    await send.click();
    await expect.element(page.getByRole("dialog", { name: "Before we send it" })).toBeVisible();
    expect(sends).toHaveLength(1);
    await send.click();
    await expect
      .element(page.getByRole("tab", { name: "Our order" }))
      .toHaveAttribute("aria-selected", "true");
    expect(sends).toHaveLength(2);
    expect(JSON.parse(String(sends[1]!.body))).toMatchObject({
      table: { bill: { billId: "first" }, party },
      dishes: first.dishes,
      submissionId: expect.not.stringMatching(first.submissionId),
    });
  },
);

it("starts an unnamed bill without visible bills while a paid party waits for food", async () => {
  const questions = { askGuests: false, guests: 4 };
  const { checks, sends, release, quote } = await seatedBasket(questions, "table.seated");
  release(quote("14.00"));
  expect(page.getByRole("button", { name: "Start my own bill" }).query()).toBeNull();
  await expect.poll(() => checks.length).toBe(1);
  await page.getByRole("button", { name: "Send to the kitchen" }).click();
  await expect.poll(() => sends.length).toBe(1);
  expect(JSON.parse(String(sends[0]!.body)).table.bill).toEqual({
    newBill: { name: null, knownSeated: false },
  });
});

it.each(["reconnects", "late waiter"])("uses the last bill choice after %s", async (reason) => {
  const { read, sends, release, quote } = await seatedBasket({ askGuests: false });
  release(quote("14.00"));
  await page.getByRole("button", { name: "Back to menu" }).click();
  await page.getByRole("button", { name: /Garden/ }).click();
  const online = read.getMockImplementation()!;
  let reply!: () => void;
  const call = new Promise<void>((resolve) => {
    reply = resolve;
  });
  if (reason === "reconnects") {
    read.mockRejectedValue(new Error("offline"));
    await page.getByRole("button", { name: "Bill 1", exact: true }).click();
  } else {
    read.mockImplementation(async (url, init) => {
      if (url === "/_order/api/call") await call;
      return online(url, init);
    });
    await page.getByRole("button", { name: "Call waiter" }).click();
  }
  await page.getByRole("button", { name: "Start my own bill" }).click();
  await page.getByRole("textbox", { name: "Your name" }).fill("Marta");
  await page.getByRole("button", { name: "Start bill" }).click();
  if (reason === "reconnects") {
    await page.getByRole("button", { name: "Call waiter" }).click();
    await expect.element(page.getByRole("button", { name: /Garden.*Marta/ })).toBeVisible();
  }
  read.mockImplementation(online);
  reply();
  if (reason === "late waiter") {
    await expect.element(page.getByText("Calling a waiter", { exact: true }).first()).toBeVisible();
    await expect.element(page.getByRole("button", { name: /Garden.*Marta/ })).toBeVisible();
  }
  await page.getByRole("button", { name: /View order/ }).click();
  await page.getByRole("button", { name: "Send to the kitchen" }).click();
  await expect.poll(() => sends.length).toBe(1);
  expect(JSON.parse(String(sends[0]!.body)).table.bill).toEqual({
    newBill: { name: "Marta", knownSeated: true },
  });
});

it("keeps the second phone's basket when another order is waiting", async () => {
  const { release, quote, sends } = await seatedBasket({ askGuests: false }, "table.waiting");
  release(quote("7.00"));
  await expect.element(page.getByText("The total has changed to €7.00.")).toBeVisible();
  await page.getByRole("button", { name: "Send to the kitchen" }).click();
  await expect
    .element(page.getByRole("alert"), { timeout: 1200 })
    .toHaveTextContent("Another order at this table is waiting for a waiter to accept it.");
  await expect.element(page.getByRole("button", { name: "Change Roast pepper" })).toBeVisible();
  expect(page.getByRole("button", { name: "Change order" }).query()).toBeNull();
  await page.getByRole("button", { name: "Send to the kitchen" }).click({ timeout: 1200 });
  await expect.poll(() => sends.length, { timeout: 1200 }).toBe(2);
  expect(JSON.parse(String(sends[1]!.body)).expectedTotal).toBe("7.00");
  await expect.element(page.getByText("The total has changed to €8.00.")).toBeVisible();
});

it("explains a send from another phone at a table already declined by staff", async () => {
  const { release, quote } = await seatedBasket({ askGuests: false }, "table.declined");
  release(quote("7.00"));
  await expect.element(page.getByText("The total has changed to €7.00.")).toBeVisible();
  await page.getByRole("button", { name: "Send to the kitchen" }).click();
  await expect
    .element(page.getByRole("alert"), { timeout: 1200 })
    .toHaveTextContent("Order declined: phone ordering is closed for this table.");
});

const rechecks: Record<string, [string, string]> = {
  replaced: ["visit.ended", "Order not sent."],
  "replaced without bill": ["visit.ended", "This visit has ended."],
  refused: ["bill.closed", "This bill is closed."],
  guests: ["table.guests_needed", "Order not sent: the number of guests is missing."],
  sold: ["order.changed", "A dish in your order is no longer available."],
  "sold with another": ["order.changed", "A dish in your order is no longer available."],
  changed: ["order.changed", "The total has changed to €14.00."],
  "live change": ["order.changed", "The total has changed to €14.00."],
  unknown: ["request.invalid", "Order not accepted."],
};
const decisions = [
  "language refusal",
  "search",
  "language",
  "payment",
  "payment on another bill",
  "withdrawn",
  "sent",
  "sent on waking served",
  "sent on waking paid",
  "sent then served",
  "sent then paid",
  "declined",
  "first decline",
  "reopened",
  "area closed",
];
it.each([...decisions, ...Object.keys(rechecks), "401", "410"])(
  "waits for staff without resending (%s)",
  async (outcome) => {
    const { release, quote, sends, read } = await seatedBasket(
      { askGuests: false },
      undefined,
      outcome === "sold with another" ? ["Soup"] : [],
    );
    release(
      outcome === "sold with another"
        ? Response.json({
            lines: [
              { key: "0", price: "4.00" },
              { key: "1", price: "3.00" },
            ],
            differences: [{ key: null, what: "price" }],
            total: "7.00",
          })
        : quote("7.00"),
    );
    await expect.element(page.getByText("The total has changed to €7.00.")).toBeVisible();
    const key = "guest-send:" + location.pathname;
    onTestFinished(() => sessionStorage.removeItem(key));
    const original = read.getMockImplementation()!;
    let submissionId = "";
    let reloaded = false;
    const waking = outcome.startsWith("sent on waking");
    let changed = false;
    let answer = false;
    const replies: (() => void)[] = [];
    let supper: unknown;
    read.mockImplementation(async (url, init) => {
      if (url === "/_order/api/orders") {
        sends.push(init!);
        if (outcome === "declined" && sends.length === 1)
          return new Response(null, { status: 429, headers: { "Retry-After": "61" } });
        submissionId = JSON.parse(String(init!.body)).submissionId;
        return Response.json({ state: "waiting", submissionId });
      }
      if (url === "/_order/api/menu/lunch/es") {
        if (outcome === "language refusal") await new Promise<void>((done) => replies.push(done));
        const data = JSON.parse(document.getElementById("customer-menu-data")!.textContent!);
        data.menu.language = "es";
        return Response.json(data);
      }
      if (supper && url === "/_order/api/menu/dinner/en") return Response.json(supper);
      if (supper && url === "/_order/api/live/garden")
        return Response.json({
          menuVersionId: "dinner",
          ordering: { state: "open" },
          soldOut: { products: [], optionLabels: [] },
        });
      if (reloaded && outcome === "sold with another" && url === "/_order/api/check")
        return Response.json({
          lines: [{ key: "1", price: "3.00" }],
          differences: [],
          total: "3.00",
        });
      if (reloaded && outcome.startsWith("sold") && url === "/_order/api/live/garden")
        return Response.json({
          menuVersionId: "lunch",
          ordering: { state: "open" },
          soldOut: { products: ["pepper"], optionLabels: [] },
        });
      if (reloaded && outcome === "area closed" && url === "/_order/api/live/garden")
        return Response.json({
          menuVersionId: "lunch",
          ordering: { state: "closed" },
          soldOut: { products: [], optionLabels: [] },
        });
      if (reloaded && outcome.includes("decline") && String(url).startsWith("/_order/api/table")) {
        const view = await (await original(url, init)).json();
        return Response.json({
          ...view,
          ordering: { state: "declined" },
          ...(outcome === "first decline" ? { bill: undefined, bills: [] } : {}),
        });
      }
      if (submissionId && String(url).startsWith("/_order/api/table")) {
        const view = await (await original(url, init)).json();
        if (outcome.startsWith("sent ") && view.bill && reloaded) {
          const paid = changed && outcome === "sent then paid";
          const portion = { quantity: 1, cancelledQuantity: 0, choices: [], setMenu: null };
          const pepper = { ...portion, lineId: "pepper", name: "Roast pepper", price: "7.00" };
          const settled = outcome === "sent on waking paid";
          if (settled)
            view.bills = [{ billId: view.bill.billId, number: 1, name: null, paid: true }];
          const state =
            (changed && !paid) || outcome === "sent on waking served" ? "served" : "preparing";
          const dish = { ...pepper, mine: true, money: settled ? "paid" : "owed", state };
          Object.assign(view.bill, {
            total: "7.00",
            paid: settled ? "7.00" : paid ? "3.00" : "0.00",
            owed: settled ? "0.00" : paid ? "4.00" : "7.00",
            courses: [{ name: "", after: null, dishes: [dish] }],
          });
        }
        if (outcome === "payment on another bill" && view.bill)
          view.bills.push({ billId: "second", number: 2, name: null, paid: false });
        if (outcome.startsWith("payment") && view.bill) {
          view.phonePayment = true;
          Object.assign(view.bill, {
            total: answer ? "13.00" : "6.00",
            owed: answer ? "13.00" : "6.00",
            paid: "0.00",
            waiting: "0.00",
            payments: [],
          });
        }
        if (reloaded && outcome === "area closed")
          return Response.json({ ...view, ordering: { state: "area_closed" } });
        if (reloaded && outcome.startsWith("replaced"))
          return Response.json({
            ...view,
            ordering: { state: "closed", bookedFor: null },
            ...(outcome === "replaced" ? {} : { bill: undefined, bills: [] }),
          });
        if (outcome === "withdrawn" && view.bill)
          view.bill = {
            ...view.bill,
            setMenus: [{ id: "l", name: "Lunch", price: "12.00" }],
            owed: "12.00",
            total: "12.00",
          };
        if (outcome === "first decline")
          return Response.json({ ...view, bill: undefined, bills: [] });
        return Response.json(view);
      }
      const check = "/_order/api/orders/" + submissionId;
      if (url === check) {
        if (answer) {
          if (outcome === "search") return Response.json({ state: "declined", submissionId });
          if (outcome === "language refusal")
            return Response.json({ state: "refused", reason: "bill.closed", submissionId });
          if (outcome === "language") await new Promise<void>((done) => replies.push(done));
          if (outcome === "payment on another bill")
            return Response.json({ state: "sent", submissionId, billId: "first" });
          return Response.json({ state: "sent", submissionId });
        }
        if (reloaded && outcome === "area closed")
          return Response.json({ state: "refused", submissionId, reason: "table.not_open" });
        if (reloaded && outcome === "reopened")
          return Response.json({ state: "declined", submissionId });
        if (reloaded && Number(outcome)) return new Response(null, { status: Number(outcome) });
        return Response.json({
          state:
            reloaded && outcome !== "withdrawn"
              ? outcome === "first decline"
                ? "declined"
                : rechecks[outcome]
                  ? "refused"
                  : outcome.startsWith("sent ")
                    ? "sent"
                    : outcome
              : "waiting",
          submissionId,
          reason: rechecks[outcome]?.[0],
        });
      }
      if (url === check + "/withdraw") {
        if (!replies.length) {
          await new Promise<void>((done) => replies.push(done));
          return new Response(null, { status: 503 });
        }
        return Response.json({ state: "withdrawn", submissionId });
      }
      return original(url, init);
    });
    const send = page.getByRole("button", { name: "Send to the kitchen" });
    const announcement = () => document.querySelector('#customer-menu > [role="status"]');
    const beforeSend = announcement();
    const menuPage = () => page.elementLocator(document.querySelector("customer-menu-page")!);
    await send.click();
    if (outcome === "declined") {
      await expect.element(page.getByRole("alert")).toBeVisible();
      await send.click();
    }
    const waiting = () => menuPage().getByText("Waiting for a waiter to accept your order");
    await expect.poll(() => waiting().query(), { timeout: 1200 }).toBeVisible();
    expect(beforeSend).toHaveTextContent("Waiting for a waiter to accept your order");
    expect(announcement()).toBe(beforeSend);
    const orderTab = page.getByRole("tab", { name: "Our order" });
    await expect.poll(() => orderTab.query()?.matches(":focus"), { timeout: 1000 }).toBe(true);
    if (outcome === "withdrawn" || outcome === "first decline") {
      await expect.element(page.getByRole("button", { name: "Call waiter" })).toBeVisible();
      expect(document.querySelector(".menu-languages")).toBeVisible();
      await page.viewport(1120, 844);
      const root = document.querySelector("customer-menu-page")!.shadowRoot!;
      const quantity = root.querySelector(".order-line > :first-child")!;
      const card = root.querySelector("header .place, header .bill-list")!.getBoundingClientRect();
      if (outcome === "first decline") {
        expect(
          quantity.parentElement!.getBoundingClientRect().bottom -
            quantity.getBoundingClientRect().bottom,
        ).toBeCloseTo(13, 0);
      }
      expect(card.left).toBeCloseTo(quantity.getBoundingClientRect().left, 0);
      expect(card.right).toBeCloseTo(waiting().element().getBoundingClientRect().right, 0);
      expect(waiting().element().getBoundingClientRect().bottom).toBeLessThanOrEqual(
        quantity.getBoundingClientRect().top,
      );
      expect(getComputedStyle(waiting().element()).fontSize).toBe(
        getComputedStyle(quantity).fontSize,
      );
      if (outcome === "withdrawn") {
        await expect.element(menuPage().getByText("Lunch", { exact: true })).toBeVisible();
        const chooser = root.querySelector<HTMLElement>("header wt-choice-tile[aria-expanded]");
        expect(chooser).toBeVisible();
        const heading = menuPage().getByRole("heading", { name: "Bill 1" });
        expect(
          heading.element().getBoundingClientRect().top -
            root.querySelector("strong.order-summary")!.getBoundingClientRect().bottom,
        ).toBeGreaterThanOrEqual(23);
        chooser!.click();
        await expect.element(menuPage().getByText("Which bill is yours?")).toBeVisible();
        chooser!.click();
        expect(root.querySelectorAll(".table-foot wt-foot-button-bar")).toHaveLength(1);
        await expect.element(page.getByRole("button", { name: "Ask for the bill" })).toBeVisible();
        const host = document.querySelector("customer-menu-page")!;
        host.menu = { ...host.menu!, language: "es" };
        const order = host.waitingOrder!;
        host.waitingOrder = { ...order, rows: [{ ...order.rows[0]!, count: 2 }] };
        await host.updateComplete;
        expect(root.querySelector(".waiting-dish > :first-child")).toHaveTextContent(
          "Roast pepper × 2",
        );
        host.waitingOrder = order;
        for (const selector of [".order-line", ".order-summary"]) {
          expect(root.querySelector(selector)!.textContent).toContain(formatMoney("7.00", "es"));
        }
        host.menu = { ...host.menu!, language: "en" };
        await host.updateComplete;
      }
      await page.getByRole("tab", { name: "Menu" }).click();
      await expect.element(page.getByRole("link", { name: "Roast pepper" })).toBeVisible();
      expect(
        page.getByRole("button", { name: /Add Roast pepper|View order|Change order/ }).query(),
      ).toBeNull();
      await orderTab.click();
    }
    expect(send.query()).toBeNull();
    if (outcome === "search") {
      await page.getByRole("tab", { name: "Menu", exact: true }).click();
      const search = page.getByRole("searchbox");
      await search.fill("pep");
      answer = true;
      document.dispatchEvent(new Event("visibilitychange"));
      await expect.element(menuPage().getByRole("alert")).toBeVisible();
      expect(search.element().matches(":focus")).toBe(true);
      return;
    }
    if (outcome.startsWith("language")) {
      document.querySelector("details.menu-languages")!.setAttribute("open", "");
      answer = true;
      await page.getByRole("link", { name: contentLanguageDisplayName("es", "es") }).click();
      if (outcome === "language refusal") {
        await expect.element(page.getByText("This bill is closed.")).toBeVisible();
        await expect.poll(() => replies.length).toBe(1);
        replies[0]!();
        await expect
          .element(page.getByText(guestMenuWords("es", "en").text["pay.bill.closed"]!), {
            timeout: 1200,
          })
          .toBeVisible();
        return;
      }
      await expect.poll(() => document.documentElement.lang).toBe("es");
      await expect.poll(() => replies.length).toBeGreaterThanOrEqual(2);
      for (const reply of replies) {
        reply();
        await new Promise((done) => setTimeout(done, 0));
      }
      await expect
        .poll(() => announcement()?.textContent)
        .toBe(guestMenuWords("es", "en").text["dish.sent"]);
      expect(document.documentElement.lang).toBe("es");
      expect(sends).toHaveLength(1);
      return;
    }
    if (outcome.startsWith("payment")) {
      const data = document.getElementById("customer-menu-data")!;
      const snapshot = JSON.parse(data.textContent!);
      snapshot.order.tablePay = true;
      data.textContent = JSON.stringify(snapshot);
      mountCustomerMenu(document);
      const menuTab = page.getByRole("tab", { name: "Menu", exact: true });
      await menuTab.click();
      const search = page.getByRole("searchbox", { name: "Search dishes" });
      await search.fill("pepper");
      const filters = page.getByRole("button", { name: "Allergies and diets" });
      await filters.click();
      await page.getByRole("combobox", { name: "Exclude allergens" }).click();
      await page.getByRole("option", { name: "Fish", exact: true }).click();
      await userEvent.keyboard("{Escape}");
      await userEvent.keyboard("{Escape}");
      await orderTab.click();
      const button = (name: string) => page.getByRole("button", { name, exact: true });
      if (outcome === "payment on another bill") {
        await page.getByRole("button", { name: /Garden.*Bill 1/ }).click();
        await button("Bill 2").click();
        await expect.element(page.getByRole("button", { name: /Garden.*Bill 2/ })).toBeVisible();
      }
      await button("Pay €6.00").click();
      await button("Another amount").click();
      const amount = page.getByRole("textbox", { name: "Amount", exact: true });
      await amount.fill("5.00");
      answer = true;
      document.dispatchEvent(new Event("visibilitychange"));
      await expect.poll(() => announcement()?.textContent).toBe("Sent");
      if (outcome === "payment on another bill") {
        const { billKey } = await import("./guest-first-order.js");
        expect(sessionStorage.getItem(billKey())).toBe("signed:second");
      }
      await expect
        .poll(() => document.querySelector("customer-menu-page")?.table?.bill?.total)
        .toBe("13.00");
      await expect.element(amount, { timeout: 1000 }).toHaveValue("5.00");
      await button("Back to Pay").click();
      await button("Our order").click();
      await expect.element(orderTab).toHaveAttribute("aria-selected", "true");
      await menuTab.click();
      await expect.element(search).toHaveValue("pepper");
      await filters.click();
      await expect
        .element(page.getByRole("combobox", { name: "Exclude allergens Fish" }))
        .toBeVisible();
      expect(sends).toHaveLength(1);
      return;
    }
    if (outcome === "changed" || outcome === "live change") {
      const data = document.getElementById("customer-menu-data")!;
      const dinner = JSON.parse(data.textContent!);
      dinner.menu.ordering.edition = "dinner";
      supper = dinner;
      if (outcome === "changed") data.textContent = JSON.stringify(dinner);
      else {
        document.dispatchEvent(new Event("visibilitychange"));
        await expect
          .poll(() => document.querySelector("customer-menu-page")?.menu?.ordering?.edition)
          .toBe("dinner");
      }
    }
    reloaded = true;
    if (outcome === "live change" || waking) document.dispatchEvent(new Event("visibilitychange"));
    else {
      document
        .querySelector("#customer-menu")!
        .replaceWith(Object.assign(document.createElement("main"), { id: "customer-menu" }));
      mountCustomerMenu(document);
    }
    const expectTitleFocus = async () => {
      const root = document.querySelector("customer-menu-page")!.shadowRoot!;
      await expect
        .poll(() => root.activeElement, { timeout: 1000 })
        .toBe(root.querySelector("header .menu-title")!);
    };
    if (Number(outcome)) {
      await expect
        .element(page.getByText("This visit has ended."), { timeout: 1200 })
        .toBeVisible();
      expect(page.getByRole("button", { name: "Change order" }).query()).toBeNull();
      expect(page.getByRole("button", { name: "Add Roast pepper" }).query()).toBeNull();
      const dish = page.getByRole("link", { name: "Roast pepper" });
      await expect.element(dish, { timeout: 1200 }).toBeVisible();
      await dish.click();
      await expect.element(page.getByRole("heading", { name: "Roast pepper" })).toBeVisible();
    } else if (outcome === "area closed") {
      await expect.element(menuPage().getByText("This area is closed")).toBeVisible();
      await expect.element(menuPage().getByText("Order not sent.")).toBeVisible();
      await expect
        .element(menuPage().getByRole("alert"), { timeout: 1000 })
        .toHaveTextContent("Order not sent.");
    } else if (outcome === "reopened") {
      const view = page.getByRole("button", { name: /View order/ });
      const message = menuPage().getByText(
        "Order declined: phone ordering is closed for this table.",
      );
      await expect.element(message).toBeVisible();
      await expect.element(orderTab).toHaveAttribute("aria-selected", "true");
      await page.getByRole("tab", { name: "Menu", exact: true }).click();
      expect(message.query()).toBeNull();
      await expect.element(view).toBeVisible();
      await view.click();
      await expect.element(send).toBeEnabled();
      expect(message.query()).toBeNull();
    } else if (outcome === "first decline") {
      await page.viewport(1120, 844);
      await expect
        .element(page.getByRole("alert"))
        .toHaveTextContent("Order declined: phone ordering is closed for this table.");
      const card = document
        .querySelector("customer-menu-page")!
        .shadowRoot!.querySelector<HTMLElement>(".place")!;
      expect(page.getByRole("alert").element().getBoundingClientRect().top).toBeGreaterThanOrEqual(
        card.getBoundingClientRect().bottom,
      );
      await expectTitleFocus();
      const outline = getComputedStyle(card).borderTopColor;
      card.style.borderColor = "var(--wt-color-border)";
      expect(outline).toBe(getComputedStyle(card).borderTopColor);
    } else if (outcome === "sold") {
      await expect
        .poll(
          () =>
            document
              .querySelector("customer-menu-page")
              ?.shadowRoot?.querySelector(".detail [data-sold-out]")?.textContent,
        )
        .toContain("Sold out");
      expect(send.query()).toBeNull();
      expect(menuPage().getByRole("alert").element()).toHaveTextContent(rechecks.sold![1]);
    } else if (outcome.startsWith("replaced")) {
      await expect
        .element(menuPage().getByText(rechecks[outcome]![1]), { timeout: 1500 })
        .toBeVisible();
      expect(send.query()).toBeNull();
    } else if (rechecks[outcome]) {
      await expect.element(send, { timeout: 1200 }).toBeEnabled();
      if (supper) {
        const host = document.querySelector("customer-menu-page")!;
        expect(host.menu?.ordering?.edition).toBe("dinner");
        const row = host.shadowRoot!.querySelector(".detail .basket-line");
        expect(row).toBeVisible();
        expect(row?.textContent).toContain("Roast pepper");
      }
      await expect.poll(() => send.element().matches(":focus"), { timeout: 1000 }).toBe(true);
      const bar = document
        .querySelector("customer-menu-page")!
        .shadowRoot!.querySelector(".detail .order-bar")!;
      expect(bar.textContent).toContain(rechecks[outcome]![1]);
      expect(page.getByText("The order has changed.").query()).toBeNull();
      await page.getByRole("button", { name: "Back to menu" }).click();
      await expect.element(page.getByRole("button", { name: /View order/ })).toBeVisible();
    } else if (outcome === "declined") {
      const message = page.getByText("Order declined: phone ordering is closed for this table.");
      await expect.element(message, { timeout: 1200 }).toBeVisible();
      await page.getByRole("tab", { name: "Our order" }).click();
      await expect.element(message).toBeVisible();
      await page.getByRole("tab", { name: "Menu" }).click();
      const view = page.getByRole("button", { name: /View order/ });
      expect(view.query()).toBeNull();
      expect(page.getByRole("button", { name: "Add Roast pepper" }).query()).toBeNull();
      const declined = read.getMockImplementation()!;
      read.mockImplementation(original);
      document.dispatchEvent(new Event("visibilitychange"));
      await expect.element(view).toBeVisible();
      expect(message.query()).toBeNull();
      await view.click();
      await expect.element(send).toBeEnabled();
      read.mockImplementation(declined);
      document.dispatchEvent(new Event("visibilitychange"));
      await expect
        .element(
          page
            .elementLocator(
              document.querySelector("customer-menu-page")!.shadowRoot!.querySelector(".detail")!,
            )
            .getByText("Online orders are closed"),
        )
        .toBeVisible();
      expect(message.query()).toBeNull();
      expect(send.query()).toBeNull();
    } else if (outcome === "withdrawn") {
      await expect.poll(() => waiting().query()).toBeVisible();
      const root = document.querySelector("customer-menu-page")!.shadowRoot!;
      const count = root.querySelector(".order-line > :first-child")!;
      expect(count.textContent?.trim()).toBe("Roast pepper");
      expect(getComputedStyle(count).borderTopWidth).toBe("0px");
      expect.soft(getComputedStyle(count).fontWeight).toBe("400");
      expect(
        menuPage().getByText("This order", { exact: true }).element().parentElement,
      ).toHaveTextContent("This order€7.00");
      const beforeWithdrawal = announcement();
      const change = page.getByRole("button", { name: "Change order" });
      await change.click();
      await expect.poll(() => replies.length).toBe(1);
      const checks = () =>
        read.mock.calls.filter(([url]) => url === "/_order/api/orders/" + submissionId).length;
      const before = checks();
      document.dispatchEvent(new Event("visibilitychange"));
      expect(checks()).toBe(before);
      replies[0]!();
      await expect.element(page.getByText("Request unsuccessful, please try again.")).toBeVisible();
      await change.click();
      const takenBack = () => menuPage().getByText("Order not sent.");
      await expect.poll(() => takenBack().query()).toBeVisible();
      expect(beforeWithdrawal).toHaveTextContent("Order not sent.");
      expect(announcement()).toBe(beforeWithdrawal);
      await expectTitleFocus();
      const view = page.getByRole("button", { name: /View order/ });
      await expect.element(view).toBeVisible();
      expect(sends).toHaveLength(1);
      read.mockImplementation(original);
      await view.click();
      await expect.element(send).toBeEnabled();
      await page.getByRole("button", { name: "Back to menu" }).click();
      expect(takenBack().query()).toBeNull();
      expect(beforeWithdrawal).toBeEmptyDOMElement();
      await view.click();
      await send.click();
      await expect
        .element(page.getByRole("tab", { name: "Our order" }))
        .toHaveAttribute("aria-selected", "true");
      expect(takenBack().query()).toBeNull();
    } else if (waking) {
      await expect.element(orderTab).toHaveAttribute("aria-selected", "true");
      if (outcome === "sent on waking served")
        await expect.element(menuPage().getByText("Served")).toBeVisible();
      else
        await expect
          .poll(() => document.querySelector("customer-menu-page")!.table?.bill?.owed)
          .toBe("0.00");
      expect(menuPage().getByText("Sent", { exact: true }).query()).toBeNull();
      expect(announcement()).toBeEmptyDOMElement();
    } else {
      await expect.poll(() => menuPage().getByText("Sent", { exact: true }).query()).toBeVisible();
      expect(announcement()).toHaveTextContent("Sent");
      await expect
        .element(page.getByRole("tab", { name: "Our order" }))
        .toHaveAttribute("aria-selected", "true");
      if (outcome.startsWith("sent then")) {
        const bill = () => document.querySelector("customer-menu-page")!.table?.bill;
        await expect.poll(() => bill()?.total).toBe("7.00");
        await refreshGuestBill();
        expect(menuPage().getByText("Sent", { exact: true }).query()).toBeVisible();
        changed = true;
        document.dispatchEvent(new Event("visibilitychange"));
        if (outcome === "sent then served")
          await expect.element(menuPage().getByText("Served")).toBeVisible();
        else await expect.poll(() => bill()?.owed).toBe("4.00");
        expect(menuPage().getByText("Sent", { exact: true }).query()).toBeNull();
        expect(announcement()).toBeEmptyDOMElement();
      }
      await page.getByRole("tab", { name: "Menu" }).click();
      expect(menuPage().getByText("Sent", { exact: true }).query()).toBeNull();
      expect(announcement()).toBeEmptyDOMElement();
    }
    expect(sessionStorage.getItem(key)).toBeNull();
    expect(sends).toHaveLength(outcome === "declined" || outcome === "withdrawn" ? 2 : 1);
  },
);

it("withholds Send when an apparently free table refuses a first bill", async () => {
  const { release, sends } = await seatedBasket({ askGuests: true }, "table.seated");
  const send = page.getByRole("button", { name: "Send to the kitchen" });
  await expect.element(send).toBeVisible();
  release(
    Response.json(
      { error: { code: "request.invalid", params: { field: "table.bill" } } },
      { status: 400 },
    ),
  );
  await expect.element(send).not.toBeInTheDocument();
  expect(sends).toHaveLength(0);
});

it("opens the bill chosen while a waiter was being called", async () => {
  const { read } = await seatedBasket(
    { askGuests: false },
    undefined,
    [],
    undefined,
    false,
    "another-open",
  );
  await page.getByRole("button", { name: "Bill 2" }).click();
  await page.getByRole("button", { name: "Back to menu" }).click();
  await page.getByRole("button", { name: /Garden.*Bill 2/ }).click();
  const { table } = document.querySelector("customer-menu-page")!;
  let answer!: () => void;
  const called = new Promise<void>((resolve) => {
    answer = resolve;
  });
  const online = read.getMockImplementation()!;
  read.mockImplementation(async (url, init) => {
    if (url !== "/_order/api/call") return online(url, init);
    await called;
    return Response.json({ table: { ...table, call: "calling" } });
  });
  await page.getByRole("button", { name: "Call waiter" }).click();
  await page.getByRole("button", { name: "Bill 1", exact: true }).click();
  await expect.element(page.getByRole("button", { name: /Garden.*Bill 2/ })).toBeVisible();
  answer();
  await expect
    .element(page.getByRole("button", { name: /Garden.*Bill 1/ }), { timeout: 3000 })
    .toBeVisible();
});

it("keeps the bill through a failed read and asks again once the box no longer has it", async () => {
  const { read, release, quote } = await seatedBasket({ askGuests: false });
  release(quote("7.00"));
  await page.getByRole("button", { name: "Back to menu" }).click();
  const chosen = page.getByRole("button", { name: /Garden.*Bill 1/ });
  await expect.element(chosen).toBeVisible();
  const menuPage = document.querySelector("customer-menu-page")!;
  const view = { ...menuPage.table!, bill: undefined };
  const original = read.getMockImplementation()!;
  let gone = false;
  const bodies: Response[] = [];
  read.mockImplementation(async (url, init) => {
    if (!String(url).startsWith("/_order/api/table")) return original(url, init);
    const reply = !gone
      ? new Response(null, { status: 503 })
      : url === "/_order/api/table"
        ? Response.json({
            ...view,
            bills: [
              { billId: "second", number: 2, name: null, paid: false },
              { billId: "third", number: 3, name: null, paid: false },
            ],
          })
        : Response.json({ error: { code: "bill.not_found" } }, { status: 409 });
    bodies.push(reply);
    return reply;
  });
  const billKey = "guest-bill:" + location.pathname.split("/").at(-1);
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.poll(() => bodies.length).toBe(1);
  await new Promise((resolve) => requestAnimationFrame(resolve));
  await expect.element(chosen).toBeVisible();
  expect(sessionStorage.getItem(billKey)).toBe("signed:first");
  gone = true;
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.element(page.getByRole("heading", { name: "Which bill is yours?" })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Bill 3" })).toBeVisible();
  expect(sessionStorage.getItem(billKey)).toBeNull();
});

it("reports a price check answered by something other than the box", async () => {
  const { release } = await seatedBasket({ askGuests: false });
  release(new Response("<h1>Busy</h1>", { status: 409 }));
  await expect
    .element(page.getByRole("alert"))
    .toMatchTextContent("Request unsuccessful, please try again.");
  await expect.element(page.getByRole("button", { name: "Change Roast pepper" })).toBeVisible();
});

it("keeps the bill sheet above the phone keyboard", async () => {
  await page.viewport(390, 844);
  await seatedBasket({ askGuests: false });
  await page.getByRole("button", { name: "Back to menu" }).click();
  await page.getByRole("button", { name: /Garden/ }).click();
  await page.getByRole("button", { name: "Start my own bill" }).click();
  await page.getByRole("textbox", { name: "Your name" }).fill("Marta");
  const viewport = window.visualViewport!;
  const height = vi.spyOn(viewport, "height", "get").mockReturnValue(480);
  onTestFinished(() => {
    height.mockRestore();
    viewport.dispatchEvent(new Event("resize"));
  });
  viewport.dispatchEvent(new Event("resize"));
  const button = page.getByRole("button", { name: "Start bill" });
  await expect.poll(() => button.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(480);
  await userEvent.keyboard("{Escape}");
  const root = document.querySelector("customer-menu-page")!.shadowRoot!.querySelector("article")!;
  await expect.poll(() => root.style.getPropertyValue("--wt-keyboard-inset")).toBe("");
});

it("validates the bill sheet and restores focus on Escape", async () => {
  await seatedBasket({ askGuests: false });
  await page.getByRole("button", { name: "Back to menu" }).click();
  await page.getByRole("button", { name: /Garden/ }).click();
  const open = page.getByRole("button", { name: "Start my own bill" });
  await open.click();
  const start = page.getByRole("button", { name: "Start bill" });
  expect(start.element()).toBeEnabled();
  await start.click();
  await expect.element(page.getByText("Name is required.")).toBeVisible();
  expect(page.getByRole("textbox", { name: "Your name" }).element().matches(":focus")).toBe(true);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => open.element().matches(":focus")).toBe(true);
});

it("starts a separate bill from the table heading and keeps it across reload with one other bill", async () => {
  const { checks, sends, read } = await seatedBasket({ askGuests: false });
  await page.getByRole("button", { name: "Back to menu" }).click();
  await page.getByRole("button", { name: /Garden/ }).click();
  await page.getByRole("button", { name: "Start my own bill" }).click();
  await expect.element(page.getByText("Dishes already ordered stay where they are.")).toBeVisible();
  await page.getByRole("textbox", { name: "Your name" }).fill("Marta");
  await page.getByRole("button", { name: "Start bill" }).click();
  expect(sends).toHaveLength(0);
  expect(page.getByText("Which bill is yours?").query()).toBeNull();
  const card = page.getByRole("button", { name: /Garden.*Marta/ });
  await expect.poll(() => card.element().matches(":focus")).toBe(true);
  await card.click();
  await expect
    .element(page.getByRole("button", { name: "Marta", exact: true }))
    .toHaveAttribute("aria-pressed", "true");
  vi.spyOn(PerformanceNavigationTiming.prototype, "type", "get").mockReturnValue("reload");
  document
    .querySelector("#customer-menu")!
    .replaceWith(Object.assign(document.createElement("main"), { id: "customer-menu" }));
  read.mockClear();
  mountCustomerMenu(document);
  await expect.element(page.getByText("Marta", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /View order/ }).click();
  const send = page.getByRole("button", { name: "Send to the kitchen" });
  await expect.element(send).toBeEnabled();
  expect(read.mock.calls.some(([url]) => url === "/_order/api/table/first")).toBe(false);
  const bill = { newBill: { knownSeated: true, name: "Marta" } };
  expect(JSON.parse(String(checks.at(-1)!.body)).table.bill).toEqual(bill);
  await send.click();
  await expect.poll(() => sends.length).toBe(1);
  expect(JSON.parse(String(sends[0]!.body)).table.bill).toEqual(bill);
  await page.getByRole("button", { name: "Back to menu" }).click();
  await card.click();
  await page.getByText("Bill 1", { exact: true }).click();
  await page.getByRole("button", { name: /View order/ }).click();
  await expect
    .poll(() => JSON.parse(String(checks.at(-1)!.body)).table.bill)
    .toEqual({ billId: "first" });
});

it("opens the bill picker in Your order when my bill is paid and another is open", async () => {
  await page.viewport(390, 844);
  await seatedBasket({ askGuests: false }, undefined, [], undefined, false, "another-open");
  await expect
    .element(page.getByRole("heading", { name: "Which bill is yours?" }), { timeout: 1000 })
    .toBeVisible();
  await expect.element(page.getByRole("button", { name: "Bill 2" })).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Start my own bill" })).toBeVisible();
  const paid = page.getByRole("button", { name: "Bill 1", exact: true });
  expect(paid.query()).toBeNull();
  await page.getByRole("button", { name: "Bill 2" }).click();
  await expect.element(page.getByRole("button", { name: "Send to the kitchen" })).toBeVisible();
  await page.getByRole("button", { name: "Back to menu" }).click();
  await page.getByRole("button", { name: /Garden/ }).click();
  await expect.element(paid).toBeVisible();
});

it("checks an unnamed new order after all bills are paid", async () => {
  const { checks } = await seatedBasket(
    { askGuests: false },
    undefined,
    [],
    undefined,
    false,
    true,
  );
  expect(JSON.parse(String(checks[0]!.body)).table.bill).toEqual({
    newBill: { name: null, knownSeated: true },
  });
});

it("keeps the accepted bill across a late table read on reload until the bill disappears", async () => {
  const { billKey } = await import("./guest-first-order.js");
  const { read, sends } = await seatedBasket({ askGuests: false });
  await page.getByRole("button", { name: "Back to menu" }).click();
  await page.getByRole("button", { name: /Garden/ }).click();
  await page.getByRole("button", { name: "Start my own bill" }).click();
  await page.getByRole("textbox", { name: "Your name" }).fill("Sam");
  await page.getByRole("button", { name: "Start bill" }).click();
  await page.getByRole("button", { name: /View order/ }).click();
  const original = read.getMockImplementation()!;
  const second = { billId: "second", number: 2, name: "Sam", paid: false };
  const bills = [{ billId: "first", number: 1, name: null, paid: false }, second];
  let submissionId = "";
  let reload = false;
  let gone = false;
  let consumed = false;
  let older: (() => void) | undefined;
  let selected: (() => void) | undefined;
  read.mockImplementation(async (url, init) => {
    if (url === "/_order/api/orders") {
      sends.push(init!);
      submissionId = JSON.parse(String(init!.body)).submissionId;
      return Response.json({ state: "waiting", submissionId });
    }
    if (url === "/_order/api/orders/" + submissionId)
      return Response.json(
        reload
          ? { state: "sent", submissionId, billId: "second" }
          : { state: "waiting", submissionId },
      );
    if (reload && (url === "/_order/api/table" || url === "/_order/api/table/second")) {
      const view = await (await original(url, init)).json();
      if (url === "/_order/api/table/second") {
        if (gone) return new Response(null, { status: 400 });
        await new Promise<void>((done) => {
          selected = done;
        });
        return Response.json({ ...view, bills, bill: { ...view.bill, ...second } });
      }
      if (!gone)
        await new Promise<void>((done) => {
          older = done;
        });
      const response = Response.json({
        ...view,
        bills: gone ? [bills[0], { ...second, billId: "third", name: "Jo" }] : bills,
      });
      if (!gone) {
        const json = response.json.bind(response);
        response.json = async () => {
          const body = await json();
          consumed = true;
          return body;
        };
      }
      return response;
    }
    return original(url, init);
  });
  await page.getByRole("button", { name: "Send to the kitchen" }).click();
  await expect
    .element(page.getByRole("article").getByText("Waiting for a waiter to accept your order"))
    .toBeVisible();
  expect(JSON.parse(String(sends[0]!.body)).table.bill.newBill.name).toBe("Sam");
  reload = true;
  document
    .querySelector("#customer-menu")!
    .replaceWith(Object.assign(document.createElement("main"), { id: "customer-menu" }));
  mountCustomerMenu(document);
  await expect.poll(() => !!older && !!selected, { timeout: 1500 }).toBe(true);
  older!();
  await expect.poll(() => consumed).toBe(true);
  expect(sessionStorage.getItem(billKey())).toBe("signed:second");
  selected!();
  await page.getByRole("button", { name: /Garden.*Sam/ }).click();
  await expect
    .element(page.getByRole("button", { name: /Bill 2.*Sam/ }))
    .toHaveAttribute("aria-pressed", "true");
  expect(sends).toHaveLength(1);
  gone = true;
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.element(page.getByText("Jo", { exact: true }), { timeout: 1500 }).toBeVisible();
  await expect.element(page.getByRole("heading", { name: "Which bill is yours?" })).toBeVisible();
  expect(sessionStorage.getItem(billKey())).toBeNull();
});

it("keeps the bill opened by Send selected for the next order", async () => {
  const { sendTableOrder } = await import("./guest-table-send.js");
  const { billKey, chooseOwn, ownName } = await import("./guest-first-order.js");
  atPath("/_order/t/new-bill");
  onTestFinished(() => {
    sessionStorage.removeItem(billKey());
    vi.restoreAllMocks();
  });
  chooseOwn("current", "Alex");
  vi.spyOn(window, "fetch").mockResolvedValue(
    Response.json({ table: { bill: { billId: "second" } }, lineIds: ["line"] }),
  );
  await sendTableOrder({
    pass: "current",
    language: "en",
    basket: { table: { bill: { newBill: { knownSeated: true, name: "Alex" } } } },
  });
  expect(ownName("current")).toBeUndefined();
  expect(sessionStorage.getItem(billKey())).toBe("current:second");
});

it("reload resumes the same payment and Back stops only this table checkout", async () => {
  const pass = crypto.randomUUID();
  atPath("/_order/t/" + pass);
  const navigation = vi
    .spyOn(PerformanceNavigationTiming.prototype, "type", "get")
    .mockReturnValue("navigate");
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    for (const prefix of ["guest-visit:", "guest-bill:", "guest-pay:"])
      sessionStorage.removeItem(prefix + pass);
  });
  const starts: string[] = [];
  const stops: string[] = [];
  const paymentId = crypto.randomUUID();
  const billId = crypto.randomUUID();
  let paid = false;
  let waiting = "0.00";
  let refused = false;
  let printed = false;
  let phonePayment = false;
  let stale = "";
  let firstBody = "";
  const collection = sessionStorage.getItem("collection-checkout");
  vi.spyOn(window, "fetch").mockImplementation(async (url, init) => {
    if (url === "/_order/api/visits") return Response.json({ pass });
    if (url === "/_order/api/live/garden") return new Response(null, { status: 503 });
    if (url === "/_order/api/payments/" + paymentId)
      return Response.json({ version: 1, state: paid ? "paid" : "waiting", emailQueued: paid });
    if (url === "/_order/api/payments/" + paymentId + "/stop") {
      stops.push(new Headers(init?.headers).get("Authorization")!);
      return Response.json({ payment: { paymentId, state: "waiting" } });
    }
    if (url === "/_order/api/payments") {
      if (stale) {
        phonePayment = false;
        const code = stale;
        stale = "";
        return Response.json({ error: { code } }, { status: 409 });
      }
      if (!refused) {
        refused = true;
        firstBody = String(init?.body);
        const error = { code: "order.payment_in_flight", params: {} };
        return Response.json({ error }, { status: 409 });
      }
      starts.push(String(init?.body));
      if (starts.length === 1) throw new TypeError("lost reply");
      return Response.json({
        payment: { paymentId, state: "waiting", payUrl: "https://example.org/pay" },
      });
    }
    if (paid) return new Response(null, { status: 410 });
    const label = { billId, number: 1, name: null };
    return Response.json({
      table: { name: "Patio", area: "Garden" },
      ordering: { state: "open" },
      call: "none",
      phonePayment,
      bills: [label],
      bill: {
        ...label,
        ...emptyBill,
        printed,
        setMenus: [{ id: "lunch", name: "Lunch", price: waiting === "0.00" ? "6.00" : "9.00" }],
        readerPending: waiting === "2.00",
        tips: refused ? null : { percents: [12.5] },
        payments: waiting === "1.00" ? [{ paymentId, state: "waiting" }] : [],
        paid: "0.00",
        waiting,
        owed: waiting === "9.00" ? "0.00" : "6.00",
        total: waiting === "0.00" ? "6.00" : "9.00",
      },
    });
  });
  const order = { place: "garden", label: "Patio", visit: true, tablePay: true };
  const lunch = { ...menu, ordering: { edition: "lunch", maxQuantity: 4 } };
  const open = () => openMenu("none", {}, lunch, undefined, undefined, { order });
  const main = open();
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.getByRole("tab", { name: "Our order" }).click();
  await expect.element(button("Ask for the bill"), { timeout: 1500 }).toBeVisible();
  expect(page.getByRole("button", { name: /^Pay/ }).query()).toBeNull();
  await expect.element(button("Call waiter")).toBeVisible();
  await expect.element(page.getByText("Lunch", { exact: true })).toBeVisible();
  for (const refusal of ["", "payment.not_offered", "invoice_delivery.email_unavailable"]) {
    phonePayment = true;
    await vi.advanceTimersByTimeAsync(10000);
    await button("Pay €6.00").click();
    await button("Everything €6.00").click();
    await page.getByRole("button", { name: /12.5%/ }).click();
    if (!refusal) {
      phonePayment = false;
      await vi.advanceTimersByTimeAsync(10000);
    } else {
      stale = refusal;
      await page.getByRole("textbox", { name: "Email, for your receipt" }).fill("a@example.org");
      await button("Pay €6.75").click();
    }
    const message =
      refusal === "invoice_delivery.email_unavailable"
        ? "We can’t email the receipt."
        : "Phone payment is unavailable.";
    await expect.element(page.getByText(message)).toBeVisible();
    await expect.element(button("Ask for the bill"), { timeout: 1500 }).toBeVisible();
    expect(sessionStorage.getItem("guest-pay:" + pass)).toBeNull();
  }
  phonePayment = true;
  await vi.advanceTimersByTimeAsync(10000);
  await expect.element(button("Pay €6.00"), { timeout: 1500 }).toBeVisible();
  const bar = main
    .querySelector("customer-menu-page")!
    .shadowRoot!.querySelector("[data-bill-bar]")!;
  expect(bar.querySelector(".order-summary > :last-child")?.textContent).toBe("€6.00");
  expect(button("Ask for the bill").query()).toBeNull();
  await expect.element(button("Call waiter")).toBeVisible();
  await expect.element(page.getByText("Lunch", { exact: true })).toBeVisible();
  await button("Pay €6.00").click();
  await button("Everything €6.00").click();
  await expect
    .poll(() => page.getByRole("heading", { name: "€6.00" }).query()?.matches(":focus"))
    .toBe(true);
  await button("Back to Pay").click();
  await expect.poll(() => button("Everything €6.00").query()?.matches(":focus")).toBe(true);
  await button("Everything €6.00").click();
  printed = true;
  await vi.advanceTimersByTimeAsync(10000);
  await expect
    .element(page.getByText("The bill has been printed."), { timeout: 1500 })
    .toBeVisible();
  expect(page.getByRole("button", { name: /^Pay\b/ }).query()).toBeNull();
  expect(button("Ask for the bill").query()).toBeNull();
  await expect
    .poll(() => page.getByRole("heading", { name: menu.name }).query()?.matches(":focus"), {
      timeout: 1000,
    })
    .toBe(true);
  await page.getByRole("tab", { name: "Menu", exact: true }).click();
  await expect.element(page.getByText("The bill has been printed.")).not.toBeVisible();
  await page.getByRole("tab", { name: "Our order" }).click();
  printed = false;
  waiting = "1.00";
  await vi.advanceTimersByTimeAsync(10000);
  await expect.element(page.getByText("The bill has been printed.")).not.toBeInTheDocument();
  expect(button("Ask for the bill").query()).toBeNull();
  waiting = "0.00";
  await vi.advanceTimersByTimeAsync(10000);
  await button("Pay €6.00").click();
  await button("Everything €6.00").click();
  await expect.element(button("No"), { timeout: 1500 }).toHaveAttribute("aria-pressed", "true");
  await button("Other").click();
  await page.getByRole("textbox", { name: "Tip", exact: true }).fill("1.23");
  await button("Pay €7.23").click();
  await expect.element(page.getByText("Email is required."), { timeout: 1200 }).toBeVisible();
  expect(
    page.getByRole("textbox", { name: "Email, for your receipt" }).element().matches(":focus"),
  ).toBe(true);
  await page.getByRole("textbox", { name: "Email, for your receipt" }).fill("bad");
  await expect.element(page.getByText("Invalid email address.")).toBeVisible();
  expect(firstBody).toBeFalsy();
  await page.getByRole("button", { name: /12.5%/ }).click();
  await page.getByRole("textbox", { name: "Email, for your receipt" }).fill("a@example.org");
  await button("Pay €6.75").click();
  await expect.element(page.getByText("Another payment is in progress.")).toBeVisible();
  expect(page.getByRole("alert").element().getAttribute("slot")).toBe("message");
  expect(JSON.parse(firstBody)).toMatchObject({ table: { toBill: "6.00", tip: "0.75" } });
  await button("Pay €6.00").click();
  await button("Everything €6.00").click();
  await expect.element(button("Back to Pay")).toBeVisible();
  waiting = "2.00";
  await vi.advanceTimersByTimeAsync(10000);
  await expect.element(button("Pay €6.00"), { timeout: 1500 }).not.toBeInTheDocument();
  await expect
    .element(page.getByRole("status").filter({ hasText: "Another payment is in progress." }))
    .toBeVisible();
  waiting = "3.00";
  await vi.advanceTimersByTimeAsync(10000);
  await expect.element(button("Pay €6.00"), { timeout: 1500 }).toBeVisible();
  await button("Pay €6.00").click();
  await button("Everything €6.00").click();
  await expect.element(button("Pay €6.00")).toBeVisible();
  waiting = "9.00";
  await vi.advanceTimersByTimeAsync(10000);
  await expect.element(page.getByRole("button", { name: /^Pay\b/ })).not.toBeInTheDocument();
  await expect.element(page.getByText("Another payment is in progress.")).toBeVisible();
  waiting = "0.00";
  await vi.advanceTimersByTimeAsync(10000);
  await expect.element(button("Pay €6.00")).toBeVisible();
  expect(page.getByRole("alert").query()).toBeNull();
  await button("Pay €6.00").click();
  expect(page.getByRole("tab", { name: "Our order" }).query()).toBeNull();
  await button("Everything €6.00").click();
  await expect.element(page.getByRole("heading", { name: "€6.00" })).toBeVisible();
  await page.getByRole("textbox", { name: "Email, for your receipt" }).fill("a@example.org");
  expect(button("Other").query()).toBeNull();
  await button("Pay €6.00").click();
  await expect.element(page.getByText("Request unsuccessful, please try again.")).toBeVisible();
  phonePayment = false;
  main.remove();
  document.querySelector("#customer-menu-data")!.remove();
  navigation.mockReturnValue("reload");
  open();
  await expect
    .element(page.getByRole("link", { name: "Pay" }))
    .toHaveAttribute("href", "https://example.org/pay");
  expect(starts).toEqual([starts[0], starts[0]]);
  expect(JSON.parse(starts[0]!)).toEqual({
    submissionId: expect.any(String),
    table: {
      billId,
      toBill: "6.00",
      tip: "0.00",
      what: { kind: "everything" },
      receipt: { kind: "email", email: "a@example.org", language: "en" },
    },
  });
  await button("Our order").click();
  await expect.poll(() => stops).toEqual(["Bearer " + pass]);
  await expect.element(page.getByText("Stop requested. Checking the payment…")).toBeVisible();
  expect(sessionStorage.getItem("collection-checkout")).toBe(collection);
  paid = true;
  await vi.advanceTimersByTimeAsync(10000);
  await expect.element(page.getByRole("heading", { name: "Paid €6.00" })).toBeVisible();
  const sent = page.getByText("Your receipt is on its way to a@example.org");
  await expect.element(sent).toBeVisible();
  document.querySelector("customer-menu-page")!.remove();
  document.querySelector("#customer-menu-data")!.remove();
  open();
  await expect.element(sent).toBeVisible();
  expect(starts).toHaveLength(2);
});

const returns = ["paid", "waiting", "part", "last amount", "refunded", "stopped", "my dishes"];
const long = { timeout: 60_000 };
const printing = ["print during picks", "print during email"];
const cases = [...returns, "box figure", ...printing];
it.each(cases)("returns from the card page once (%s)", long, async (state) => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const code = crypto.randomUUID();
  const pass = crypto.randomUUID();
  const paymentId = crypto.randomUUID();
  atPath("/_order/t/" + code);
  vi.spyOn(PerformanceNavigationTiming.prototype, "type", "get").mockReturnValue("navigate");
  onTestFinished(() => {
    vi.restoreAllMocks();
    for (const key of [
      "guest-visit:" + code,
      "guest-bill:" + pass,
      "guest-pay:" + pass,
      "guest-payment:" + paymentId,
    ])
      sessionStorage.removeItem(key);
  });
  let scans = 0;
  const print = printing.includes(state);
  const paper = { tillOnly: false, printed: false, payPrinted: false, readerPending: false };
  const dishes = state === "my dishes" || state === "box figure";
  let taken = state === "my dishes";
  let boxToBill = "";
  let refused = "";
  const questions: unknown[] = [];
  let answer: (signal: AbortSignal) => Promise<Response>;
  let discount = "0.00";
  let reads = 0;
  let phonePayment = true;
  let ordering = "open";
  const part = dishes || state === "part";
  const single = {
    quantity: 1,
    cancelledQuantity: 0,
    choices: [],
    setMenu: null as string | null,
  };
  const dish = { ...single, state: "served", money: "owed" };
  const soup = { ...dish, lineId: "soup", name: "Soup", price: "2.50", mine: true };
  const water = { ...soup, lineId: "water", name: "Water", price: "3.50", mine: false };
  const cake = { ...water, lineId: "cake", name: "Cake", price: "7.00" };
  let meanwhile: () => unknown = () => {};
  let release = () => {};
  let held: Promise<void> | undefined;
  const result = print || part || state === "last amount" ? "paid" : state;
  let tips = true;
  let owed = "6.00";
  const charges: unknown[] = [];
  const label = { billId: crypto.randomUUID(), number: 1, name: null };
  vi.spyOn(window, "fetch").mockImplementation(async (url, init) => {
    if (url === "/_order/api/visits")
      return Response.json({ pass: ++scans === 1 ? pass : "other" });
    if (url === "/_order/api/live/garden") return new Response(null, { status: 503 });
    if (url === "/_order/api/payments/" + paymentId)
      return Response.json({
        version: 1,
        state: result,
        declined: state === "waiting",
        ...(state === "last amount" && { emailQueued: true }),
      });
    if (url === "/_order/api/payments") {
      const body = JSON.parse(String(init?.body)) as { lines?: 1; table: { toBill: string } };
      if (body.lines) {
        questions.push(body);
        return answer(init!.signal!);
      }
      reads = 0;
      if (refused) {
        if (refused.startsWith("set_menu")) soup.setMenu = "lunch";
        const status = refused === "request.invalid" ? 400 : 409;
        return Response.json({ error: { code: refused, params: {} } }, { status });
      }
      if (taken) {
        taken = false;
        soup.money = "being_paid";
        owed = "3.50";
        const error = { code: "payment.dishes_taken", params: { lineIds: ["soup"] } };
        return Response.json({ error }, { status: 409 });
      }
      if (state === "paid" && owed === "7.00") {
        owed = "8.00";
        return Response.json({ error: { code: "payment.amount_changed" } }, { status: 409 });
      }
      const { table } = body;
      if (boxToBill && table.toBill !== boxToBill) {
        await meanwhile();
        held = new Promise((done) => (release = done));
        const error = { code: "payment.amount_changed", params: { toBill: boxToBill, owed } };
        return Response.json({ error }, { status: 409 });
      }
      charges.push(table);
      return Response.json({ payment: { paymentId, state: "waiting", payUrl: "#en/card" } });
    }
    reads++;
    await held;
    const all = owed === "13.50" ? [soup, water, cake] : [soup, water];
    return Response.json({
      table: { name: "Patio", area: "Garden" },
      ordering: { state: ordering },
      call: "none",
      phonePayment,
      bills: [label],
      bill: {
        ...label,
        ...emptyBill,
        discount,
        ...paper,
        courses:
          print || dishes
            ? [{ name: "Lunch", after: null, dishes: charges.length ? [water] : all }]
            : [],
        tips: tips ? { percents: [10] } : null,
        payments: charges.length ? [{ paymentId, state: result }] : [],
        paid: "0.00",
        waiting: "0.00",
        owed: charges.length && result === "paid" ? (part ? "3.50" : "0.00") : owed,
        total: "6.00",
      },
    });
  });
  const order = { place: "garden", label: "Patio", visit: true, tablePay: true };
  const open = () =>
    openMenu(
      "none",
      {},
      { ...menu, ordering: { edition: "lunch", maxQuantity: 4 } },
      undefined,
      undefined,
      { order },
    );
  if (state === "paid") await page.viewport(390, 844);
  const main = open();
  await page.getByRole("tab", { name: "Our order" }).click();
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Pay €6.00").click();
  const soupTick = page.getByRole("checkbox", { name: /Soup/ });
  const waterTick = page.getByRole("checkbox", { name: /Water/ });
  const gone = page.getByText("You can no longer pay for a dish you chose.");
  const guest = document.querySelector("customer-menu-page")!;
  const due = async (amount: string, price = soup.price, waterMoney = "owed") => {
    [owed, soup.price, water.money] = [amount, price, waterMoney];
    await vi.advanceTimersByTimeAsync(10000);
    await expect.poll(() => guest.table?.bill?.owed).toBe(amount);
  };
  const email = page.getByRole("textbox", { name: "Email, for your receipt" });
  const changed = page.getByText("The amount due has changed.");
  const over = page.getByText("That is more than is still to pay.");
  const what = { kind: "dishes", lines: [{ lineId: "soup", quantity: 1 }] };
  if (print) {
    const pay = button("Pay €6.00");
    if (state === "print during picks") {
      await button("Choose dishes").click();
      await soupTick.click();
      await expect.element(soupTick).toBeChecked();
      paper.printed = paper.payPrinted = true;
      await vi.advanceTimersByTimeAsync(10000);
      await expect.element(pay, { timeout: 1500 }).toBeVisible();
      expect(soupTick.query()).toBeNull();
      paper.readerPending = true;
      await vi.advanceTimersByTimeAsync(10000);
      await expect.poll(() => guest.table?.bill?.readerPending).toBe(true);
      expect(pay.query()).toBeNull();
      paper.readerPending = false;
      await vi.advanceTimersByTimeAsync(10000);
    } else {
      await button("Everything €6.00").click();
      await email.fill("a@example.org");
      paper.printed = paper.payPrinted = true;
      refused = "bill.closed";
      await pay.click();
      await expect.poll(() => guest.table?.bill?.printed).toBe(true);
      refused = "";
    }
    await expect.element(pay, { timeout: 1500 }).toBeVisible();
    await pay.click();
    await expect.element(button("No"), { timeout: 1200 }).toBeVisible();
    expect(button("Everything €6.00").query()).toBeNull();
    if (state === "print during picks") {
      await button("Our order").click({ timeout: 1200 });
      await pay.click();
      phonePayment = false;
      await vi.advanceTimersByTimeAsync(10000);
      await expect.element(page.getByText("Phone payment is unavailable.")).toBeVisible();
      await expect.element(page.getByText("The bill has been printed.")).toBeVisible();
      phonePayment = true;
      await vi.advanceTimersByTimeAsync(10000);
      await pay.click();
    } else {
      paper.printed = paper.payPrinted = false;
      paper.tillOnly = true;
      await vi.advanceTimersByTimeAsync(10000);
      await expect.element(page.getByRole("tab", { name: "Our order" })).toBeVisible();
      expect(page.getByText("The bill has been printed.").query()).toBeNull();
      expect(pay.query()).toBeNull();
      paper.tillOnly = false;
      paper.printed = paper.payPrinted = true;
      await vi.advanceTimersByTimeAsync(10000);
      await pay.click();
    }
    await expect.element(button("No")).toBeVisible();
    expect(
      page
        .getByRole("button", { name: /Everything|What I ordered|Choose dishes|Another amount/ })
        .query(),
    ).toBeNull();
    await vi.advanceTimersByTimeAsync(10000);
    await expect.element(pay).toBeEnabled();
    expect(email.query()).toBeNull();
    expect(page.getByRole("heading", { name: "Your receipt" }).query()).toBeNull();
    await pay.click();
    await expect
      .poll(() => charges)
      .toMatchObject([{ what: { kind: "everything" }, toBill: "6.00", receipt: { kind: "none" } }]);
  } else if (state === "box figure") {
    Object.assign(soup, { discounted: true });
    await due("2.50", "2.50", "paid");
    await expect.element(button("What I ordered Soup €2.50")).toBeVisible();
    await due("6.00");
    await expect.element(button("What I ordered Soup")).toBeVisible();
    await button("Choose dishes").click();
    await waterTick.dblClick();
    soup.money = "paid";
    await vi.advanceTimersByTimeAsync(10000);
    await expect.poll(() => soupTick.query()).toBeNull();
    expect(waterTick.element().matches(":focus")).toBe(true);
    soup.money = "owed";
    await due("6.50", "3.00");
    let late = () => {};
    const slow = () =>
      new Promise<Response>((done) => (late = () => done(Response.json({ toBill: "2.98" }))));
    const quoted = (toBill: unknown) => async () => Response.json({ toBill });
    answer = slow;
    questions.length = 0;
    await soupTick.click();
    await waterTick.click();
    await expect.element(button("Continue €6.50")).toBeEnabled();
    await waterTick.click();
    await expect.element(button("Continue")).toBeDisabled();
    expect(questions).toEqual([]);
    await expect.poll(() => questions).toEqual([{ billId: label.billId, lines: what.lines }]);
    await due("2.99", "3.00", "being_paid");
    await expect.element(button("Continue €2.99")).toBeEnabled();
    expect.soft(changed.query()).toBeNull();
    await due("6.50");
    await soupTick.dblClick();
    await due("2.50");
    await guest.updateComplete;
    expect.soft(changed.query()).toBeNull();
    await due("6.50");
    answer = quoted("2.99");
    await soupTick.dblClick();
    await expect.element(button("Continue €2.99")).toBeEnabled();
    late();
    await new Promise(requestAnimationFrame);
    await button("Continue €2.99").click();
    const reprice = async (off: string, discounted = true) => {
      discount = off;
      Object.assign(soup, { discounted });
      const before = guest.table;
      await vi.advanceTimersByTimeAsync(10000);
      await expect.poll(() => guest.table).not.toBe(before);
      await guest.updateComplete;
    };
    const asked = questions.length;
    soup.state = "ready";
    await reprice("0.00");
    await expect.element(button("Pay €2.99")).toBeEnabled();
    answer = slow;
    await reprice("0.01");
    await expect.poll(() => questions.length).toBe(asked + 1);
    answer = quoted("2.99");
    await reprice("0.02");
    await expect.element(button("Pay €2.99")).toBeDisabled();
    await expect.element(button("Pay €2.99")).toBeEnabled();
    late();
    await new Promise(requestAnimationFrame);
    await expect.element(button("Pay €2.99")).toBeEnabled();
    expect(changed.query()).toBeNull();
    answer = quoted("2.98");
    await reprice("0.01");
    await expect.element(changed).toBeVisible();
    await button("Continue €2.98").click();
    expect(questions).toHaveLength(asked + 3);
    await reprice("0.00", false);
    await expect.element(changed).toBeVisible();
    await expect.element(button("Continue €3.00")).toBeEnabled();
    answer = quoted("2.99");
    await reprice("0.00");
    await button("Continue €2.99").click();
    await due("13.50", "3.00", "being_paid");
    await guest.updateComplete;
    await expect.element(button("Pay €2.99")).toBeEnabled();
    const settled = questions.length;
    water.money = "paid";
    await reprice("0.00");
    await new Promise(requestAnimationFrame);
    expect(button("Pay €2.99").element()).toBeEnabled();
    // Longer than the half second before a question goes out.
    await new Promise((done) => setTimeout(done, 700));
    expect(questions).toHaveLength(settled);
    expect(changed.query()).toBeNull();
    await reprice("1.00");
    expect(changed.query()).toBeNull();
    await expect.element(button("Pay €2.99")).toBeEnabled();
    expect(questions).toHaveLength(settled + 1);
    expect(changed.query()).toBeNull();
    discount = "0.00";
    await due("2.99", "3.00", "being_paid");
    await expect.element(button("Pay €2.99")).toBeEnabled();
    expect(changed.query()).toBeNull();
    answer = quoted("3.09");
    await due("6.50", "3.10");
    await expect.element(changed).toBeVisible();
    await due("6.50", "3.00");
    const abortIn = AbortSignal.timeout.bind(AbortSignal);
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => abortIn(ms / 10));
    for (const reply of [
      ...["bad", 2.99, "0.00", "6.51"].map(quoted),
      (signal: AbortSignal) => new Promise<never>((_, no) => (signal.onabort = () => no(signal))),
      async () => Response.error(),
      async () => new Response(null, { status: 429 }),
    ]) {
      answer = reply;
      await soupTick.dblClick();
      await expect.element(button("Continue")).toBeDisabled();
      await expect.element(button("Continue €3.00"), { timeout: 5000 }).toBeEnabled();
    }
    await button("Continue €3.00").click();
    await page.getByRole("button", { name: /10%/ }).click();
    await email.fill("a@example.org");
    await button("Choose dishes").click();
    const refuse = async (sent: string, withTip: string, shown: string, next: string) => {
      await button("Continue " + sent).click();
      await button("Pay " + withTip).click();
      await expect.element(changed).toBeVisible();
      await expect.element(button("Continue " + shown), { timeout: 1500 }).toBeEnabled();
      release();
      await due(owed);
      await button("Continue " + shown).click({ timeout: 1500 });
      await expect.element(page.getByRole("heading", { name: shown })).toBeVisible();
      await expect.element(button("Pay " + next)).toBeEnabled();
      await button("Choose dishes").click();
    };
    await waterTick.click();
    boxToBill = "13.50";
    meanwhile = () => (owed = "13.50");
    await refuse("€6.50", "€7.15", "€6.50", "€7.15");
    await due("6.50");
    meanwhile = () => due("13.50");
    await refuse("€6.50", "€7.15", "€6.50", "€7.15");
    await waterTick.click();
    boxToBill = "2.50";
    meanwhile = () => due("6.70", "3.20");
    await refuse("€3.00", "€3.30", "€2.50", "€2.75");
    Object.assign(soup, { discounted: false });
    await waterTick.click();
    await expect.element(button("Continue €6.70")).toBeEnabled();
    await waterTick.click();
    await due("6.50", "3.00");
    meanwhile = () => {};
    await refuse("€3.00", "€3.30", "€2.50", "€2.75");
    await button("Continue €2.50").click();
    await due("2.80");
    await expect.element(button("Pay €2.75")).toBeEnabled();
    await due("2.00");
    await expect.element(button("Continue €2.50")).toBeDisabled();
    await button("Back to Pay").click();
    await due("6.50");
    await button("Choose dishes").click();
    await soupTick.click();
    await button("Continue €3.00").click({ timeout: 1500 });
    await email.fill("a@example.org");
    await button("Choose dishes").click();
    await refuse("€3.00", "€3.00", "€2.50", "€2.50");
    await button("Continue €2.50").click();
    await button("Pay €2.50").click();
    await expect.poll(() => charges).toMatchObject([{ what, toBill: "2.50", tip: "0.00" }]);
  } else if (dishes) {
    await button("Choose dishes").click({ timeout: 1200 });
    await expect
      .element(page.getByRole("group", { name: "Choose dishes" }), { timeout: 1000 })
      .toBeVisible();
    for (const stale of [false, true]) {
      if (stale) {
        refused = "payment.not_offered";
        await soupTick.click();
        await button("Continue €2.50").click();
        await email.fill("a@example.org");
      }
      phonePayment = false;
      if (stale) await button("Pay €2.50").click();
      else await vi.advanceTimersByTimeAsync(10000);
      await expect.element(page.getByText("Phone payment is unavailable.")).toBeVisible();
      await expect.element(button("Ask for the bill"), { timeout: 1500 }).toBeVisible();
      expect(page.getByRole("button", { name: /^(Pay|Choose dishes)/ }).query()).toBeNull();
      expect(soupTick.query()).toBeNull();
      refused = "";
      phonePayment = true;
      ordering = "menu_only";
      await vi.advanceTimersByTimeAsync(10000);
      await button("Pay €6.00").click();
      await button("Choose dishes").click();
      await expect.element(soupTick).not.toBeChecked();
    }
    await due("2.00");
    await waterTick.click();
    await expect.element(button("Continue €3.50")).toBeDisabled();
    await expect.element(page.getByText("€2.00 to pay")).toBeVisible();
    await expect.element(over, { timeout: 1200 }).toBeVisible();
    await soupTick.click();
    await expect.element(button("Continue €2.00")).toBeEnabled();
    const root = guest.shadowRoot!;
    const row = root.querySelector("wt-dish-pick-row")!.shadowRoot!.querySelector("label")!;
    expect.soft(getComputedStyle(row).paddingInlineEnd).toBe("0px");
    expect.soft(getComputedStyle(row).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect.soft(root.querySelector(".order-bar .order-summary")?.textContent).toContain("€2.00");
    await button("Back to Pay").click();
    await expect.element(button("Everything €2.00")).toBeVisible();
    await due("6.00");
    await button("Choose dishes").click();
    await expect.element(button("Continue")).toBeDisabled();
    await button("Back to Pay").click();
    await page.getByRole("button", { name: /What I ordered.*Soup.*2.50/ }).click();
    await expect.element(soupTick).toBeChecked();
    await expect.element(waterTick).not.toBeChecked();
    await button("Continue €2.50").click();
    await button("Choose dishes").click({ timeout: 1000 });
    await expect.element(soupTick).toBeChecked();
    await waterTick.click();
    await expect.element(waterTick).toBeChecked();
    await waterTick.click();
    await vi.advanceTimersByTimeAsync(10000);
    expect(gone.query()).toBeNull();
    await button("Continue €2.50").click();
    await due("2.50", "2.50", "being_paid");
    await guest.updateComplete;
    expect(gone.query()).toBeNull();
    await expect.element(button("Pay €2.50"), { timeout: 1200 }).toBeVisible();
    soup.money = "being_paid";
    await due("3.50");
    await expect.element(button("Continue"), { timeout: 1200 }).toBeDisabled();
    await expect.element(soupTick).toBeDisabled();
    await expect.element(gone).toBeVisible();
    soup.money = "owed";
    await due("6.00", "3.00");
    await expect.element(soupTick).not.toBeChecked();
    await soupTick.click();
    await button("Continue €3.00").click();
    await due("6.00", "2.50");
    await expect.element(changed).toBeVisible();
    await button("Continue €2.50").click();
    expect(page.getByRole("radio", { name: "No receipt" }).query()).toBeNull();
    await email.fill("a@example.org");
    for (const [code, sentence] of [
      ["bill.payment_in_progress", "Another payment is in progress."],
      ["payment.in_progress", "Another payment is in progress."],
      ["request.invalid", "Request unsuccessful, please try again."],
      ["set_menu.moves_with_set_menu", "You can no longer pay for a dish you chose."],
    ]) {
      refused = code!;
      await button("Pay €2.50").click();
      await expect.element(page.getByText(sentence!), { timeout: 1500 }).toBeVisible();
      await expect.poll(() => reads).toBeGreaterThan(0);
      await expect.element(page.getByText(sentence!)).toBeVisible();
      if (soup.setMenu) {
        await expect.element(button("Continue")).toBeDisabled();
        soup.setMenu = null;
        await vi.advanceTimersByTimeAsync(10000);
        await soupTick.click();
      }
      await button("Continue €2.50").click();
    }
    refused = "";
    await button("Pay €2.50").click();
    await expect.element(soupTick, { timeout: 1500 }).toBeDisabled();
    await expect.element(button("Continue")).toBeDisabled();
    await expect.element(gone).toBeVisible();
    soup.money = "owed";
    await due("6.00");
    await soupTick.click();
    await button("Continue €2.50").click();
    await button("Pay €2.50").click();
    const receipt = { kind: "email", email: "a@example.org" };
    await expect.poll(() => charges).toMatchObject([{ what, toBill: "2.50", receipt }]);
  } else if (part || state === "last amount") {
    const pay = button("Pay");
    await button("Another amount").click();
    expect(page.getByRole("radio", { name: "Printed" }).query()).toBeNull();
    const amount = page.getByRole("textbox", { name: "Amount", exact: true });
    const none = page.getByRole("radio", { name: "No receipt" });
    if (part) {
      await expect.element(none, { timeout: 1000 }).toBeChecked();
      await amount.fill("2.50");
      owed = "2.00";
      await vi.advanceTimersByTimeAsync(10000);
      await expect
        .element(page.getByText("That is more than is still to pay."), { timeout: 1200 })
        .toBeVisible();
      owed = "6.00";
      await vi.advanceTimersByTimeAsync(10000);
    }
    await amount.fill("6.01");
    await pay.click();
    await expect
      .element(page.getByText("That is more than is still to pay."), { timeout: 1200 })
      .toBeVisible();
    expect(amount.element().matches(":focus")).toBe(true);
    await expect.element(pay, { timeout: 1000 }).toBeDisabled();
    await expect.element(none).toBeChecked();
    await amount.fill("6.00");
    expect(page.getByText(/Email is required|Invalid email address/).query()).toBeNull();
    await amount.fill("6.01");
    await button("Other").click();
    await expect.element(pay, { timeout: 1000 }).toBeDisabled();
    await button("No").click();
    await amount.fill("0");
    await expect.element(page.getByText("Invalid amount.")).toBeVisible();
    await amount.fill("");
    await expect.element(page.getByText("Amount is required.")).toBeVisible();
    expect(charges).toHaveLength(0);
    await amount.fill("2.50");
    await expect.element(page.getByText("Still to pay after this")).toBeVisible();
    await expect.element(none).toBeChecked();
    owed = "8.00";
    await vi.advanceTimersByTimeAsync(10000);
    await expect.element(amount).toHaveValue("2.50");
    await expect.element(page.getByText("€5.50", { exact: true })).toBeVisible();
    owed = "6.00";
    await vi.advanceTimersByTimeAsync(10000);
    await button("Other").click();
    const tip = page.getByRole("textbox", { name: "Tip", exact: true });
    await expect.poll(() => tip.element().matches(":focus")).toBe(true);
    await pay.click();
    await expect.element(page.getByText("Amount is required.")).toBeVisible();
    await button("No").click();
    await none.click();
    await expect.element(page.getByText("€3.50", { exact: true })).toBeVisible();
    if (!part) {
      await amount.fill("6.00");
      expect(page.getByText(/Email is required|Invalid email address/).query()).toBeNull();
      expect(none.query()).toBeNull();
      expect(page.getByRole("radio", { name: "By email" }).query()).toBeNull();
      await page.getByRole("textbox", { name: "Email, for your receipt" }).fill("a@example.org");
    }
    await button(part ? "Pay €2.50" : "Pay €6.00").click();
    expect(charges).toMatchObject([
      {
        what: { kind: "amount" },
        toBill: part ? "2.50" : "6.00",
        receipt: part
          ? { kind: "none" }
          : { kind: "email", email: "a@example.org", language: "en" },
      },
    ]);
  } else {
    await button("Everything €6.00").click();
    if (state === "paid") {
      await page.getByRole("textbox", { name: "Email, for your receipt" }).fill("a@example.org");
      expect(
        page
          .getByRole("textbox", { name: "Email, for your receipt" })
          .element()
          .matches(":required"),
      ).toBe(true);
      await expect.element(page.getByRole("heading", { name: "Your receipt" })).toBeVisible();
      expect(document.documentElement.scrollHeight).toBeLessThanOrEqual(innerHeight);
      await page
        .getByRole("group", { name: "Add a tip?" })
        .getByRole("button", { name: "10%", exact: true })
        .click();
      owed = "7.00";
      await vi.advanceTimersByTimeAsync(10000);
      await expect.element(changed).toBeVisible();
      await expect.element(button("Pay €7.70")).toBeEnabled();
      await button("Pay €7.70").click();
      await expect.element(button("Pay €8.80"), { timeout: 1500 }).toBeEnabled();
      await expect.element(changed).toBeVisible();
      await expect
        .element(page.getByRole("textbox", { name: "Email, for your receipt" }))
        .toHaveValue("a@example.org");
      await button("No").click();
    } else {
      await page.getByRole("button", { name: /10%/ }).click();
      tips = false;
      await vi.advanceTimersByTimeAsync(10000);
      expect(page.getByText("The amount due has changed.").query()).toBeNull();
      await expect.element(page.getByText("Tips aren’t available.")).toBeVisible();
      await button("Everything €6.00").click();
    }
    await page.getByRole("textbox", { name: "Email, for your receipt" }).fill("a@example.org");
    await button(state === "paid" ? "Pay €8.00" : "Pay €6.00").click();
  }
  await expect.poll(() => location.hash).toBe("#en/card");
  main.replaceChildren();
  const data = document.querySelector("#customer-menu-data")!;
  data.textContent = JSON.stringify({ payment: { paymentId, state: result } });
  mountCustomerMenu(document);
  await expect.poll(() => location.hash).toBe("#en/payment/" + paymentId);
  main.remove();
  data.remove();
  open();
  if (result === "paid")
    await expect
      .element(
        page.getByRole("heading", {
          name: part
            ? "Paid €2.50"
            : print || state === "last amount"
              ? "Paid €6.00"
              : "Paid €8.00",
        }),
      )
      .toBeVisible();
  else if (result === "refunded" || result === "stopped") {
    await expect
      .element(page.getByText(result === "refunded" ? "Payment refunded" : "Payment cancelled"), {
        timeout: 1500,
      })
      .toBeVisible();
    await expect.element(button("Pay €6.00")).toBeVisible();
  } else {
    await expect
      .element(page.getByRole("link", { name: "Pay" }))
      .toHaveAttribute("href", "#en/card");
    await expect.element(page.getByRole("button", { name: "Our order" })).toBeEnabled();
    await expect.element(page.getByText("The payment didn't go through")).toBeVisible();
  }
  if (result === "paid") {
    await expect.element(button("Back to our order")).toBeEnabled();
    const root = document.querySelector("customer-menu-page")!.shadowRoot!;
    expect(root.querySelector(".detail .title-row .menu-title")?.textContent).toContain(menu.name);
    expect(root.querySelector(".detail .order-bar")?.textContent).toContain("Back to our order");
    if (part) await expect.element(page.getByText("Still to pay at Patio")).toBeVisible();
    else expect(page.getByText(/Still to pay at/).query()).toBeNull();
  }
  if (dishes)
    await expect
      .element(page.getByRole("status").getByText("€3.50", { exact: true }))
      .toBeVisible();
  else if (part) await expect.element(page.getByText("€3.50", { exact: true })).toBeVisible();
  if (state === "last amount")
    await expect
      .element(page.getByText("Your receipt is on its way to a@example.org", { exact: true }))
      .toBeVisible();
  else expect(page.getByText(/on its way/).query()).toBeNull();
  if (result === "paid") {
    await button("Back to our order").click();
    await expect
      .element(page.getByRole("tab", { name: "Our order" }), { timeout: 1200 })
      .toHaveAttribute("aria-selected", "true");
    if (part) await expect.element(button("Pay €3.50")).toBeVisible();
  }
  expect([scans, charges.length]).toEqual([1, 1]);
  expect(questions.length > 0).toBe(state === "box figure");
});

it("keeps Our order, Pay and Call waiter through Off and reload", async () => {
  const code = crypto.randomUUID();
  atPath("/_order/t/" + code);
  const navigation = vi
    .spyOn(PerformanceNavigationTiming.prototype, "type", "get")
    .mockReturnValue("navigate");
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  onTestFinished(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    for (const prefix of ["guest-visit:", "guest-bill:", "guest-pay:"])
      sessionStorage.removeItem(prefix + code);
  });
  const label = { billId: "ours", number: 1, name: null };
  const dish = { ...shareableDish, counted: true, menuItemId: "roast", productId: "pepper" };
  const line = {
    ...dish,
    lineId: "line",
    canChange: true,
    moveTo: [],
    variantId: null,
    options: [],
    extras: [],
    choices: [],
    quantity: 1,
    cancelledQuantity: 0,
    state: "not_started",
    price: "6.00",
    setMenu: null,
  };
  let state = "menu_only";
  let phonePayment = false;
  let loaded = false;
  const calls: unknown[] = [];
  vi.spyOn(window, "fetch").mockImplementation(async (url, init) => {
    if (url === "/_order/api/visits") return Response.json({ pass: code });
    if (url === "/_order/api/live/garden")
      return Response.json({
        menuVersionId: "lunch",
        ordering: { state: "open" },
        soldOut: { products: [], optionLabels: [] },
      });
    loaded = true;
    const other = { billId: "second", number: 2, name: null };
    const switching = url === "/_order/api/table/second";
    const selected = switching || url === "/_order/api/table/ours" || url === "/_order/api/call";
    const table = {
      table: { name: "Patio", area: "Garden" },
      ordering: { state },
      phonePayment,
      call: selected ? "none" : "not_offered",
      bills: selected && state === "menu_only" ? [label, other] : state === "open" ? [label] : [],
      bill: selected
        ? {
            ...(switching ? other : label),
            ...emptyBill,
            paid: switching ? "3.00" : "0.00",
            owed: switching ? "3.00" : "6.00",
            waiting: "0.00",
            total: "6.00",
            payments: [],
            tips: null,
            courses: [{ courseId: null, name: "", after: null, dishes: [line] }],
          }
        : undefined,
    };
    if (url === "/_order/api/call") {
      calls.push(JSON.parse(String(init?.body)));
      return Response.json({ table });
    }
    return Response.json(table);
  });
  const open = (tablePay = true) =>
    openMenu(
      "none",
      {},
      { ...menu, members: [dish], ordering: { edition: "lunch", maxQuantity: 4 } },
      undefined,
      undefined,
      { order: { place: "garden", label: "Patio", visit: true, tablePay } },
    );
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const tab = page.getByRole("tab", { name: "Our order" });
  const first = open();
  await expect.poll(() => loaded).toBe(true);
  await expect.element(page.getByText("Roast pepper")).toBeVisible();
  expect(tab.query()).toBeNull();
  expect(button("Call waiter").query()).toBeNull();
  state = "open";
  await vi.advanceTimersByTimeAsync(10000);
  await tab.click();
  await expect.element(button("Change Roast pepper"), { timeout: 1500 }).toBeVisible();
  state = "menu_only";
  await vi.advanceTimersByTimeAsync(10000);
  await expect.element(button("Change Roast pepper"), { timeout: 1200 }).not.toBeInTheDocument();
  await expect.element(button("Call waiter"), { timeout: 1200 }).toBeVisible();
  await expect.element(button("Ask for the bill")).toBeVisible();
  expect(page.getByRole("button", { name: /^Pay/ }).query()).toBeNull();
  await button("Call waiter").click();
  await expect.poll(() => calls).toEqual([{ what: "waiter", billId: "ours" }]);
  first.remove();
  document.querySelector("#customer-menu-data")!.remove();
  navigation.mockReturnValue("reload");
  phonePayment = true;
  const second = open();
  await tab.click();
  await expect.element(button("Pay €6.00")).toBeVisible();
  await page.getByRole("button", { name: /Garden.*Bill 1/ }).click();
  await button("Bill 2").click();
  await button("Pay €3.00").click();
  await expect.element(button("Everything €3.00")).toBeVisible();
  second.remove();
  document.querySelector("#customer-menu-data")!.remove();
  open(false);
  await tab.click();
  await expect.element(button("Ask for the bill")).toBeVisible();
  await page.getByRole("tab", { name: "Menu", exact: true }).click();
  expect(page.getByRole("button", { name: /^Add |^Send/ }).query()).toBeNull();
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

function sharedBill(visit: () => Response | Promise<Response>, details = {}) {
  const link = crypto.randomUUID().replaceAll("-", "").padEnd(88, "k") + "." + "s".repeat(43);
  atPath("/_order/o/" + link);
  vi.spyOn(PerformanceNavigationTiming.prototype, "type", "get").mockReturnValue("navigate");
  onTestFinished(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
  });
  const bills = [
    { billId: "first", number: 1, name: "Alex" },
    { billId: "second", number: 2, name: "Sam" },
  ];
  const calls: string[] = [];
  vi.spyOn(window, "fetch").mockImplementation(async (url) => {
    calls.push(String(url));
    if (url === "/_order/api/visits") return visit();
    if (/\/(live|menu)\//.test(String(url))) return new Response(null, { status: 503 });
    const bill = bills.find((b) => url === "/_order/api/table/" + b.billId);
    return Response.json({
      table: { name: "Patio", area: "Garden" },
      ordering: { state: "open" },
      call: "none",
      bills,
      ...(bill && { bill: { ...bill, ...emptyBill, ...details } }),
    });
  });
  const order = { place: "garden", label: "Patio", visit: true };
  const lunch = { ...menu, ordering: { edition: "lunch", maxQuantity: 4 } };
  const open = () => openMenu("none", {}, lunch, undefined, undefined, { order });
  return { link, calls, open };
}
const sharedCard = () => page.getByRole("button", { name: /Patio.*Sam/ });
const linkEnded = () => page.getByText("This link is no longer valid.");

it("opens the shared bill without asking which, at a table with two open bills", async () => {
  const { calls, open } = sharedBill(() =>
    Response.json({ pass: "shared", table: { bill: { billId: "second" } } }),
  );
  open();
  await expect.element(sharedCard()).toBeVisible();
  expect(page.getByText("Which bill is yours?").query()).toBeNull();
  expect(calls.filter((url) => url.startsWith("/_order/api/table"))).toEqual([
    "/_order/api/table/second",
  ]);
});

it("says the link is no longer valid until the next press", async () => {
  let answer: (reply: Response) => void = () => {};
  const { open } = sharedBill(() => new Promise((resolve) => (answer = resolve)));
  const main = open();
  const redraw = async (hash: string) => {
    const shown = main.querySelector("customer-menu-page");
    location.hash = hash;
    await expect.poll(() => main.querySelector("customer-menu-page")).not.toBe(shown);
  };
  await redraw("es");
  answer(Response.json({ error: { code: "pass.invalid", params: {} } }, { status: 401 }));
  await expect.element(linkEnded()).toBeVisible();
  await expect.element(page.getByText("Roast pepper")).toBeVisible();
  await page.getByRole("heading", { name: menu.name }).click();
  await expect.poll(() => linkEnded().query()).toBeNull();
  await redraw("es/again");
  await expect.element(page.getByText("Roast pepper")).toBeVisible();
  expect(linkEnded().query()).toBeNull();
});

it.each(["no answer", 429, 503])("does not call the link dead on %s", async (answer) => {
  const { open } = sharedBill(() => {
    if (typeof answer === "string") throw new TypeError("Offline");
    return new Response(null, { status: answer });
  });
  open();
  await expect.element(page.getByText("Request unsuccessful, please try again.")).toBeVisible();
  expect(linkEnded().query()).toBeNull();
});

it("returns from the payment page to a shared bill", async () => {
  const { link, calls, open } = sharedBill(() => new Response(null, { status: 401 }));
  const paymentId = crypto.randomUUID();
  const back = "#en/payment/" + paymentId;
  const saved = {
    ["guest-visit:" + link]: "shared",
    ["guest-bill:" + link]: "shared:second",
    "guest-pay:shared": JSON.stringify({ payment: { paymentId } }),
    ["guest-payment:" + paymentId]: location.pathname + back,
  };
  for (const [key, value] of Object.entries(saved)) sessionStorage.setItem(key, value);
  const main = Object.assign(document.createElement("main"), { id: "customer-menu" });
  const data = document.createElement("script");
  data.type = "application/json";
  data.id = "customer-menu-data";
  data.textContent = JSON.stringify({ payment: { paymentId, state: "paid" } });
  document.body.append(data, main);
  mountCustomerMenu(document);
  await expect.poll(() => location.hash).toBe(back);
  main.remove();
  data.remove();
  open();
  await expect.element(sharedCard()).toBeVisible();
  expect(calls).not.toContain("/_order/api/visits");
});

it("shows the ordinary bill after staff take over, then Paid on reload without claiming Sent", async () => {
  const { key, read, respond, show, order } = await payFirstBasket();
  let paid = false;
  read.mockImplementation(async (url, init) => {
    const reply = await respond(url, init);
    if (order.state === "bill" && url === "/_order/api/orders/" + order.submissionId)
      return Response.json({ ...order, billId: "first" });
    if (url !== "/_order/api/table/first" || order.state !== "bill") return reply;
    const table = await reply.json();
    const dish = {
      ...shareableDish,
      lineId: "line",
      quantity: 1,
      cancelledQuantity: 0,
      extras: [],
      choices: [],
      options: [],
      price: "7.00",
      setMenu: null,
      state: "not_started",
    };
    return Response.json({
      ...table,
      phonePayment: true,
      bill: {
        ...table.bill,
        total: "7.00",
        paid: paid ? "7.00" : "0.00",
        owed: paid ? "0.00" : "7.00",
        waiting: "0.00",
        payments: [],
        tips: null,
        courses: [{ courseId: null, name: "", after: null, dishes: [dish] }],
      },
    });
  });
  await show(true);
  await page.getByRole("button", { name: "Send order" }).click();
  const change = page.getByRole("button", { name: "Change order" });
  await expect.element(change).toBeVisible();
  order.state = "bill";
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.poll(() => sessionStorage.getItem(key), { timeout: 1500 }).toBeNull();
  await expect.element(page.getByText("Not started")).toBeVisible();
  expect(change.query()).toBeNull();
  expect(page.getByText("Sent", { exact: true }).query()).toBeNull();
  await page.getByRole("button", { name: "Pay €7.00" }).click();
  await expect.element(page.getByRole("button", { name: "Everything €7.00" })).toBeVisible();
  paid = true;
  reloadBasket();
  await page.getByRole("tab", { name: "Our order" }).click();
  await expect.element(page.getByText("Paid", { exact: true })).toBeVisible();
  expect(page.getByText("Sent", { exact: true }).query()).toBeNull();
  expect(page.getByRole("button", { name: /^Pay/ }).query()).toBeNull();
});

it("drops a read of the table sent before the box answered with the split", async () => {
  const code = crypto.randomUUID();
  atPath("/_order/t/" + code);
  onTestFinished(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
  });
  const label = { billId: "b1", number: 1, name: null };
  const table = (split: object | null) => ({
    table: { name: "Patio", area: "Garden" },
    ordering: { state: "open" },
    call: "none",
    guests: 2,
    phonePayment: true,
    bills: [label],
    bill: { ...label, ...emptyBill, split, total: "60.00", owed: "60.00", tips: null },
  });
  let hold = false;
  const early: (() => void)[] = [];
  const presses: string[] = [];
  vi.spyOn(window, "fetch").mockImplementation(async (url, init) => {
    if (url === "/_order/api/visits") return Response.json({ pass: "split" });
    if (url === "/_order/api/split") {
      presses.push(new Headers(init!.headers).get("Authorization")!);
      return Response.json({ table: table(four) });
    }
    if (!String(url).startsWith("/_order/api/table")) return new Response(null, { status: 503 });
    if (hold) await new Promise<void>((done) => early.push(done));
    return Response.json(table(null));
  });
  const order = { place: "garden", label: "Patio", visit: true, tablePay: true };
  const lunch = { ...menu, ordering: { edition: "lunch", maxQuantity: 4 } };
  openMenu("none", {}, lunch, undefined, undefined, { order });
  await page.getByRole("tab", { name: "Our order" }).click();
  await page.getByRole("button", { name: "Pay €60.00" }).click();
  await page.getByRole("button", { name: "Split equally" }).click();
  hold = true;
  await page.getByRole("button", { name: "Continue" }).click();
  await expect.element(page.getByText("4 left to pay · €60.00")).toBeVisible();
  expect(early.length).toBeGreaterThan(0);
  for (const done of early) done();
  await new Promise((done) => setTimeout(done, 100));
  await expect.element(page.getByText("4 left to pay · €60.00")).toBeVisible();
  expect(presses).toEqual(["Bearer split"]);
});

it("shows a removed dish and the card refund in progress on the selected bill", async () => {
  const at = new Date().toISOString();
  const { open } = sharedBill(
    () => Response.json({ pass: "shared", table: { bill: { billId: "second" } } }),
    {
      total: "34.50",
      paid: "34.50",
      waiting: "0.00",
      owed: "0.00",
      setMenus: [{ id: "lunch", name: "Lunch", price: "15.50" }],
      cancelledDishes: [
        {
          courseId: "main",
          courseName: "Mains",
          name: "Sea bass",
          quantity: 1,
          choices: ["Grilled"],
          price: "0.00",
        },
      ],
      history: {
        timeZone: "Europe/Madrid",
        total: "15.50",
        tips: "2.00",
        payments: [
          {
            state: "received",
            method: "card",
            applied: "34.50",
            tip: "2.00",
            cardLast4: "0421",
            createdAt: at,
            receivedAt: at,
            refunds: [
              {
                state: "pending",
                appliedAmount: "19.00",
                tipAmount: "0.00",
                createdAt: at,
                completedAt: null,
              },
            ],
          },
        ],
      },
    },
  );
  open();
  await page.getByRole("tab", { name: "Our order" }).click();
  const root = page.getByText("Lunch", { exact: true }).element().getRootNode() as ShadowRoot;
  expect(
    root.querySelector(".order-line")?.parentElement?.previousElementSibling?.textContent?.trim(),
  ).toBe("Mains");
  expect(root.querySelector(".order-line")?.textContent).toMatch(
    /Sea bass.*Grilled.*€0.00.*Cancelled\s*$/s,
  );
  expect(root.querySelector(".order-line wt-button")).toBeNull();
  expect([...root.querySelectorAll(".balance dd")].map((d) => d.textContent)).toEqual([
    "€15.50",
    "€2.00",
    "€36.50",
    "−\u2060€19.00",
  ]);
  expect(root.querySelector("[data-pay-refunding] dt")?.textContent).toBe(
    "Card refund in progress",
  );
  expect(root.querySelector("[data-pay-overpaid]")).toBeNull();
  expect(
    root.querySelector<HTMLElementTagNameMap["wt-menu-row"]>("wt-menu-row[data-history]")?.label,
  ).toContain("0421");
  expect(root.querySelector('[data-history] wt-icon[name="clock"]')).not.toBeNull();
});

it("keeps a cancelled starter ahead of the remaining main on Our order", async () => {
  const portion = { quantity: 1, choices: [], setMenu: null };
  const soup = { ...portion, name: "Soup", price: "0.00" };
  const hake = { ...portion, name: "Hake", price: "9.00", state: "sent", money: "paid" };
  const mains = { courseId: "m", name: "Mains", displayOrder: 5, after: null };
  const { open } = sharedBill(
    () => Response.json({ pass: "shared", table: { bill: { billId: "second" } } }),
    {
      total: "9.00",
      courses: [{ ...mains, dishes: [hake] }],
      cancelledDishes: [{ ...soup, courseId: "s", courseName: "Starters", displayOrder: 3 }],
    },
  );
  open();
  await page.getByRole("tab", { name: "Our order" }).click();
  const root = page.getByText("Starters").element().getRootNode();
  expect(root.textContent).toMatch(/Starters.*Soup.*Cancelled.*Mains.*Hake/s);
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
        const { expectedTotal: price, table } = JSON.parse(body);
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

it("leaves a refused payment form when staff already accepted a new amount", async () => {
  const { key, read, respond, show, order } = await payFirstBasket();
  let decline!: (response: Response) => void;
  read.mockImplementation(async (url, init) => {
    if (url === "/_order/api/payments")
      return new Promise<Response>((resolve) => {
        decline = resolve;
      });
    return respond(url, init);
  });
  await show(false);
  const pay = page.getByRole("button", { name: "Pay €7.00" });
  await pay.click();
  await page.getByRole("textbox").fill("a@example.org");
  await pay.click();
  await expect.poll(() => decline).toBeDefined();
  Object.assign(order, { revision: { total: "8.00", lines: [{ key: "0", price: "8.00" }] } });
  document.dispatchEvent(new Event("visibilitychange"));
  await expect.poll(() => JSON.parse(sessionStorage.getItem(key)!).summary.total).toBe("8.00");
  decline(Response.json({ error: { code: "payment.amount_changed" } }, { status: 409 }));
  await expect
    .element(page.getByRole("button", { name: "Pay €8.00" }), { timeout: 1500 })
    .toBeVisible();
  expect(page.getByRole("textbox").query()).toBeNull();
});

it("closes direct Pay on waiting even without a new total", async () => {
  const { read, respond, show, order } = await payFirstBasket();
  read.mockImplementation(async (url, init) => respond(url, init));
  await show(false);
  await page.getByRole("button", { name: "Pay €7.00" }).click();
  await expect.element(page.getByRole("textbox")).toBeVisible();
  order.state = "waiting";
  document.dispatchEvent(new Event("visibilitychange"));
  await expect
    .element(page.getByRole("article").getByText("Then you pay."), { timeout: 1500 })
    .toBeVisible();
  expect(page.getByRole("textbox").query()).toBeNull();
});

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

async function checkKeyClearance(selector: string, interrupt = false) {
  const root = document.querySelector("customer-menu-page")!.shadowRoot!;
  const fold = root.querySelector("wt-disclosure")!;
  const scroll = document.scrollingElement!;
  scroll.scrollTop = scroll.scrollHeight;
  const before = scroll.scrollTop;
  fold.shadowRoot!.querySelector("button")!.click();
  if (interrupt) {
    await expect.poll(() => scroll.scrollTop).toBeGreaterThan(before);
    scroll.scrollTop = 0;
    await fold.whenSettled();
    expect(scroll.scrollTop).toBe(0);
    return;
  }
  await fold.whenSettled();
  expect(scroll.scrollTop).toBeGreaterThan(before);
  const bar = root.querySelector(selector)!.getBoundingClientRect();
  expect(bar.height).toBeGreaterThan(0);
  expect(fold.querySelectorAll("li")[19]!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    bar.top + 1,
  );
  expect(fold.getBoundingClientRect().top).toBeGreaterThanOrEqual(-1);
}

it.each([false, true])(
  "keeps the key clear of View order unless the guest scrolls (%s)",
  async (interrupt) => {
    await page.viewport(390, 844);
    await seatedBasket(
      { askGuests: false },
      undefined,
      Array.from({ length: 9 }, (_, i) => "Side " + i),
    );
    await page.getByRole("button", { name: "Back to menu" }).click();
    await checkKeyClearance(".table-foot .order-bar", interrupt);
  },
);
