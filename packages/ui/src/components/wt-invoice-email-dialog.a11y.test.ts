import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { expectNoA11yViolations, mountThemed } from "../a11y-helpers.js";
import { cleanup, host } from "../test-helpers.js";
import "./wt-invoice-email-dialog.js";

const labels = {
  heading: "Send by email",
  address: "Customer email",
  invalid: "Enter an email address like name@example.com.",
  fixFields: "Correct the marked fields.",
  send: "Send",
  cancel: "Cancel",
};

afterEach(cleanup);

for (const theme of ["light", "dark"] as const)
  it.each(["closed", "empty", "ready", "invalid", "refused", "sending"] as const)(
    `has no violations while %s in ${theme}`,
    async (state) => {
      await mountThemed("<div></div>", theme);
      const form = document.createElement("wt-invoice-email-dialog");
      form.labels = labels;
      form.open = state !== "closed";
      host.append(form);
      await form.updateComplete;
      const dialog = form.shadowRoot!.querySelector("wt-dialog")!;
      await dialog.updateComplete;
      const native = dialog.shadowRoot!.querySelector("dialog")!;
      expect(native.matches(":modal")).toBe(form.open);
      if (state !== "closed" && state !== "empty") {
        const field = dialog.querySelector("wt-input")!;
        await field.updateComplete;
        await userEvent.fill(
          page.elementLocator(field.shadowRoot!.querySelector("input")!),
          state === "invalid" ? "ana@" : "ana@example.com",
        );
        if (state === "invalid") {
          dialog.querySelector<HTMLElement>("[data-email-send]")!.click();
          await form.updateComplete;
          expect(field.error).toBe(labels.invalid);
        }
        if (state === "refused") {
          form.refusal = { message: "Email is unavailable." };
          await form.updateComplete;
          expect(dialog.querySelector("wt-form-actions")!.error).toBe("Email is unavailable.");
        }
        if (state === "sending") {
          form.busy = true;
          await form.updateComplete;
          expect(field.disabled).toBe(true);
        }
      }
      await expectNoA11yViolations(host);
    },
  );
