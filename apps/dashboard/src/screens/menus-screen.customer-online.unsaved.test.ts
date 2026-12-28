import { EMPTY_REQUIRED } from "@waitron/ui";
import { LiveData } from "@waitron/dashboard-kit";
import { LeaveController, registerIcons } from "@waitron/ui";
import { chooseFiles } from "@waitron/ui/src/test-helpers.js";
import { printEquipmentLabel } from "@waitron/ui/src/print-label.js";
import { LitElement, html } from "lit";
import { qrPngDataUrl } from "@waitron/shared/src/qr.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  checkedCustomerMenuPrint,
  DEFAULT_CUSTOMER_MENU_PRINT,
  type CustomerMenuAppearance,
  type CustomerMenuOnlineSettings,
  type CustomerMenuPrintPreferences,
  type CustomerMenuSettings,
  type CustomerMenuStyle,
  type GuestMember,
  isCustomerMenuAddress,
} from "@waitron/shared";
import type { DashboardApi } from "../api/client.js";
import type { MenuReadPart } from "../api/menu-api.js";
import { DASHBOARD_ICONS } from "../icons.js";
import { setLocale, t } from "../i18n/t.js";
import { useLocale } from "../testing/locale-setup.js";
import {
  cleanupWidgets,
  computedColour,
  dialogClosed,
  menuReadFixture,
  mountWidget,
} from "../widgets/test-helpers.js";
import "./menus-screen.js";

vi.mock("@waitron/ui/src/print-label.js", { spy: true });

registerIcons(DASHBOARD_ICONS);
useLocale("en");
beforeEach(() => page.viewport(1280, 800));
afterEach(cleanupWidgets);

class OnlineSettingsLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  api!: DashboardApi;
  canOpenCloudServices = true;

  override render() {
    return html`<dashboard-menus-screen
        .api=${this.api}
        .canOpenCloudServices=${this.canOpenCloudServices}
      ></dashboard-menus-screen>
      ${this.leave.render({
        heading: t("unsaved.heading"),
        message: t("unsaved.message"),
        keepLabel: t("unsaved.keep"),
        discardLabel: t("unsaved.discard"),
      })}`;
  }
}
customElements.define("online-settings-leave-app", OnlineSettingsLeaveApp);

const initial: CustomerMenuOnlineSettings = {
  enabled: false,
  address: "lunch",
  photos: "large",
  styleId: null,
};
const status = {
  state: "current",
  version: 1,
  hash: "a".repeat(64),
  clashes: 0,
  publishedAt: "2026-11-26T17:00:00.000Z",
};

async function open(
  save = vi.fn(async (_id: string, value: CustomerMenuOnlineSettings) => value),
  saved: CustomerMenuOnlineSettings | (() => Promise<CustomerMenuOnlineSettings>) = initial,
  cloud = vi.fn(async (): Promise<{ status: string; origin?: string }> => ({
    status: "unavailable",
  })),
  liveData?: LiveData,
  canOpenCloudServices = true,
  tag = "online-settings-leave-app",
  printMembers?: GuestMember[],
  menuId = "menu",
  savedPrint: CustomerMenuPrintPreferences = DEFAULT_CUSTOMER_MENU_PRINT,
) {
  let stored = typeof saved === "function" ? initial : saved;
  const styles: CustomerMenuStyle[] = [
    {
      id: "default",
      isDefault: true,
      name: "Default",
      appearance: { pageColor: "#fbf7ef" },
      affectedMenus: [{ id: "dinner", name: "Dinner" }],
    },
    {
      id: "terrace",
      isDefault: false,
      name: "Terrace",
      appearance: { pageColor: "#1f2928" },
      affectedMenus: [],
    },
  ];
  let print = savedPrint;
  const combined = ({ styleId, ...online }: CustomerMenuOnlineSettings): CustomerMenuSettings => ({
    styleId,
    online,
    print,
  });
  const saveCombined = vi.fn(async (id: string, value: CustomerMenuSettings) => {
    stored = await save(id, { ...value.online, styleId: value.styleId });
    print = value.print;
    return combined(stored);
  });
  const api = {
    listMenus: async () => [{ id: menuId, name: "Lunch menu", active: true }],
    listLibraryProducts: async () => [],
    listCategories: async () => [],
    getMenuSettings: async () => ({ defaultColor: null }),
    getContentLanguages: async () => ({ defaultLanguage: "en", languages: ["en"] }),
    getMenuStatuses: async () => ({ menu: status }),
    getMenuStatus: async () => status,
    getMenuStructure: async () => ({
      rootSectionId: "root",
      root: { id: "root", internalName: "Lunch", names: {}, image: null, color: null, members: [] },
      nodes: [],
      includable: [],
      includedBy: [],
    }),
    getMenuRead(id: string, parts: readonly MenuReadPart[]) {
      return menuReadFixture(this as unknown as DashboardApi, id, parts);
    },
    getCustomerSettings: async () => combined(typeof saved === "function" ? await saved() : stored),
    getCustomerMenuCloudStatus: cloud,
    liveData,
    saveCustomerSettings: saveCombined,
    getCustomerStyles: async () =>
      styles.map((style) =>
        style.isDefault
          ? {
              ...style,
              defaultMenus: stored.styleId === null ? [{ id: menuId, name: "Lunch menu" }] : [],
            }
          : style,
      ),
    saveCustomerStyle: async (
      _id: string,
      styleId: string,
      appearance: CustomerMenuAppearance,
      name?: string,
    ) => {
      if (name !== undefined) {
        const copy = { id: "white-terrace", isDefault: false, name, appearance, affectedMenus: [] };
        styles.push(copy);
        stored = { ...stored, styleId: copy.id };
        return copy;
      }
      const index = styles.findIndex(({ id }) => id === styleId);
      const style = { ...styles[index]!, appearance };
      styles[index] = style;
      return style;
    },
    manageCustomerStyle: async (_id: string, styleId: string, command: { action: string }) => {
      if (command.action !== "make-default") throw new Error("Unexpected write");
      for (const style of styles) style.isDefault = style.id === styleId;
      return [...styles];
    },
    getCustomerPreview: async (_id: string, _language: string, mode: string) => ({
      state: "published",
      appearance: styles.find(({ id, isDefault }) =>
        stored.styleId === null ? isDefault : id === stored.styleId,
      )?.appearance,
      menu: {
        name: "Lunch for guests",
        language: "en",
        languages: ["en"],
        members:
          mode === "print"
            ? (printMembers ??
              Array.from({ length: 40 }, (_, index) => ({
                kind: "product" as const,
                name: `Dish ${index + 1}`,
                description: "",
                image: null,
                price: { min: "5.00", max: "5.00" },
                unit: "",
                variants: [],
                modifiers: [],
                allergens: null,
                dietary: [],
              })))
            : [],
      },
    }),
  } as unknown as DashboardApi;
  history.replaceState(null, "", `/menus/menu/${menuId}/view/customer-menu`);
  const { el: app, host } = await mountWidget<OnlineSettingsLeaveApp>(tag, {
    api,
    canOpenCloudServices,
  });
  return { app, host, save, styles, saveCombined };
}

function openScreen(
  save?: Parameters<typeof open>[0],
  getSettings?: () => Promise<CustomerMenuOnlineSettings>,
) {
  return open(save, getSettings, undefined, undefined, true, "dashboard-menus-screen");
}

const online = () => page.getByRole("switch", { name: "Online", exact: true });
const address = () => page.getByRole("textbox", { name: "Address" });
const saveButton = () => page.getByRole("button", { name: "Save", exact: true });
const warning = () => page.getByText("Customers cannot open this page yet.");
const styleButton = () => page.getByRole("link", { name: "Change…", exact: true });
const styleDialog = () => page.getByRole("dialog", { name: "Customer menu style" });
const pageColor = () => page.getByRole("textbox", { name: "Page colour", exact: true });
function canvasColor(root: ShadowRoot) {
  const canvas = root
    .querySelector("dashboard-menu-online-preview")
    ?.shadowRoot?.querySelector("customer-menu-page")
    ?.shadowRoot?.querySelector("article");
  return canvas && getComputedStyle(canvas).backgroundColor;
}

