import { LiveData } from "@waitron/dashboard-kit";
import { DEFAULT_CUSTOMER_MENU_PRINT, formatMoney } from "@waitron/shared";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { DashboardApi, DashboardMenuSummary } from "../api/client.js";
import { fill, setLocale, t } from "../i18n/t.js";
import {
  bravas,
  details,
  hake,
  soup,
  wine,
  wineDetails,
} from "../widgets/set-menu-dishes.test-fixture.js";
import { useLocale } from "../testing/locale-setup.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { expectRowMenusOnScreen, rowBlankSpot } from "@waitron/ui/src/test-helpers.js";
import { NavigationGuard, type NavigationLeave } from "@waitron/ui";
import { customerStylePath } from "../navigation.js";
import { SetMenusScreen } from "./set-menus-screen.js";

useLocale("en-GB");
afterEach(cleanupWidgets);

const daily: DashboardMenuSummary = {
  id: "daily",
  name: "Daily menu",
  kind: "set_menu",
  active: true,
  setPrice: "14.00",
  heldBy: [],
};
const budget: DashboardMenuSummary = {
  ...daily,
  id: "weekend",
  name: "Weekend menu",
  setPrice: "9.00",
};

async function mount(
  offers: DashboardMenuSummary[],
  duplicateMenu?: DashboardApi["duplicateMenu"],
) {
  const live = new LiveData();
  const listMenus = vi.fn().mockResolvedValue(offers);
  history.replaceState(null, "", "/set-menus");
  const { el } = await mountWidget<SetMenusScreen>("dashboard-set-menus-screen", {
    api: {
      liveData: live,
      listMenus,
      duplicateMenu,
      getContentLanguages: async () => ({ defaultLanguage: "en", languages: ["en"] }),
    } as unknown as DashboardApi,
  });
  await expect
    .element(page.getByRole("link", { name: "Open: Daily menu", exact: true }))
    .toBeVisible();
  return { el, live, listMenus, table: el.shadowRoot!.querySelector("wt-data-table")! };
}

it("copies a set menu from its row and refreshes the list after saving", async () => {
  const [width, height] = [window.innerWidth, window.innerHeight];
  onTestFinished(() => page.viewport(width, height));
  await page.viewport(1280, 900);
  const copy = { ...daily, id: "weekday", name: "Weekday menu" };
  const duplicateMenu = vi.fn(async () => copy);
  const { el, listMenus } = await mount([daily], duplicateMenu);
  const dialog = el.shadowRoot!.querySelector("dashboard-menu-copy-dialog")!;
  const openCopy = async () => {
    await page.getByRole("button", { name: "Actions: Daily menu" }).click();
    await page.getByRole("button", { name: "Copy…", exact: true }).click();
    await expect.poll(() => dialog.open).toBe(true);
  };
  await openCopy();
  dialog.shadowRoot!.querySelector<HTMLElement>("[data-test=cancel]")!.click();
  await expect.poll(() => dialog.open).toBe(false);
  expect(duplicateMenu).not.toHaveBeenCalled();
  await openCopy();
  await page.getByRole("textbox", { name: "Name", exact: true }).fill("Weekday menu");
  listMenus.mockResolvedValue([daily, copy]);
  await page.getByRole("button", { name: "Copy", exact: true }).click();
  await expect
    .element(page.getByRole("link", { name: "Open: Weekday menu", exact: true }))
    .toBeVisible();
  expect(dialog.open).toBe(false);
  expect(duplicateMenu).toHaveBeenCalledExactlyOnceWith("daily", "Weekday menu");
});

