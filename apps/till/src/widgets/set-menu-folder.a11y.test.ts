import { afterEach, expect, it } from "vitest";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import { courses, daily } from "../../test/set-menu-widgets.js";
import { TillSetMenuFolder } from "./set-menu-folder.js";
import { setMenuChoice } from "./set-menu-filter.js";
import type { MenuFilters } from "../menu-filter.js";

afterEach(cleanupWidgets);

const filtered =
  (filters: MenuFilters): TillSetMenuFolder["choiceOf"] =>
  (pick) =>
    setMenuChoice(pick, filters);

it.each(["light", "dark"] as const)("the set-menu folder is accessible in %s", async (theme) => {
  const { el, host } = await mountWidget<TillSetMenuFolder>(
    "till-set-menu-folder",
    { copy: daily, versionId: "lunch", courseNames: courses },
    theme,
  );
  expect(el.shadowRoot?.querySelectorAll("h3")).toHaveLength(3);
  expect(el.shadowRoot?.querySelector("wt-button[disabled]")?.textContent).toContain("Sold out");
  await expectNoA11yViolations(host);
});

it.each(["light", "dark"] as const)(
  "a choice the menu filter rules out is accessible in %s",
  async (theme) => {
    const [soup, ...rest] = daily.offers;
    const { el, host } = await mountWidget<TillSetMenuFolder>(
      "till-set-menu-folder",
      {
        copy: { ...daily, offers: [{ ...soup!, allergens: { milk: {} } }, ...rest] },
        versionId: "lunch",
        courseNames: courses,
        choiceOf: filtered({ diets: [], exclude: { milk: "all" } }),
      },
      theme,
    );
    expect(el.shadowRoot?.querySelector("wt-button[disabled]")?.textContent).toContain(
      "Nothing matches the filter",
    );
    await expectNoA11yViolations(host);
  },
);
