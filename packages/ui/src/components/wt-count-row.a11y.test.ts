import { afterEach, describe, test } from "vitest";
import { cleanup, host } from "../test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "../a11y-helpers.js";
import "./wt-count-row.js";

afterEach(cleanup);

describe.each(["light", "dark"] as const)("wt-count-row a11y (%s theme)", (theme) => {
  test.each([
    ["between its limits", 'value="2" min="1" max="3"'],
    ["at its least", 'value="1" min="1" max="3"'],
    ["at its most", 'value="3" min="1" max="3"'],
  ])("%s", async (_, attributes) => {
    await mountThemed(`<wt-count-row label="How many" ${attributes}></wt-count-row>`, theme);
    await expectNoA11yViolations(host);
  });
});
