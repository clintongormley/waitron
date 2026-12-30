import { it } from "vitest";
import { expectNoA11yViolations } from "@waitron/ui/src/a11y-helpers.js";
import { host } from "@waitron/ui/src/test-helpers.js";
import { show } from "../../test/profile-window.js";
it.each(["light", "dark"] as const)("checks the %s profile with a missing name", async (theme) => {
  const { type, save } = await show(theme);
  await type("minRestMinutes", "11");
  await save();
  await expectNoA11yViolations(host);
});
