import { afterEach, describe, expect, it } from "vitest";
import { LitElement, html } from "lit";
import type { TableWarning } from "../state/table-signals.js";
import { warningChip, stepChipStyles } from "./step-chip.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";

class StepChipA11yHost extends LitElement {
  static override styles = stepChipStyles;
  static override properties = { step: { attribute: false }, now: { attribute: false } };
  declare step: TableWarning;
  declare now: number;
  override render() {
    return html`${warningChip(this.step, "T4", this.now, () => {})}`;
  }
}
customElements.define("step-chip-a11y-host", StepChipA11yHost);

afterEach(cleanupWidgets);

describe.each(["light", "dark"] as const)("warning chip a11y (%s theme)", (theme) => {
  it("has no violations with the elapsed warning and Snooze", async () => {
    const { el, host } = await mountWidget<StepChipA11yHost>(
      "step-chip-a11y-host",
      {
        now: Date.parse("2026-10-22T21:47:00.000Z"),
        step: { kind: "no_order_yet", dueAt: "2026-10-22T21:42:00.000Z" },
      },
      theme,
    );
    expect(el.shadowRoot!.querySelector("[data-warning-snooze]")).not.toBeNull();
    await expectNoA11yViolations(host);
  });
});
