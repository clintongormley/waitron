import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { registerIcons } from "@waitron/ui";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { DASHBOARD_ICONS } from "../icons.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import { ProductBrowser } from "./product-browser.js";
import type { DashboardApi, Product } from "../api/client.js";
const product = (
  id: string,
  name: string,
  primaryCategoryId: string | null,
  active = true,
): Product => ({
  id,
  name,
  primaryCategoryId,
  categoryId: primaryCategoryId,
  active,
  modifiers: [],
  customerName: null,
  unitId: "u",
  unit: {
    staffName: "Staff unit",
    staffAbbreviation: "su",
    id: "u",
    name: { en: "Each" },
    abbreviation: { en: "ea" },
    precision: 0,
  },
  description: null,
  kitchenName: null,
  dietaryDeclarations: [],
  pricingUnit: "each",
  unitPrice: "2.00",
  takeawayVatRate: "10.00",
  available: true,
  ordering: "public",
  allergens: null,
  diet: { vegan: "unknown", vegetarian: "unknown", contains: [] },
  dietOverride: null,
  image: null,
  color: null,
  variants: [],
  courseId: null,
});
const selectionRoot = (el: ProductBrowser) =>
  el.shadowRoot!.querySelector("wt-selecting-header")!.shadowRoot!;

const PRODUCTS = [
  product("cola", "Cola", "d"),
  product("lager", "Lager", "b", false),
  product("burger", "Burger", "f"),
  product("bread", "Bread", null),
];

