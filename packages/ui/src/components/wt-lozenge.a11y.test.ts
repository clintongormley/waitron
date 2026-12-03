import { afterEach, describe, test } from "vitest";
import { cleanup, host } from "../test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "../a11y-helpers.js";
import "./wt-lozenge.js";

afterEach(cleanup);

describe.each(["light", "dark"] as const)("wt-lozenge a11y (%s theme)", (theme) => {
  test.each(["neutral", "current", "success", "warning", "danger"])("%s", async (tone) => {
    await mountThemed(`<wt-lozenge tone="${tone}">Needs a look</wt-lozenge>`, theme);
    await expectNoA11yViolations(host);
  });
  test.each(["neutral", "current", "success", "warning", "danger"])("%s, plain", async (tone) => {
    await mountThemed(
      `<wt-lozenge tone="${tone}" style="--wt-lozenge-plain: true">Needs a look</wt-lozenge>`,
      theme,
    );
    await expectNoA11yViolations(host);
  });
  test.each(["neutral", "current", "success", "warning", "danger"])("%s, wrapped", async (tone) => {
    await mountThemed(
      `<div style="inline-size: 60px"><wt-lozenge tone="${tone}" wrap>Replacement corrective invoice</wt-lozenge></div>`,
      theme,
    );
    await expectNoA11yViolations(host);
  });
});
