import { afterEach, describe, test } from "vitest";
import { expectNoA11yViolations, mountThemed } from "../a11y-helpers.js";
import { cleanup, host } from "../test-helpers.js";
import "./wt-sum-lines.js";
import type { WtSumLines } from "./wt-sum-lines.js";

afterEach(cleanup);

describe.each(["light", "dark"] as const)("wt-sum-lines (%s)", (theme) => {
  test.each([undefined, "30 days a year"])("with detail=%s", async (detail) => {
    const el = (await mountThemed(
      `<wt-sum-lines label="What one hour of work costs" total-label="One hour of work costs" total="€13.74"></wt-sum-lines>`,
      theme,
    )) as WtSumLines;
    el.lines = [
      { label: "Hourly wage", value: "€12.00" },
      { label: "Paid holidays", value: "€1.74", detail },
    ];
    await el.updateComplete;
    await expectNoA11yViolations(host);
  });
});
