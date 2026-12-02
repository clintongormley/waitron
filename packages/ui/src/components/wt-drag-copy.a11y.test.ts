import { afterEach, expect, test } from "vitest";
import { expectNoA11yViolations, mountThemed } from "../a11y-helpers.js";
import { cleanup, host } from "../test-helpers.js";
import { createDragCopy, dragCopyStyles } from "./wt-drag-copy.js";

afterEach(cleanup);

test.each(["light", "dark"] as const)("keeps the active copy decorative in %s", async (theme) => {
  const surface = await mountThemed("<div><button>Move Mains</button></div>", theme);
  const button = surface.querySelector("button")!;
  button.focus();
  const style = document.createElement("style");
  style.textContent = dragCopyStyles.cssText;
  surface.append(style);
  const copy = createDragCopy(surface, "Mains");

  expect(document.activeElement).toBe(button);
  expect(copy.getAttribute("aria-hidden")).toBe("true");
  expect(copy.inert).toBe(true);
  await expectNoA11yViolations(host);
});
