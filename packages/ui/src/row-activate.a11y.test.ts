import { html, render } from "lit";
import { afterEach, describe, test } from "vitest";
import { cleanup, host } from "./test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "./a11y-helpers.js";
import { baseStyles } from "./base-styles.js";
import { rowActivate, rowActivateStyles } from "./row-activate.js";
import "./components/wt-row-actions.js";
import "./components/wt-button.js";

afterEach(cleanup);

describe.each(["light", "dark"] as const)("rowActivate a11y (%s theme)", (theme) => {
  test.each([
    ["enabled", false],
    ["disabled", true],
  ] as const)("in a row with a menu, %s", async (_, disabled) => {
    const el = await mountThemed("<div></div>", theme);
    const root = el.attachShadow({ mode: "open" });
    root.adoptedStyleSheets = [baseStyles.styleSheet!, rowActivateStyles.styleSheet!];
    render(
      html`<table>
        <thead>
          <tr>
            <th scope="col">Name</th>
            <th scope="col">Actions</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              ${rowActivate({ label: "Edit: Starters", onClick: () => {}, disabled })}Starters
            </td>
            <td>
              <wt-row-actions label="Actions: Starters"
                ><wt-button icon="menu-edit">Edit</wt-button></wt-row-actions
              >
            </td>
          </tr>
        </tbody>
      </table>`,
      root,
    );
    root.querySelector<HTMLButtonElement>(".row-activate")!.focus();
    await expectNoA11yViolations(host);
  });
});