it.each([false, true])(
  "commits a print-section drag only when the order changes (returned: %s)",
  async (returned) => {
    const starters = "00000000-0000-4000-8000-000000000001";
    const drinks = "00000000-0000-4000-8000-000000000002";
    const { saveCombined } = await open(
      undefined,
      undefined,
      undefined,
      undefined,
      true,
      undefined,
      [
        { kind: "section", printSectionId: starters, name: "Starters", members: [] },
        { kind: "section", printSectionId: drinks, name: "Drinks", members: [] },
      ],
    );
    await page.getByRole("radio", { name: "Print", exact: true }).click();
    const grip = page.getByRole("button", { name: "Reorder: Starters" });
    const target = page.getByRole("checkbox", { name: "Drinks", exact: true });
    await expect.element(grip).toBeVisible();
    const pointer = { bubbles: true, pointerId: 1 };
    const center = (control: Element) => {
      const bounds = control.closest("tr")!.getBoundingClientRect();
      return bounds.top + bounds.height / 2;
    };
    const move = (clientY: number) => {
      document.dispatchEvent(new PointerEvent("pointermove", { ...pointer, clientY }));
    };
    const sections = grip.element().closest("table")!;
    const firstSection = () => sections.querySelector("tbody tr")?.textContent;
    const printChoices = vi.fn();
    (sections.getRootNode() as ShadowRoot).host.addEventListener("print-choices", printChoices);
    const start = center(grip.element());
    grip.element().dispatchEvent(new PointerEvent("pointerdown", pointer));
    move(center(target.element()));
    await expect.poll(firstSection).toContain("Drinks");
    if (returned) move(start);
    await expect.element(saveButton()).toBeDisabled();
    document.dispatchEvent(new PointerEvent("pointerup", pointer));
    if (returned) {
      await expect.poll(firstSection).toContain("Starters");
      await expect.element(saveButton()).toBeDisabled();
      expect(printChoices).not.toHaveBeenCalled();
      return;
    }
    await expect.element(saveButton()).toBeEnabled();
    expect(printChoices).toHaveBeenCalledTimes(1);
    await saveButton().click();
    await expect.element(saveButton()).toBeDisabled();
    expect(saveCombined.mock.calls[0]?.[1].print.sections).toEqual([drinks, starters]);
  },
);

it("saves the new print order and keeps the unticked section and its page break after reopening", async () => {
  const starters = "00000000-0000-4000-8000-000000000001";
  const drinks = "00000000-0000-4000-8000-000000000002";
  const printMenu = "00000000-0000-4000-8000-000000000003";
  const { saveCombined } = await open(
    undefined,
    undefined,
    undefined,
    undefined,
    true,
    undefined,
    [
      { kind: "section", printSectionId: starters, name: "Starters", members: [] },
      { kind: "section", printSectionId: drinks, name: "Drinks", members: [] },
      {
        kind: "section",
        printSectionId: printMenu,
        name: "Fuera de secciones",
        members: [],
      },
    ],
    printMenu,
  );
  await page.getByRole("radio", { name: "Print", exact: true }).click();
  const handle = page.getByRole("button", { name: "Reorder: Starters" });
  await expect.element(handle, { timeout: 2000 }).toBeVisible();
  await expect
    .element(page.getByRole("checkbox", { name: "Outside sections", exact: true }), {
      timeout: 2000,
    })
    .toBeChecked();
  const grip = handle.element() as HTMLButtonElement;
  grip.focus();
  await userEvent.keyboard("{ArrowDown}");
  await vi.waitFor(() => expect((grip.getRootNode() as ShadowRoot).activeElement).toBe(grip));
  const includeDrinks = page.getByRole("checkbox", { name: "Drinks", exact: true });
  const breakBeforeDrinks = page.getByRole("checkbox", { name: "New page: Drinks" });
  await breakBeforeDrinks.click();
  await includeDrinks.click();
  await expect.element(breakBeforeDrinks).toBeDisabled();
  await saveButton().click();
  await vi.waitFor(() =>
    expect(saveCombined).toHaveBeenCalledExactlyOnceWith(printMenu, {
      styleId: null,
      online: { enabled: false, address: "lunch", photos: "large" },
      print: {
        ...DEFAULT_CUSTOMER_MENU_PRINT,
        sections: [printMenu, drinks, starters],
        excludedSections: [drinks],
        pageBreakSections: [drinks],
      },
    }),
  );
  await expect.element(saveButton()).toBeDisabled();
  await page.getByRole("radio", { name: "Online", exact: true }).click();
  await page.getByRole("radio", { name: "Print", exact: true }).click();
  await expect.element(includeDrinks).not.toBeChecked();
  await expect.element(breakBeforeDrinks).toBeDisabled();
  await expect.element(breakBeforeDrinks).toBeChecked();
  await includeDrinks.click();
  await expect.element(breakBeforeDrinks).toBeEnabled();
  await expect.element(breakBeforeDrinks).toBeChecked();
});

it("disables Save when the manager restores the original print selection", async () => {
  await open(undefined, undefined, undefined, undefined, true, undefined, [
    {
      kind: "section",
      printSectionId: "00000000-0000-4000-8000-000000000001",
      name: "Drinks",
      members: [],
    },
  ]);
  await page.getByRole("radio", { name: "Print", exact: true }).click();
  const include = page.getByRole("checkbox", { name: "Drinks", exact: true });
  await expect.element(include).toBeChecked();
  await expect.element(saveButton()).toBeDisabled();
  await include.click();
  await expect.element(saveButton()).toBeEnabled();
  await include.click();
  await expect.element(saveButton()).toBeDisabled();
});

it("saves the layout and keeps the side panel tick across layout changes", async () => {
  const id = "00000000-0000-4000-8000-000000000001";
  const { app, saveCombined } = await open(
    undefined,
    undefined,
    undefined,
    undefined,
    true,
    undefined,
    [{ kind: "section", printSectionId: id, name: "Drinks", members: [] }],
  );
  await page.getByRole("radio", { name: "Print", exact: true }).click();
  const layout = page.getByRole("group", { name: "Layout", exact: true });
  const one = layout.getByRole("button", { name: "One column", exact: true });
  const side = layout.getByRole("button", { name: "Side panel", exact: true });
  const priceList = layout.getByRole("button", { name: "Price list", exact: true });
  const panel = page.getByRole("checkbox", { name: "Side panel: Drinks", exact: true });
  await expect.element(one).toHaveAttribute("aria-pressed", "true");
  const diagrams = [...layout.element().querySelectorAll(".layout-diagram")];
  expect(diagrams).toHaveLength(5);
  for (const diagram of diagrams)
    expect(diagram.getBoundingClientRect().height).toBeGreaterThan(20);
  await side.click();
  await expect.element(saveButton()).toBeEnabled();
  await panel.click();
  await priceList.click();
  await expect.element(panel).not.toBeInTheDocument();
  await side.click();
  await expect.element(panel).toBeChecked();
  const include = page.getByRole("checkbox", { name: "Drinks", exact: true });
  const handle = page.getByRole("button", { name: /reorder: drinks/i });
  const firstLine = include.element().closest("label")!.getBoundingClientRect();
  const grip = handle.element().getBoundingClientRect();
  expect(Math.abs(grip.top + grip.height / 2 - firstLine.top - firstLine.height / 2)).toBeLessThan(
    2,
  );
  await include.click();
  await expect.element(panel).toBeDisabled();
  await include.click();
  await priceList.click();
  await saveButton().click();
  await expect.element(saveButton()).toBeDisabled();
  expect(saveCombined).toHaveBeenCalledExactlyOnceWith("menu", {
    styleId: null,
    online: { enabled: false, address: "lunch", photos: "large" },
    print: expect.objectContaining({
      layout: "price-list",
      sections: [id],
      sidePanelSections: [id],
    }),
  });
  await side.click();
  await panel.click();
  await expect.element(saveButton()).toBeEnabled();
  await discardTabChanges(app);
  await expect.element(priceList).toHaveAttribute("aria-pressed", "true");
  await side.click();
  await expect.element(panel).toBeChecked();
});