registerIcons(DASHBOARD_ICONS);
afterEach(cleanupWidgets);
beforeEach(async () => {
  if (innerWidth !== 1280 || innerHeight !== 844) await page.viewport(1280, 844);
  sessionStorage.clear();
  localStorage.clear();
  localStorage.setItem("waitron.products.view", "tree");
});
describe.each(["light", "dark"] as const)("menu browser (%s)", (theme) => {
  async function mountPlain() {
    const mounted = await mountWidget<ProductBrowser>(
      "dashboard-product-browser",
      { products: PRODUCTS, api: {} as DashboardApi, categories: [] },
      theme,
    );
    const list = mounted.el.shadowRoot!.querySelector("dashboard-product-list")!;
    await list.updateComplete;
    const table = list.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    return { ...mounted, table };
  }

  it("renders the default List and its Category column accessibly", async () => {
    const viewport = [window.innerWidth, window.innerHeight] as const;
    onTestFinished(() => page.viewport(...viewport));
    await page.viewport(1180, 844);
    localStorage.removeItem("waitron.products.view");
    const { el, host, table } = await mountPlain();
    el.categories = [{ id: "d", name: "Drinks", parentId: null, color: null }];
    await el.updateComplete;
    await el.shadowRoot!.querySelector("dashboard-product-list")!.updateComplete;
    await table.updateComplete;
    expect(
      table.shadowRoot!.querySelector('[part~="category-path-cell"]')?.textContent?.trim(),
    ).toBe("Drinks");
    await expectNoA11yViolations(host);
  });

  it("renders the Select button's tooltip on keyboard focus accessibly", async () => {
    const viewport = [window.innerWidth, window.innerHeight] as const;
    onTestFinished(() => page.viewport(...viewport));
    await page.viewport(1180, 844);
    const { el, host } = await mountPlain();
    const select = el.shadowRoot!.querySelector<HTMLElement>('[data-test="select"]')!;
    (document.activeElement as HTMLElement | null)?.blur();
    await userEvent.tab();
    await userEvent.tab();
    expect(el.shadowRoot!.activeElement).toBe(select);
    expect(getComputedStyle(select.shadowRoot!.querySelector(".icon-tooltip")!).display).toBe(
      "block",
    );
    await expectNoA11yViolations(host);
  });

  it("renders the line saying routing could not be read accessibly", async () => {
    const { el, host } = await mountWidget<ProductBrowser>(
      "dashboard-product-browser",
      {
        products: PRODUCTS,
        api: {} as DashboardApi,
        categories: [{ id: "d", name: "Drinks", parentId: null, color: null }],
        routingError: { error: { code: "server.internal" } },
      },
      theme,
    );
    expect(el.shadowRoot!.querySelector('[data-test="routing-unavailable"]')).not.toBeNull();
    await expectNoA11yViolations(host);
  });

  it("renders the Filters panel open beside the rows accessibly", async () => {
    const width = innerWidth,
      height = innerHeight;
    await page.viewport(1280, 800);
    try {
      const { host, table } = await mountPlain();
      table.shadowRoot!.querySelector<HTMLElement>(".filters-trigger")!.click();
      await table.updateComplete;
      const panel = table.shadowRoot!.querySelector<HTMLElement>(".filters-panel")!;
      expect(panel.hasAttribute("data-side")).toBe(true);
      expect(getComputedStyle(panel).display).not.toBe("none");
      await expectNoA11yViolations(host);
    } finally {
      await page.viewport(width, height);
    }
  });

  it.each(["top", "open", "search", "naming", "selection", "bulk", "move", "delete"])(
    "renders %s accessibly",
    async (state) => {
      const { el, host } = await mountWidget<ProductBrowser>(
        "dashboard-product-browser",
        {
          products: PRODUCTS,
          api: {
            previewProductItemsRouting: vi.fn().mockResolvedValue({
              moves: [
                {
                  productId: "cola",
                  productName: "Cola",
                  zoneId: null,
                  zoneName: null,
                  from: { kind: "station", stationId: "bar" },
                  to: { kind: "no_preparation" },
                  toNoReplacement: false,
                  periodIds: null,
                },
              ],
              stations: [{ id: "bar", name: "Bar" }],
              periods: [],
            }),
            createCategory: vi.fn(),
            summariseFolders: vi
              .fn()
              .mockResolvedValue([
                { id: "d", folders: 1, products: 2, activeProducts: 2, routes: 1, ownRoutes: 1 },
              ]),
          } as unknown as DashboardApi,
          categories: [
            { id: "d", name: "Drinks", parentId: null, color: "red" },
            { id: "b", name: "Beer", parentId: "d", color: null },
          ],
          routing: {
            stationTimes: [],
            periods: [],
            todayEnds: null,
            clockReadable: true,
            zones: [],
            categories: [],
            products: [],
            cells: [],
            defaultStationId: null,
            stations: [],
          },
        },
        theme,
      );
      if (state === "search") {
        el.shadowRoot!.querySelector('[name="menu-search"]')!.dispatchEvent(
          new CustomEvent("wt-change", { detail: { value: "beer" } }),
        );
        await el.updateComplete;
      }
      const list = el.shadowRoot!.querySelector("dashboard-product-list")!;
      await list.updateComplete;
      await list.shadowRoot!.querySelector("wt-data-table")!.updateComplete;
      if (state === "naming") {
        const table = list.shadowRoot!.querySelector("wt-data-table")!;
        vi.mocked(el.api.createCategory).mockRejectedValueOnce({ code: "category.invalid" });
        table.shadowRoot!.querySelector<HTMLElement>('[data-test="add-category-d"]')!.click();
        await vi.waitFor(() =>
          expect(table.shadowRoot!.activeElement?.getAttribute("name")).toBe("category-name"),
        );
        await userEvent.keyboard("Juice{Enter}");
        await vi.waitFor(() =>
          expect(
            table.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input")!.error,
          ).not.toBe(""),
        );
      }
      if (state === "open") {
        const table = list.shadowRoot!.querySelector("wt-data-table")!;
        table
          .shadowRoot!.querySelector<HTMLElement>('tr[data-row-key="folder:d"] .row-activate')!
          .click();
        await table.updateComplete;
      }
      if (["selection", "bulk", "move", "delete"].includes(state)) {
        el.shadowRoot!.querySelector('wt-icon-button[data-test="select"]')!
          .shadowRoot!.querySelector("button")!
          .click();
        await el.updateComplete;
        await list.updateComplete;
        const table = list.shadowRoot!.querySelector("wt-data-table")!;
        await table.updateComplete;
        for (const key of state === "bulk" ? ["bread"] : ["folder:d", "bread"]) {
          table.shadowRoot!.querySelector<HTMLInputElement>(`[data-test="select-${key}"]`)!.click();
          await el.updateComplete;
          await list.updateComplete;
          await table.updateComplete;
        }
        if (state === "bulk") {
          expect(selectionRoot(el).querySelector("[data-test=mark-available]")).not.toBeNull();
        }
        if (state === "move" || state === "delete") {
          selectionRoot(el).querySelector<HTMLElement>(`[data-test="${state}"]`)!.click();
          await el.updateComplete;
          if (state === "delete") {
            await vi.waitFor(() =>
              expect(el.shadowRoot!.querySelector("wt-delete-dialog")?.loading).toBe(false),
            );
            const shared = el.shadowRoot!.querySelector("wt-delete-dialog")!;
            const modal = shared.shadowRoot!.querySelector("wt-modal")!;
            await modal.updateComplete;
            expect(modal.shadowRoot!.querySelector("dialog")!.open).toBe(true);
          } else await el.shadowRoot!.querySelector("wt-modal")!.updateComplete;
        }
      }
      await expectNoA11yViolations(host);
    },
  );

  it.each(["row", "box", "refused"] as const)(
    "renders the colour chooser opened from a %s square accessibly",
    async (from) => {
      const { el, host } = await mountWidget<ProductBrowser>(
        "dashboard-product-browser",
        {
          products: PRODUCTS,
          api: {
            updateCategory: vi
              .fn()
              .mockRejectedValue({ code: "category.invalid", params: { field: "color" } }),
          } as unknown as DashboardApi,
          categories: [
            { id: "d", name: "Drinks", parentId: null, color: "red" },
            { id: "b", name: "Beer", parentId: "d", color: null },
          ],
        },
        theme,
      );
      const list = el.shadowRoot!.querySelector("dashboard-product-list")!;
      await list.updateComplete;
      const table = list.shadowRoot!.querySelector("wt-data-table")!;
      await table.updateComplete;
      if (from === "box") {
        table.shadowRoot!.querySelector<HTMLElement>('[data-test="add-category-d"]')!.click();
        await vi.waitFor(() =>
          expect(table.shadowRoot!.activeElement?.getAttribute("name")).toBe("category-name"),
        );
        table.shadowRoot!.querySelector<HTMLElement>('[data-test="name-box-color"]')!.click();
      } else table.shadowRoot!.querySelector<HTMLElement>('[data-test="color-d"]')!.click();
      await el.updateComplete;
      const form = el.shadowRoot!.querySelector("dashboard-category-color-form")!;
      await form.updateComplete;
      expect(form.open).toBe(true);
      if (from === "refused") {
        const chooser = form.shadowRoot!.querySelector("wt-colour-chooser")!;
        chooser.show();
        chooser.shadowRoot!.querySelector<HTMLElement>('[data-value="blue"]')!.click();
        await form.updateComplete;
        form.shadowRoot!.querySelector<HTMLElement>('[data-test="save"]')!.click();
        await vi.waitFor(() => expect(chooser.error).not.toBe(""));
      }
      await form.shadowRoot!.querySelector("wt-modal")!.updateComplete;
      await expectNoA11yViolations(host);
    },
  );

  it.each([
    ["routed", false],
    ["unreadable", true],
  ] as const)("renders the categories' routing marks %s accessibly", async (_state, failed) => {
    const { el, host } = await mountWidget<ProductBrowser>(
      "dashboard-product-browser",
      {
        products: PRODUCTS,
        api: {} as DashboardApi,
        categories: [
          { id: "d", name: "Drinks", parentId: null, color: null },
          { id: "b", name: "Beer", parentId: "d", color: null },
          { id: "f", name: "Food", parentId: null, color: null },
        ],
        routingError: failed ? { error: { code: "server.internal" } } : null,
        routing: failed
          ? null
          : {
              stationTimes: [],
              periods: [],
              todayEnds: null,
              clockReadable: true,
              zones: [],
              categories: [],
              products: [],
              cells: [
                {
                  row: { kind: "category", categoryId: "d" },
                  zoneId: null,
                  target: { kind: "station", stationId: "bar" },
                },
                {
                  row: { kind: "product", productId: "cola" },
                  zoneId: null,
                  target: { kind: "station", stationId: "kitchen" },
                },
              ],
              defaultStationId: "kitchen",
              stations: [
                { id: "bar", name: "Bar", active: true, colour: "blue" },
                { id: "kitchen", name: "Kitchen", active: true, colour: "orange" },
              ],
            },
      },
      theme,
    );
    const list = el.shadowRoot!.querySelector("dashboard-product-list")!;
    await list.updateComplete;
    const table = list.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    table
      .shadowRoot!.querySelector<HTMLElement>('tr[data-row-key="folder:d"] .row-activate')!
      .click();
    await table.updateComplete;
    if (failed) {
      expect(el.shadowRoot!.querySelector('[data-test="routing-unavailable"]')).not.toBeNull();
    } else {
      const beer = table.shadowRoot!.querySelector('tr[data-row-key="folder:b"]');
      expect(beer).not.toBeNull();
      expect(beer!.querySelector('[part~="unrouted-folder"]')).toBeNull();
    }
    await expectNoA11yViolations(host);
  });

  it.each(["button", "dialog", "past day", "recorded notice"] as const)(
    "renders Change takeaway VAT's %s accessibly",
    async (state) => {
      const { el, host } = await mountWidget<ProductBrowser>(
        "dashboard-product-browser",
        {
          products: [
            {
              ...PRODUCTS[3]!,
              variants: [
                {
                  id: "bread-rye",
                  name: "Rye",
                  customerName: null,
                  kitchenName: null,
                  image: null,
                  unitPrice: null,
                  active: true,
                  available: true,
                  allergensInherited: true,
                  ownTakeawayVatRate: true,
                  effective: {
                    allergens: null,
                    unitPrice: "2.00",
                    takeawayVatRate: "4.00",
                    primaryCategoryId: null,
                    courseId: null,
                  },
                  courseId: null,
                },
              ],
            },
            ...PRODUCTS.slice(0, 3),
          ],
          api: {
            correctTakeawayVatRates: vi.fn().mockResolvedValue({ recordingId: "rec-1" }),
          } as unknown as DashboardApi,
          canExport: true,
          categories: [],
          takeawayVat: true,
          vatRates: ["4.00", "10.00", "21.00"],
          takeawayVatToday: "2026-12-01",
        },
        theme,
      );
      const list = el.shadowRoot!.querySelector("dashboard-product-list")!;
      await list.updateComplete;
      el.shadowRoot!.querySelector('wt-icon-button[data-test="select"]')!
        .shadowRoot!.querySelector("button")!
        .click();
      await el.updateComplete;
      await list.updateComplete;
      const table = list.shadowRoot!.querySelector("wt-data-table")!;
      await table.updateComplete;
      table.shadowRoot!.querySelector<HTMLInputElement>('[data-test="select-bread"]')!.click();
      await el.updateComplete;
      const root = selectionRoot(el);
      const button = root.querySelector<HTMLButtonElement | HTMLElementTagNameMap["wt-button"]>(
        '[data-test="change-takeaway-vat"]',
      )!;
      expect(button.disabled).toBe(false);
      if (state !== "button") {
        const action = () => root.querySelector<HTMLElement>('[data-test="change-takeaway-vat"]')!;
        await vi.waitFor(() =>
          expect(root.querySelector("wt-row-actions") !== null).toBe(el.clientWidth <= 640),
        );
        const menu = action().closest("wt-row-actions");
        if (menu) {
          await page.getByRole("button", { name: "More actions", exact: true }).click();
          await page.getByRole("menuitem", { name: "Change takeaway VAT", exact: true }).click();
        } else await userEvent.click(action());
        const dialog = el.shadowRoot!.querySelector("dashboard-takeaway-vat-change-dialog")!;
        await vi.waitFor(() => expect(dialog.open).toBe(true));
        await dialog.updateComplete;
        expect(dialog.shadowRoot!.querySelector('[data-test="takeaway-vat-note"]')).not.toBeNull();
        if (state !== "dialog") {
          await chooseOption(dialog.shadowRoot!.querySelector("wt-combobox")!, "21.00");
          dialog.shadowRoot!.querySelector("wt-input[name=takeawayVatFrom]")!.dispatchEvent(
            new CustomEvent("wt-change", {
              detail: { value: "2026-09-15" },
              bubbles: true,
              composed: true,
            }),
          );
          await dialog.updateComplete;
          expect(
            dialog.shadowRoot!.querySelector('[data-test="takeaway-vat-past-note"]'),
          ).not.toBeNull();
        }
        if (state === "recorded notice") {
          await userEvent.click(
            dialog.shadowRoot!.querySelector<HTMLElement>('[data-test="takeaway-vat-save"]')!,
          );
          await vi.waitFor(() => expect(dialog.open).toBe(false));
          const notice = el.shadowRoot!.querySelector("wt-toast")!;
          await vi.waitFor(() => expect(notice.shadowRoot!.querySelector(".toast")).not.toBeNull());
          expect(notice.querySelector('[data-test="takeaway-vat-download-report"]')).not.toBeNull();
        } else await dialog.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
      }
      await expectNoA11yViolations(host);
    },
  );
});
