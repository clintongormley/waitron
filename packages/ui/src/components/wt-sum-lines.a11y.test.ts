import { afterEach, describe, test } from "vitest";
import { expectNoA11yViolations, mountThemed } from "../a11y-helpers.js";
import { cleanup, host } from "../test-helpers.js";
import "./wt-sum-lines.js";
import type { WtSumLines } from "./wt-sum-lines.js";

afterEach(cleanup);

describe.each(["light", "dark"] as const)("wt-sum-lines (%s)", (theme) => {
  test.each([undefined, "Stock count in August, on paper · Alex Morgan"])(
    "with detail=%s",
    async (detail) => {
      const el = (await mountThemed(
        `<wt-sum-lines label="Time off owed" total-label="Owed today" total="8 h"></wt-sum-lines>`,
        theme,
      )) as WtSumLines;
      el.lines = [
        { label: "November 2026", value: "+5 h" },
        { label: "Corrected 30 Dec 2026", value: "+3 h", detail },
      ];
      await el.updateComplete;
      await expectNoA11yViolations(host);
    },
  );
});