it("draws the selected and unselected paper choices in bold", async () => {
  await open();
  await page.getByRole("radio", { name: t("customer_menu.print"), exact: true }).click();
  const paper = page.getByRole("radiogroup", { name: t("customer_menu.print_paper") });
  const selected = paper.getByRole("radio", { checked: true }).element();
  const unselected = paper.getByRole("radio", { name: "A5", checked: false }).element();
  const selectedStyle = getComputedStyle(selected);
  const bold = selectedStyle.getPropertyValue("--wt-font-weight-bold").trim();
  expect([selectedStyle.fontWeight, getComputedStyle(unselected).fontWeight]).toEqual([bold, bold]);
});

it.each(["en", "es"] as const)(
  "fits whole words in the print layout tiles in %s",
  async (locale) => {
    setLocale(locale);
    await open();
    await page.getByRole("radio", { name: t("customer_menu.print"), exact: true }).click();
    const layouts = page.getByRole("group", { name: t("customer_menu.print_layout"), exact: true });
    const label = layouts
      .element()
      .querySelector('[data-layout="two-columns"]')!
      .shadowRoot!.querySelector("[part=label]")!;
    const word = t("customer_menu.print_two-columns").split(" ").at(-1)!;
    const range = document.createRange();
    const text = [...label.childNodes].find((node) => node.textContent?.includes(word))!;
    range.setStart(text, text.textContent!.indexOf(word));
    range.setEnd(text, text.textContent!.length);
    expect(range.getClientRects()).toHaveLength(1);
    const twoColumns = layouts.getByRole("button", { name: t("customer_menu.print_two-columns") });
    await twoColumns.click();
    await expect.element(twoColumns).toHaveAttribute("aria-pressed", "true");
    expect(range.getClientRects()).toHaveLength(1);
  },
);

it("drops a deleted section's side panel tick when saving another section's page break", async () => {
  const drinks = "00000000-0000-4000-8000-000000000001";
  const deleted = "00000000-0000-4000-8000-000000000009";
  const { saveCombined } = await open(
    undefined,
    undefined,
    undefined,
    undefined,
    true,
    undefined,
    [{ kind: "section", printSectionId: drinks, name: "Drinks", members: [] }],
    "menu",
    {
      ...DEFAULT_CUSTOMER_MENU_PRINT,
      layout: "side-panel",
      sections: [deleted, drinks],
      sidePanelSections: [deleted, drinks],
    },
  );
  await page.getByRole("radio", { name: "Print", exact: true }).click();
  await page.getByRole("checkbox", { name: "New page: Drinks", exact: true }).click();
  await saveButton().click();
  await expect.element(saveButton()).toBeDisabled();
  const saved = checkedCustomerMenuPrint(saveCombined.mock.calls[0]![1].print);
  expect(saved?.sidePanelSections).toEqual([drinks]);
  expect(saved?.pageBreakSections).toEqual([drinks]);
});

it("keeps the Print and Online drafts through a switch and saves them together", async () => {
  const { app, saveCombined } = await open();
  const group = page.getByRole("radiogroup", { name: "Customer menu view" });
  await expect
    .element(group.getByRole("radio", { name: "Print", exact: true }), { timeout: 2000 })
    .toBeVisible();
  await group.getByRole("radio", { name: "Print", exact: true }).click();
  await page.getByRole("radio", { name: "A5", exact: true }).click();
  const icons = page.getByRole("radio", { name: "Icons and key", exact: true });
  await expect.element(icons).toBeVisible();
  const allergens = page.getByRole("radiogroup", { name: "Allergens", exact: true }).element();
  const label = (allergens.getRootNode() as ShadowRoot).querySelector("[part=label]")!;
  expect(label.getBoundingClientRect().bottom).toBeLessThan(allergens.getBoundingClientRect().top);
  await group.getByRole("radio", { name: "Online", exact: true }).click();
  await online().click();
  await styleButton().click();
  const dialog = styleDialog();
  await page.getByRole("radio", { name: "Paper", exact: true }).click({ timeout: 2000 });
  const screen = app.shadowRoot!.querySelector("dashboard-menus-screen")!.shadowRoot!;
  const paper = screen
    .querySelector("dashboard-menu-customer-style-dialog")!
    .shadowRoot!.querySelector("dashboard-menu-online-preview")!.shadowRoot!;
  await expect
    .poll(() =>
      paper
        .querySelector("iframe")
        ?.contentDocument?.querySelector("main")
        ?.style.getPropertyValue("--paper-width"),
    )
    .toBe("148mm");
  await userEvent.keyboard("{Escape}");
  await expect.element(dialog).not.toBeInTheDocument();
  await group.getByRole("radio", { name: "Print", exact: true }).click();
  await expect.element(page.getByRole("radio", { name: "A5", exact: true })).toBeChecked();
  await saveButton().click();
  await vi.waitFor(() =>
    expect(saveCombined).toHaveBeenCalledExactlyOnceWith("menu", {
      styleId: null,
      online: { enabled: true, address: "lunch", photos: "large" },
      print: { ...DEFAULT_CUSTOMER_MENU_PRINT, paper: "a5" },
    }),
  );
  await expect.element(saveButton()).toBeDisabled();
  const printButton = page.getByRole("button", { name: "Print or save as PDF" });
  await expect.element(printButton).toBeEnabled();
  expect((printButton.element().getRootNode() as ShadowRoot).host).toHaveAttribute(
    "variant",
    "secondary",
  );
  const language = page
    .getByRole("combobox", { name: "Language" })
    .element()
    .getBoundingClientRect();
  const printRect = printButton.element().getBoundingClientRect();
  const printStyle = getComputedStyle(printButton.element());
  expect(parseFloat(printStyle.paddingInlineStart)).toBe(
    parseFloat(printStyle.getPropertyValue("--wt-space-4")),
  );
  expect(printRect.left - language.right).toBeGreaterThanOrEqual(0);
  expect(printRect.left - language.right).toBeLessThan(24);
  expect(printRect.top).toBeLessThan(language.bottom);
  const frame = app
    .shadowRoot!.querySelector("dashboard-menus-screen")!
    .shadowRoot!.querySelector("dashboard-menu-online-preview")!
    .shadowRoot!.querySelector("iframe")!;
  expect(frame.contentDocument!.querySelector("h1")!.textContent).toBe("Lunch for guests");
  const print = vi.spyOn(frame.contentWindow!, "print").mockImplementation(() => {});
  const parentPrint = vi.spyOn(window, "print").mockImplementation(() => {});
  try {
    document.addEventListener("wt-open-on-phone", (event) => event.preventDefault(), {
      once: true,
    });
    await printButton.click();
    expect(print).not.toHaveBeenCalled();
    await printButton.click();
    expect(print).toHaveBeenCalledOnce();
    expect(parentPrint).not.toHaveBeenCalled();
  } finally {
    print.mockRestore();
    parentPrint.mockRestore();
  }
});

it("fits a whole printed sheet above Save and turns pages from the desk", async () => {
  const { app } = await open();
  await page.getByRole("radio", { name: "Print", exact: true }).click();
  await expect.element(page.getByRole("button", { name: "Print or save as PDF" })).toBeEnabled();
  const root = app.shadowRoot!.querySelector("dashboard-menus-screen")!.shadowRoot!;
  const preview = root.querySelector("dashboard-menu-online-preview")!.shadowRoot!;
  const frame = preview.querySelector("iframe")!;
  const desk = page.getByRole("region", { name: "Print preview" });
  expect(desk.query()).not.toBeNull();
  const viewport = frame.parentElement!;
  const sheets = await vi.waitFor(() => {
    const rendered = [...frame.contentDocument!.querySelectorAll<HTMLElement>(".sheet")];
    expect(rendered.length).toBeGreaterThan(1);
    return rendered;
  });
  const position = page.getByText(`Page 1 of ${sheets.length}`, { exact: true });
  await expect.element(position).toBeVisible();
  await vi.waitFor(() => {
    const visible = viewport.getBoundingClientRect();
    const first = sheets[0]!.getBoundingClientRect();
    const scale = frame.getBoundingClientRect().width / frame.offsetWidth;
    expect(visible.height).toBeCloseTo(first.height * scale, 0);
    expect(visible.bottom).toBeLessThan(saveButton().element().getBoundingClientRect().top);
  });
  (desk.element() as HTMLElement).focus();
  await userEvent.keyboard("{ArrowLeft}");
  await expect.element(position).toBeVisible();
  await userEvent.keyboard("{ArrowRight}");
  await expect.element(page.getByText(`Page 2 of ${sheets.length}`, { exact: true })).toBeVisible();
  const second = sheets[1]!;
  await vi.waitFor(() => {
    const frameBox = frame.getBoundingClientRect();
    const scale = frameBox.width / frame.offsetWidth;
    expect(frameBox.top + second.offsetTop * scale).toBeCloseTo(
      viewport.getBoundingClientRect().top,
      0,
    );
  });
  await page.getByRole("button", { name: "Previous page" }).click();
  await expect.element(position).toBeVisible();
  expect(preview.activeElement).toBe(desk.element());
});

