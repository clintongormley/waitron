import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page } from "vitest/browser";
import { cleanupWidgets, mountWidget, expectNoA11yViolations } from "../widgets/test-helpers.js";
import { ModifiersScreen } from "./modifiers-screen.js";
import type { DashboardApi, ExtraListRow, OptionListRow } from "../api/client.js";
import type { MenuSummary } from "../api/menu-api.js";

afterEach(cleanupWidgets);

const menus: MenuSummary[] = [
  { id: "cat-1", name: "Main", active: true, kind: "menu", setPrice: null },
];

/** The three names read differently, so a surface showing the wrong one is visible (CLAUDE.md §3). */
const optionList: OptionListRow = {
  id: "o1",
  name: "Doneness",
  customerName: { es: "Punto de la carne" },
  kitchenName: "DONE",
  defaultLabelId: "l1",
  active: true,
  labels: [
    {
      id: "l1",
      name: "Rare",
      customerName: { es: "Poco hecho" },
      kitchenName: "RAR",
      available: true,
    },
  ],
  usage: { products: 1 },
};

const extraList: ExtraListRow = {
  id: "e1",
  name: "Breads",
  customerName: { es: "Elige tu pan" },
  kitchenName: "BRD",
  minPicks: 1,
  maxPicks: 1,
  active: true,
  items: [],
  usage: { products: 1 },
};

function api(state: "empty" | "populated" | "failed"): DashboardApi {
  const lists = <T>(value: T[]) =>
    state === "failed"
      ? vi.fn().mockRejectedValue(new Error("offline"))
      : vi.fn().mockResolvedValue(state === "empty" ? [] : value);
  return {
    getContentLanguages: vi.fn().mockResolvedValue({ defaultLanguage: "es", languages: ["es"] }),
    listMenus: vi.fn().mockResolvedValue(menus),
    listProducts: vi.fn().mockResolvedValue([]),
    listExtraLists: lists([extraList]),
    listOptionLists: lists([optionList]),
    getExtraListDependants: vi.fn().mockResolvedValue({
      products: [{ id: "p1", name: "Coffee" }],
      menus: [{ id: "mn1", name: "Toast", menuName: "Breakfast" }],
    }),
    getOptionListDependants: vi.fn().mockResolvedValue({
      products: [{ id: "p1", name: "Tenderloin" }],
    }),
  } as unknown as DashboardApi;
}

async function settle(el: ModifiersScreen): Promise<void> {
  await vi.waitFor(async () => {
    const table = el.shadowRoot!.querySelector("wt-data-table");
    if (!table) {
      expect(el.shadowRoot!.querySelector('[data-test="load-error"]')).not.toBeNull();
      return;
    }
    expect(table.loading).toBe(false);
    await table.updateComplete;
  });
}

/** Click a control inside one page's table (its cells live in the table's shadow root). */
async function clickInTable(el: ModifiersScreen, testId: string, control: string): Promise<void> {
  const found = el.shadowRoot!.querySelector(`[data-test="${testId}"]`) as unknown as {
    updateComplete: Promise<unknown>;
    shadowRoot: ShadowRoot;
  };
  await found.updateComplete;
  found.shadowRoot.querySelector<HTMLElement>(`[data-test="${control}"]`)!.click();
  await el.updateComplete;
}

describe.each(["light", "dark"] as const)("Extras and Options pages (%s)", (theme) => {
  it.each(["empty", "populated", "failed"] as const)("accessible %s state", async (state) => {
    const { el, host } = await mountWidget<ModifiersScreen>(
      "dashboard-modifiers-screen",
      { api: api(state) },
      theme,
    );
    await settle(el);
    await expectNoA11yViolations(host);
  });

  it.each([
    ["extras", 390],
    ["extras", 1280],
    ["options", 390],
    ["options", 1280],
  ] as const)("accessible %s list at %i px", async (kind, width) => {
    const viewport: [number, number] = [window.innerWidth, window.innerHeight];
    onTestFinished(() => page.viewport(...viewport));
    await page.viewport(width, 844);
    const { el, host } = await mountWidget<ModifiersScreen>(
      "dashboard-modifiers-screen",
      { api: api("populated"), kind },
      theme,
    );
    await settle(el);
    await expect
      .poll(() => el.shadowRoot!.querySelector("wt-data-table")!.hasAttribute("phone-rows"))
      .toBe(width === 390);
    await expectNoA11yViolations(host);
  });

  it.each([
    ["extras", "extra-lists", "used-by-extra-e1"],
    ["options", "option-lists", "used-by-option-o1"],
  ] as const)("accessible %s detail modal", async (kind, testId, control) => {
    history.replaceState(null, "", `/${kind}`);
    const { el, host } = await mountWidget<ModifiersScreen>(
      "dashboard-modifiers-screen",
      { api: api("populated"), kind, canEditProducts: true },
      theme,
    );
    await settle(el);
    await clickInTable(el, testId, control);
    const modal = el.shadowRoot!.querySelector('wt-modal[data-test="detail-modal"]')!;
    await vi.waitFor(() =>
      expect(
        modal.querySelector("wt-data-table")?.shadowRoot?.querySelector("a.row-activate"),
      ).toBeTruthy(),
    );
    await expectNoA11yViolations(host);
  });

  it.each([
    ["extras", "extra-lists", "delete-extra-e1"],
    ["options", "option-lists", "delete-option-o1"],
  ] as const)(
    "accessible %s delete dialog with a dependants preview",
    async (kind, testId, control) => {
      const { el, host } = await mountWidget<ModifiersScreen>(
        "dashboard-modifiers-screen",
        { api: api("populated"), kind },
        theme,
      );
      await settle(el);
      await clickInTable(el, testId, control);
      const dialog = el.shadowRoot!.querySelector("wt-delete-dialog")!;
      await vi.waitFor(() =>
        expect(dialog.shadowRoot!.querySelector("[data-irreversible]")).not.toBeNull(),
      );
      await expectNoA11yViolations(host);
    },
  );

  it.each([
    ["extras", "add-extra-list", "dashboard-extra-list-form"],
    ["options", "add-option-list", "dashboard-option-list-form"],
  ] as const)("accessible %s editor", async (kind, control, formTag) => {
    const { el, host } = await mountWidget<ModifiersScreen>(
      "dashboard-modifiers-screen",
      { api: api("populated"), kind },
      theme,
    );
    await settle(el);
    el.shadowRoot!.querySelector<HTMLElement>(`[data-test="${control}"]`)!.click();
    await el.updateComplete;
    const form = el.shadowRoot!.querySelector(formTag)!;
    await form.updateComplete;
    await expectNoA11yViolations(host);
  });
});
