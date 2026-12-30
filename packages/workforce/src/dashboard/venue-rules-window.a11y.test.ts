import { it } from "vitest";
import { expectNoA11yViolations } from "@waitron/ui/src/a11y-helpers.js";
import { host } from "@waitron/ui/src/test-helpers.js";
import { showVenue } from "../../test/venue-rules.js";
it.each(["light", "dark"] as const)(
  "checks the %s break form, invalid and refused",
  async (theme) => {
    const { type, save, request } = await showVenue(theme);
    await expectNoA11yViolations(host);
    await type("minutes", "121");
    await save();
    await expectNoA11yViolations(host);
    await type("minutes", "20");
    request.mockRejectedValueOnce({ code: "rule_profile.changed" });
    await save();
    await expectNoA11yViolations(host);
  },
);