it("previews the default style draft and updates the tab after Save style", async () => {
  const { app } = await open();
  await expect.element(page.getByText("Default", { exact: true }), { timeout: 2000 }).toBeVisible();
  await styleButton().click();
  const dialog = styleDialog();
  const screen = app.shadowRoot!.querySelector("dashboard-menus-screen")!.shadowRoot!;
  const editor = screen.querySelector("dashboard-menu-customer-style-dialog")!.shadowRoot!;
  const save = page.getByRole("button", { name: "Save style", exact: true });
  await expect.element(dialog).toBeVisible();
  await expect
    .element(page.getByText("1 field is not valid."), { timeout: 1500 })
    .not.toBeInTheDocument();
  await expect
    .poll(() => {
      const menu = editor
        .querySelector("dashboard-menu-online-preview")
        ?.shadowRoot?.querySelector("customer-menu-page");
      return (
        menu &&
        menu.getBoundingClientRect().right - menu.parentElement!.getBoundingClientRect().right
      );
    })
    .toBeLessThanOrEqual(1);
  await expect
    .element(page.getByText("Saving also changes Dinner.", { exact: true }))
    .toBeVisible();
  await expect.element(save).toBeDisabled();
  await pageColor().fill("#ffffff");
  await expect.poll(() => canvasColor(editor)).toBe("rgb(255, 255, 255)");
  const warningStatus = editor
    .querySelector('wt-input[name="textColor"]')!
    .closest("div")!
    .querySelector('[role="status"]');
  expect(warningStatus).not.toBeNull();
  await page.getByRole("textbox", { name: "Text colour", exact: true }).fill("#eeeeee");
  const contrast = page.getByText("Text and page colours may be hard to read together.");
  await expect.element(contrast).toBeVisible();
  expect(warningStatus?.contains(contrast.element())).toBe(true);
  expect(contrast.element().closest("p")?.querySelector("wt-icon")?.getAttribute("name")).toBe(
    "warning",
  );
  await expect.element(save).toBeEnabled();
  await save.click();
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.poll(() => canvasColor(screen)).toBe("rgb(255, 255, 255)");
  await styleButton().click();
  await expect.element(pageColor()).toHaveValue("#ffffff");
});

it("scopes Escape and Discard to the style draft and keeps the staged Online settings", async () => {
  const { app } = await open();
  await address().fill("lunch-today");
  await styleButton().click();
  await pageColor().fill("#ffffff");
  await userEvent.keyboard("{Escape}");
  const question = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await vi.waitFor(() => expect(question.open).toBe(true));
  question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await expect.element(styleDialog()).not.toBeInTheDocument();
  await expect.element(address()).toHaveValue("lunch-today");
  await address().fill("lunch");
  expect(app.leave.coordinator.isDirty()).toBe(false);
  await styleButton().click();
  await expect.element(pageColor()).toHaveValue("#fbf7ef");
  const screen = app.shadowRoot!.querySelector("dashboard-menus-screen")!.shadowRoot!;
  const editor = screen.querySelector("dashboard-menu-customer-style-dialog")!.shadowRoot!;
  await page.elementLocator(editor.querySelector("wt-button[slot=cancel]")!).click();
  await expect.element(styleDialog()).not.toBeInTheDocument();
});

it("discards a font that finishes loading after the style editor closes", async () => {
  const bytes = await (
    await fetch(new URL("../assets/google-sans-medium-latin.woff2", import.meta.url))
  ).arrayBuffer();
  const ready = gate<void>();
  const load = FontFace.prototype.load;
  const loadFont = vi.spyOn(FontFace.prototype, "load").mockImplementationOnce(async function (
    this: FontFace,
  ) {
    await ready.promise;
    return load.call(this);
  });
  try {
    const { app } = await open();
    await styleButton().click();
    await expect.element(styleDialog()).toBeVisible();
    const screen = app.shadowRoot!.querySelector("dashboard-menus-screen")!.shadowRoot!;
    const editor = screen.querySelector("dashboard-menu-customer-style-dialog")!.shadowRoot!;
    chooseFiles(
      editor.querySelector("wt-file-input[name=headingFontFile]")!,
      new File([bytes], "Menu.woff2", { type: "font/woff2" }),
    );
    await expect.poll(() => loadFont.mock.calls.length).toBe(1);
    const closed = dialogClosed(editor.querySelector("wt-modal")!);
    await page.elementLocator(editor.querySelector("wt-button[slot=cancel]")!).click();
    await closed;
    ready.resolve();
    await loadFont.mock.results[0]!.value;
    expect(app.leave.coordinator.isDirty()).toBe(false);
  } finally {
    ready.resolve();
    loadFont.mockRestore();
  }
});

it("saves the staged switch and keeps the public access notice visible after saving On", async () => {
  const { app, save } = await open();
  await expect.element(warning()).toBeVisible();
  await expect.element(saveButton()).toBeDisabled();
  await online().click();
  expect(save).not.toHaveBeenCalled();
  await saveButton().click();
  await expect.element(saveButton()).toBeDisabled();
  await expect.element(online()).toBeChecked();
  await expect.element(warning()).toBeVisible();
  expect(save).toHaveBeenCalledExactlyOnceWith("menu", { ...initial, enabled: true });
  expect(app.leave.coordinator.isDirty()).toBe(false);
});

it("saves without a live-link warning on an unavailable box and keeps an address refusal in the draft", async () => {
  const { app, save } = await open(
    vi.fn(async () => {
      throw { code: "customer_menu.address_taken", params: { field: "address" } };
    }),
    { ...initial, enabled: true },
  );
  await address().fill("dinner");
  await saveButton().click();
  expect(save).toHaveBeenCalledOnce();
  await expect.element(address()).toHaveAttribute("aria-invalid", "true");
  await expect.element(address()).toHaveValue("dinner");
  await expect.element(saveButton()).toBeEnabled();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  const question = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await vi.waitFor(() => expect(question.open).toBe(true));
  question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await expect.element(address()).toHaveValue("lunch");
  await expect.element(saveButton()).toBeDisabled();
  expect(app.leave.coordinator.isDirty()).toBe(false);
});

it("focuses the invalid address after Save and lets the manager correct it", async () => {
  const { save } = await open();
  await address().fill("Lunch!");
  await expect.element(address()).not.toHaveAttribute("aria-invalid", "true");
  await saveButton().click();
  await expect.element(address()).toHaveAttribute("aria-invalid", "true");
  const field = address().element();
  expect((field.getRootNode() as ShadowRoot).activeElement).toBe(field);
  await expect.element(saveButton()).toBeDisabled();
  expect(save).not.toHaveBeenCalled();
  await address().fill("lunch-today");
  await expect.element(address()).not.toHaveAttribute("aria-invalid", "true");
  await expect.element(saveButton()).toBeEnabled();
});

it.each(["en", "es", "ca-ES", "ca-ES-valencia", "gl-ES"])(
  "shows a valid example address in %s",
  async (locale) => {
    const english = t("customer_menu.address_example");
    setLocale(locale);
    const example = t("customer_menu.address_example");
    if (locale !== "en") expect(example).not.toBe(english);
    await open();
    const field = page.getByRole("textbox", { name: t("customer_menu.address") });
    await expect.element(field).toHaveAttribute("placeholder", example);
    const word = example.slice(example.lastIndexOf(" ") + 1);
    expect(isCustomerMenuAddress(word)).toBe(true);
  },
);