it("sorts prices numerically and searches its own menu names", async () => {
  const frame = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1280, 900);
  onTestFinished(() => page.viewport(frame.width, frame.height));
  const { table } = await mount([daily, budget]);
  const rows = () =>
    [...table.shadowRoot!.querySelectorAll('tbody [part="name"]')].map((el) => el.textContent);
  expect(rows()).toEqual(["Daily menu", "Weekend menu"]);
  const priceHeading = table.shadowRoot!.querySelector('[data-sort="price"]')!.closest("th")!;
  const priceCell =
    table.shadowRoot!.querySelector<HTMLTableRowElement>("tbody tr")!.cells[
      priceHeading.cellIndex
    ]!;
  expect(getComputedStyle(priceCell)).toMatchObject({
    textAlign: "end",
    fontVariantNumeric: "tabular-nums",
  });
  await page.elementLocator(table.shadowRoot!.querySelector('[data-sort="price"]')!).click();
  await vi.waitFor(() => expect(rows()).toEqual(["Weekend menu", "Daily menu"]));
  await page.getByRole("searchbox", { name: "Search set menus" }).fill("daily");
  await vi.waitFor(() => expect(rows()).toEqual(["Daily menu"]));
});

it("remembers a hidden price column for the Set menus list", async () => {
  const frame = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1280, 900);
  const choice = "waitron.set-menus.list.table:columns";
  onTestFinished(async () => {
    localStorage.removeItem(choice);
    await page.viewport(frame.width, frame.height);
  });
  const { table } = await mount([daily, budget]);
  const chooser = table.shadowRoot!.querySelector<HTMLButtonElement>(".columns-trigger");
  expect(chooser).not.toBeNull();
  chooser!.click();
  await table.updateComplete;
  const hidePrice = table.shadowRoot!.querySelector<HTMLInputElement>('[data-column="price"]');
  expect(hidePrice).not.toBeNull();
  expect(table.shadowRoot!.querySelector('[data-column="offered-on"]')).not.toBeNull();
  hidePrice!.click();
  await expect.poll(() => table.shadowRoot!.querySelector('[data-sort="price"]')).toBeNull();
  cleanupWidgets();
  const reopened = await mount([daily, budget]);
  expect(reopened.table.shadowRoot!.querySelector('[data-sort="price"]')).toBeNull();
});

it("refreshes offering links when a placement is added and removed", async () => {
  const { live, listMenus } = await mount([daily]);
  const unused = page.getByText("Not on any menu", { exact: true });
  const lunch = page.getByRole("link", { name: "Lunch menus" });
  await expect.element(unused).toBeVisible();
  listMenus.mockResolvedValue([{ ...daily, heldBy: [{ id: "lunch", name: "Lunch menus" }] }]);
  live.invalidate([{ type: "section_members" }]);
  await expect.element(lunch).toBeVisible();
  listMenus.mockResolvedValue([daily]);
  live.invalidate([{ type: "section_members" }]);
  await expect.element(unused).toBeVisible();
  expect(lunch.elements()).toHaveLength(0);
});

it.each(["reply", "disconnect"] as const)("shows list shapes until %s", async (end) => {
  let reply!: (menus: DashboardMenuSummary[]) => void;
  const pending = new Promise<DashboardMenuSummary[]>((resolve) => {
    reply = resolve;
  });
  history.replaceState(null, "", "/set-menus");
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const { el } = await mountWidget<SetMenusScreen>("dashboard-set-menus-screen", {
    api: {
      liveData: new LiveData(),
      listMenus: () => pending,
      getContentLanguages: async () => ({ defaultLanguage: "en", languages: ["en"] }),
    } as unknown as DashboardApi,
  });
  const shapes = '[aria-hidden="true"] > wt-placeholder';
  await vi.advanceTimersByTimeAsync(1_000);
  expect(el.shadowRoot!.querySelector(shapes)).not.toBeNull();
  if (end === "disconnect") {
    el.remove();
    const update = vi.spyOn(el, "requestUpdate");
    onTestFinished(() => {
      update.mockRestore();
    });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(update).not.toHaveBeenCalledWith();
    expect(el.shadowRoot!.querySelector('[data-stage="waiting"]')).toBeNull();
  }
  reply([daily]);
  vi.useRealTimers();
  if (end === "reply") {
    await expect.element(page.getByRole("link", { name: "Open: Daily menu" })).toBeVisible();
    expect(el.shadowRoot!.querySelector(shapes)).toBeNull();
  }
});

