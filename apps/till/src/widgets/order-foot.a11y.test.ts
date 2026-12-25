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

const CLOSES = { print: false, email: false, waiting: false, onPress: () => {} };

describe.each(["light", "dark"] as const)("order foot a11y (%s theme)", (theme) => {
  it.each([
    ["with Pay and a count on Send", { payAmount: "59.00", sendCount: 5 }],
    ["with two dishes", { payAmount: "59.00", sendCount: 2 }],
    ["with nothing to send", { payAmount: "12.50", sendCount: 0 }],
    ["with no Pay, while busy", { payAmount: null, sendCount: 1, busy: true }],
    [
      "with Pay and Send disabled",
      { payAmount: "59.00", payDisabled: true, sendCount: 2, sendDisabled: true },
    ],
    ["closing a paid bill", { closes: { ...CLOSES, print: true, email: true } }],
    ["closing a bill whose receipt can go no way", { closes: CLOSES }],
  ] as const)("has no violations %s", async (_name, props: Partial<TillOrderFoot>) => {
    const { host } = await mountWidget<TillOrderFoot>("test-order-foot", props, theme);
    await expectNoA11yViolations(host);
  });
});
