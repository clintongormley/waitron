import { afterEach, describe, expect, test } from "vitest";
import { cleanup, host } from "../test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "../a11y-helpers.js";
import "./wt-segmented-control.js";

afterEach(cleanup);
describe.each(["light", "dark"] as const)("%s", (theme) => {
  test("an inherited choice with the followed value outlined", async () => {
    const el = (await mountThemed(
      '<wt-segmented-control label="Service" inherited-suffix="inherited"></wt-segmented-control>',
      theme,
    )) as HTMLElementTagNameMap["wt-segmented-control"];
    const inherit = { value: "", label: "Inherit", inherited: true } as const;
    el.options = [inherit, { value: "table", label: "Table service" }];
    el.inheritedValue = "table";
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });
  test("hidden visible label keeps the radio group named", async () => {
    const el = (await mountThemed(
      '<wt-segmented-control label="On the till: Starters" hide-label></wt-segmented-control>',
      theme,
    )) as HTMLElementTagNameMap["wt-segmented-control"];
    el.options = [
      { value: "false", label: "Fire now" },
      { value: "true", label: "Hold for later" },
    ];
    el.value = "true";
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });
  test("choices with a detail line, one of them chosen", async () => {
    const el = (await mountThemed(
      '<wt-segmented-control label="Columns" scroll-overflow></wt-segmented-control>',
      theme,
    )) as HTMLElementTagNameMap["wt-segmented-control"];
    el.options = [
      { value: "waiting", label: "Waiting", detail: "12" },
      { value: "ready", label: "Ready", detail: "3", attention: true },
    ];
    el.value = "waiting";
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });
  test.each(
    (["default", "dark"] as const).flatMap((variant) =>
      ["public", "staff_only", "not_sold_separately"].map((value) => [variant, value] as const),
    ),
  )("%s variant, selected %s", async (variant, value) => {
    const el = (await mountThemed(
      `<wt-segmented-control label="Ordered on its own by" variant="${variant}"></wt-segmented-control>`,
      theme,
    )) as HTMLElementTagNameMap["wt-segmented-control"];
    el.options = [
      { value: "public", label: "Anyone" },
      { value: "staff_only", label: "Staff only" },
      { value: "not_sold_separately", label: "Nobody" },
    ];
    el.value = value;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelectorAll('[aria-checked="true"]')).toHaveLength(1);
    await expectNoA11yViolations(host);
  });
  test.each(
    (["default", "dark"] as const).flatMap((variant) =>
      [false, true].map((disabled) => [variant, disabled] as const),
    ),
  )("%s variant, invalid group, disabled=%s", async (variant, disabled) => {
    const el = (await mountThemed(
      `<wt-segmented-control label="Ordered on its own by" variant="${variant}"></wt-segmented-control>`,
      theme,
    )) as HTMLElementTagNameMap["wt-segmented-control"];
    el.options = [{ value: "staff_only", label: "Staff only" }];
    el.value = "staff_only";
    el.disabled = disabled;
    el.error = "Choose who can order this dish.";
    el.hint = "Only staff can order it on its own.";
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector('[role="radiogroup"]')!.getAttribute("aria-invalid")).toBe(
      "true",
    );
    await expectNoA11yViolations(host);
  });
});
