import { afterEach, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { expectNoA11yViolations, mountThemed } from "../a11y-helpers.js";
import { cleanup, host } from "../test-helpers.js";
import "./wt-date-range-filter.js";

afterEach(cleanup);

test.each(["light", "dark"] as const)(
  "the %s date menu has a named opener and a checked choice",
  async (theme) => {
    const filter = (await mountThemed(
      '<wt-date-range-filter heading="Operation" chosen="any"></wt-date-range-filter>',
      theme,
    )) as HTMLElementTagNameMap["wt-date-range-filter"];
    filter.choices = [
      { key: "any", label: "Any date" },
      { key: "custom", label: "From / To" },
    ];
    const opener = page.getByRole("button", { name: "Operation: Any date" });
    await userEvent.click(opener);
    await expect
      .element(page.getByRole("menuitemradio", { name: "Any date", checked: true }))
      .toBeVisible();
    await expectNoA11yViolations(host);
    await userEvent.keyboard("{Escape}");
    const menu = filter.shadowRoot!.querySelector("wt-row-actions")!;
    expect(menu.shadowRoot!.activeElement).toBe(opener.element());
  },
);
