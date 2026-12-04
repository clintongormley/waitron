import { afterEach, describe, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { expectNoA11yViolations, mountThemed } from "../a11y-helpers.js";
import { cleanup, host } from "../test-helpers.js";
import "./wt-date-range-filter.js";

afterEach(cleanup);

describe.each(["light", "dark"] as const)("date range in %s", (theme) => {
  test.each([false, true])(
    "names the opener and marks the custom error (sheet=%s)",
    async (sheet) => {
      const filter = (await mountThemed(
        `<wt-date-range-filter heading="Operation" chosen="any" ${sheet ? "bottom-sheet" : ""}></wt-date-range-filter>`,
        theme,
      )) as HTMLElementTagNameMap["wt-date-range-filter"];
      filter.choices = [
        { key: "any", label: "Any date" },
        { key: "custom", label: "From / To" },
      ];
      filter.from = {
        name: "from",
        label: "Operation from",
        value: "",
        required: true,
        error: "Choose a date",
      };
      filter.to = { name: "to", label: "Operation to", value: "2028-01-03", required: true };
      filter.addEventListener("wt-date-preset", () => (filter.chosen = "custom"));
      const opener = page.getByRole("button", { name: "Operation: Any date" });
      await userEvent.click(opener);
      await expect
        .element(page.getByRole("menuitemradio", { name: "Any date", checked: true }))
        .toBeVisible();
      await expectNoA11yViolations(host);
      await userEvent.keyboard("{Escape}");
      const menu = filter.shadowRoot!.querySelector("wt-row-actions")!;
      expect(menu.shadowRoot!.activeElement).toBe(opener.element());
      await userEvent.click(opener);
      await userEvent.click(page.getByRole("menuitemradio", { name: "From / To" }));
      await filter.updateComplete;
      const input =
        filter.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
          'wt-input[name="from"]',
        )!;
      await input.updateComplete;
      expect(input.shadowRoot!.querySelector("input")!.getAttribute("aria-invalid")).toBe("true");
      await expectNoA11yViolations(host);
    },
  );
});
