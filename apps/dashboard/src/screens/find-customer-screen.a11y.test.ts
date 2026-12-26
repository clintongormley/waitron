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
  vi.restoreAllMocks();
  setLocale("es-ES");
});

for (const theme of ["light", "dark"] as const)
  it.each([390, 1280])(`is accessible in ${theme} at %i px`, async (width) => {
    await page.viewport(width, 900);
    const find = vi.fn().mockResolvedValue(found(ROWS, true));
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

const LEFT_OUT = { blob: new Blob([]), fileName: null, leftOut: { details: ["Ana"], count: 1 } };
const NOT_PERMITTED = { code: "authorization.not_permitted" };
for (const theme of ["light", "dark"] as const)
  it.each([
    ["leaves details out", vi.fn(async () => LEFT_OUT), "wt-notice:not(:empty)"],
    ["is refused", vi.fn(() => Promise.reject(NOT_PERMITTED)), "[data-test=admin-sign-in]"],
  ])(
    `is accessible in ${theme} while visits are ticked and a copy %s`,
    async (_what, downloadCustomerCopy, shown) => {
      await page.viewport(390, 900);
      const { host, root } = await mountFind(vi.fn().mockResolvedValue(found(ROWS)), {
        theme,
        canCopy: true,
        api: { downloadCustomerCopy },
      });
      vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
      root.querySelector<HTMLElement>("h1 ~ wt-row-actions wt-button")!.click();
      const field = root.querySelector("wt-input")!.shadowRoot!.querySelector("input")!;
      await userEvent.fill(field, "bo li");
      const tick = () =>
        root
          .querySelector("wt-data-table")
          ?.shadowRoot!.querySelector<HTMLInputElement>('[part="row-checkbox"]');
      await expect.poll(tick).toBeTruthy();
      tick()!.click();
      const bar = root.querySelector("wt-selecting-header")!;
      await expect.poll(() => bar.label).toBe("1 selected");
      bar.shadowRoot!.querySelector<HTMLElement>("[data-test=download]")!.click();
      await expect.poll(() => root.querySelector(shown)).not.toBeNull();
      await expectNoA11yViolations(host);
    },
  );
