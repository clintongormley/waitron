import { html, render } from "lit";
import { afterEach, describe, test } from "vitest";
import { cleanup, host } from "./test-helpers.js";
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
