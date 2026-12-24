import { afterEach, describe, expect, it, test } from "vitest";
import { cleanup, host, mount } from "../test-helpers.js";
import type { StatusDot } from "../index.js";
import "../index.js";

afterEach(cleanup);

test("the package registers the dot", () => {
  expect(customElements.get("dashboard-status-dot")).toBeDefined();
});

async function mountDot(tone: StatusDot["tone"]) {
  const dot = (await mount(
    '<dashboard-status-dot tone="' + tone + '"></dashboard-status-dot>',
  )) as StatusDot;
  return { dot, host };
}
export function computedColour(root: ShadowRoot, value: string): string {
  const probe = document.createElement("span");
  probe.style.color = value;
  root.append(probe);
  const colour = getComputedStyle(probe).color;
  probe.remove();
  return colour;
}

/** The width in pixels `value` (a CSS length, `var(...)` included) computes to inside `root`. */
export function computedLength(root: ShadowRoot | HTMLElement, value: string): number {
  const probe = document.createElement("span");
  probe.style.display = "block";
  probe.style.width = value;
  root.append(probe);
  const width = probe.getBoundingClientRect().width;
  probe.remove();
  return width;
}
describe("the status dot", () => {
  it.each([
    ["success", "var(--wt-color-success)"],
    ["warning", "var(--wt-color-warning)"],
    ["danger", "var(--wt-color-danger)"],
    ["primary", "var(--wt-color-primary)"],
    ["muted", "var(--wt-color-text-muted)"],
  ] as const)("paints a %s dot from %s as a small round dot", async (tone, token) => {
    const { dot, host } = await mountDot(tone);
    const style = getComputedStyle(dot);
    expect(style.backgroundColor).toBe(computedColour(dot.shadowRoot!, token));
    const size = computedLength(host, "var(--wt-space-2)");
    expect(dot.getBoundingClientRect().width).toBe(size);
    expect(dot.getBoundingClientRect().height).toBe(size);
    expect(Number.parseFloat(style.borderTopLeftRadius)).toBeGreaterThanOrEqual(size / 2);
    expect(style.display).toBe("inline-block");
  });

  it("draws a hollow dot as a muted ring with no fill", async () => {
    const { dot } = await mountDot("hollow");
    const style = getComputedStyle(dot);
    expect(style.backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(style.borderTopColor).toBe(
      computedColour(dot.shadowRoot!, "var(--wt-color-text-muted)"),
    );
    expect(Number.parseFloat(style.borderTopWidth)).toBeGreaterThan(0);
  });

  it("draws a busy dot as the small decorative spinner's full ring", async () => {
    const { dot, host } = await mountDot("busy");
    const spinner = dot.shadowRoot!.querySelector("wt-spinner")!;
    expect(spinner.decorative).toBe(true);
    await spinner.updateComplete;
    const ring = spinner.shadowRoot!.querySelector<HTMLElement>(".ring")!;
    const size = computedLength(host, "var(--wt-font-size-sm)");
    expect(ring.getBoundingClientRect().width).toBe(size);
    expect(ring.getBoundingClientRect().height).toBe(size);
    expect(getComputedStyle(dot).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  });

  it("keeps no spinner for a dot that is not busy", async () => {
    const { dot } = await mountDot("busy");
    dot.tone = "success";
    await dot.updateComplete;
    expect(dot.shadowRoot!.querySelector("wt-spinner")).toBeNull();
  });

  it("is hidden from assistive technology", async () => {
    const { dot } = await mountDot("success");
    expect(dot.getAttribute("aria-hidden")).toBe("true");
  });
});
