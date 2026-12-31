import { LiveData } from "@waitron/dashboard-kit";
import {
  currentContentLanguages,
  NavigationGuard,
  setContentLanguages,
  setHelpMode,
  type NavigationLeave,
} from "@waitron/ui";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { DashboardApi, MenuPreview, SetMenuDetails } from "../api/client.js";
import type { MenuStructure, MenuSummary } from "../api/menu-api.js";
import { setLocale, t } from "../i18n/t.js";
import { useLocale } from "../testing/locale-setup.js";
import {
  cleanupWidgets,
  expectNoA11yViolations,
  menuDocument,
  mountWidget,
} from "../widgets/test-helpers.js";
import { clickRowBlank } from "@waitron/ui/src/test-helpers.js";
import { MenusScreen } from "./menus-screen.js";
import "./set-menus-screen.js";

useLocale("en-GB");
afterEach(cleanupWidgets);

const dailyPath = "/set-menus/menu/daily";
const lunchPath = "/menus/menu/lunch/view/preview";
const menu: MenuSummary = {
  id: "lunch",
  name: "Lunch",
  active: true,
  kind: "menu",
  setPrice: null,
};
const daily: MenuSummary & { heldBy: { id: string; name: string }[] } = {
  id: "daily",
  name: "Daily menu",
  active: true,
  kind: "set_menu",
  setPrice: "14.00",
  heldBy: [menu],
};
const details: SetMenuDetails = {
  id: "daily",
  name: "Daily menu",
  names: { en: "Today's menu", es: "Daily lunch for guests" },
  price: "14.00",
  dishes: [],
  lines: [],
  courses: [],
  problems: [{ kind: "no_dishes" }, { kind: "no_lines" }],
  heldBy: [menu],
};
const status = { state: "unpublished", clashes: 0 } as const;
const preview: MenuPreview = {
  setMenuProblems: [{ menuId: daily.id, name: daily.name, problems: details.problems }],
  live: null,
  clashes: [],
  hash: "a".repeat(64),
  changes: [],
  warnings: [],
  status,
  document: { ...menuDocument([], {}), menuId: menu.id },
};

function api() {
  return {
    listMenus: vi.fn().mockResolvedValue([menu, daily]),
    listLibraryProducts: vi.fn().mockResolvedValue([]),
    listCategories: vi.fn().mockResolvedValue([]),
    getMenuSettings: vi.fn().mockResolvedValue({
      defaultColor: null,
      takeawayVat: true,
    }),
    getContentLanguages: vi
      .fn()
      .mockResolvedValue({ defaultLanguage: "en", languages: ["en", "es"] }),
    getMenuStatuses: vi.fn().mockResolvedValue({ lunch: status }),
    createMenu: vi.fn().mockResolvedValue(daily),
    addSectionMember: vi.fn().mockResolvedValue({ id: "placed" }),
    removeSectionMember: vi.fn().mockResolvedValue(undefined),
    moveSectionMembersInto: vi.fn().mockResolvedValue(undefined),
    saveMenuStructure: vi
      .fn<DashboardApi["saveMenuStructure"]>()
      .mockResolvedValue({ dropped: [] }),
    getMenuStructure: vi.fn<DashboardApi["getMenuStructure"]>().mockResolvedValue({
      rootSectionId: "root",
      root: { id: "root", internalName: "Lunch", names: {}, image: null, color: null, members: [] },
      includable: [],
      includedBy: [],
      placeableSetMenus: [{ id: daily.id, name: daily.name }],
      nodes: [],
    }),
    async getMenuRead(menuId: string) {
      return {
        structure: { status: 200, body: await this.getMenuStructure(menuId) },
        prices: { status: 200, body: [] },
        status: { status: 200, body: status },
      };
    },
    getMenuStatus: vi.fn().mockResolvedValue(status),
    getMenuPreview: vi.fn().mockResolvedValue(preview),
    getMenuPublications: vi
      .fn()
      .mockResolvedValue({ timeZone: "Europe/Madrid", live: null, editions: [] }),
    readSetMenu: vi.fn().mockResolvedValue(details),
    updateMenuDetails: vi.fn().mockResolvedValue(undefined),
    saveSetMenuLines: vi.fn(),
  };
}

async function mount(path = "/menus", client = api(), theme?: "light" | "dark") {
  history.replaceState(null, "", path);
  return (
    await mountWidget<MenusScreen>(
      path.startsWith("/set-menus") ? "dashboard-set-menus-screen" : "dashboard-menus-screen",
      {
        api: client as unknown as DashboardApi,
      },
      theme,
    )
  ).el;
}

it("shows only set menus, their prices and their offering menus on the new list", async () => {
  const { innerWidth: width, innerHeight: height } = window;
  await page.viewport(1280, height);
  onTestFinished(() => page.viewport(width, height));
  const client = api();
  client.listMenus.mockResolvedValue([
    menu,
    daily,
    { ...daily, id: "weekly", name: "Weekly menu", heldBy: [] },
  ]);
  await mount("/set-menus", client);
  await expect.element(page.getByRole("heading", { name: "Set menus", exact: true })).toBeVisible();
  const row = page.getByRole("row").filter({ hasText: "Daily menu" });
  await expect.element(row).toMatchTextContent("€14.00");
  const holder = row.getByRole("link", { name: "Lunch" });
  await expect.element(holder).toHaveAttribute("href", "/menus/menu/lunch/view/structure");
  await expect.element(page.getByText("Not on any menu")).toBeVisible();
  expect(page.getByRole("button", { name: /Filters/ }).elements()).toHaveLength(0);
  await clickRowBlank(holder.element().closest("td")!, (box) => ({ x: box.width - 4, y: 4 }));
  expect(location.pathname).toBe("/set-menus/menu/daily");

  cleanupWidgets();
  const linkClient = api();
  await mount("/set-menus", linkClient);
  const link = page
    .getByRole("row")
    .filter({ hasText: "Daily menu" })
    .getByRole("link", { name: "Lunch" });
  await link.click();
  expect(location.pathname).toBe("/menus/menu/lunch/view/structure");
  expect(linkClient.readSetMenu).not.toHaveBeenCalled();
});

