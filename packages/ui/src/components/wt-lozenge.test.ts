import { afterEach, expect, test } from "vitest";
import { cleanup, mount } from "../test-helpers.js";
import type { WtLozenge } from "./wt-lozenge.js";
import "./wt-lozenge.js";

afterEach(cleanup);

const TONES = {
  neutral: ["--wt-color-badge-neutral-tint", "--wt-color-text"],
  current: ["--wt-color-surface-lifted", "--wt-color-primary-text"],
  success: ["--wt-color-tab-ready-tint", "--wt-color-badge-success-text"],
  warning: ["--wt-color-notice-warning-tint", "--wt-color-warning"],
  danger: ["--wt-color-notice-danger-tint", "--wt-color-danger"],
} as const;

const ALL_TOKENS = [...new Set(Object.values(TONES).flat())];

/** Gives every badge token its own colour, so a painted colour names the one token it came from. */
function paintTokens(el: HTMLElement): Map<string, string> {
  const painted = new Map<string, string>();
  ALL_TOKENS.forEach((token, index) => {
    const value = `rgb(${index + 1}, ${index + 11}, ${index + 21})`;
    el.style.setProperty(token, value);
    painted.set(token, value);
  });
  return painted;
}

const chipOf = (el: WtLozenge) => el.shadowRoot!.querySelector("span")!;

for (const [tone, [ground, text]] of Object.entries(TONES)) {
  test(`the ${tone} tone paints ${ground} under ${text}`, async () => {
    const el = (await mount(`<wt-lozenge tone="${tone}">Words</wt-lozenge>`)) as WtLozenge;
    const painted = paintTokens(el);
    const style = getComputedStyle(chipOf(el));
    expect(style.backgroundColor).toBe(painted.get(ground));
    expect(style.color).toBe(painted.get(text));
  });
}

test("a badge with no tone is neutral, and says so", async () => {
  const el = (await mount("<wt-lozenge>Sundries</wt-lozenge>")) as WtLozenge;
  expect(el.tone).toBe("neutral");
  const painted = paintTokens(el);
  const style = getComputedStyle(chipOf(el));
  expect(style.backgroundColor).toBe(painted.get("--wt-color-badge-neutral-tint"));
  expect(style.color).toBe(painted.get("--wt-color-text"));
});

test("an unknown tone paints as neutral", async () => {
  const el = (await mount('<wt-lozenge tone="purple">Words</wt-lozenge>')) as WtLozenge;
  const painted = paintTokens(el);
  const style = getComputedStyle(chipOf(el));
  expect(style.backgroundColor).toBe(painted.get("--wt-color-badge-neutral-tint"));
  expect(style.color).toBe(painted.get("--wt-color-text"));
});

test("the tone property is reflected, so a tone set in code paints too", async () => {
  const el = (await mount("<wt-lozenge>Words</wt-lozenge>")) as WtLozenge;
  el.tone = "danger";
  await el.updateComplete;
  expect(el.getAttribute("tone")).toBe("danger");
  const painted = paintTokens(el);
  expect(getComputedStyle(chipOf(el)).backgroundColor).toBe(
    painted.get("--wt-color-notice-danger-tint"),
  );
});

test("a badge is fully rounded, small bold text, padded, with no border, and never wraps", async () => {
  const el = (await mount("<wt-lozenge>Words</wt-lozenge>")) as WtLozenge;
  el.style.setProperty("--wt-radius-full", "77px");
  el.style.setProperty("--wt-font-size-sm", "13px");
  el.style.setProperty("--wt-font-weight-bold", "700");
  el.style.setProperty("--wt-space-1", "3px");
  el.style.setProperty("--wt-space-2", "9px");
  const style = getComputedStyle(chipOf(el));
  expect(style.borderTopLeftRadius).toBe("77px");
  expect(style.fontSize).toBe("13px");
  expect(style.fontWeight).toBe("700");
  expect([style.paddingTop, style.paddingBottom]).toEqual(["3px", "3px"]);
  expect([style.paddingLeft, style.paddingRight]).toEqual(["9px", "9px"]);
  expect(style.borderTopStyle).toBe("none");
  expect(style.textWrapMode).toBe("nowrap");
  expect(style.textOverflow).toBe("ellipsis");
});

for (const [tone, [, text]] of Object.entries(TONES)) {
  test(`--wt-lozenge-plain draws the ${tone} badge as plain ${text} text`, async () => {
    const el = (await mount(`<wt-lozenge tone="${tone}">Words</wt-lozenge>`)) as WtLozenge;
    const painted = paintTokens(el);
    el.style.setProperty("--wt-font-size-sm", "13px");
    el.style.setProperty("--wt-font-weight-normal", "400");
    el.style.setProperty("--wt-lozenge-plain", "true");
    const style = getComputedStyle(chipOf(el));
    expect(style.backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect([style.paddingTop, style.paddingLeft]).toEqual(["0px", "0px"]);
    expect(style.borderTopLeftRadius).toBe("0px");
    expect(style.color).toBe(painted.get(text));
    expect([style.fontSize, style.fontWeight]).toEqual(["13px", "400"]);
    expect(style.textOverflow).toBe("ellipsis");
  });
}

test("the words are slotted, so the badge shows whatever the page puts inside it", async () => {
  const el = (await mount("<wt-lozenge>Breakfast</wt-lozenge>")) as WtLozenge;
  expect(chipOf(el).querySelector("slot")).not.toBeNull();
  expect(el.textContent).toContain("Breakfast");
});

for (const parent of ["display: block", "display: flex", "display: grid; justify-items: start"]) {
  test(`in a box too narrow for its words (${parent}), a badge shrinks to the box and cuts its words with an ellipsis`, async () => {
    const box = await mount(
      `<div style="${parent}; inline-size: 60px"><wt-lozenge>Replacement corrective invoice</wt-lozenge></div>`,
    );
    const el = box.querySelector("wt-lozenge") as WtLozenge;
    await el.updateComplete;
    const chip = chipOf(el);
    const outer = box.getBoundingClientRect();
    const host = el.getBoundingClientRect();
    const drawn = chip.getBoundingClientRect();
    expect(host.right).toBeLessThanOrEqual(outer.right);
    expect(drawn.right).toBeLessThanOrEqual(host.right);
    expect(chip.scrollWidth).toBeGreaterThan(chip.clientWidth);
    expect(getComputedStyle(chip).textOverflow).toBe("ellipsis");
    // Chromium draws an ellipsis only at the end of a block container's own line, never a flex one's.
    expect(getComputedStyle(chip).display).toBe("block");
  });
}
