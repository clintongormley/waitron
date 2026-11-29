import { afterEach, beforeEach, describe, it } from "vitest";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import "./order-foot.test-helpers.js";
import type { TestOrderFoot as TillOrderFoot } from "./order-foot.test-helpers.js";

const originalLocale = currentLocale();

beforeEach(() => setLocale("en"));

afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

describe.each(["light", "dark"] as const)("order foot a11y (%s theme)", (theme) => {
  it.each([
    ["with Menu, Pay and a count on Send", { menu: true, payAmount: "59.00", sendCount: 5 }],
    ["without Menu", { menu: false, payAmount: "59.00", sendCount: 2 }],
    ["with nothing to send", { menu: true, payAmount: "12.50", sendCount: 0 }],
    ["with no Pay, while busy", { menu: false, payAmount: null, sendCount: 1, busy: true }],
    [
      "with Pay and Send disabled",
      { menu: true, payAmount: "59.00", payDisabled: true, sendCount: 2, sendDisabled: true },
    ],
  ] as const)("has no violations %s", async (_name, props: Partial<TillOrderFoot>) => {
    const { host } = await mountWidget<TillOrderFoot>("test-order-foot", props, theme);
    await expectNoA11yViolations(host);
  });
});
