import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { t } from "../i18n/t.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import "../till-app.js";

afterEach(cleanupWidgets);

it.each(["light", "dark"] as const)(
  "exposes the cash-entry form and its field errors in %s",
  async (theme) => {
    const { el, host } = await mountWidget<HTMLElementTagNameMap["till-drawer-cash"]>(
      "till-drawer-cash",
      { api: { saveDrawerEntry: vi.fn() }, printerId: "bar" },
      theme,
    );
    await expectNoA11yViolations(host);
    const root = el.shadowRoot!;
    const direction = root.querySelector("wt-choice-tile")!;
    expect(direction.label).toBeTruthy();
    await userEvent.click(direction.shadowRoot!.querySelector("button")!);
    const pad = root.querySelector("till-numeric-pad")!;
    await userEvent.click(pad.shadowRoot!.querySelector<HTMLButtonElement>('[data-key="0"]')!);
    await userEvent.click(root.querySelector("[data-cash-action=save]")!);
    const amount = root.querySelector('wt-price-input[name="amount"]')!;
    const input = amount.shadowRoot!.querySelector("input")!;
    expect(input.getAttribute("aria-invalid")).toBe("true");
    const save = root.querySelector<HTMLElementTagNameMap["wt-button"]>(
      'wt-button[data-cash-action="save"]',
    )!;
    expect(save.disabled).toBe(true);
    const explanation = amount.shadowRoot!.querySelector("[data-error]")!;
    expect(explanation.textContent).toBe(t("drawer_entry.amount_error"));
    expect(input.getAttribute("aria-describedby")?.split(" ")).toContain(explanation.id);
    expect(root.querySelector(".form-message")).toBeNull();
    await expectNoA11yViolations(host);
  },
);
