import { adoptStyles, html, render } from "lit";
import { afterEach, describe, test } from "vitest";
import { cleanup, host } from "./test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "./a11y-helpers.js";
import { themeChoices } from "./theme-choices.js";
import { choiceGroupStyles } from "./components/choice-group-styles.js";

afterEach(cleanup);

const labels = { theme: "Theme", light: "Light", dark: "Dark", device: "Follow device" };

describe.each(["light", "dark"] as const)("themeChoices a11y (%s theme)", (theme) => {
  test.each(
    (["group", "segmented"] as const).flatMap((layout) =>
      (["light", "dark", "device"] as const).map((active) => [layout, active] as const),
    ),
  )("in %s layout with %s checked", async (layout, active) => {
    const el = await mountThemed("<div></div>", theme);
    const root = el.attachShadow({ mode: "open" });
    adoptStyles(root, [choiceGroupStyles]);
    render(
      html`${themeChoices({
        active,
        labels,
        shortDeviceLabel: "Device",
        onPick: () => {},
        layout,
      })}`,
      root,
    );
    await expectNoA11yViolations(host);
  });
});
