import { html, render } from "lit";
import { afterEach, describe, expect, it } from "vitest";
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

it("keeps the dash drawn under forced colours", async () => {
  await emulateForcedColours("active");
  const { box } = await draw("mixed");
  const dash = getComputedStyle(box, "::before").backgroundColor;
  expect(dash).toBe(getComputedStyle(box).color);
  expect(dash).not.toBe(getComputedStyle(box).backgroundColor);
});
