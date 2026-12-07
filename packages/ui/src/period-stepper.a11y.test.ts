import { html, render } from "lit";
import { afterEach, describe, test } from "vitest";
import { cleanup, host } from "./test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "./a11y-helpers.js";
import { baseStyles } from "./base-styles.js";
import { periodStepper, periodStepperStyles, type PeriodStepperOptions } from "./period-stepper.js";

afterEach(cleanup);

const base: PeriodStepperOptions = {
  title: html`<h2>30 Nov – 6 Dec 2026</h2>`,
  candidates: ["28 September – 4 October 2026", "May 2026"],
  previousLabel: "Previous week",
  nextLabel: "Next week",
  onStep: () => {},
};

describe.each(["light", "dark"] as const)("periodStepper a11y (%s theme)", (theme) => {
  test.each([
    ["with Today", { ...base, todayLabel: "Today", onToday: () => {} }],
    ["without Today", base],
    [
      "with one step disabled",
      { ...base, nextDisabled: true, todayLabel: "Today", onToday: () => {} },
    ],
  ] as const)("%s", async (_, options) => {
    const el = await mountThemed("<div></div>", theme);
    const root = el.attachShadow({ mode: "open" });
    root.adoptedStyleSheets = [baseStyles.styleSheet!, periodStepperStyles.styleSheet!];
    render(html`<div role="group" aria-label="Week">${periodStepper(options)}</div>`, root);
    await Promise.all(
      [
        ...root.querySelectorAll<HTMLElement & { updateComplete: Promise<unknown> }>("wt-button"),
      ].map((button) => button.updateComplete),
    );
    await expectNoA11yViolations(host);
  });
});
