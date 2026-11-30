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
});