it("keeps the phone offering link available for opening in a separate tab", async () => {
  const { innerWidth: width, innerHeight: height } = window;
  await page.viewport(390, height);
  onTestFinished(() => page.viewport(width, height));
  await mount("/set-menus");
  const guard = new NavigationGuard(window, {
    isDirty: () => false,
    request: async (proceed) => {
      await proceed();
      return "proceeded";
    },
  });
  onTestFinished(() => guard.dispose());
  const row = page.getByRole("row").filter({ hasText: "Daily menu" });
  const link = row.getByRole("link", { name: "Lunch", exact: true });
  await expect.element(row.getByText("Offered on: Lunch", { exact: true })).toBeVisible();
  await expect.element(link).toHaveAttribute("href", "/menus/menu/lunch/view/structure");
  const push = vi.spyOn(history, "pushState");
  onTestFinished(() => push.mockRestore());
  const handledByApp: boolean[] = [];
  const anchor = link.element();
  anchor.addEventListener(
    "click",
    (event) => {
      handledByApp.push(event.defaultPrevented);
      event.preventDefault();
    },
    { once: true },
  );
  anchor.dispatchEvent(
    new MouseEvent("click", { bubbles: true, composed: true, cancelable: true, ctrlKey: true }),
  );
  expect(handledByApp).toEqual([false]);
  expect(push).not.toHaveBeenCalled();
  await link.click();
  expect(new URL(guard.href).pathname).toBe("/menus/menu/lunch/view/structure");
});

it("retries the set menu removal check before deleting it from the list", async () => {
  const client = {
    ...api(),
    getMenuDeleteImpact: vi
      .fn<DashboardApi["getMenuDeleteImpact"]>()
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockResolvedValue({
        productCount: 1,
        periods: [],
        dependants: [{ id: "lunch", name: "Lunch" }],
        defaultChoices: null,
      }),
    deleteMenu: vi.fn<DashboardApi["deleteMenu"]>(async () => {
      client.listMenus.mockResolvedValue([menu]);
    }),
  };
  await mount("/set-menus", client);
  const actions = page.getByRole("button", { name: "Actions: Daily menu", exact: true });
  const openDelete = async () => {
    await actions.click();
    await page.getByRole("button", { name: "Delete…", exact: true }).click();
  };
  const dialog = page.getByRole("dialog", { name: "Delete Daily menu" });
  const confirm = page.getByRole("button", { name: "Delete", exact: true });
  await openDelete();
  await expect.element(dialog).toBeVisible();
  await expect
    .element(page.getByText("The delete preview could not be loaded.", { exact: true }))
    .toBeVisible();
  await expect.element(confirm).toBeDisabled();
  expect(client.deleteMenu).not.toHaveBeenCalled();
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect.element(page.getByText("This set menu has 1 product.")).toBeVisible();
  await expect
    .element(page.getByText("Lunch will drop this set menu the next time you publish it."))
    .toBeVisible();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.element(actions).toBeVisible();

  await openDelete();
  await confirm.click();
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.element(page.getByText("No set menus yet.")).toBeVisible();
  expect(client.deleteMenu).toHaveBeenCalledExactlyOnceWith("daily", { replacements: {} });
});

