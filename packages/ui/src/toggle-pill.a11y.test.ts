import { html, render } from "lit";
import { afterEach, describe, expect, test } from "vitest";
import { cleanup, elementPixels, emulateForcedColours, host } from "./test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "./a11y-helpers.js";
import { togglePill, togglePillStyles } from "./toggle-pill.js";

afterEach(cleanup);

async function mountPills(theme?: "light" | "dark") {
  const el = await mountThemed("<div></div>", theme);
  const root = el.attachShadow({ mode: "open" });
  root.adoptedStyleSheets = [togglePillStyles.styleSheet!];
  render(
    html`<div class="toggle-pills" role="group" aria-label="Dietary">
      ${togglePill({ label: "Halal", pressed: false, onClick: () => {} })}
      ${togglePill({ label: "Vegan", pressed: true, onClick: () => {} })}
      ${togglePill({
        label: "Vegetarian",
        hint: "· from Vegan",
        pressed: true,
        derived: true,
        onClick: () => {},
      })}
      ${togglePill({
        label: "No fish",
        hint: "· from Vegan",
        pressed: true,
        derived: true,
        disabled: true,
        onClick: () => {},
      })}
      ${togglePill({ label: "Kosher", pressed: false, disabled: true, onClick: () => {} })}
      ${togglePill({ label: "None", pressed: false, dashed: true, onClick: () => {} })}
    </div>`,
    root,
  );
  return [...root.querySelectorAll<HTMLButtonElement>("button")];
}

describe.each(["light", "dark"] as const)("togglePill a11y (%s theme)", (theme) => {
  test("off, on, derived and disabled pills pass, contrast included", async () => {
    await mountPills(theme);
    await expectNoA11yViolations(host);
  });
});

describe("togglePill in forced colours", () => {
  afterEach(() => emulateForcedColours(null));

  test("an on pill still looks different from an off one", async () => {
    await emulateForcedColours("active");
    const buttons = await mountPills();
    const at = await elementPixels(host);
    const inside = (b: HTMLButtonElement) => {
      const box = b.getBoundingClientRect();
      return at(box.left + box.width / 2, box.top + 3);
    };
    expect(inside(buttons[1]!)).not.toEqual(inside(buttons[0]!));
  });
});
