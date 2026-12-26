import { afterEach, describe, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import type { WtSelectingHeader } from "./wt-selecting-header.js";
import { cleanup, host } from "../test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "../a11y-helpers.js";
import "./wt-selecting-header.js";

afterEach(cleanup);

describe.each(["light", "dark"] as const)("wt-selecting-header a11y (%s theme)", (theme) => {
  test("closed", async () => {
    await mountThemed('<wt-selecting-header label="3 selected" cancel-label="Cancel">', theme);
    await expectNoA11yViolations(host);
  });

  test("open", async () => {
    await mountThemed('<wt-selecting-header open label="3 selected" cancel-label="Cancel">', theme);
    await expectNoA11yViolations(host);
  });

  test("dashboard actions at desktop and phone widths", async () => {
    const header = (await mountThemed(
      '<wt-selecting-header layout="dashboard" open label="3 selected" cancel-label="Cancel" more-label="More actions">',
      theme,
    )) as WtSelectingHeader;
    header.actions = [
      { id: "move", label: "Move to…" },
      { id: "available", label: "Mark available" },
      { id: "unavailable", label: "Mark unavailable", loading: true },
      { id: "delete", label: "Delete", destructive: true },
    ];
    header.style.inlineSize = "900px";
    await header.updateComplete;
    await expectNoA11yViolations(host);

    header.style.inlineSize = "350px";
    await vi.waitFor(() =>
      expect(page.getByRole("button", { name: "More actions" }).query()).not.toBeNull(),
    );
    await expectNoA11yViolations(host);
    await page.getByRole("button", { name: "More actions" }).click();
    await expectNoA11yViolations(host);
  });

  test.each([
    [0, 350],
    [1, 900],
    [3, 350],
  ])("the tick box for all with %i of 3 ticked at %i px", async (selected, width) => {
    const header = (await mountThemed(
      '<wt-selecting-header layout="dashboard" open label="3 selected" cancel-label="Cancel">',
      theme,
    )) as WtSelectingHeader;
    Object.assign(header, {
      selectAllLabel: "Select all",
      selectedCount: selected,
      selectableCount: 3,
    });
    header.actions = [{ id: "delete", label: "Delete", destructive: true, disabled: !selected }];
    header.style.inlineSize = `${width}px`;
    await vi.waitFor(() => expect(header.hasAttribute("data-compact")).toBe(width === 350));
    await header.updateComplete;
    await expectNoA11yViolations(host);
  });
});
