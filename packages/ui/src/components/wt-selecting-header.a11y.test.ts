import { afterEach, describe, test } from "vitest";
import { cleanup, host } from "../test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "../a11y-helpers.js";
import "./wt-selecting-header.js";

afterEach(cleanup);

describe.each(["light", "dark"] as const)("wt-selecting-header a11y (%s theme)", (theme) => {
  test("closed", async () => {
    await mountThemed('<wt-selecting-header label="3 selected" cancel-label="Cancel">', theme);
    await expectNoA11yViolations(host);
  });

  test("open", async () => {
    await mountThemed('<wt-selecting-header open label="3 selected" cancel-label="Cancel">', theme);
    await expectNoA11yViolations(host);
  });
});