it("retries a failed set menu list read and follows an offering to Structure", async () => {
  const listMenus = vi
    .fn()
    .mockRejectedValueOnce({ code: "connection.failed" })
    .mockResolvedValue([{ ...daily, heldBy: [{ id: "lunch", name: "Lunch menus" }] }]);
  history.replaceState(null, "", "/set-menus");
  await mountWidget<SetMenusScreen>("dashboard-set-menus-screen", {
    api: {
      liveData: new LiveData(),
      listMenus,
      getContentLanguages: async () => ({ defaultLanguage: "en", languages: ["en"] }),
    } as unknown as DashboardApi,
  });

  const error = page.getByText("Can't reach the box.", { exact: true });
  await expect.element(error).toBeVisible();
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect.element(error).not.toBeInTheDocument();
  const link = page.getByRole("link", { name: "Lunch menus" });
  await expect.element(link).toHaveAttribute("href", "/menus/menu/lunch/view/structure");
  const route = vi.spyOn(history, "pushState");
  onTestFinished(() => route.mockRestore());
  await link.click();
  await vi.waitFor(() => expect(location.pathname).toBe("/menus/menu/lunch/view/structure"));
  expect(route).toHaveBeenCalledOnce();
});

it("opens the set menu once from the Open link with Enter", async () => {
  const { table } = await mount([daily]);
  await page.getByRole("button", { name: "Actions: Daily menu" }).click();
  const open = table.shadowRoot!.querySelector<HTMLAnchorElement>('a[data-test="edit-daily"]');
  expect(open?.closest("wt-row-actions")?.align).toBe("end");
  expect(open?.getAttribute("href")).toBe("/set-menus/menu/daily");
  expect(open?.querySelector("wt-icon")?.getAttribute("name")).toBe("menu-open");
  const push = vi.spyOn(history, "pushState");
  onTestFinished(() => push.mockRestore());
  open!.focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("heading", { level: 1, name: "Daily menu" })).toBeVisible();
  expect(push).toHaveBeenCalledOnce();
});

it("opens a set menu with Catalan headings, the trail and a named publication problem", async () => {
  setLocale("ca-ES");
  history.replaceState(null, "", "/set-menus");
  await mountWidget<SetMenusScreen>("dashboard-set-menus-screen", {
    api: {
      liveData: new LiveData(),
      listMenus: async () => [daily],
      getContentLanguages: async () => ({ defaultLanguage: "en", languages: ["en"] }),
      readSetMenu: async () => ({
        ...details,
        problems: [{ kind: "dish_without_course", productId: hake.productId, name: hake.name }],
      }),
    } as unknown as DashboardApi,
  });
  await page.getByRole("link", { name: "Obre: Daily menu", exact: true }).click();
  await expect.element(page.getByRole("heading", { name: "Nom i preu" })).toBeVisible();
  await expect.element(page.getByRole("heading", { name: "Plats", exact: true })).toBeVisible();
  await expect
    .element(page.getByRole("heading", { name: t("menus.set_menu_inclusions") }))
    .toBeVisible();
  await expect
    .element(page.getByText(fill("menus.set_menu_dish_without_course", { name: hake.name })))
    .toBeVisible();
  await expect
    .element(page.getByRole("navigation", { name: t("menus.set_menu_trail") }))
    .toBeVisible();
});

