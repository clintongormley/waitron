import { html, render } from "lit";
import { afterEach, expect, it } from "vitest";
import { pairedHeadingStyles, pairedHeadingTick } from "./paired-heading.js";
import { largeSuccessMark, largeSuccessMarkStyles } from "./success-mark.js";
import { cleanup, mount } from "./test-helpers.js";

afterEach(cleanup);

it("draws the large success mark as a filled green disc with the contrasting check", async () => {
  const host = await mount("<div></div>");
  const root = host.attachShadow({ mode: "open" });
  host.style.setProperty("--wt-color-success", "rgb(0, 120, 80)");
  host.style.setProperty("--wt-color-on-success", "rgb(255, 255, 255)");
  root.adoptedStyleSheets = [pairedHeadingStyles.styleSheet!, largeSuccessMarkStyles.styleSheet!];
  render(html`${pairedHeadingTick}${largeSuccessMark}`, root);
  expect(root.querySelector("wt-icon")?.slot).toBe("heading-icon");
  const mark = root.querySelector(".large-success-mark")!;
  const disc = getComputedStyle(mark);
  expect(mark.getAttribute("aria-hidden")).toBe("true");
  expect(disc.backgroundColor).toBe("rgb(0, 120, 80)");
  expect([disc.width, disc.height]).toEqual(["56px", "56px"]);
  const check = mark.querySelector("wt-icon")!;
  expect(check.getAttribute("name")).toBe("check");
  expect(getComputedStyle(check).color).toBe("rgb(255, 255, 255)");
  expect(getComputedStyle(check).width).toBe("32px");
});