it.each(["ca-ES", "ca-ES-valencia"])("labels the QR download in %s", async (locale) => {
  setLocale(locale);
  const cloud = vi.fn(async () => ({ status: "ready", origin: "https://cafe.example.test" }));
  await open(undefined, { ...initial, enabled: true }, cloud);
  const accessibleName = t("customer_menu.download_qr");
  const download = page.getByRole("button", { name: accessibleName });
  await expect.element(download).toBeEnabled();
  const button = (download.element().getRootNode() as ShadowRoot).host;
  expect(button.textContent?.trim()).toBe(accessibleName.split(" ")[0]);
});

it("keeps the draft while switching between Settings and Preview on a phone", async () => {
  await page.viewport(390, 800);
  try {
    const { app, save } = await open();
    const settingsView = page.getByRole("radio", { name: "Settings", exact: true });
    const previewView = page.getByRole("radio", { name: "Preview", exact: true });
    await settingsView.click();
    await address().fill("lunch-today");
    await previewView.click();
    await expect.element(page.getByRole("heading", { name: "Lunch for guests" })).toBeVisible();
    await vi.waitFor(() => expect(address().query()).toBeNull());
    expect(saveButton().query()).toBeNull();
    await settingsView.click();
    await expect.element(address()).toHaveValue("lunch-today");
    expect(app.leave.coordinator.isDirty()).toBe(true);
    expect(save).not.toHaveBeenCalled();
  } finally {
    await page.viewport(1280, 720);
  }
});

it("uses the Valencian Print and Save verbs on the PDF action", async () => {
  setLocale("ca-ES-valencia");
  await open();
  await page.getByRole("radio", { name: t("customer_menu.print"), exact: true }).click();
  const name = t("customer_menu.print_action");
  await expect.element(page.getByRole("button", { name, exact: true })).toBeVisible();
  expect(name).toContain(t("equipment.print"));
  expect(name).toContain(t("action.save").toLowerCase());
});

it("keeps Print settings while showing only the chosen panel on a phone", async () => {
  await page.viewport(390, 800);
  try {
    const { app } = await open();
    await page.getByRole("radio", { name: "Print", exact: true }).click();
    await page.getByRole("radio", { name: "A5", exact: true }).click();
    const print = page.getByRole("button", { name: "Print or save as PDF" });
    expect(print.query()).toBeNull();
    await page.getByRole("radio", { name: "Preview", exact: true }).click();
    await expect.element(print).toBeEnabled();
    expect(page.getByRole("radio", { name: "A5", exact: true }).query()).toBeNull();
    expect(saveButton().query()).not.toBeNull();
    await expect.element(saveButton()).toBeEnabled();
    expect(styleButton().query()).toBeNull();
    const bar = saveButton().element().getBoundingClientRect();
    expect(window.innerHeight - bar.bottom).toBeLessThan(45);
    const language = page.getByRole("combobox", { name: "Language" }).element();
    expect(language.getBoundingClientRect().bottom).toBeLessThan(
      print.element().getBoundingClientRect().top,
    );
    const frame = app
      .shadowRoot!.querySelector("dashboard-menus-screen")!
      .shadowRoot!.querySelector("dashboard-menu-online-preview")!
      .shadowRoot!.querySelector("iframe")!;
    const sheets = await vi.waitFor(() => {
      const rendered = frame.contentDocument!.querySelectorAll<HTMLElement>(".sheet");
      expect(rendered.length).toBeGreaterThan(1);
      return rendered;
    });
    const frameBounds = await vi.waitFor(() => {
      const bounds = frame.getBoundingClientRect();
      expect(bounds.width).toBeGreaterThan(300);
      return bounds;
    });
    window.scrollBy(
      0,
      frameBounds.top + (sheets[1]!.offsetTop * frameBounds.width) / frame.offsetWidth + 3,
    );
    await expect
      .element(page.getByText(`Page 2 of ${sheets.length}`, { exact: true }), { timeout: 1500 })
      .toBeVisible();
    window.scrollTo(0, 0);
    await page.getByRole("radio", { name: "Settings", exact: true }).click();
    await expect.element(page.getByRole("radio", { name: "A5", exact: true })).toBeChecked();
    await expect.element(saveButton()).toBeEnabled();
  } finally {
    window.scrollTo(0, 0);
    await page.viewport(1280, 720);
  }
});

it("keeps Spanish photo choices on one line beside the preview", async () => {
  await page.viewport(900, 800);
  setLocale("es");
  const { host } = await open();
  host.style.setProperty("--wt-font-size-sm", "20px");
  host.style.setProperty("--wt-font-family", "monospace");
  for (const size of ["none", "small", "large"] as const) {
    const name = t(`customer_menu.photos_${size}`);
    const choice = page.getByRole("radio", {
      name,
      exact: true,
    });
    await expect.element(choice).toBeVisible();
    await vi.waitFor(() => {
      const button = choice.element();
      const text = document.createRange();
      text.selectNodeContents(button);
      const tops = Array.from(text.getClientRects())
        .filter((rect) => rect.width > 0)
        .map((rect) => rect.top);
      expect(new Set(tops).size, name).toBe(1);
      const group = (button.getRootNode() as ShadowRoot).host;
      expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(
        group.parentElement!.getBoundingClientRect().right + 1,
      );
    });
  }
});

it("fits the public host beside the address text", async () => {
  await open(
    undefined,
    { ...initial, enabled: true },
    vi.fn(async () => ({ status: "ready", origin: "https://casa-delgado.menu.example" })),
  );
  const host = page.getByText("casa-delgado.menu.example/menu/", { exact: true });
  await expect.element(host).toBeVisible();
  const input = address().element();
  const bounds = input.getBoundingClientRect();
  const style = getComputedStyle(input);
  const top = Number.parseFloat(style.paddingTop);
  const bottom = Number.parseFloat(style.paddingBottom);
  const contentMiddle = bounds.top + (bounds.height + top - bottom) / 2;
  const range = document.createRange();
  range.selectNodeContents(host.element());
  const lines = Array.from(range.getClientRects()).filter(({ width }) => width > 0);
  expect(new Set(lines.map(({ top }) => top)).size).toBe(1);
  const line = lines[0]!;
  expect(Math.abs(line.top + line.height / 2 - contentMiddle)).toBeLessThan(3);
});

it.each(["en", "es", "ca-ES", "ca-ES-valencia", "gl-ES"])(
  "reports a pending address without a connection diagnosis in %s",
  async (locale) => {
    setLocale(locale);
    await open(
      undefined,
      { ...initial, enabled: true },
      vi.fn(async () => ({ status: "waiting" })),
    );
    const link = page.getByRole("link", { name: t("nav.cloud"), exact: true });
    await expect.element(link).toHaveAttribute("href", "/cloud");
    expect(link.element().closest("p")?.textContent).toMatch(/^[^.]+ \([^)]+\)\.$/);
  },
);

it("explains why links are withheld and how to turn remote access back on", async () => {
  await open(
    undefined,
    { ...initial, enabled: true },
    vi.fn(async () => ({ status: "remote_off" })),
  );
  const reason = page.getByText("Remote access is off. Turn it on in Cloud services.");
  await expect.element(reason).toBeVisible();
  const link = page.getByRole("link", { name: "Cloud services", exact: true });
  await expect.element(link).toHaveAttribute("href", "/cloud");
  const toggle = (online().element().getRootNode() as ShadowRoot).host;
  expect(toggle.closest(".online-card")).toContainElement(link.element());
  await expect.element(page.getByRole("button", { name: "Copy link" })).not.toBeInTheDocument();
  await expect.element(address()).toBeEnabled();
});

it("keeps the reason without sending menu-only staff to Cloud services", async () => {
  await open(
    undefined,
    { ...initial, enabled: true },
    vi.fn(async () => ({ status: "remote_off" })),
    undefined,
    false,
  );
  await expect
    .element(page.getByText("Remote access is off. Turn it on in Cloud services."))
    .toBeVisible();
  expect(page.getByRole("link", { name: "Cloud services", exact: true }).query()).toBeNull();
});