it("opens the set menu at list heading height with Back beside its name", async () => {
  const [width, height] = [window.innerWidth, window.innerHeight];
  onTestFinished(() => page.viewport(width, height));
  await page.viewport(1280, 900);
  const { table } = await mount([daily]);
  const root = table.getRootNode() as ShadowRoot;
  const listHeight = root.querySelector("h1")!.parentElement!.getBoundingClientRect().height;
  const link = table.shadowRoot!.querySelector<HTMLAnchorElement>("a.row-activate");
  expect(link?.getAttribute("href")).toBe("/set-menus/menu/daily");
  expect(link!.draggable).toBe(true);
  expect(link!.getAttribute("aria-label")).toBe("Open: Daily menu");
  expect(link!.closest("tr")!.querySelector('[part="name"]')?.tagName).toBe("SPAN");
  const push = vi.spyOn(history, "pushState");
  onTestFinished(() => push.mockRestore());
  link!.focus();
  await userEvent.keyboard("{Enter}");
  expect(push).toHaveBeenCalledOnce();
  const name = page.getByRole("heading", { level: 1, name: "Daily menu" });
  await expect.element(name).toBeVisible();
  const title = name.element().getBoundingClientRect();
  const nav = page.getByRole("navigation", { name: t("menus.set_menu_trail") }).element();
  expect(nav.textContent?.trim()).toBe("Set menus");
  expect(nav.nextElementSibling?.textContent).toBe("›");
  expect(nav.nextElementSibling?.getAttribute("aria-hidden")).toBe("true");
  const back = page.getByRole("link", { name: "Set menus", exact: true }).element();
  expect(back.getAttribute("href")).toBe("/set-menus");
  expect(getComputedStyle(back).fontSize).toBe(getComputedStyle(name.element()).fontSize);
  expect(back.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  expect(back.getBoundingClientRect().right).toBeLessThan(title.left);
  expect(back.getBoundingClientRect().bottom).toBeGreaterThan(title.top);
  expect(root.querySelector(".heading")!.getBoundingClientRect().height).toBeCloseTo(listHeight, 0);
});

it.each([
  ["wide Offered on", [1280, 900], 2],
  ["phone-width Name", [390, 844], 0],
] as const)(
  "opens the set menu once from a click on the %s cell's blank space beside its offering link",
  async (_, [width, height], column) => {
    const frame = { width: window.innerWidth, height: window.innerHeight };
    onTestFinished(() => page.viewport(frame.width, frame.height));
    await page.viewport(width, height);
    const { table } = await mount([{ ...daily, heldBy: [{ id: "lunch", name: "Lunch menus" }] }]);
    const root = table.shadowRoot!;
    const row = root.querySelector<HTMLTableRowElement>('tr[data-row-key="daily"]')!;
    const anchor = await vi.waitFor(() => {
      const found = row.querySelector<HTMLAnchorElement>('a[part~="holder-link"]');
      expect(found?.closest("td")).toBe(row.querySelectorAll("td")[column]);
      return found!;
    });
    const cell = anchor.closest("td")!;
    const box = cell.getBoundingClientRect();
    const link = anchor.getBoundingClientRect();
    expect(link.right).toBeLessThan(box.right - 4);
    const position = {
      x: (link.right + box.right) / 2 - box.x,
      y: link.top + link.height / 2 - box.y,
    };
    const { click } = await rowBlankSpot(cell, position);
    const route = vi.spyOn(history, "pushState");
    onTestFinished(() => route.mockRestore());
    await click();
    await expect.element(page.getByRole("heading", { level: 1, name: "Daily menu" })).toBeVisible();
    expect(route).toHaveBeenCalledOnce();
  },
);

it.each(["en-GB", "es-ES", "gl-ES", "eu-ES"])(
  "draws each set menu on a phone as its name, its price and where it is offered (%s)",
  async (locale) => {
    setLocale(locale);
    const frame = { width: window.innerWidth, height: window.innerHeight };
    onTestFinished(() => page.viewport(frame.width, frame.height));
    await page.viewport(390, 844);
    history.replaceState(null, "", "/set-menus");
    const { el } = await mountWidget<SetMenusScreen>("dashboard-set-menus-screen", {
      api: {
        liveData: new LiveData(),
        listMenus: async () => [
          {
            ...daily,
            heldBy: [
              { id: "lunch", name: "Lunch menus" },
              { id: "christmas", name: "Christmas" },
            ],
          },
          { ...budget, setPrice: null },
        ],
        getContentLanguages: async () => ({ defaultLanguage: "en", languages: ["en"] }),
      } as unknown as DashboardApi,
    });
    const table = () => el.shadowRoot!.querySelector("wt-data-table")!;
    await expect.poll(() => table()?.hasAttribute("phone-rows")).toBe(true);
    const piece = (id: string, name: string) =>
      table()
        .shadowRoot!.querySelector(`tr[data-row-key="${id}"] [part="phone-row-${name}"]`)
        ?.textContent?.replace(/\s+/g, " ")
        .trim() ?? null;
    await expect.poll(() => piece("daily", "title")).toBe("Daily menu");
    expect(piece("daily", "end")).toBe(formatMoney("14.00", locale).replace(/\s+/g, " "));
    expect(piece("daily", "detail")).toBe(`${t("set_menus.offered_on")}: Lunch menus, Christmas`);
    expect(piece("weekend", "title")).toBe("Weekend menu");
    expect(piece("weekend", "end")).toBe("");
    expect(piece("weekend", "detail")).toBe(t("set_menus.no_holder"));
    if (locale === "gl-ES")
      expect(piece("weekend", "detail")).toBe("Non se ofrece en ningunha carta");
    if (locale === "eu-ES")
      expect(piece("weekend", "detail")).toBe("Ez da ezein kartatan eskaintzen");
    const scroll = table().shadowRoot!.querySelector(".scroll")!;
    expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth);
    expectRowMenusOnScreen(table(), 2, "wt-row-actions", false);
  },
);

