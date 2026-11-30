import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { MenuState } from "../api/client.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import "./menu-switcher.js";
import type { TillMenuSwitcher } from "./menu-switcher.js";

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

async function openBox(el: TillMenuSwitcher): Promise<void> {
  const dropdown = el.shadowRoot!.querySelector("wt-row-actions")!;
  await dropdown.updateComplete;
  await userEvent.click(dropdown.shadowRoot!.querySelector("button")!);
  await vi.waitFor(() =>
    expect(dropdown.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(true),
  );
}

describe.each(["light", "dark"] as const)("till-menu-switcher a11y (%s theme)", (theme) => {
  it("the closed box and its panel open with one menu have no violations", async () => {
    const { el, host } = await mountWidget<TillMenuSwitcher>(
      "till-menu-switcher",
      { menus: [lunch], selectedId: "cat-food", service: running },
      theme,
    );
    await expectNoA11yViolations(host);
    await openBox(el);
    await expectNoA11yViolations(host);
  });

  it("the panel open with two menus has no violations", async () => {
    const { el, host } = await mountWidget<TillMenuSwitcher>(
      "till-menu-switcher",
      { menus: [lunch, staff], selectedId: "cat-food", service: running },
      theme,
    );
    await openBox(el);
    await expectNoA11yViolations(host);
  });

  it("the panel open with no menu on has no violations", async () => {
    const { el, host } = await mountWidget<TillMenuSwitcher>(
      "till-menu-switcher",
      { menus: [], selectedId: "", service: closed },
      theme,
    );
    await expectNoA11yViolations(host);
    await openBox(el);
    await expectNoA11yViolations(host);
  });
});
