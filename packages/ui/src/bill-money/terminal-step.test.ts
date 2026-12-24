import { billMoneyWords } from "../i18n/bill-money-strings.js";
import { html, render } from "lit";
import { expect, it, vi } from "vitest";
import * as ui from "../index.js";

it("requires confirmation of the displayed amount without a till PIN prompt", async () => {
  const root = document.body.appendChild(document.createElement("div"));
  try {
    const confirm = vi.fn();
    const step = ui.terminalStep({
      locale: "ca-ES-valencia",
      total: "5,00 €",
      backLabel: "Back",
      confirmed: false,
      attempted: true,
      sending: false,
      confirm,
      record: vi.fn(),
      back: vi.fn(),
    });
    render(html`${step.body}${step.footer.main}`, root);
    const toggle = root.querySelector("wt-switch")!;
    await toggle.updateComplete;
    expect(toggle.label).toContain("5,00 €");
    expect(root.querySelector('[role="alert"]')?.textContent).toContain(
      billMoneyWords("ca-ES-valencia")["give_back.terminal_required"],
    );
    expect(root.textContent).not.toContain("PIN");
    expect(root.querySelector("wt-button")!.disabled).toBe(true);
    toggle.dispatchEvent(new CustomEvent("wt-change", { detail: { checked: true } }));
    expect(confirm).toHaveBeenCalledWith(true);
  } finally {
    root.remove();
  }
});
