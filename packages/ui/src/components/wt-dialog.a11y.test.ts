import { afterEach, describe, expect, test } from "vitest";
import { cleanup, host } from "../test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "../a11y-helpers.js";
import "./wt-dialog.js";
import "./wt-button.js";
import "./wt-form-actions.js";
import "./wt-help-tooltip.js";
import { setHelpMode } from "../help-mode.js";

afterEach(cleanup);
afterEach(() => setHelpMode(false));

type Openable = HTMLElement & { open: boolean; updateComplete: Promise<unknown> };

describe.each(["light", "dark"] as const)("wt-dialog a11y (%s theme)", (theme) => {
  test.each([false, true])("fixed heading with description/help=%s", async (help) => {
    setHelpMode(help);
    const el = (await mountThemed(
      `<wt-dialog fixed-heading heading="Edit department" ${help ? 'description="Department settings"' : ""}>
      ${help ? '<wt-help-tooltip slot="help" mode="help-mode" aria-label="About departments">Set service preferences.</wt-help-tooltip>' : ""}
      <p style="height:1800px">Department content</p>
      <wt-form-actions slot="footer" error="Try again"><wt-button>Save</wt-button></wt-form-actions>
    </wt-dialog>`,
      theme,
    )) as Openable;
    el.open = true;
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });

  test("open, with a back button, a description and help", async () => {
    setHelpMode(true);
    const el = (await mountThemed(
      `<wt-dialog heading="Fix my hours" description="Thu 26 Nov" description-subtitle back-label="Back">
      <wt-help-tooltip slot="help" mode="help-mode" aria-label="About fixing hours">Change a time.</wt-help-tooltip>
      <p>Till used 16:52</p>
    </wt-dialog>`,
      theme,
    )) as Openable;
    el.open = true;
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });

  test("with a help-mode badge, help off", async () => {
    const el = (await mountThemed(
      '<wt-dialog heading="Void sale"><wt-help-tooltip slot="help" mode="help-mode" aria-label="Help: Void sale">What voiding does.</wt-help-tooltip>This will create a corrective record.</wt-dialog>',
      theme,
    )) as Openable;
    el.open = true;
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });

  test("with a help-mode badge, help on", async () => {
    const el = (await mountThemed(
      '<wt-dialog heading="Void sale"><wt-help-tooltip slot="help" mode="help-mode" aria-label="Help: Void sale">What voiding does.</wt-help-tooltip>This will create a corrective record.</wt-dialog>',
      theme,
    )) as Openable;
    setHelpMode(true);
    el.open = true;
    await el.updateComplete;
    const badge = el.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
      "wt-help-tooltip",
    )!;
    await badge.updateComplete;
    expect(badge.checkVisibility()).toBe(true);
    await expectNoA11yViolations(host, { enable: ["target-size"] });
  });
});
