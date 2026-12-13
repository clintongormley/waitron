import { afterEach, describe, expect, it, onTestFinished } from "vitest";
import { page } from "vitest/browser";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import { modulesClient } from "./modules-screen.test-support.js";
import type { ModulesScreen } from "./modules-screen.js";
import "./modules-screen.js";

afterEach(cleanupWidgets);

describe.each(["light", "dark"] as const)("Modules in %s theme", (theme) => {
  it.each([390, 1280])("keeps the module and provider rows accessible at %i px", async (width) => {
    const { innerWidth, innerHeight } = window;
    await page.viewport(width, 900);
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    history.replaceState(null, "", "/modules");
    const { el, host } = await mountWidget<ModulesScreen>(
      "dashboard-modules-screen",
      { api: modulesClient(), canManageModules: true, canManageProviders: true },
      theme,
    );
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await expect
      .poll(() => table.shadowRoot!.querySelectorAll("tbody tr[data-row-key]").length)
      .toBe(3);
    await expect.poll(() => table.hasAttribute("phone-rows")).toBe(width === 390);
    await expectNoA11yViolations(host);
  });
});
