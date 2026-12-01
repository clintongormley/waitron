import { afterEach, beforeEach, describe, it } from "vitest";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import "./selection-foot.test-helpers.js";
import type { TestSelectionFoot } from "./selection-foot.test-helpers.js";

const originalLocale = currentLocale();

beforeEach(() => setLocale("en"));

afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

describe.each(["light", "dark"] as const)("selection foot a11y (%s theme)", (theme) => {
  it.each([
    ["with all three enabled", { removeCount: 3, sendCount: 2 }],
    ["with nothing to remove", { removeCount: 0, sendCount: 2, removeDisabled: true }],
    ["with nothing to send", { removeCount: 3, sendCount: 0, sendDisabled: true }],
    [
      "with all three disabled while busy",
      {
        removeCount: 3,
        sendCount: 2,
        removeDisabled: true,
        moveDisabled: true,
        sendDisabled: true,
      },
    ],
  ] as const)("has no violations %s", async (_name, props: Partial<TestSelectionFoot>) => {
    const { host } = await mountWidget<TestSelectionFoot>("test-selection-foot", props, theme);
    await expectNoA11yViolations(host);
  });
});