it.each([
  ["/menus/menu/daily/view/prices", "/menus", "Menus", "This menu is not available in this list."],
  [
    "/set-menus/menu/lunch",
    "/set-menus",
    "Set menus",
    "This set menu is not available in this list.",
  ],
  ["/set-menus/menu/unknown", "/set-menus", "Set menus", "This set menu is no longer available."],
])("replaces an unavailable editor address (%s)", async (address, list, heading, message) => {
  const client = api();
  await mount(address, client);
  await expect.element(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
  expect(location.pathname).toBe(list);
  const refusal = page.getByRole("alert").element();
  expect(refusal.matches('wt-banner[variant="floating-dismissible"]')).toBe(true);
  expect(refusal).toHaveProperty("message", message);
  expect(refusal.closest("wt-data-table")).toBeTruthy();
  expect(client.readSetMenu).not.toHaveBeenCalled();
});

it("names the missing set menu in the Spanish saved-link notice", async () => {
  setLocale("es");
  await mount("/set-menus/menu/unknown");
  await expect
    .element(page.getByRole("alert").getByText(t("set_menus.link_unavailable")))
    .toBeVisible();
});

it("clears the invalid set menu link notice when adding a set menu", async () => {
  await mount("/set-menus/menu/unknown");
  const notice = page.getByRole("alert");
  await expect.element(notice).toBeVisible();
  await page.getByRole("button", { name: "Add set menu", exact: true }).click();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect.element(notice).not.toBeInTheDocument();
  expect(location.pathname).toBe("/set-menus");
});

it("opens the set menu editor at its own address", async () => {
  const client = api();
  await mount(dailyPath, client);
  await expect.element(page.getByRole("tab", { name: "Set menu", exact: true })).toBeVisible();
  await expect.element(page.getByRole("textbox", { name: /^Price per set menu/ })).toBeVisible();
  expect(location.pathname).toBe(dailyPath);
  expect(page.getByRole("button", { name: "Publish", exact: true }).elements()).toHaveLength(0);
});

it("links to the full menu that publishes the set menu", async () => {
  const client = api();
  await mount(dailyPath, client);
  const link = page.getByRole("link", { name: "Lunch", exact: true });
  await vi.waitFor(() => expect(link.element().getAttribute("href")).toBe(lunchPath));
  expect(client.getMenuStructure).not.toHaveBeenCalled();
});

it("links a publication problem to the set-menu editor", async () => {
  await mount(lunchPath);
  await vi.waitFor(() =>
    expect(
      page.getByRole("link", { name: "Daily menu has 2 problems" }).element().getAttribute("href"),
    ).toBe(dailyPath),
  );
});

it("links a changed set menu to its editor from the full menu's Preview", async () => {
  const client = api();
  client.getMenuPreview.mockResolvedValue({
    ...preview,
    setMenuProblems: [],
    changes: [
      {
        id: "changed",
        kind: "set_menu_changed",
        setMenu: { id: daily.id, name: daily.name },
        fields: ["price"],
        source: "set_menu",
        targets: { before: [], after: [] },
      },
    ],
  } satisfies MenuPreview);
  await mount(lunchPath, client);
  await vi.waitFor(() => {
    expect(
      page.getByRole("link", { name: "Daily menu", exact: true }).element().getAttribute("href"),
    ).toBe(dailyPath);
  });
});

it("takes the root media and links removed set menus that remain available", async () => {
  const client = api();
  const structure = await client.getMenuStructure("lunch");
  client.getMenuStructure.mockResolvedValue({
    ...structure,
    root: { ...structure.root, color: "blue" },
  });
  client.getMenuPreview.mockResolvedValue({
    ...preview,
    setMenuProblems: [],
    changes: [
      { id: daily.id, name: daily.name },
      { id: "deleted", name: "Retired menu" },
    ].map((setMenu) => ({
      id: setMenu.id,
      kind: "set_menu_removed" as const,
      setMenu,
      sectionIds: [],
      under: [],
      source: "this_menu" as const,
      targets: { before: [], after: [] },
    })),
  } satisfies MenuPreview);
  const el = await mount(lunchPath, client);
  await vi.waitFor(() => {
    const root = el.shadowRoot!.querySelector("dashboard-menu-preview")?.shadowRoot;
    const removed = root?.querySelector(`[data-change-row="${daily.id}"] a`);
    expect(removed?.getAttribute("href")).toBe(dailyPath);
    const retired = root?.querySelector('[data-change-row="deleted"]');
    expect(retired?.textContent).toContain("Retired menu");
    expect(retired?.querySelector("a")).toBeNull();
    const rows = root
      ?.querySelector("dashboard-menu-document-tree")
      ?.shadowRoot?.querySelector("wt-data-table")?.shadowRoot;
    const media = rows?.querySelector<HTMLElement>(
      'tr[data-row-key="root"] [data-test="thumb-placeholder"]',
    );
    expect(media?.style.getPropertyValue("--product-media-color")).toBe(
      "var(--wt-color-palette-blue)",
    );
  });
});

const starterLine = { id: "first", count: 1, courseIds: ["starters"] };
const courses = [
  { id: "starters", name: "Starters" },
  { id: "desserts", name: "Desserts" },
];
const dessertProblem = {
  kind: "dish_not_included",
  productId: "bottle",
  parentName: "Wine",
  name: "Bottle",
  courseId: "desserts",
  courseName: "Desserts",
} as const;
const draftWithLines: SetMenuDetails = {
  ...details,
  lines: [starterLine],
  courses,
  problems: [dessertProblem],
  dishes: [
    {
      menuItemId: "wine-item",
      name: "Wine",
      productId: "wine",
      surcharge: null,
      courseId: "desserts",
      soldByMeasure: false,
      variants: [
        { id: "bottle", name: "Bottle", included: true, surcharge: null, courseId: "desserts" },
      ],
    },
  ],
};
function lineForm(el: MenusScreen) {
  return el
    .shadowRoot!.querySelector("dashboard-set-menu-editor")
    ?.shadowRoot?.querySelector("dashboard-set-menu-lines-form")?.shadowRoot;
}
async function mountLines(client = api()) {
  client.readSetMenu.mockResolvedValue(draftWithLines);
  const el = await mount(dailyPath, client);
  await vi.waitFor(() => expect(lineForm(el)).toBeDefined());
  return { el, root: lineForm(el)!, client };
}

it("links a variant with an uncovered course to its product", async () => {
  const client = api();
  client.readSetMenu.mockResolvedValue(draftWithLines);
  await mount(dailyPath, client);
  await vi.waitFor(() => {
    expect(
      page.getByText("Bottle (Wine) counts as Desserts, which no line includes.").element(),
    ).toBeDefined();
    expect(
      page.getByRole("link", { name: "Bottle (Wine)", exact: true }).element().getAttribute("href"),
    ).toBe("/products/product/wine");
  });
});

it("adds a second course to a line, saves both and clears the resolved problem", async () => {
  const { root, client } = await mountLines();
  const price = page.getByRole("textbox", { name: "Price per set menu" });
  await price.fill("15.00");
  const saved = [{ id: "saved", count: 1, courseIds: ["starters", "desserts"] }];
  client.saveSetMenuLines.mockResolvedValue({ lines: saved });
  client.readSetMenu.mockResolvedValue({ ...draftWithLines, lines: saved, problems: [] });
  const add = root.querySelector('wt-combobox[name="course"]')!;
  expect(add).toBeDefined();
  add.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "desserts" }, bubbles: true, composed: true }),
  );
  await expect.element(page.getByText("or", { exact: true })).toBeVisible();
  const save = root.querySelector<HTMLElementTagNameMap["wt-button"]>('[data-test="save"]')!;
  save.click();
  await vi.waitFor(() => {
    expect(client.saveSetMenuLines).toHaveBeenCalledExactlyOnceWith("daily", [
      { count: 1, courseIds: ["starters", "desserts"] },
    ]);
    expect(page.getByRole("link", { name: "Bottle (Wine)", exact: true }).elements()).toHaveLength(
      0,
    );
    expect(save.disabled).toBe(true);
  });
  await expect.element(price).toHaveValue("15.00");
});

