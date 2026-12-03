import { afterEach, expect, it } from "vitest";
import { expectNoA11yViolations, mountThemed } from "../a11y-helpers.js";
import { cleanup, host } from "../test-helpers.js";
import {
  emailLabels as labels,
  fillEmail,
  mountInvoiceEmailForm,
} from "../../test/invoice-email-form.js";

afterEach(cleanup);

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