it("follows a wrapped offering link on a phone, without opening the set menu", async () => {
  const frame = { width: window.innerWidth, height: window.innerHeight };
  onTestFinished(() => page.viewport(frame.width, frame.height));
  await page.viewport(390, 844);
  const name = "Lunch menus for the terrace and the main dining room from Monday to Friday";
  const { table } = await mount([{ ...daily, heldBy: [{ id: "lunch", name }] }]);
  await expect.poll(() => table.hasAttribute("phone-rows")).toBe(true);
  const detail = table.shadowRoot!.querySelector('[part="phone-row-detail"]')!;
  const anchor = detail.querySelector("a")!;
  const lines = [...anchor.getClientRects()];
  const box = detail.getBoundingClientRect();
  expect(lines.length).toBeGreaterThan(1);
  expect(lines[0]!.left, "beside its label").toBeGreaterThan(box.left + 60);
  expect(lines[1]!.left, "wrapped in place").toBeLessThan(lines[0]!.left);
  for (const line of lines) expect(line.right).toBeLessThanOrEqual(box.right);
  const route = vi.spyOn(history, "pushState");
  onTestFinished(() => route.mockRestore());
  await page.getByRole("link", { name, exact: true }).click();
  await vi.waitFor(() => expect(location.pathname).toBe("/menus/menu/lunch/view/structure"));
  expect(route).toHaveBeenCalledOnce();
});