it("retries a failed sharing status read without losing the address draft", async () => {
  const cloud = vi.fn(async () => ({ status: "ready", origin: "https://cafe.example.test" }));
  cloud.mockRejectedValueOnce({ code: "connection.failed" });
  await open(undefined, { ...initial, enabled: true }, cloud);
  await expect.element(page.getByText("Can't reach the box.")).toBeVisible();
  await address().fill("dinner");
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect.element(page.getByRole("button", { name: "Copy link" })).toBeVisible();
  await expect.element(address()).toHaveValue("dinner");
});

it.each([
  ["rename", "ready"],
  ["turn off", "ready"],
  ["rename", "loading"],
] as const)(
  "asks before %s with sharing %s and keeps the saved address after Stop or a refusal",
  async (action, status) => {
    const save = vi.fn(async () => {
      throw { code: "customer_menu.address_taken", params: { field: "address" } };
    });
    const ready = { status: "ready", origin: "https://cafe.example.test" };
    let settleStatus!: (value: typeof ready) => void;
    const answer = new Promise<typeof ready>((resolve) => {
      settleStatus = resolve;
    });
    if (status === "ready") settleStatus(ready);
    await open(
      save,
      { ...initial, enabled: true },
      vi.fn(() => answer),
    );
    if (action === "rename") await address().fill("dinner");
    else await online().click();
    await saveButton().click();
    const confirm = page.getByRole("dialog", {
      name: action === "rename" ? "Change the live menu link?" : "Take this menu offline?",
    });
    await expect
      .element(confirm.getByText("Existing links and printed QR codes will stop working."))
      .toBeVisible();
    expect(save).not.toHaveBeenCalled();
    await page.getByRole("button", { name: "Stop", exact: true }).click();
    await expect.element(confirm).not.toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
    await saveButton().click();
    const confirmSave = page.getByRole("button", { name: "Save", exact: true }).last();
    await expect.element(confirmSave).toBeVisible();
    expect((confirmSave.element().getRootNode() as ShadowRoot).host).toHaveAttribute(
      "variant",
      "danger",
    );
    await confirmSave.click();
    await expect.element(confirm).not.toBeInTheDocument();
    expect(save).toHaveBeenCalledExactlyOnceWith("menu", {
      ...initial,
      ...(action === "rename" ? { enabled: true, address: "dinner" } : { enabled: false }),
    });
    settleStatus(ready);
    await expect
      .element(page.getByRole("link", { name: "https://cafe.example.test/menu/lunch" }))
      .toHaveAttribute("href", "https://cafe.example.test/menu/lunch");
  },
);

it("copies the saved address and withholds sharing when availability changes", async () => {
  const origin = "https://cafe.example.test";
  const url = "https://cafe.example.test/menu/lunch";
  const live = new LiveData();
  const cloud = vi.fn(async () => ({ status: "ready", origin }));
  await open(undefined, { ...initial, enabled: true }, cloud, live);
  const copy = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
  try {
    const qr = page.getByRole("img", { name: `QR code for ${url}` });
    await expect.element(qr).toBeVisible();
    const originalQr = qr.element().getAttribute("src");
    expect(originalQr).toMatch(/^data:image\/png;base64,/);
    await address().fill("draft-address");
    await expect
      .element(page.getByText("The link and QR code change when you save."))
      .toBeVisible();
    expect(qr.element()).toHaveAttribute("src", originalQr);
    const download = page.getByRole("button", { name: "Download QR code" });
    const png = await qrPngDataUrl(url, 512);
    expect(originalQr).toBe(png);
    const downloadImage = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    try {
      document.addEventListener("wt-open-on-phone", (event) => event.preventDefault(), {
        once: true,
      });
      await download.click();
      expect(downloadImage).not.toHaveBeenCalled();
      await download.click();
      expect(downloadImage).toHaveBeenCalledOnce();
      const downloaded = downloadImage.mock.contexts[0] as HTMLAnchorElement;
      expect(downloaded.download).toBe("lunch-qr.png");
      expect(downloaded.href).toBe(png);
    } finally {
      downloadImage.mockRestore();
    }
    const print = vi.mocked(printEquipmentLabel).mockImplementation(() => {});
    try {
      await page.getByRole("button", { name: "Print QR code" }).click();
      expect(print).toHaveBeenCalledExactlyOnceWith({ qr: png, code: url, name: "Lunch menu" });
    } finally {
      print.mockRestore();
    }
    await page.getByRole("button", { name: "Copy link" }).click();
    expect(copy).toHaveBeenLastCalledWith(url);
    await expect.element(page.getByRole("button", { name: "Copied" })).toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "Copy link" }), { timeout: 3500 })
      .toBeVisible();

    cloud.mockRejectedValue(new Error("unavailable"));
    live.refresh();
    await expect.element(page.getByRole("button", { name: "Copy link" })).not.toBeInTheDocument();
    await expect.element(qr).not.toBeInTheDocument();
  } finally {
    copy.mockRestore();
  }
});

it("shows a failed copy above the phone footer", async () => {
  setLocale("es");
  await page.viewport(390, 820);
  await open(
    undefined,
    { ...initial, enabled: true },
    vi.fn(async () => ({ status: "ready", origin: "https://cafe.example.test" })),
  );
  await page.getByRole("radio", { name: t("customer_menu.settings"), exact: true }).click();
  await page.getByRole("button", { name: t("customer_menu.embed") }).click();
  const disclosure = page
    .getByRole("button", { name: t("customer_menu.copy_embed") })
    .element()
    .getRootNode() as ShadowRoot;
  const panel = disclosure.host.closest("wt-disclosure")!;
  await new Promise(requestAnimationFrame);
  await Promise.allSettled(panel.shadowRoot!.getAnimations().map((effect) => effect.finished));
  const copy = vi
    .spyOn(navigator.clipboard, "writeText")
    .mockRejectedValueOnce(new Error("denied"));
  try {
    await page.getByRole("button", { name: t("customer_menu.copy_embed") }).click();
    const failure = page.getByText(t("customer_menu.copy_failed"), { exact: true });
    await expect.element(failure).toBeVisible();
    const root = failure.element().getRootNode() as ShadowRoot;
    await expect
      .poll(() => failure.element().getBoundingClientRect().bottom)
      .toBeLessThanOrEqual(root.querySelector(".structure-actions")!.getBoundingClientRect().top);
  } finally {
    copy.mockRestore();
  }
});

it("copies the saved address in the inline embed code", async () => {
  await open(
    undefined,
    { ...initial, enabled: true },
    vi.fn(async () => ({ status: "ready", origin: "https://cafe.example.test" })),
  );
  const copy = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
  try {
    const copyCode = page.getByRole("button", { name: "Copy code" });
    await expect
      .element(page.getByRole("link", { name: /https:\/\/cafe\.example\.test/ }))
      .toBeVisible();
    expect(copyCode.query()).toBeNull();
    await page.getByRole("button", { name: /Embed code/ }).click();
    await expect.element(copyCode).toBeVisible();
    expect(
      page.getByText("Paste this into your website where the menu should appear.").query(),
    ).toBeNull();
    await address().fill("draft-address");
    copy.mockRejectedValueOnce(new Error("Clipboard denied"));
    await copyCode.click();
    const failure = page.getByText("Could not copy.", { exact: true });
    await expect.element(failure).toBeVisible();
    expect(failure.element().closest(".form-message[role=alert]")).not.toBeNull();
    expect(getComputedStyle(failure.element()).color).toBe(
      computedColour(failure.element().getRootNode() as ShadowRoot, "var(--wt-color-danger)"),
    );
    expect(failure.element().closest("wt-disclosure")).not.toBeNull();
    await copyCode.click();
    await expect.element(failure).not.toBeInTheDocument();
    expect(copy).toHaveBeenLastCalledWith(
      '<iframe src="https://cafe.example.test/menu/lunch" title="Customer menu" loading="lazy"></iframe>',
    );
    await expect.element(page.getByRole("button", { name: "Copied" })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Copy link" })).toBeVisible();
  } finally {
    copy.mockRestore();
  }
});

it("replaces sharing with the offline notice after switching off and saving", async () => {
  await open(
    undefined,
    { ...initial, enabled: true },
    vi.fn(async () => ({ status: "ready", origin: "https://cafe.example.test" })),
  );
  await expect.element(page.getByRole("img", { name: /QR code for/ })).toBeVisible();
  await online().click();
  await expect.element(page.getByRole("button", { name: "Print QR code" })).toBeVisible();
  await saveButton().click();
  await expect.element(page.getByRole("dialog", { name: "Take this menu offline?" })).toBeVisible();
  await saveButton().last().click();
  await expect
    .element(page.getByText("Customers cannot open this menu while it is offline."))
    .toBeVisible();
  await expect.element(page.getByRole("img", { name: /QR code for/ })).not.toBeInTheDocument();
  await expect.element(page.getByRole("button", { name: /Embed code/ })).not.toBeInTheDocument();
});

function gate<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((ready, fail) => {
    resolve = ready;
    reject = fail;
  });
  return { promise, resolve, reject };
}

