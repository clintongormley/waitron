import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, expectNoA11yViolations } from "../widgets/test-helpers.js";
import { found, mountFind, ROWS } from "../testing/find-customer-fixture.js";

beforeEach(() => {
  setLocale("en-GB");
  history.replaceState(null, "", "/find");
});
afterEach(() => {
  cleanupWidgets();
  setLocale("es-ES");
});

for (const theme of ["light", "dark"] as const)
  it.each([390, 1280])(`is accessible in ${theme} at %i px`, async (width) => {
    await page.viewport(width, 900);
    const find = vi.fn().mockResolvedValue(found(ROWS, { total: 51 }));
    const { host, root } = await mountFind(find, { theme });
    await expectNoA11yViolations(host);
    const field = root.querySelector("wt-input")!.shadowRoot!.querySelector("input")!;
    await userEvent.fill(field, "bo li");
    await expect.poll(() => root.querySelector('[data-test="show-more"]')).not.toBeNull();
    await expectNoA11yViolations(host);
    find.mockResolvedValue(found([]));
    await userEvent.fill(field, "bo lix");
    await expect.poll(() => root.querySelector('[data-test="show-more"]')).toBeNull();
    await expectNoA11yViolations(host);
    find.mockResolvedValue({ state: "failed" });
    await userEvent.fill(field, "bo");
    await expect
      .poll(() =>
        root.querySelector("wt-data-table")!.shadowRoot!.querySelector("[data-first-read-failed]"),
      )
      .not.toBeNull();
    await expectNoA11yViolations(host);
  });
