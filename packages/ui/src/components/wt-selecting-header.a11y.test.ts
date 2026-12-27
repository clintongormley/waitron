import { afterEach, describe, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { contrastRatio } from "@waitron/ui-core/theme";
import { cleanup, host } from "../test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "../a11y-helpers.js";
import {
  fourActions,
  moveAvailableDelete,
  part,
  selectionBar,
} from "../selecting-header-test-helpers.js";
import "./wt-selecting-header.js";

afterEach(cleanup);

/** A CSS colour as the browser paints it, as #rrggbb. */
function painted(colour: string): string {
  const canvas = new OffscreenCanvas(1, 1).getContext("2d")!;
  canvas.fillStyle = colour;
  canvas.fillRect(0, 0, 1, 1);
  const channels = [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3);
  return `#${channels.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}
const contrast = (a: string, b: string) => contrastRatio(painted(a), painted(b));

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
    const header = await selectionBar(
      900,
      {
        actions: fourActions.map((action) => ({ ...action, loading: action.id === "unavailable" })),
      },
      theme,
    );
    await expectNoA11yViolations(host);

    header.parentElement!.style.inlineSize = "350px";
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
    await selectionBar(
      width,
      {
        actions: [{ ...moveAvailableDelete[2]!, disabled: !selected }],
        selectAllLabel: "Select all",
        selectedCount: selected,
        selectableCount: 3,
      },
      theme,
    );
    await expectNoA11yViolations(host);
  });

  test.each(["till", "dashboard"] as const)(
    "the %s bar's edges, rings and words stand out from what is behind them",
    async (layout) => {
      const header = await selectionBar(
        900,
        {
          layout,
          actions: moveAvailableDelete.slice(2),
          selectAllLabel: "Select all",
          selectableCount: 3,
        },
        theme,
      );
      const bar = getComputedStyle(header).backgroundColor;
      const button = (selector: string) =>
        getComputedStyle(part(header, selector).shadowRoot!.querySelector("button")!);
      const count = getComputedStyle(part(header, '[role="status"]'));
      expect(contrast(count.color, bar)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(button('[part="cancel"]').color, bar)).toBeGreaterThanOrEqual(4.5);
      header.focusCancel();
      expect(contrast(button('[part="cancel"]').outlineColor, bar)).toBeGreaterThanOrEqual(3);
      if (layout === "till") return;
      const remove = button('[data-test="delete"]');
      expect(contrast(remove.color, remove.backgroundColor)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(remove.borderTopColor, bar)).toBeGreaterThanOrEqual(3);
      const box = getComputedStyle(part(header, ".tick-box"));
      expect(contrast(box.borderTopColor, bar)).toBeGreaterThanOrEqual(3);
      expect(contrast(box.borderTopColor, box.backgroundColor)).toBeGreaterThanOrEqual(3);
    },
  );
});