it("marks a number outside 1–99 and blocks it from saving", async () => {
  const { root, client } = await mountLines();
  const count = root.querySelector<HTMLElementTagNameMap["wt-number-stepper"]>(
    'wt-number-stepper[name="count"]',
  )!;
  await userEvent.fill(page.elementLocator(count.shadowRoot!.querySelector("input")!), "100");
  const save = root.querySelector<HTMLElementTagNameMap["wt-button"]>('[data-test="save"]')!;
  save.click();
  await vi.waitFor(() => {
    expect(count.error).toContain("1 to 99");
    expect(save.disabled).toBe(true);
  });
  expect(client.saveSetMenuLines).not.toHaveBeenCalled();
});

it.each([
  ["no_dishes", { kind: "no_dishes" }, "This set menu has no dishes."],
  ["no_lines", { kind: "no_lines" }, "This set menu has no lines."],
  [
    "line_without_course",
    { kind: "line_without_course", lineId: "first" },
    "Saved line 1 needs a course.",
  ],
  [
    "line_unfillable",
    { kind: "line_unfillable", lineId: "first" },
    "No dish counts towards saved line 1.",
  ],
  [
    "dish_without_course",
    { kind: "dish_without_course", productId: "wine", name: "Wine", parentName: null },
    "Wine has no course.",
  ],
  [
    "dish_sold_by_measure",
    { kind: "dish_sold_by_measure", productId: "wine", name: "Wine" },
    "Wine is now sold by weight or measure.",
  ],
] as const)("names the publishing problem for %s", async (_kind, problem, wording) => {
  const client = api();
  client.readSetMenu.mockResolvedValue({ ...draftWithLines, problems: [problem] });
  const el = await mount(dailyPath, client);
  await vi.waitFor(() => {
    expect(
      el.shadowRoot!.querySelector("dashboard-set-menu-editor")?.shadowRoot?.textContent,
    ).toContain(wording);
  });
});

it.each(["light", "dark"] as const)(
  "shows the editor and its inclusion line accessibly in %s",
  async (theme) => {
    const client = api();
    client.readSetMenu.mockResolvedValue(draftWithLines);
    const el = await mount(dailyPath, client, theme);
    await vi.waitFor(() =>
      expect(lineForm(el)?.querySelector('wt-number-stepper[name="count"]')).toBeTruthy(),
    );
    await expectNoA11yViolations(el.parentElement!);
  },
);

it("starts an ordinary menu's structure read while the menus list is still loading", async () => {
  const client = api();
  let finishList!: (menus: MenuSummary[]) => void;
  client.listMenus.mockReturnValue(
    new Promise<MenuSummary[]>((resolve) => {
      finishList = resolve;
    }),
  );
  const structure = await client.getMenuStructure("lunch");
  client.getMenuStructure.mockClear();
  let finishStructure!: (value: typeof structure) => void;
  client.getMenuStructure.mockReturnValue(
    new Promise((resolve) => {
      finishStructure = resolve;
    }),
  );
  try {
    const screen = await mount("/menus/menu/lunch/view/structure", client);
    expect(screen.shadowRoot?.querySelector("wt-tabs")?.value).toBe("structure");
    expect(screen.shadowRoot?.querySelector("h1 wt-placeholder")).not.toBeNull();
    await vi.waitFor(() => expect(client.getMenuStructure).toHaveBeenCalledWith("lunch"));
    const shapes = () =>
      [...screen.shadowRoot!.querySelectorAll(".read-list-shapes")].filter((element) =>
        element.checkVisibility(),
      );
    await vi.waitFor(() =>
      expect(
        screen.shadowRoot!.querySelector('[data-test="structure-loading"] wt-placeholder'),
      ).not.toBeNull(),
    );
    expect(shapes()).toHaveLength(1);
  } finally {
    finishList([menu, daily]);
    finishStructure(structure);
  }
});

it("adds fields for a content language that becomes available while a draft is open", async () => {
  const previous = currentContentLanguages();
  onTestFinished(() => setContentLanguages(previous));
  const client = api();
  client.getContentLanguages.mockResolvedValue({ defaultLanguage: "en", languages: ["en"] });
  const screen = await mount(dailyPath, client);
  const fields = () =>
    screen
      .shadowRoot!.querySelector("dashboard-set-menu-editor")
      ?.shadowRoot?.querySelector("dashboard-set-menu-terms-form")?.shadowRoot;
  await vi.waitFor(() => {
    expect(fields()?.querySelector('[name="names-en"]')).toBeTruthy();
    expect(fields()?.querySelector('[name="names-es"]')).toBeNull();
  });
  const price = page.getByRole("textbox", { name: "Price per set menu" });
  await price.fill("15.00");
  setContentLanguages({ defaultLanguage: "en", languages: ["en", "es"] });
  await vi.waitFor(() => expect(fields()?.querySelector('[name="names-es"]')).toBeTruthy());
  await expect.element(price).toHaveValue("15.00");
});

