import { afterEach, describe, expect, test } from "vitest";
import { page } from "vitest/browser";
import { cleanup, host } from "../test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "../a11y-helpers.js";
import "./wt-count-row.js";

afterEach(cleanup);

describe.each(["light", "dark"] as const)("wt-count-row a11y (%s theme)", (theme) => {
  test.each([
    ["between its limits", 'value="2" min="1" max="3"'],
    ["at its least", 'value="1" min="1" max="3"'],
    ["at its most", 'value="3" min="1" max="3"'],
  ])("%s", async (_, attributes) => {
    await mountThemed(`<wt-count-row label="How many" ${attributes}></wt-count-row>`, theme);
    await expectNoA11yViolations(host);
  });
});

describe.each(["light", "dark"] as const)(
  "wt-count-row blank and error a11y (%s theme)",
  (theme) => {
    test("blank", async () => {
      const el = (await mountThemed(
        '<wt-count-row label="Guests" min="1" clearable></wt-count-row>',
        theme,
      )) as HTMLElementTagNameMap["wt-count-row"];
      el.value = null;
      await el.updateComplete;
      await expectNoA11yViolations(host);
      await expect
        .element(page.getByRole("group", { name: "Guests" }).getByText("–"))
        .toBeVisible();
    });

    test("required", async () => {
      await mountThemed(
        '<wt-count-row label="Seats" value="1" min="1" required></wt-count-row>',
        theme,
      );
      await expectNoA11yViolations(host);
      await expect
        .element(page.getByRole("group", { name: "Seats" }))
        .toHaveAttribute("aria-description", "Required");
    });

    test("with an error, required", async () => {
      const el = (await mountThemed(
        '<wt-count-row label="Seats" value="1" min="1" required></wt-count-row>',
        theme,
      )) as HTMLElementTagNameMap["wt-count-row"];
      el.error = "Enter the seats.";
      await el.updateComplete;
      await expectNoA11yViolations(host);
      await expect.element(page.getByText("Enter the seats.")).toBeVisible();
      await expect
        .element(page.getByRole("group", { name: "Seats" }))
        .toHaveAttribute("aria-description", "Enter the seats.");
    });
  },
);
