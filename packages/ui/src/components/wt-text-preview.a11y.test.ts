import { afterEach, it } from "vitest";
import { expectNoA11yViolations, mountThemed } from "../a11y-helpers.js";
import { cleanup, host } from "../test-helpers.js";
import "../index.js";

afterEach(cleanup);

it.each(["light", "dark"] as const)("draws a named, readable region in %s", async (theme) => {
  await mountThemed(
    '<wt-text-preview label="Example report" text="{&quot;code&quot;: &quot;route.dish_not_sent&quot;}"></wt-text-preview>',
    theme,
  );
  await expectNoA11yViolations(host);
});
