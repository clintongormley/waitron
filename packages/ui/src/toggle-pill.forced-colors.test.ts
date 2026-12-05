import { html, render } from "lit";
import { afterEach, beforeEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, elementPixels, emulateForcedColours, mount } from "./test-helpers.js";
import { togglePill, togglePillStyles } from "./toggle-pill.js";

beforeEach(() => emulateForcedColours("active"));
afterEach(async () => {
  cleanup();
  await emulateForcedColours(null);
});

/** The pixel the contrast theme paints for a system colour, read from a swatch the theme leaves alone. */
async function systemColour(name: "Highlight"): Promise<number[]> {
  const swatch = await mount(
    `<div style="width: 20px; height: 20px; forced-color-adjust: none; background: ${name}"></div>`,
  );
  const box = swatch.getBoundingClientRect();
  return (await elementPixels(swatch))(box.left + 10, box.top + 10);
}

test("a keyboard-focused pill that is on is ringed in the theme's highlight colour", async () => {
  const highlight = await systemColour("Highlight");
  const wrapper = await mount('<div style="padding: 20px"></div>');
  const root = wrapper.attachShadow({ mode: "open" });
  root.adoptedStyleSheets = [togglePillStyles.styleSheet!];
  render(
    html`<button>Before</button>
      <div class="toggle-pills" role="group" aria-label="Allergens">
        ${togglePill({ label: "Milk", pressed: true, onClick: () => {} })}
      </div>`,
    root,
  );
  const pill = root.querySelector<HTMLButtonElement>(".toggle-pill")!;
  root.querySelector<HTMLButtonElement>("button")!.focus();
  await userEvent.tab();
  expect(pill.matches(":focus-visible")).toBe(true);
  const box = pill.getBoundingClientRect();
  const at = await elementPixels(wrapper);
  expect(at(box.left + box.width / 2, box.top - 3)).toEqual(highlight);
});

test("an on pill still looks different from an off one", async () => {
  const wrapper = await mount("<div></div>");
  const root = wrapper.attachShadow({ mode: "open" });
  root.adoptedStyleSheets = [togglePillStyles.styleSheet!];
  render(
    html`<div class="toggle-pills" role="group" aria-label="Dietary">
      ${togglePill({ label: "Halal", pressed: false, onClick: () => {} })}
      ${togglePill({ label: "Vegan", pressed: true, onClick: () => {} })}
    </div>`,
    root,
  );
  const [off, on] = [...root.querySelectorAll<HTMLButtonElement>("button")];
  const at = await elementPixels(wrapper);
  const inside = (b: HTMLButtonElement) => {
    const box = b.getBoundingClientRect();
    return at(box.left + box.width / 2, box.top + 3);
  };
  expect(inside(on!)).not.toEqual(inside(off!));
});