/** Reads after the listed ones never settle: the screen reads again as the test page is torn down. */
const readsFrom = (reads: Promise<CustomerMenuOnlineSettings>[]) => () =>
  reads.shift() ?? new Promise<CustomerMenuOnlineSettings>(() => {});
/** The Online settings panel shows the shared grey shapes, and no "Loading…" line. */
async function expectSettingsLoading() {
  await vi.waitFor(() => {
    const status = document
      .querySelector("dashboard-menus-screen")
      ?.shadowRoot?.querySelector(".online-settings-status");
    const shape = status?.querySelector('[data-test="loading"] wt-placeholder');
    expect(shape?.checkVisibility()).toBe(true);
    expect(status!.querySelector("p[role=status]")).toBeNull();
  });
}
const tab = (name: string) => page.getByRole("tab", { name, exact: true });

async function leaveAndReturn() {
  await tab("Preview").click();
  await vi.waitFor(() => expect(location.pathname).toBe("/menus/menu/menu/view/preview"));
  await tab("Customer menu").click();
  await vi.waitFor(() => expect(location.pathname).toBe("/menus/menu/menu/view/customer-menu"));
}

it("ignores Online settings that arrive after the manager left and came back", async () => {
  const first = gate<CustomerMenuOnlineSettings>();
  const second = gate<CustomerMenuOnlineSettings>();
  const reads = [first.promise, second.promise];
  await openScreen(undefined, readsFrom(reads));
  await expectSettingsLoading();
  await leaveAndReturn();
  first.resolve({ ...initial, address: "stale" });
  await new Promise(requestAnimationFrame);
  await expectSettingsLoading();
  second.resolve(initial);
  await expect.element(address()).toHaveValue("lunch");
});

it("ignores a failed settings read that ends after the manager left and came back", async () => {
  const first = gate<CustomerMenuOnlineSettings>();
  const second = gate<CustomerMenuOnlineSettings>();
  const reads = [first.promise, second.promise];
  await openScreen(undefined, readsFrom(reads));
  await leaveAndReturn();
  first.reject({ code: "connection.failed" });
  await new Promise(requestAnimationFrame);
  await expect
    .element(page.getByText("Could not load the Online settings."))
    .not.toBeInTheDocument();
  await expectSettingsLoading();
  second.resolve(initial);
  await expect.element(address()).toHaveValue("lunch");
});

it("does not apply a save that finishes after the manager left and came back", async () => {
  const written = gate<CustomerMenuOnlineSettings>();
  const reread = gate<CustomerMenuOnlineSettings>();
  const reads = [Promise.resolve(initial), reread.promise];
  const save = vi.fn(() => written.promise);
  await openScreen(save, readsFrom(reads));
  await address().fill("dinner");
  await saveButton().click();
  expect(save).toHaveBeenCalledOnce();
  await leaveAndReturn();
  written.resolve({ ...initial, address: "dinner" });
  await new Promise(requestAnimationFrame);
  await expectSettingsLoading();
  reread.resolve(initial);
  await expect.element(address()).toHaveValue("lunch");
  await expect.element(saveButton()).toBeDisabled();
});

it("does not show a refusal for a save that ends after the manager left and came back", async () => {
  const written = gate<CustomerMenuOnlineSettings>();
  const reread = gate<CustomerMenuOnlineSettings>();
  const reads = [Promise.resolve(initial), reread.promise];
  await openScreen(
    vi.fn(() => written.promise),
    readsFrom(reads),
  );
  await address().fill("dinner");
  await saveButton().click();
  await leaveAndReturn();
  written.reject({ code: "connection.failed" });
  await new Promise(requestAnimationFrame);
  await expectSettingsLoading();
  await expect
    .element(page.getByText("This browser could not connect to Waitron.", { exact: false }))
    .not.toBeInTheDocument();
});

it("shows a refusal that names no field at the bottom and keeps the draft", async () => {
  await open(
    vi.fn(async () => {
      throw { code: "connection.failed" };
    }),
  );
  await address().fill("dinner");
  await saveButton().click();
  await expect
    .element(page.getByText("This browser could not connect to Waitron.", { exact: false }))
    .toBeVisible();
  await expect.element(address()).toHaveValue("dinner");
  await expect.element(address()).not.toHaveAttribute("aria-invalid", "true");
  await expect.element(saveButton()).toBeEnabled();
});

it("brings a phone back to Settings with a link to Preview when the menu is not published", async () => {
  await page.viewport(390, 800);
  try {
    const written = gate<CustomerMenuOnlineSettings>();
    await open(vi.fn(() => written.promise));
    const link = page.getByRole("link", { name: "Go to Preview" });
    await page.getByRole("radio", { name: "Settings", exact: true }).click();
    await expect.element(link).not.toBeInTheDocument();
    await online().click();
    await saveButton().click();
    await page.getByRole("radio", { name: "Preview", exact: true }).click();
    await vi.waitFor(() => expect(address().query()).toBeNull());
    written.reject({ code: "customer_menu.not_published" });
    await expect.element(page.getByText("This menu has not been published yet.")).toBeVisible();
    await expect.element(link).toBeVisible();
  } finally {
    await page.viewport(1280, 800);
  }
});

it("asks for an address when the menu is switched on with the address cleared", async () => {
  const { save } = await open();
  await online().click();
  await address().fill("");
  await saveButton().click();
  const root = address().element().getRootNode() as ShadowRoot;
  expect(root.activeElement).toBe(address().element());
  expect(root.host).toHaveProperty("error", EMPTY_REQUIRED);
  await expect.element(address()).toHaveAttribute("aria-invalid", "true");
  expect(save).not.toHaveBeenCalled();
});

it("puts the saved settings back on Cancel when no page asks about unsaved changes", async () => {
  const { save } = await openScreen();
  await address().fill("dinner");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect.element(address()).toHaveValue("lunch");
  await expect.element(saveButton()).toBeDisabled();
  expect(save).not.toHaveBeenCalled();
});

it("sends one save when Save is pressed twice before the screen redraws", async () => {
  const written = gate<CustomerMenuOnlineSettings>();
  const save = vi.fn(() => written.promise);
  await open(save);
  await address().fill("dinner");
  const button = saveButton().element() as HTMLElement;
  button.click();
  button.click();
  expect(save).toHaveBeenCalledOnce();
  written.resolve({ ...initial, address: "dinner" });
  await expect.element(saveButton()).toBeDisabled();
});

it("takes no change into the draft while a save is being sent", async () => {
  const written = gate<CustomerMenuOnlineSettings>();
  const { app } = await open(vi.fn(() => written.promise));
  await address().fill("dinner");
  await saveButton().click();
  const screen = app.shadowRoot!.querySelector("dashboard-menus-screen")!;
  const toggle = screen.shadowRoot!.querySelector<HTMLElement & { checked: boolean }>(
    "wt-switch[name=customer-menu-enabled]",
  )!;
  toggle.dispatchEvent(new CustomEvent("wt-change", { detail: { checked: true } }));
  await screen.updateComplete;
  expect(toggle.checked).toBe(false);
  written.resolve({ ...initial, address: "dinner" });
  await expect.element(saveButton()).toBeDisabled();
  expect(app.leave.coordinator.isDirty()).toBe(false);
});

