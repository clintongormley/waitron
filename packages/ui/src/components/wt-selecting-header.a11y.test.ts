import { afterEach, describe, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import type { WtSelectingHeader } from "./wt-selecting-header.js";
import { cleanup, host } from "../test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "../a11y-helpers.js";
import "./wt-selecting-header.js";

afterEach(cleanup);

/** The WCAG ratio of two opaque CSS colours, read back from what the browser paints. */
function contrast(a: string, b: string): number {
  const canvas = new OffscreenCanvas(1, 1).getContext("2d")!;
  const [high, low] = [a, b]
    .map((colour) => {
      canvas.fillStyle = colour;
      canvas.fillRect(0, 0, 1, 1);
      const [red, green, blue] = [...canvas.getImageData(0, 0, 1, 1).data].map((channel) => {
        const share = channel / 255;
        return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
    })
    .sort((one, other) => other - one);
  return (high! + 0.05) / (low! + 0.05);
}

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

  test.each(["till", "dashboard"])(
    "the %s bar's edges, rings and words stand out from what is behind them",
    async (layout) => {
      const header = (await mountThemed(
        `<wt-selecting-header layout="${layout}" open label="3 selected" cancel-label="Cancel">`,
        theme,
      )) as WtSelectingHeader;
      Object.assign(header, { selectAllLabel: "Select all", selectableCount: 3 });
      header.actions = [{ id: "delete", label: "Delete", destructive: true }];
      await header.updateComplete;
      const bar = getComputedStyle(header).backgroundColor;
      const button = (selector: string) =>
        getComputedStyle(
          header
            .shadowRoot!.querySelector(selector)!
            .shadowRoot!.querySelector<HTMLElement>("button")!,
        );
      const count = getComputedStyle(header.shadowRoot!.querySelector('[role="status"]')!);
      expect(contrast(count.color, bar)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(button('[part="cancel"]').color, bar)).toBeGreaterThanOrEqual(4.5);
      header.focusCancel();
      expect(contrast(button('[part="cancel"]').outlineColor, bar)).toBeGreaterThanOrEqual(3);
      if (layout === "till") return;
      const remove = button('[data-test="delete"]');
      expect(contrast(remove.color, remove.backgroundColor)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(remove.borderTopColor, bar)).toBeGreaterThanOrEqual(3);
      const box = getComputedStyle(header.shadowRoot!.querySelector(".tick-box")!);
      expect(contrast(box.borderTopColor, bar)).toBeGreaterThanOrEqual(3);
      expect(contrast(box.borderTopColor, box.backgroundColor)).toBeGreaterThanOrEqual(3);
    },
  );
});