it("shows a read failure after saving lines without showing the previous problems as current", async () => {
  const { root, client } = await mountLines();
  const count = root.querySelector<HTMLElementTagNameMap["wt-number-stepper"]>(
    'wt-number-stepper[name="count"]',
  )!;
  await userEvent.fill(page.elementLocator(count.shadowRoot!.querySelector("input")!), "2");
  client.saveSetMenuLines.mockResolvedValue({ lines: [{ ...starterLine, count: 2 }] });
  client.readSetMenu.mockRejectedValue(new Error("Connection lost"));
  root.querySelector<HTMLElementTagNameMap["wt-button"]>('[data-test="save"]')!.click();
  const failure = page.getByRole("alert").filter({ hasText: "The set menu could not be loaded." });
  await expect.element(failure).toBeVisible();
  expect(page.getByRole("link", { name: "Bottle (Wine)", exact: true }).elements()).toHaveLength(0);
  expect(count.value).toBe("2");

  let answer!: (value: SetMenuDetails) => void;
  client.readSetMenu.mockReturnValue(
    new Promise<SetMenuDetails>((resolve) => {
      answer = resolve;
    }),
  );
  const retry = page.getByRole("button", { name: "Try again" });
  try {
    await retry.click();
    await vi.waitFor(() => expect(retry.element().getAttribute("aria-busy")).toBe("true"));
    expect(page.getByRole("link", { name: "Bottle (Wine)", exact: true }).elements()).toHaveLength(
      0,
    );
  } finally {
    answer({ ...draftWithLines, lines: [{ ...starterLine, count: 2 }], problems: [] });
  }
  await expect.element(failure).not.toBeInTheDocument();
});

it("recovers the ordinary Structure tab after the menus list is retried", async () => {
  const client = api();
  client.listMenus.mockRejectedValueOnce(new Error("Connection lost"));
  const screen = await mount("/menus/menu/lunch/view/structure", client);
  const retry = () => screen.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]");
  await vi.waitFor(() => expect(retry()).toBeTruthy());
  retry()!.click();
  await vi.waitFor(() => {
    expect(retry()).toBeNull();
    expect(screen.shadowRoot!.querySelector("wt-tabs")?.value).toBe("structure");
    expect(screen.shadowRoot!.querySelector("dashboard-menu-structure-table")).not.toBeNull();
    expect(client.listMenus).toHaveBeenCalledTimes(2);
  });
});

it("keeps a set menu address when content languages fail before the menu list answers", async () => {
  const client = api();
  let answer!: (menus: MenuSummary[]) => void;
  client.getContentLanguages.mockRejectedValueOnce(new Error("Languages unavailable"));
  client.listMenus.mockReturnValueOnce(
    new Promise((resolve) => {
      answer = resolve;
    }),
  );
  await mount(dailyPath, client);
  await expect.element(page.getByRole("button", { name: "Try again" })).toBeVisible();
  expect(location.pathname).toBe(dailyPath);
  answer([menu, daily]);
  await expect.element(page.getByRole("textbox", { name: /^Price per set menu/ })).toBeVisible();
});

it("explains why the editor closed if the menu was removed elsewhere", async () => {
  const live = new LiveData();
  const client = { ...api(), liveData: live };
  await mount(lunchPath, client);
  await expect
    .element(page.getByRole("heading", { level: 1, name: "Lunch", exact: true }))
    .toBeVisible();
  client.listMenus.mockResolvedValue([daily]);
  live.invalidate([{ type: "menus" }]);
  const notice = page.getByRole("alert");
  await expect.element(notice).toBeVisible();
  await expect.element(notice.getByText("This menu is no longer available.")).toBeVisible();
  expect(location.pathname).toBe("/menus");
});

it("returns to the list if the set menu being edited is deleted elsewhere", async () => {
  const live = new LiveData();
  const client = { ...api(), liveData: live };
  await mount(dailyPath, client);
  await page.getByRole("textbox", { name: "Price per set menu" }).fill("15.00");
  const request = vi.fn<NavigationLeave["request"]>().mockResolvedValue("kept");
  const guard = new NavigationGuard(window, { isDirty: () => true, request });
  onTestFinished(() => guard.dispose());
  client.listMenus.mockResolvedValue([menu]);
  live.invalidate([{ type: "menus" }]);
  await expect.element(page.getByText("No set menus yet.")).toBeVisible();
  const notice = page.getByRole("alert");
  await expect.element(notice).toBeVisible();
  await expect.element(notice.getByText("This set menu is no longer available.")).toBeVisible();
  expect(location.pathname).toBe("/set-menus");
  expect(request).not.toHaveBeenCalled();
});

