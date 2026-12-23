import { LitElement, html } from "lit";
import { afterEach, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { LeaveController } from "@waitron/ui";
import { t } from "../i18n/t.js";
import { cleanupWidgets, dialogClosed, mountWidget } from "../widgets/test-helpers.js";
import "./ways-to-order-dialog.js";

class CollectionHost extends LitElement {
  readonly leave = new LeaveController(this);
  override render() {
    return html`<dashboard-collection-dialog></dashboard-collection-dialog>
      ${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("collection-leave-host", CollectionHost);
afterEach(cleanupWidgets);

it("keeps a changed limit on Escape and discards it on Cancel", async () => {
  const { el } = await mountWidget<CollectionHost>("collection-leave-host", {});
  const editor = el.shadowRoot!.querySelector("dashboard-collection-dialog")!;
  const open = () =>
    editor.show(
      {
        revision: 0,
        doc: {
          enabled: false,
          zoneId: null,
          preparationMinutes: 20,
          intervalMinutes: 15,
          limit: 6,
        },
        counters: [],
        periods: [],
      },
      el,
    );
  open();
  await editor.updateComplete;
  const dialog = editor.shadowRoot!.querySelector("wt-dialog")!;
  const limit = () =>
    editor.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-number-stepper"]>(
      "wt-number-stepper[name=limit]",
    )!;
  await userEvent.fill(limit().shadowRoot!.querySelector("input")!, "9");
  await userEvent.keyboard("{Escape}");
  const warning = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await expect.poll(() => warning.open).toBe(true);
  await userEvent.click(warning.shadowRoot!.querySelector("[data-choice=keep]")!);
  await expect.poll(() => warning.open).toBe(false);
  expect(limit().value).toBe("9");
  const closed = dialogClosed(dialog);
  await userEvent.click(dialog.querySelector("wt-button[slot=cancel]")!);
  await closed;
  open();
  await editor.updateComplete;
  expect(limit().value).toBe("6");
});
