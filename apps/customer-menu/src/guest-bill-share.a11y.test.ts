import { qrSvg } from "@waitron/shared/src/qr.js";
import { expectNoA11yViolations } from "@waitron/ui/src/a11y-helpers.js";
import { WAITRON_DEFAULTS } from "@waitron/ui-core/theme/waitron";
import { expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { openSharedBill } from "../test/shared-bill.js";
import { prepareMenuAppearance } from "./customer-menu-appearance.js";

vi.mock("@waitron/shared/src/qr.js", { spy: true });

it.each(["#fbf7ef", "#1f2928"])("the shared bill's window is accessible on %s", async (color) => {
  const look = prepareMenuAppearance(WAITRON_DEFAULTS, {
    pageColor: color,
    textColor: color === "#1f2928" ? "#f5f1e7" : "#2b211b",
    headingColor: color === "#1f2928" ? "#f5b995" : "#8c2f1b",
    headingFont: "serif",
    textFont: "system",
  });
  const customer = await openSharedBill({}, look);
  await expectNoA11yViolations(customer.parentElement!);
  vi.mocked(qrSvg).mockImplementationOnce(() => {
    throw new Error();
  });
  await page.getByRole("button", { name: "Share QR code" }).click();
  const again = page.getByRole("button", { name: "Try again" });
  await expect.element(again).toBeVisible();
  await expectNoA11yViolations(customer.parentElement!);
  await again.click();
  await expect.element(page.getByRole("img", { name: "QR code for Bill 2" })).toBeVisible();
  await expectNoA11yViolations(customer.parentElement!);
});