it("keeps the unsaved price when Back is refused and returns to the list when allowed", async () => {
  const screen = await mount(dailyPath);
  const price = page.getByRole("textbox", { name: "Price per set menu" });
  await price.fill("15.00");
  const request = vi
    .fn<NavigationLeave["request"]>(async (proceed) => {
      await proceed();
      return "proceeded";
    })
    .mockResolvedValueOnce("kept");
  const guard = new NavigationGuard(window, { isDirty: () => true, request });
  onTestFinished(() => guard.dispose());
  const back = page.elementLocator(screen.shadowRoot!.querySelector('[data-test="back"]')!);
  await userEvent.click(back);
  expect(request).toHaveBeenCalledOnce();
  expect(new URL(guard.href).pathname).toBe(dailyPath);
  await expect.element(price).toHaveValue("15.00");
  await userEvent.click(back);
  await vi.waitFor(() => {
    expect(new URL(guard.href).pathname).toBe("/set-menus");
    expect(screen.shadowRoot!.querySelector("dashboard-set-menu-editor")).toBeNull();
  });
});

it("opens the ordinary menu form directly from Add menu", async () => {
  await mount();
  await page.getByRole("button", { name: "Add menu", exact: true }).click();
  await expect.element(page.getByRole("textbox", { name: /^Name/ }).first()).toBeVisible();
  expect(page.getByRole("button", { name: "Set menu", exact: true }).elements()).toHaveLength(0);
});

async function fillNewSetMenu(name: string) {
  await page.getByRole("button", { name: "Add set menu", exact: true }).click();
  await page.getByRole("textbox", { name: "Name", exact: false }).first().fill(name);
  await page.getByRole("textbox", { name: "Price per set menu", exact: false }).fill("14.00");
  return page;
}

it("opens the new set menu's editor after saving its terms", async () => {
  const client = api();
  client.listMenus.mockResolvedValueOnce([menu]);
  client.readSetMenu.mockResolvedValue({ ...details, heldBy: [] });
  await mount("/set-menus", client);
  const form = await fillNewSetMenu("Daily menu");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect.element(page.getByRole("tab", { name: "Set menu", exact: true })).toBeVisible();
  expect(location.pathname).toBe(dailyPath);
  expect(client.createMenu).toHaveBeenCalledExactlyOnceWith("Daily menu", {
    kind: "set_menu",
    names: {},
    setPrice: "14.00",
  });
});

it("keeps the creation form editable and names a duplicate beside the name field", async () => {
  const client = api();
  client.createMenu.mockRejectedValueOnce({ code: "menu.name_taken", params: { field: "name" } });
  await mount("/set-menus", client);
  const form = await fillNewSetMenu("Lunch");
  const save = form.getByRole("button", { name: "Save", exact: true });
  await save.click();
  await expect
    .element(form.getByRole("textbox", { name: /^Name/ }).first())
    .toHaveAccessibleDescription("Another menu or set menu already has this name.");
  await expect.element(save).toBeEnabled();
  expect(location.pathname).toBe("/set-menus");
});

const placement = { memberId: "placed", ref: { kind: "set_menu", menuId: "daily" } } as const;

function withSectionAndPlacement(structure: MenuStructure): MenuStructure {
  const section = { kind: "section", sectionId: "starters" } as const;
  return {
    ...structure,
    root: {
      ...structure.root,
      members: [
        { id: "placed", ref: placement.ref, position: 0 },
        { id: "first", ref: section, position: 1 },
      ],
    },
    nodes: [placement, { memberId: "first", ref: section, internalName: "Starters", children: [] }],
    includable: [{ id: "dinner", name: "Dinner", rootSectionId: "dinner-root" }],
  };
}

it("offers a set menu in another list even when the root already holds it", async () => {
  const client = api();
  const structure = await client.getMenuStructure("lunch");
  client.getMenuStructure.mockResolvedValue(withSectionAndPlacement(structure));
  await mount("/menus/menu/lunch/view/structure", client);
  const rootActions = page.getByRole("button", { name: "Actions: Lunch" });
  await rootActions.click();
  await expect
    .element(page.getByRole("button", { name: "Include a menu…", exact: true }))
    .toBeVisible();
  expect(page.getByRole("button", { name: "Set menu…", exact: true }).elements()).toHaveLength(0);
  await rootActions.click();
  await page.getByRole("button", { name: "Actions: Starters" }).click();
  await page.getByRole("button", { name: "Set menu…", exact: true }).click();
  await page.getByRole("combobox", { name: /Set menu/ }).click();
  await page.getByRole("option", { name: "Daily menu" }).click();
  expect(client.addSectionMember).not.toHaveBeenCalled();
  expect(client.saveMenuStructure).not.toHaveBeenCalled();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(client.saveMenuStructure).toHaveBeenCalledExactlyOnceWith(
    "lunch",
    expect.objectContaining({
      rows: [
        { id: "placed", ...placement.ref },
        expect.objectContaining({
          id: "first",
          kind: "section",
          sectionId: "starters",
          rows: [expect.objectContaining(placement.ref)],
        }),
      ],
    }),
  );
});

it("offers only unplaced set menus when the selected list already holds one", async () => {
  const client = api();
  const special = { ...daily, id: "special", name: "Special menu" };
  client.listMenus.mockResolvedValue([menu, daily, special]);
  const structure = withSectionAndPlacement(await client.getMenuStructure("lunch"));
  structure.placeableSetMenus = [
    { id: daily.id, name: daily.name },
    { id: special.id, name: special.name },
  ];
  client.getMenuStructure.mockResolvedValue(structure);
  await mount("/menus/menu/lunch/view/structure", client);
  await page.getByRole("button", { name: "Actions: Lunch" }).click();
  await page.getByRole("button", { name: "Set menu…", exact: true }).click();
  await page.getByRole("combobox", { name: /Set menu/ }).click();
  await expect.element(page.getByRole("option", { name: "Special menu" })).toBeVisible();
  expect(page.getByRole("option", { name: "Daily menu" }).elements()).toHaveLength(0);
});

