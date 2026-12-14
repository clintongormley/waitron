import { html, render } from "lit";
import { afterEach, describe, test } from "vitest";
import { cleanup, host } from "./test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "./a11y-helpers.js";
import { baseStyles } from "./base-styles.js";
import { tickListRows, tickListStyles } from "./tick-list.js";

afterEach(cleanup);

const row = {
  id: "gone",
  label: "The old box is switched off for good.",
  description: "If two boxes sell, it cannot be undone.",
  required: true,
};

describe.each(["light", "dark"] as const)("tick list a11y (%s theme)", (theme) => {
  test.each([
    ["a required row", row],
    ["a required row with an error", { ...row, error: "Confirm it." }],
  ] as const)("%s", async (_, tick) => {
    const el = await mountThemed("<div></div>", theme);
    const root = el.attachShadow({ mode: "open" });
    root.adoptedStyleSheets = [baseStyles.styleSheet!, tickListStyles.styleSheet!];
    render(
      html`<fieldset class="tick-list tick-list-full-size">
        <legend>The old box may still be working</legend>
        ${tickListRows({
          name: "old-server-gone",
          inputIdPrefix: "old-box-",
          rows: [tick],
          getSelected: () => new Set(),
          change: () => {},
        })}
      </fieldset>`,
      root,
    );
    await expectNoA11yViolations(host);
  });
});