describe("the addresses of a set menu's windows", () => {
  const list = "/set-menus/menu/daily";
  const address = `${list}/variants/wine-item`;
  const dialog = page.getByRole("dialog", { name: "Variants for Wine" });
  const bottle = page.getByRole("switch", { name: "Include Bottle" });

  async function openAt(
    path: string,
    read: DashboardApi["readSetMenu"] = async () => wineDetails,
    extra: Partial<DashboardApi> = {},
    leave: NavigationLeave | null = { isDirty: () => false, request: async () => "proceeded" },
  ) {
    const before = location.href;
    onTestFinished(() => history.replaceState(null, "", before));
    history.replaceState(null, "", path);
    const guard = leave && new NavigationGuard(window, leave);
    onTestFinished(() => guard?.dispose());
    const save = vi.fn(async () => wineDetails);
    const { el } = await mountWidget<SetMenusScreen>("dashboard-set-menus-screen", {
      api: {
        liveData: new LiveData(),
        listMenus: async () => [daily],
        getContentLanguages: async () => ({ defaultLanguage: "en", languages: ["en"] }),
        readSetMenu: read,
        updateMenuItem: async () => {},
        saveSetMenuVariantChoices: save,
        ...extra,
      } as unknown as DashboardApi,
    });
    const editor = () => el.shadowRoot!.querySelector("dashboard-set-menu-editor")!;
    const dishes = () => editor().shadowRoot!.querySelector("dashboard-set-menu-dishes")!;
    const press = (name: string) =>
      page
        .elementLocator(dishes().shadowRoot!.querySelector("dashboard-set-menu-dish-choices")!)
        .getByRole("button", { name, exact: true })
        .click();
    return { el, save, press };
  }
  const exclude = async () => {
    (bottle.element() as HTMLElement).focus();
    await userEvent.keyboard(" ");
    await expect.element(bottle).not.toBeChecked();
  };

  const customerTab = "/menu/daily/view/customer";
  const variants = "/menu/daily/variants/wine-item";
  describe.each([false, true])("a customer style address (navigation guard: %s)", (guarded) => {
    it.each([
      ["the Set menu tab", "tab", "Set menu", customerTab, "/menu/daily"],
      ["the list link", "link", "Set menus", customerTab, ""],
      ["a set menu that has gone", null, "", "/menu/gone/view/customer", ""],
      ["the Set menu tab's own address", null, "", "/menu/daily", "/menu/daily"],
      ["a dish's variants", null, "", variants, variants],
      ["the list's own address", null, "", "", ""],
    ] as const)("loses the style with %s", async (_, role, name, from, left) => {
      const push = vi.spyOn(history, "pushState");
      onTestFinished(() => push.mockRestore());
      const request = vi.fn(async (proceed: () => void | Promise<void>) => {
        await proceed();
        return "proceeded" as const;
      });
      const address = `/set-menus${from}/style/terrace/edit/rename`;
      await openAt(address, undefined, {}, guarded ? { isDirty: () => true, request } : null);
      if (role) await page.getByRole(role, { name, exact: true }).click();
      await expect.poll(() => location.pathname).toBe(`/set-menus${left}`);
      expect(push).toHaveBeenCalledTimes(role ? 1 : 0);
      expect(request).toHaveBeenCalledTimes(guarded && role ? 1 : 0);
    });
  });

  it.each([
    ["default", "dialog"],
    ["gone", "alert"],
  ] as const)("shows a customer style address over a phone's Preview: %s", async (style, role) => {
    const frame = { width: window.innerWidth, height: window.innerHeight };
    onTestFinished(() => page.viewport(frame.width, frame.height));
    await page.viewport(390, 844);
    await openAt(customerStylePath("set-menus", "daily", style), undefined, {
      getCustomerSettings: async () => ({
        styleId: null,
        online: { enabled: false, address: null, photos: "large" },
        print: DEFAULT_CUSTOMER_MENU_PRINT,
      }),
      getCustomerPreview: async () => ({ state: "unpublished" }),
      getCustomerStyles: async () => [
        { id: "default", isDefault: true, name: "Default", appearance: {}, affectedMenus: [] },
      ],
    });
    await expect.element(page.getByRole(role)).toBeVisible();
    const change = page.getByRole("link", { name: "Change…", exact: true });
    await expect.element(change).not.toBeInTheDocument();
    if (role === "dialog") return;
    await page.getByRole("button", { name: "Close", exact: true }).click();
    await expect.element(page.getByRole(role)).not.toBeInTheDocument();
    const heading = page.getByRole("heading", { level: 1 }).element();
    expect(heading.matches(":focus")).toBe(true);
  });

  it.each([
    ["Save", "Variants…"],
    ["Cancel", "Variants…"],
    ["Back", "Variants…"],
    ["Back", "Edit variants for Wine"],
  ])("closes with %s and returns focus after opening from %s", async (leave, link) => {
    const { save, press } = await openAt(list);
    const menu = page.getByRole("button", { name: "Actions for Wine" });
    if (link === "Variants…") await menu.click();
    const opener = page.getByRole("link", { name: link });
    await expect.element(menu).toBeVisible();
    const from = (link === "Variants…" ? menu : opener).element();
    await opener.click();
    await expect.element(dialog).toBeVisible();
    expect(location.pathname).toBe(address);
    if (leave === "Back") history.back();
    else {
      if (leave === "Save") await exclude();
      await press(leave);
    }
    await expect.poll(() => location.pathname).toBe(list);
    await expect.element(dialog).not.toBeInTheDocument();
    expect(save).toHaveBeenCalledTimes(leave === "Save" ? 1 : 0);
    await expect.poll(() => (from.getRootNode() as ShadowRoot).activeElement).toBe(from);
    history.forward();
    await expect.element(dialog).toBeVisible();
  });

  it("opens a fresh address once the set menu loads, and Cancel stays on its set menu", async () => {
    let reply!: (value: typeof wineDetails) => void;
    const { press } = await openAt(address, () => new Promise((resolve) => (reply = resolve)));
    await vi.waitFor(() => expect(reply).toBeDefined());
    expect(location.pathname).toBe(address);
    reply(wineDetails);
    await expect.element(dialog).toBeVisible();
    await press("Cancel");
    await expect.poll(() => location.pathname).toBe(list);
    await expect.element(dialog).not.toBeInTheDocument();
  });

  it.each([
    ["the Customer menu tab", "tab", "Customer menu", `${list}/view/customer`],
    ["the list link", "link", "Set menus", "/set-menus"],
  ] as const)(
    "clears the variants from the address with %s, while the set menu is loading",
    async (_, role, name, left) => {
      await openAt(address, () => new Promise(() => {}));
      const control = page.getByRole(role, { name, exact: true });
      await expect.element(control).toBeVisible();
      expect(location.pathname).toBe(address);
      await control.click();
      await expect.poll(() => location.pathname).toBe(left);
    },
  );

  it("keeps the choices being edited when a refresh behind the window drops the dish", async () => {
    let reply!: (value: typeof wineDetails) => void;
    const read = vi
      .fn()
      .mockResolvedValueOnce(wineDetails)
      .mockImplementationOnce(() => new Promise((resolve) => (reply = resolve)));
    await openAt(list, read);
    await page.getByRole("textbox", { name: "Surcharge for Wine" }).fill("3.00");
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(reply).toBeDefined());
    await page.getByRole("link", { name: "Edit variants for Wine" }).click();
    await exclude();
    reply({ ...wineDetails, dishes: [soup], problems: [] });
    await vi.waitFor(() => expect(page.getByText("Soup").query()).not.toBeNull());
    await expect.element(dialog).toBeVisible();
    await expect.element(bottle).not.toBeChecked();
    expect(location.pathname).toBe(address);
  });

  it.each([
    ["a dish that has gone", [bravas, soup]],
    ["a dish with no variants left", [{ ...wine, variants: [] }, soup]],
    ["a set menu with no dishes", []],
  ])("says once that the variants have gone, in the first table, for %s", async (_, dishes) => {
    await openAt(address, async () => ({ ...wineDetails, dishes, problems: [] }));
    const refusal = page.getByRole("alert");
    await expect.element(refusal).toBeVisible();
    expect((refusal.element() as HTMLElementTagNameMap["wt-banner"]).message).toBe(
      "These variants are no longer available.",
    );
    const table = refusal.element().closest("wt-data-table")!;
    expect(table).toBe((table.getRootNode() as ShadowRoot).querySelector("wt-data-table"));
    expect(location.pathname).toBe(list);
    expect(dialog.query()).toBeNull();
  });

  it("clears an earlier refusal when a dish's variants open from the warning", async () => {
    await openAt(`${list}/variants/gone-item`);
    const refusal = page.getByText("These variants are no longer available.");
    await expect.element(refusal).toBeVisible();
    await page.getByRole("link", { name: "Edit variants for Wine" }).click();
    await expect.element(dialog).toBeVisible();
    expect(location.pathname).toBe(address);
    await expect.element(refusal).not.toBeInTheDocument();
  });
});
