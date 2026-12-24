import { LiveData } from "@waitron/dashboard-kit";
import { afterEach, onTestFinished, describe, expect, it, vi } from "vitest";
import { setHelpMode } from "@waitron/ui";
import { page } from "vitest/browser";
import { t } from "../i18n/t.js";
import type { DashboardApi } from "../api/client.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import type { UnitsScreen } from "./units-screen.js";
import "./units-screen.js";

afterEach(cleanupWidgets);
afterEach(() => setHelpMode(false));

async function visibleHelp(root: ShadowRoot): Promise<number> {
  const badges = [
    ...root.querySelectorAll<HTMLElementTagNameMap["wt-help-tooltip"]>("wt-help-tooltip"),
  ];
  await Promise.all(badges.map((badge) => badge.updateComplete));
  return badges.filter((badge) => badge.checkVisibility()).length;
}

function api(): DashboardApi {
  const listUnitsWithProductCounts = vi.fn().mockResolvedValue([
    {
      id: "u1",
      staffName: "Staff unit",
      staffAbbreviation: "su",
      name: { es: "unidad", en: "each" },
      abbreviation: { es: "ud", en: "ea" },
      precision: 0,
      productCount: 1,
    },
    {
      id: "kg",
      staffName: "Kilogram",
      staffAbbreviation: "kg",
      name: { es: "Kilogramo", en: "Kilogram" },
      abbreviation: { es: "kg", en: "kg" },
      precision: 3,
      measure: true,
      hardwareUnit: "kg",
      productCount: 15,
    },
  ]);
  const getContentLanguages = vi
    .fn()
    .mockResolvedValue({ defaultLanguage: "es", languages: ["es", "en"] });
  return {
    liveData: new LiveData(),
    background: { listUnitsWithProductCounts, getContentLanguages },
    listUnitsWithProductCounts,
    getContentLanguages,
    createUnit: vi.fn(),
    updateUnit: vi.fn(),
    listUnitProducts: vi.fn().mockResolvedValue([{ id: "p1", name: "Coffee", active: true }]),
    getUnitDeleteImpact: vi.fn().mockResolvedValue({
      target: { id: "u1", name: "Staff unit" },
      refusals: [{ code: "unit.in_use", params: { count: 1 }, targets: [] }],
      ends: [],
      removes: [],
    }),
  } as unknown as DashboardApi;
}

describe.each(["light", "dark"] as const)("units-screen a11y (%s theme)", (theme) => {
  it.each([390, 1280])("renders the list and editor accessibly at %i px", async (width) => {
    const size = [window.innerWidth, window.innerHeight] as const;
    onTestFinished(() => page.viewport(...size));
    await page.viewport(width, 900);
    const { el, host } = await mountWidget<UnitsScreen>(
      "dashboard-units-screen",
      { api: api() },
      theme,
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    await expect
      .element(
        page.getByRole("link", {
          name: t("units.products_heading").replace("{name}", "Kilogram"),
        }),
      )
      .toBeInTheDocument();
    await expectNoA11yViolations(host);
    await page
      .getByRole("link", { name: t("units.edit_named").replace("{name}", "Staff unit") })
      .click();
    await el.updateComplete;
    await el.shadowRoot!.querySelector("dashboard-unit-form")!.updateComplete;
    await expectNoA11yViolations(host);
  });

  it("renders the editor accessibly with help on", async () => {
    setHelpMode(true);
    const { el, host } = await mountWidget<UnitsScreen>(
      "dashboard-units-screen",
      { api: api() },
      theme,
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=create]")!.click();
    await el.updateComplete;
    const form = el.shadowRoot!.querySelector("dashboard-unit-form")!;
    await form.updateComplete;
    expect(await visibleHelp(form.shadowRoot!)).toBe(0);
    await expectNoA11yViolations(host, { enable: ["target-size"] });
  });

  it.each([390, 1280])("checks refused delete and unit products at %i px", async (width) => {
    const size = [window.innerWidth, window.innerHeight] as const;
    onTestFinished(() => page.viewport(...size));
    await page.viewport(width, 900);
    const { el, host } = await mountWidget<UnitsScreen>(
      "dashboard-units-screen",
      { api: api() },
      theme,
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    el.shadowRoot!.querySelector("wt-data-table")!
      .shadowRoot!.querySelector<HTMLElement>("[data-test=delete-u1]")!
      .click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    const deletion = el.shadowRoot!.querySelector("wt-delete-dialog")!;
    await expectNoA11yViolations(host);
    deletion.shadowRoot!.querySelector<HTMLElement>("[data-test=delete-secondary]")!.click();
    const products = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-modal"]>(
      "[data-test=in-use-dialog]",
    )!;
    await vi.waitFor(() => expect(products.open).toBe(true));
    const table = products.querySelector("wt-data-table")!;
    await expect.poll(() => table.hasAttribute("phone-rows")).toBe(width === 390);
    await expectNoA11yViolations(host);
    products.querySelector<HTMLElement>("[data-test=select-products]")!.click();
    await el.updateComplete;
    await table.updateComplete;
    table.shadowRoot!.querySelector<HTMLInputElement>("[data-test=select-p1]")!.click();
    await el.updateComplete;
    const bar = table.querySelector("wt-selecting-header")!;
    await bar.updateComplete;
    await expectNoA11yViolations(host);
    bar.shadowRoot!.querySelector<HTMLElement>("[data-test=move-products]")!.click();
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });
});
