import { afterEach, expect, it, onTestFinished } from "vitest";
import { page } from "vitest/browser";
import { expectNoA11yViolations, mountThemed } from "../a11y-helpers.js";
import { cleanup, host } from "../test-helpers.js";
import {
  emailLabels as labels,
  fillEmail,
  mountInvoiceEmailForm,
} from "../../test/invoice-email-form.js";

afterEach(cleanup);

it.each(["light", "dark"] as const)(
  "has no violations with its buttons stacked in %s",
  async (theme) => {
    onTestFinished(() => page.viewport(414, 896));
    await page.viewport(390, 844);
    await mountThemed("<div></div>", theme);
    const { form, field, actions } = await mountInvoiceEmailForm(host);
    form.stackOnPhone = true;
    await form.updateComplete;
    await fillEmail(field!, "ana@example.com");
    expect(actions.hasAttribute("stacked")).toBe(true);
    await expectNoA11yViolations(host);
  },
);

for (const theme of ["light", "dark"] as const)
  it.each(["closed", "empty", "ready", "invalid", "refused", "sending"] as const)(
    `has no violations while %s in ${theme}`,
    async (state) => {
      await mountThemed("<div></div>", theme);
      const { form, dialog, field, send, actions } = await mountInvoiceEmailForm(host, {
        open: state !== "closed",
      });
      expect(dialog.shadowRoot!.querySelector("dialog")!.matches(":modal")).toBe(form.open);
      if (field && state !== "empty")
        await fillEmail(field, state === "invalid" ? "ana@" : "ana@example.com");
      if (state === "invalid") send.click();
      if (state === "refused") form.refusal = { message: "Email is unavailable." };
      if (state === "sending") form.busy = true;
      await form.updateComplete;
      if (state === "invalid") expect(field!.error).toBe(labels.invalid);
      if (state === "refused") expect(actions.error).toBe("Email is unavailable.");
      if (state === "sending") expect(field!.disabled).toBe(true);
      await expectNoA11yViolations(host);
    },
  );
