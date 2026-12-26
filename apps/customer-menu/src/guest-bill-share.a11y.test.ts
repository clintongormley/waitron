import { qrSvg } from "@waitron/shared/src/qr.js";
import { expectNoA11yViolations } from "@waitron/ui/src/a11y-helpers.js";
import { WAITRON_DEFAULTS } from "@waitron/ui-core/theme/waitron";
import { expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { menuAppearances } from "../test/published-menu.js";
import { openSharedBill } from "../test/shared-bill.js";
import { prepareMenuAppearance } from "./customer-menu-appearance.js";

vi.mock("@waitron/shared/src/qr.js", { spy: true });

it.each(["light", "dark"] as const)("is accessible, and draws again, in %s", async (theme) => {
  const customer = await openSharedBill();
  customer.appearance = prepareMenuAppearance(WAITRON_DEFAULTS, menuAppearances[theme]);
  await expectNoA11yViolations(customer.parentElement!);
  vi.mocked(qrSvg).mockThrowOnce(new Error());
  await page.getByRole("button", { name: "Share QR code" }).click();
  const failed = page.getByText("Request unsuccessful, please try again.");
  const code = page.getByRole("img", { name: "QR code for Bill 2" });
  await expect.element(failed).toBeVisible();
  expect(code.query()).toBeNull();
  const again = page.getByRole("button", { name: "Try again" });
  await expectNoA11yViolations(customer.parentElement!);
  await again.click();
  await expect.element(code).toBeVisible();
  expect(failed.query()).toBeNull();
  await expectNoA11yViolations(customer.parentElement!);
});
