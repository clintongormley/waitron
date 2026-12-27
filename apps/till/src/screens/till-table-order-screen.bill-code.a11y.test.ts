import { afterEach, beforeEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, expectNoA11yViolations } from "../widgets/test-helpers.js";
import {
  billScreen,
  box,
  failedLine,
  showCode,
} from "./till-table-order-screen.bill-code.test-helpers.js";

beforeEach(() => setLocale("en"));
afterEach(() => cleanupWidgets());

it.each([
  ["code", "light", "link"],
  ["code", "dark", "link"],
  ["failure", "light", "refused"],
  ["failure", "dark", "refused"],
] as const)("the window with the %s is accessible in %s", async (state, theme, answer) => {
  const el = await billScreen({ api: box(answer).api }, theme);
  await showCode(el);
  await expect
    .element(state === "code" ? page.getByRole("img", { name: "QR code for Bill 2" }) : failedLine)
    .toBeVisible();
  await expectNoA11yViolations(el.shadowRoot!.querySelector("till-bill-code-sheet")!);
});