async function discardTabChanges(app: OnlineSettingsLeaveApp): Promise<void> {
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  const question = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await vi.waitFor(() => expect(question.open).toBe(true));
  question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
}

async function chooseStyle(name: string, current = "Use venue default"): Promise<void> {
  await styleButton().click();
  await page.getByRole("combobox", { name: `Style ${current}`, exact: true }).click();
  await page.getByRole("option", { name, exact: true }).click();
}

it("previews a draft choice, restores it on Cancel, and reads the saved style on reload", async () => {
  const { app, save, styles } = await open();
  const screen = app.shadowRoot!.querySelector("dashboard-menus-screen")!.shadowRoot!;
  const editor = screen.querySelector("dashboard-menu-customer-style-dialog")!.shadowRoot!;
  await chooseStyle("Terrace");
  await expect.poll(() => canvasColor(editor)).toBe("rgb(31, 41, 40)");
  await expect.poll(() => canvasColor(screen)).toBe("rgb(251, 247, 239)");
  await page.getByRole("button", { name: "Use style", exact: true }).click();
  await expect.element(styleDialog()).not.toBeInTheDocument();
  await expect.poll(() => canvasColor(screen)).toBe("rgb(31, 41, 40)");
  await discardTabChanges(app);
  await expect.poll(() => canvasColor(screen)).toBe("rgb(251, 247, 239)");
  await expect.element(saveButton()).toBeDisabled();
  expect(save).not.toHaveBeenCalled();

  await chooseStyle("Terrace");
  await page.getByRole("button", { name: "Use style", exact: true }).click();
  await expect.element(styleDialog()).not.toBeInTheDocument();
  await saveButton().click();
  await expect.element(saveButton()).toBeDisabled();
  expect(save).toHaveBeenCalledExactlyOnceWith("menu", { ...initial, styleId: "terrace" });
  await expect.poll(() => canvasColor(screen)).toBe("rgb(31, 41, 40)");
  const terrace = styles.find(({ id }) => id === "terrace")!;
  terrace.appearance = { pageColor: "#ffffff" };
  await screen.querySelector("dashboard-menu-online-preview")!.reload();
  await expect.poll(() => canvasColor(screen)).toBe("rgb(255, 255, 255)");
});

it.each([
  { name: "Terrace", styleId: "terrace" },
  { name: "Default", styleId: "default" },
])(
  "stages the explicitly picked $name style when its colours are saved",
  async ({ name, styleId }) => {
    const { app, save } = await open();
    const screen = app.shadowRoot!.querySelector("dashboard-menus-screen")!.shadowRoot!;
    await chooseStyle(name);
    await pageColor().fill("#ffffff");
    await page.getByRole("button", { name: "Save style", exact: true }).click();
    await expect.element(styleDialog()).not.toBeInTheDocument();
    await expect.poll(() => canvasColor(screen)).toBe("rgb(255, 255, 255)");
    expect(save).not.toHaveBeenCalled();
    await saveButton().click();
    expect(save).toHaveBeenCalledExactlyOnceWith("menu", { ...initial, styleId });
  },
);

it("uses a newly named style immediately and keeps an unsaved address", async () => {
  const { app, save } = await open();
  const screen = app.shadowRoot!.querySelector("dashboard-menus-screen")!.shadowRoot!;
  await address().fill("lunch-today");
  await styleButton().click();
  await pageColor().fill("#ffffff");
  await page.getByRole("button", { name: "Save as new style…", exact: true }).click();
  await page.getByRole("textbox", { name: "Style name" }).fill("White terrace");
  await page.getByRole("button", { name: "Save as new style", exact: true }).click();
  await expect.element(styleDialog()).not.toBeInTheDocument();
  await expect.element(page.getByText("White terrace", { exact: true })).toBeVisible();
  await expect.poll(() => canvasColor(screen)).toBe("rgb(255, 255, 255)");
  await expect.element(address()).toHaveValue("lunch-today");
  await discardTabChanges(app);
  await expect.element(address()).toHaveValue("lunch");
  await expect.element(page.getByText("White terrace", { exact: true })).toBeVisible();
  await expect.element(saveButton()).toBeDisabled();
  expect(save).not.toHaveBeenCalled();
  await address().fill("lunch-today");
  await saveButton().click();
  expect(save).toHaveBeenCalledExactlyOnceWith("menu", {
    ...initial,
    address: "lunch-today",
    styleId: "white-terrace",
  });

  await styleButton().click();
  await page.getByRole("combobox", { name: "Style White terrace", exact: true }).click();
  await page.getByRole("option", { name: "Terrace", exact: true }).click();
  await page.getByRole("button", { name: "Make default", exact: true }).click();
  await expect
    .element(page.getByText("Use Terrace as the venue default?", { exact: true }), {
      timeout: 2000,
    })
    .toBeVisible();
});

it.each([null, "default"])("confirms and previews a new default (%s)", async (styleId) => {
  const { app } = await open(undefined, { ...initial, styleId });
  if (styleId) {
    await chooseStyle("Use venue default", "Default");
    await page.getByRole("button", { name: "Use style", exact: true }).click();
    await expect.element(styleDialog()).not.toBeInTheDocument();
  }
  const screen = app.shadowRoot!.querySelector("dashboard-menus-screen")!.shadowRoot!;
  await chooseStyle("Terrace");
  const makeDefault = page.getByRole("button", { name: "Make default", exact: true });
  await makeDefault.click({ timeout: 2000 });
  const prompt = styleId ? "Use Terrace as the venue default?" : "Lunch menu will use Terrace.";
  await expect.element(page.getByText(prompt, { exact: true })).toBeVisible();
  expect(styleDialog().element().clientHeight).toBeLessThan(window.innerHeight / 2);
  await expect.element(page.getByText("Dinner will use Terrace.")).not.toBeInTheDocument();
  await expect.poll(() => canvasColor(screen)).toBe("rgb(251, 247, 239)");
  await makeDefault.click();
  await expect.poll(() => canvasColor(screen)).toBe("rgb(31, 41, 40)");
  expect(saveButton().element()).toHaveProperty("disabled", styleId === null);
});

it("refuses to delete the tab's staged style and keeps it selected", async () => {
  const { app, save } = await open();
  await chooseStyle("Terrace");
  await page.getByRole("button", { name: "Use style", exact: true }).click();
  await expect.element(styleDialog()).not.toBeInTheDocument();
  await styleButton().click();
  await page.getByRole("button", { name: "Delete…", exact: true }).click({ timeout: 2000 });
  await expect.element(page.getByText("Terrace is selected on this tab.")).toBeVisible();
  const screen = app.shadowRoot!.querySelector("dashboard-menus-screen")!.shadowRoot!;
  const editor = screen.querySelector("dashboard-menu-customer-style-dialog")!.shadowRoot!;
  await userEvent.click(editor.querySelector("wt-form-actions wt-button[slot=cancel]")!);
  await expect.element(styleDialog()).not.toBeInTheDocument();
  await saveButton().click();
  expect(save).toHaveBeenCalledExactlyOnceWith("menu", { ...initial, styleId: "terrace" });
});

it("uses one retry when Online settings and sharing status both lose the box connection", async () => {
  const settings = vi.fn(async () => ({ ...initial, enabled: true }));
  settings.mockRejectedValueOnce({ code: "connection.timed_out" });
  const cloud = vi.fn(async () => ({ status: "ready", origin: "https://cafe.example.test" }));
  cloud.mockRejectedValueOnce({ code: "connection.failed" });
  const { app } = await open(undefined, settings, cloud);
  const panels = () =>
    app
      .shadowRoot!.querySelector("dashboard-menus-screen")!
      .shadowRoot!.querySelectorAll(".online-settings [data-stage=unreachable]");
  await expect.poll(() => panels().length).toBe(1);
  expect(panels().length).toBe(1);
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect.element(page.getByRole("button", { name: "Copy link" })).toBeVisible();
  expect(settings).toHaveBeenCalledTimes(2);
  expect(cloud).toHaveBeenCalledTimes(2);
});
