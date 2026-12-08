import { html, render } from "lit";
import { afterEach, expect, it } from "vitest";
import { pairedHeadingStyles, pairedHeadingTick } from "./paired-heading.js";
import { largeSuccessMark, largeSuccessMarkStyles } from "./success-mark.js";
import { cleanup, mount } from "./test-helpers.js";

afterEach(cleanup);

it("keeps the small check in the dialog heading slot and draws the large check at ring weight", async () => {
  const root = (await mount("<div></div>")).attachShadow({ mode: "open" });
  root.adoptedStyleSheets = [pairedHeadingStyles.styleSheet!, largeSuccessMarkStyles.styleSheet!];
  render(html`${pairedHeadingTick}${largeSuccessMark}`, root);
  expect(root.querySelector("wt-icon")?.slot).toBe("heading-icon");
  const mark = root.querySelector("svg")!;
  const check = mark.querySelector("path")!;
  expect(mark.getAttribute("aria-hidden")).toBe("true");
  expect(getComputedStyle(check).strokeWidth).toBe(
    getComputedStyle(mark.querySelector("circle")!).strokeWidth,
  );
  expect(check.getBBox().width).toBeGreaterThan(mark.viewBox.baseVal.width / 3);
});
