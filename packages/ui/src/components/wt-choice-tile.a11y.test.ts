import { afterEach, describe, expect, test } from "vitest";
import { page } from "vitest/browser";
import { expectNoA11yViolations, mountThemed } from "../a11y-helpers.js";
import { cleanup, host } from "../test-helpers.js";
import "./wt-choice-tile.js";
import "./wt-icon.js";

afterEach(cleanup);

describe.each(["light", "dark"] as const)("wt-choice-tile (%s)", (theme) => {
  test("pills", async () => {
    await mountThemed(
      `<div>
        <wt-choice-tile variant="pill" label="Bill 1" selected></wt-choice-tile>
        <wt-choice-tile variant="pill" label="New bill"></wt-choice-tile>
        <wt-choice-tile variant="pill" label="Bill 2" disabled></wt-choice-tile>
        <wt-choice-tile variant="pill" label="Bacon" hint="+€1.50" selected><span slot="detail">Gluten · Milk</span></wt-choice-tile>
      </div>`,
      theme,
    );
    await expectNoA11yViolations(host);
  });
  test.each(["start", "end", "none", "hidden"])("%s check", async (position) => {
    await mountThemed(
      `<div>
        <wt-choice-tile check-position="${position}" label="Whole bill" hint="€73.20" selected></wt-choice-tile>
        <wt-choice-tile check-position="${position}" label="Split equally" hint="Between guests"></wt-choice-tile>
        <wt-choice-tile check-position="${position}" label="Items" disabled></wt-choice-tile>
        <wt-choice-tile check-position="${position}" label="Tables" selected busy></wt-choice-tile>
        <wt-choice-tile check-position="${position}" label="Bacon" hint="+€1.50" selected><span slot="detail">Gluten · Milk</span></wt-choice-tile>
      </div>`,
      theme,
    );
    await expectNoA11yViolations(host);
  });
  test("row-sized actions", async () => {
    await mountThemed(
      `<div>
        <wt-choice-tile size="row" check-position="none" label="Print again" hint="Bar"><wt-icon slot="leading" name="printer"></wt-icon></wt-choice-tile>
        <wt-choice-tile size="row" check-position="none" label="Make it a full invoice" hint="for a company"><wt-icon slot="leading" name="page"></wt-icon></wt-choice-tile>
        <wt-choice-tile size="row" check-position="none" label="Refund" hint="up to €80.52" disabled><wt-icon slot="leading" name="undo"></wt-icon></wt-choice-tile>
      </div>`,
      theme,
    );
    await expectNoA11yViolations(host);
  });
  test("a row that opens more choices, closed and open", async () => {
    await mountThemed(
      `<div>
        <wt-choice-tile size="row" check-position="none" label="Print again" hint="Bar" aria-expanded="false"><wt-icon slot="leading" name="printer"></wt-icon></wt-choice-tile>
        <wt-choice-tile size="row" check-position="none" label="Print again" hint="Bar" aria-expanded="true"><wt-icon slot="leading" name="printer"></wt-icon></wt-choice-tile>
      </div>`,
      theme,
    );
    await expectNoA11yViolations(host);
  });
  test("a row that opens a further step keeps its label and hint as its name", async () => {
    await mountThemed(
      `<div>
        <wt-choice-tile size="row" check-position="none" label="Reopen bill" hint="Table 4" chevron><wt-icon slot="leading" name="undo"></wt-icon></wt-choice-tile>
      </div>`,
      theme,
    );
    const button = host.querySelector("wt-choice-tile")!.shadowRoot!.querySelector("button")!;
    await expect.element(page.elementLocator(button)).toHaveAccessibleName("Reopen bill Table 4");
    await expectNoA11yViolations(host);
  });
  test("large tiles", async () => {
    await mountThemed(
      `<div>
        <wt-choice-tile size="large" check-position="hidden" label="5%" hint="€3.66"></wt-choice-tile>
        <wt-choice-tile size="large" check-position="hidden" label="10%" hint="€7.32" selected></wt-choice-tile>
        <wt-choice-tile size="large" check-position="hidden" label="15%" hint="€10.98" disabled></wt-choice-tile>
        <wt-choice-tile size="large" check-position="none" label="Custom amount"></wt-choice-tile>
      </div>`,
      theme,
    );
    await expectNoA11yViolations(host);
  });
  test("medium-weight labels", async () => {
    await mountThemed(
      `<div>
        <wt-choice-tile label-weight="medium" label="Bearnaise" hint="+€1.50" selected><span slot="detail">Eggs</span></wt-choice-tile>
        <wt-choice-tile label-weight="medium" label="Rare"></wt-choice-tile>
        <wt-choice-tile label-weight="medium" label="Chips" disabled></wt-choice-tile>
      </div>`,
      theme,
    );
    await expectNoA11yViolations(host);
  });
});
