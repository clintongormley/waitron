import { it } from "vitest";
import { expectNoA11yViolations } from "@waitron/ui/src/a11y-helpers.js";
import { host } from "@waitron/ui/src/test-helpers.js";
import { show } from "../../test/contract-window.js";
it.each(["light", "dark"] as const)(
  "checks the %s contract and its date question",
  async (theme) => {
    const { type, save, ready } = await show(undefined, theme);
    await expectNoA11yViolations(host);
    await type("hours", "30");
    await save();
    await ready();
    await expectNoA11yViolations(host);
  },
);

it.each(["light", "dark"] as const)(
  "checks the %s limit fields after missing days",
  async (theme) => {
    const { press, ready } = await show([], theme);
    await press("[data-add-rule]");
    await ready();
    await press("[data-rule-done]");
    await expectNoA11yViolations(host);
  },
);
