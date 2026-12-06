import { afterEach, describe, expect, it } from "vitest";
import type { TillDragBin } from "./drag-bin.js";
import "./drag-bin.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";

afterEach(cleanupWidgets);

describe.each(["light", "dark"] as const)("drag bin a11y (%s theme)", (theme) => {
  it.each([false, true])("hot %s has no violations", async (hot) => {
    const { el, host } = await mountWidget<TillDragBin>("till-drag-bin", { hot }, theme);
    expect(el.getAttribute("aria-hidden")).toBe("true");
    await expectNoA11yViolations(host);
  });

  it("keeps the floor target's dashed edge when the table is over it", async () => {
    const { el } = await mountWidget<TillDragBin>(
      "till-drag-bin",
      { hot: true, slot: "drag-bin" },
      theme,
    );
    expect(getComputedStyle(el).borderTopStyle).toBe("dashed");
    expect(getComputedStyle(el).borderTopWidth).toBe("2px");
  });

  it("draws the bin icon in the danger colour, as the word", async () => {
    const { el, host } = await mountWidget<TillDragBin>("till-drag-bin", {}, theme);
    const probe = document.createElement("span");
    probe.style.color = "var(--wt-color-danger)";
    host.append(probe);
    const danger = getComputedStyle(probe).color;
    const icon = el.shadowRoot!.querySelector("wt-icon")!;
    expect(getComputedStyle(icon).color).toBe(danger);
    expect(getComputedStyle(el).color).toBe(danger);
  });
});
