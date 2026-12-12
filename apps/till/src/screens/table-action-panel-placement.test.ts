import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { styleMap } from "lit/directives/style-map.js";
import { html, render } from "lit";
import type { WtStepSheet } from "@waitron/ui/src/components/wt-step-sheet.js";
import { elementPixels, slidIn } from "@waitron/ui/src/test-helpers.js";
import "@waitron/ui/src/components/wt-step-sheet.js";
import { cleanupWidgets, mountWidget, resetPage } from "../widgets/test-helpers.js";
import { orderSheetPlacement } from "./table-action-panel-placement.js";

afterEach(cleanupWidgets);
afterEach(resetPage);

const WHITE = [255, 255, 255];

/** A step open in a `column` px order column at the window's end, over a white page. */
async function inColumn(width: number, column: number, kind: "modal" | "bottom" | "in" | "beside") {
  await page.viewport(width, 700);
  const { host } = await mountWidget("wt-button", {});
  const start = width - column;
  const row = kind === "beside" ? `position: fixed; left: ${start + 20}px; top: 80px` : "";
  render(
    html`<div data-page style="position: fixed; inset: 0; background: white">
        <span
          data-anchor
          style="position: fixed; left: ${start}px; top: 20px; inline-size: 40px; block-size: 40px"
        ></span>
        <span data-row style="${row}; inline-size: 300px; block-size: 40px"></span>
      </div>
      <wt-step-sheet
        heading="Step"
        ?modal=${kind === "modal"}
        style=${styleMap(orderSheetPlacement({ start, end: 0 }))}
        ><p style="block-size: 200px">Rows</p></wt-step-sheet
      >`,
    host,
  );
  const step = host.querySelector<WtStepSheet>("wt-step-sheet")!;
  if (kind === "in" || kind === "beside") step.anchor = host.querySelector("[data-anchor]");
  if (kind === "beside") step.clear = host.querySelector("[data-row]");
  step.open = true;
  await step.updateComplete;
  const panel =
    step.shadowRoot!.querySelector("wt-dialog")?.shadowRoot!.querySelector("dialog") ??
    step.shadowRoot!.querySelector<HTMLElement>('[part="sheet"]')!;
  await slidIn(panel);
  const at = await elementPixels(host.querySelector("[data-page]")!);
  const box = panel.getBoundingClientRect();
  return { at, box, start, middle: box.top + box.height / 2 };
}

it.each(["modal", "bottom", "in"] as const)(
  "keeps the shadow of a sheet in the order column off the menu beside it: %s",
  async (kind) => {
    const { at, box, start, middle } = await inColumn(1024, 400, kind);
    expect(box.left).toBeCloseTo(start, 0);
    for (const out of [2, 8, 16]) expect(at(start - out, middle)).toEqual(WHITE);
  },
);

it.each(["modal", "bottom"] as const)(
  "still draws the shadow beside a sheet narrower than its column: %s",
  async (kind) => {
    const { at, box, start, middle } = await inColumn(1600, 900, kind);
    expect(box.left - start).toBeGreaterThan(30);
    const [near, far] = [at(box.left - 3, middle), at(start + 5, middle)];
    expect(near[0]).toBeLessThan(far[0]!);
  },
);

it("still draws the shadow of a panel that stands beside its row, over the menu", async () => {
  const { at, box, start, middle } = await inColumn(1024, 400, "beside");
  expect(box.right).toBeLessThan(start + 20);
  expect(at(box.left - 3, middle)[0]).toBeLessThan(250);
});
