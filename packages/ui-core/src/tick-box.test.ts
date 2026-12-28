import { html, render } from "lit";
import { afterEach, describe, expect, it, onTestFinished } from "vitest";
import { mountThemed } from "./a11y-helpers.js";
import { cleanup, emulateForcedColours } from "./test-helpers.js";
import { CHECK_ICON_PATH } from "./components/wt-icon.js";
import { tickBox, tickBoxStyles } from "./tick-box.js";

afterEach(async () => {
  cleanup();
  await emulateForcedColours(null);
});

const draw = async (state: boolean | "mixed", theme: "light" | "dark" = "light") => {
  const el = await mountThemed("<div></div>", theme);
  render(
    html`<style>
        ${tickBoxStyles}</style
      >${tickBox(state, "mine")}`,
    el,
  );
  const colour = (token: string) => {
    const probe = document.createElement("i");
    probe.style.color = `var(${token})`;
    el.append(probe);
    return getComputedStyle(probe).color;
  };
  return { box: el.querySelector<HTMLElement>(".tick-box.mine")!, colour };
};

describe.each(["light", "dark"] as const)("%s theme", (theme) => {
  it("draws an edge only when empty", async () => {
    const { box, colour } = await draw(false, theme);
    const style = getComputedStyle(box);
    expect([style.width, style.height, style.borderRadius]).toEqual(["24px", "24px", "6px"]);
    expect(style.borderColor).toBe(colour("--wt-color-text-muted"));
    expect(style.backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(box.querySelector("wt-icon")).toBeNull();
    expect(getComputedStyle(box, "::before").content).toBe("none");
    expect(box.getAttribute("aria-hidden")).toBe("true");
  });

  it("fills and draws a tick when ticked", async () => {
    const { box, colour } = await draw(true, theme);
    expect(getComputedStyle(box).backgroundColor).toBe(colour("--wt-color-primary"));
    const icon = box.querySelector("wt-icon")!;
    await icon.updateComplete;
    expect(getComputedStyle(icon).color).toBe(colour("--wt-color-on-primary"));
    expect(icon.shadowRoot!.querySelector("path")!.getAttribute("d")).toBe(CHECK_ICON_PATH);
  });

  it("fills and draws a dash for some", async () => {
    const { box, colour } = await draw("mixed", theme);
    expect(getComputedStyle(box).backgroundColor).toBe(colour("--wt-color-primary"));
    expect(box.querySelector("wt-icon")).toBeNull();
    const dash = getComputedStyle(box, "::before");
    expect([dash.width, dash.height]).toEqual(["12px", "2px"]);
    expect(dash.backgroundColor).toBe(colour("--wt-color-on-primary"));
  });
});

describe.each([
  ["100%", 16, 14],
  ["200%", 32, 16],
])("with text at %s", (_, root, iconSize) => {
  const inside = (box: HTMLElement) => {
    const { left, top } = box.getBoundingClientRect();
    return {
      left: left + box.clientLeft,
      top: top + box.clientTop,
      right: left + box.clientLeft + box.clientWidth,
      bottom: top + box.clientTop + box.clientHeight,
    };
  };

  it("keeps the tick within the box's edge, in the middle", async () => {
    onTestFinished(() => void document.documentElement.style.removeProperty("font-size"));
    document.documentElement.style.fontSize = `${root}px`;
    const { box } = await draw(true);
    const icon = box.querySelector("wt-icon")!;
    await icon.updateComplete;
    const room = inside(box);
    const mark = icon.shadowRoot!.querySelector("path")!.getBoundingClientRect();
    expect(mark.width).toBeGreaterThan(0);
    expect.soft(mark.left).toBeGreaterThanOrEqual(room.left);
    expect.soft(mark.top).toBeGreaterThanOrEqual(room.top);
    expect.soft(mark.right).toBeLessThanOrEqual(room.right);
    expect.soft(mark.bottom).toBeLessThanOrEqual(room.bottom);
    const drawn = icon.getBoundingClientRect();
    expect.soft([drawn.width, drawn.height]).toEqual([iconSize, iconSize]);
    expect.soft(drawn.left - room.left).toBeCloseTo(room.right - drawn.right);
    expect.soft(drawn.top - room.top).toBeCloseTo(room.bottom - drawn.bottom);
    expect([box.offsetWidth, box.offsetHeight]).toEqual([24, 24]);
  });

  it("keeps the dash and the box at their sizes", async () => {
    onTestFinished(() => void document.documentElement.style.removeProperty("font-size"));
    document.documentElement.style.fontSize = `${root}px`;
    const { box } = await draw("mixed");
    const dash = getComputedStyle(box, "::before");
    expect([dash.width, dash.height]).toEqual(["12px", "2px"]);
    expect([box.clientWidth, box.clientHeight]).toEqual([20, 20]);
    expect([box.offsetWidth, box.offsetHeight]).toEqual([24, 24]);
  });
});

it("keeps the dash drawn under forced colours", async () => {
  await emulateForcedColours("active");
  const { box } = await draw("mixed");
  const dash = getComputedStyle(box, "::before").backgroundColor;
  expect(dash).toBe(getComputedStyle(box).color);
  expect(dash).not.toBe(getComputedStyle(box).backgroundColor);
});