it("opens a placed set menu from its row link and returns to the expanded section on Back", async () => {
  const client = api();
  const structure = withSectionAndPlacement(await client.getMenuStructure("lunch"));
  client.getMenuStructure.mockResolvedValue({
    ...structure,
    root: { ...structure.root, members: structure.root.members.slice(1) },
    nodes: [{ ...structure.nodes[1]!, children: [placement] }],
  });
  await mount("/menus/menu/lunch/view/structure", client);
  await page.getByRole("button", { name: "Show what is in Starters" }).click();
  const sectionPath = "/menus/menu/lunch/view/structure/section/first";
  const link = page.getByRole("link", { name: "Open: Daily menu", exact: true });
  await expect.element(link).toBeVisible();
  const row = link.element().closest("tr");
  expect(row?.textContent).toContain("€14.00");
  expect(row?.textContent).toContain("Set menu");
  await expect.element(link).toHaveAttribute("href", dailyPath);

  let dirty = true;
  const request = vi.fn<NavigationLeave["request"]>().mockResolvedValue("kept");
  const guard = new NavigationGuard(window, { isDirty: () => dirty, request });
  onTestFinished(() => guard.dispose());
  const push = vi.spyOn(history, "pushState");
  onTestFinished(() => push.mockRestore());
  await link.click();
  expect(request).toHaveBeenCalledOnce();
  expect(location.pathname).toBe(sectionPath);
  expect(push).not.toHaveBeenCalled();

  dirty = false;
  (link.element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  expect(location.pathname).toBe(dailyPath);
  expect(push).toHaveBeenCalledOnce();
  history.back();
  await vi.waitFor(() => expect(location.pathname).toBe(sectionPath));
  await expect.element(link).toBeVisible();
});

it("moves a set-menu placement into a section without editing the set menu", async () => {
  const client = api();
  const structure = await client.getMenuStructure("lunch");
  const before = withSectionAndPlacement(structure);
  const section = before.nodes[1]!;
  client.getMenuStructure.mockResolvedValue(before);
  client.saveMenuStructure.mockImplementationOnce(async () => {
    client.getMenuStructure.mockResolvedValue({
      ...before,
      root: { ...before.root, members: before.root.members.filter(({ id }) => id !== "placed") },
      nodes: [{ ...section, children: [placement] }],
    });
    return { dropped: [] };
  });
  await mount("/menus/menu/lunch/view/structure", client);
  const actions = page.getByRole("button", { name: "Actions: Daily menu" });
  await actions.click();
  await page.getByRole("button", { name: "Move to section…" }).click();
  await page.getByRole("combobox", { name: /Destination/ }).click();
  await page.getByRole("option", { name: "Starters" }).click();
  await page.getByRole("button", { name: "Move", exact: true }).click();
  expect(client.moveSectionMembersInto).not.toHaveBeenCalled();
  expect(client.saveMenuStructure).not.toHaveBeenCalled();
  await vi.waitFor(() => expect(actions.element().matches(":focus")).toBe(true));
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(client.saveMenuStructure).toHaveBeenCalledExactlyOnceWith(
    "lunch",
    expect.objectContaining({
      rows: [
        expect.objectContaining({
          id: "first",
          kind: "section",
          sectionId: "starters",
          rows: [{ id: "placed", ...placement.ref }],
        }),
      ],
    }),
  );
});

it("keeps the current selection when clicking a set menu in Select mode", async () => {
  const client = api();
  const structure = await client.getMenuStructure("lunch");
  client.getMenuStructure.mockResolvedValue(withSectionAndPlacement(structure));
  await mount("/menus/menu/lunch/view/structure", client);
  await page.getByRole("button", { name: "Select", exact: true }).click();
  const selected = page.getByRole("checkbox", { name: /Daily menu/ });
  await selected.click();
  await page.getByText("Daily menu", { exact: true }).click();
  expect(location.pathname).toBe("/menus/menu/lunch/view/structure");
  await page.getByText("Set menu", { exact: true }).click();
  expect(location.pathname).toBe("/menus/menu/lunch/view/structure");
  await expect.element(selected).toBeChecked();
});

it("removes the placement while leaving the set menu available to add", async () => {
  const client = api();
  const structure = await client.getMenuStructure("lunch");
  client.getMenuStructure.mockResolvedValue(withSectionAndPlacement(structure));
  client.saveMenuStructure.mockImplementationOnce(async () => {
    client.getMenuStructure.mockResolvedValue(structure);
    return { dropped: [] };
  });
  await mount("/menus/menu/lunch/view/structure", client);
  await page.getByRole("button", { name: "Actions: Daily menu" }).click();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  const rootActions = page.getByRole("button", { name: "Actions: Lunch" });
  await rootActions.click();
  await expect.element(page.getByRole("button", { name: "Set menu…", exact: true })).toBeVisible();
  expect(client.removeSectionMember).not.toHaveBeenCalled();
  expect(client.saveMenuStructure).not.toHaveBeenCalled();
  expect(page.getByRole("button", { name: "Actions: Daily menu" }).elements()).toHaveLength(0);
  await rootActions.click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(client.saveMenuStructure).toHaveBeenCalledExactlyOnceWith(
    "lunch",
    expect.objectContaining({
      rows: [expect.objectContaining({ id: "first", kind: "section", sectionId: "starters" })],
    }),
  );
});

it("uses the ordinary-menu choices for Include a menu", async () => {
  const client = api();
  const structure = await client.getMenuStructure("lunch");
  client.getMenuStructure.mockResolvedValue(withSectionAndPlacement(structure));
  await mount("/menus/menu/lunch/view/structure", client);
  await page.getByRole("button", { name: "Actions: Lunch" }).click();
  await page.getByRole("button", { name: "Include a menu…", exact: true }).click();
  await page.getByRole("combobox", { name: /Include a menu/ }).click();
  await expect.element(page.getByRole("option", { name: "Dinner" })).toBeVisible();
  expect(page.getByRole("option", { name: "Daily menu" }).elements()).toHaveLength(0);
});

it("shows the set menu guide from the editor in Help mode", async () => {
  onTestFinished(() => setHelpMode(false));
  await mount(dailyPath);
  await expect.element(page.getByRole("textbox", { name: /^Price per set menu/ })).toBeVisible();
  const help = page.getByRole("button", { name: "Help with set menus" });
  expect(help.elements()).toHaveLength(0);
  setHelpMode(true);
  await help.click();
  const link = page.getByRole("link", { name: "Set menus guide" });
  await expect.element(link).toBeVisible();
  expect(link.element().getAttribute("href")).toMatch(/\/products#set-menus$/);
});

async function startSetMenu(screen: MenusScreen) {
  await vi.waitFor(() =>
    expect(screen.shadowRoot!.querySelector('.header [data-test="add-menu"]')).toBeTruthy(),
  );
  screen.shadowRoot!.querySelector<HTMLElement>('.header [data-test="add-menu"]')!.click();
  await vi.waitFor(() =>
    expect(screen.shadowRoot!.querySelector("dashboard-set-menu-terms-form")).toBeTruthy(),
  );
  return screen.shadowRoot!.querySelector("dashboard-set-menu-terms-form")!;
}

it("closes the new set menu form when it is cancelled", async () => {
  const screen = await mount("/set-menus");
  const form = await startSetMenu(screen);
  await form.updateComplete;
  await userEvent.click(page.getByRole("button", { name: "Cancel" }));
  await vi.waitFor(() => {
    expect(screen.shadowRoot!.querySelector("dashboard-set-menu-terms-form")).toBeNull();
    expect(screen.shadowRoot!.activeElement).toBe(
      screen.shadowRoot!.querySelector('[data-test="add-menu"]'),
    );
  });
});

it("opens a created set menu and reports a failed re-read of the menus", async () => {
  const client = api();
  const screen = await mount("/set-menus", client);
  const form = await startSetMenu(screen);
  await form.updateComplete;
  client.listMenus.mockRejectedValue(new Error("Connection lost"));
  const change = (name: string, value: string) =>
    form
      .shadowRoot!.querySelector(`[name="${name}"]`)!
      .dispatchEvent(
        new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
      );
  change("name", "Daily menu");
  change("setPrice", "14.00");
  await form.updateComplete;
  form.shadowRoot!.querySelector<HTMLElement>('[data-test="save"]')!.click();
  await vi.waitFor(() => expect(client.createMenu).toHaveBeenCalledOnce());
  await vi.waitFor(() => expect(new URL(location.href).pathname).toBe(dailyPath));
  await vi.waitFor(() =>
    expect(screen.shadowRoot!.querySelector("[data-first-read-retry]")).toBeTruthy(),
  );
  const problem = screen.shadowRoot!.querySelector("[data-first-read-failed]")!;
  expect(problem.getAttribute("data-stage")).toBe("failed");
  expect(problem.querySelector("[data-danger-icon]")).not.toBeNull();
});

it("retries a set menu details read when the box cannot be reached", async () => {
  const client = api();
  client.readSetMenu.mockRejectedValueOnce({ code: "connection.failed" });
  await mount(dailyPath, client);

  const editor = page.getByRole("heading", { level: 1, name: "Daily menu" });
  await expect.element(editor).toBeVisible();
  const alert = page.getByRole("alert");
  await expect.element(alert).toBeVisible();
  expect(alert.element().textContent?.trim()).toBe("Can't reach the box.");
  expect(alert.element().closest("[data-first-read-failed]")?.getAttribute("data-stage")).toBe(
    "unreachable",
  );
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect.element(page.getByRole("heading", { name: "Name and price" })).toBeVisible();
  expect(client.readSetMenu.mock.calls).toEqual([["daily"], ["daily"]]);
  await expect.element(alert).not.toBeInTheDocument();
});

it("shows the saved name in the heading after the set menu's terms are saved", async () => {
  const client = api();
  const screen = await mount(dailyPath, client);
  const heading = page.getByRole("heading", { level: 1 });
  await expect.element(heading).toMatchTextContent("Daily menu");
  await page.getByRole("textbox", { name: "Name", exact: false }).first().fill("Weekday menu");
  client.listMenus.mockResolvedValue([menu, { ...daily, name: "Weekday menu" }]);
  const form = screen
    .shadowRoot!.querySelector("dashboard-set-menu-editor")!
    .shadowRoot!.querySelector("dashboard-set-menu-terms-form")!;
  await form.updateComplete;
  form.shadowRoot!.querySelector<HTMLElement>('[data-test="save"]')!.click();
  await vi.waitFor(() => expect(client.updateMenuDetails).toHaveBeenCalledOnce());
  await expect.element(heading).toMatchTextContent("Weekday menu");
  expect(heading.element().textContent).not.toContain("Daily menu");
});
