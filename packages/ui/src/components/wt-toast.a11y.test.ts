import axe from "axe-core";
import { afterEach, describe, expect, test } from "vitest";
import { cleanup, host } from "../test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "../a11y-helpers.js";
import "./wt-toast.js";

afterEach(cleanup);

describe.each(["light", "dark"] as const)("wt-toast a11y (%s theme)", (theme) => {
  test.each(["info", "error"] as const)("an open %s toast", async (tone) => {
    await mountThemed(
      `<wt-toast open tone="${tone}" message="2 new alerts" close-label="Close" duration="0"></wt-toast>`,
      theme,
    );
    await expectNoA11yViolations(host);
  });

  test.each(["info", "error"] as const)("an open %s toast with an action", async (tone) => {
    await mountThemed(
      `<wt-toast open tone="${tone}" message="Price saved" close-label="Close" duration="0"><button slot="action">Undo</button></wt-toast>`,
      theme,
    );
    await expectNoA11yViolations(host);
  });

  test.each(["", "open held"])("a toast with no visible message (%s)", async (state) => {
    await mountThemed(`<wt-toast ${state} message="x" close-label="Close"></wt-toast>`, theme);
    await expectNoA11yViolations(host);
  });

  test("detects a close button with no name", async () => {
    const el = await mountThemed(
      '<wt-toast open message="2 new alerts" close-label="Close" duration="0"></wt-toast>',
      theme,
    );
    el.shadowRoot!.querySelector(".close")!.removeAttribute("aria-label");
    const result = await axe.run(host);
    expect(result.violations.map(({ id }) => id)).toContain("button-name");
  });
});

describe.each(["light", "dark"] as const)("wt-toast bar a11y (%s theme)", (theme) => {
  test("the teal Undo action is readable on a dark bar", async () => {
    const el = await mountThemed(
      '<wt-toast variant="bar" open duration="0" message="Croquettes removed"><button slot="action">Undo</button></wt-toast>',
      theme,
    );
    const toast = el.shadowRoot!.querySelector(".toast")!;
    const action = el.querySelector("button")!;
    expect(getComputedStyle(toast).backgroundColor).toBe("rgb(35, 31, 32)");
    expect(getComputedStyle(action).color).toBe("rgb(127, 211, 234)");
    await expectNoA11yViolations(host);
  });
});
