import { afterEach, describe, it } from "vitest";
import type { MenuState } from "../api/client.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import "./menu-switcher.js";
import type { TillMenuSwitcher } from "./menu-switcher.js";
import { openMenuBox } from "./menu-switcher.test-helpers.js";

const lunch = {
  id: "cat-food",
  name: "Food",
  isDefault: true,
  orderable: true,
  audience: "customer" as const,
};
const staff = {
  id: "cat-drinks",
  name: "Drinks",
  isDefault: false,
  orderable: true,
  audience: "staff" as const,
};

const running: MenuState["service"] = {
  open: true,
  zoneOpen: true,
  periodName: "Bar",
  periodOccurrenceKey: "bar-2026-11-30",
  nextPeriod: { name: "Lunch", startsAt: "13:00", endsAt: "16:30" },
  closedZoneName: null,
  keepOpen: { periodId: "bar", periodName: "Bar", endsAt: "13:00", running: true },
};

const closed: MenuState["service"] = {
  ...running,
  open: false,
  periodName: null,
  periodOccurrenceKey: null,
  keepOpen: null,
};

afterEach(cleanupWidgets);

describe.each(["light", "dark"] as const)("till-menu-switcher a11y (%s theme)", (theme) => {
  it("the closed box and its panel open with one menu have no violations", async () => {
    const { el, host } = await mountWidget<TillMenuSwitcher>(
      "till-menu-switcher",
      { menus: [lunch], selectedId: "cat-food", service: running },
      theme,
    );
    await expectNoA11yViolations(host);
    await openMenuBox(el);
    await expectNoA11yViolations(host);
  });

  it("the panel open with two menus has no violations", async () => {
    const { el, host } = await mountWidget<TillMenuSwitcher>(
      "till-menu-switcher",
      { menus: [lunch, staff], selectedId: "cat-food", service: running },
      theme,
    );
    await openMenuBox(el);
    await expectNoA11yViolations(host);
  });

  it("the panel open with no menu on has no violations", async () => {
    const { el, host } = await mountWidget<TillMenuSwitcher>(
      "till-menu-switcher",
      { menus: [], selectedId: "", service: closed },
      theme,
    );
    await expectNoA11yViolations(host);
    await openMenuBox(el);
    await expectNoA11yViolations(host);
  });
});
