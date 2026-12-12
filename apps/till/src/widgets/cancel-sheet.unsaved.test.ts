import { afterEach, beforeEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LitElement, html } from "lit";
import { LeaveController } from "@waitron/ui";
import { actionSheetPart, slidIn } from "@waitron/ui/src/test-helpers.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import type { CancellationRead } from "../api/line-cancel-types.js";
import "./cancel-sheet.js";
import type { TillCancelSheet } from "./cancel-sheet.js";
import { chooseApprover, typeApproverPin } from "./approval-step.test-helpers.js";
import { usePressClock } from "./early-press.test-helpers.js";

const read: CancellationRead = {
  billId: "bill",
  revision: 4,
  billRevision: 2,
  context: {
    billStatus: "open",
    stage: "started",
    components: [
      {
        id: "ticket",
        lineId: "dish",
        state: "preparing",
        firedAt: "2026-10-19T10:00:00Z",
        requestedAt: null,
        stationId: "station-1",
        quantity: "1.000",
        kitchenQuantity: "1.000",
        servedQuantity: "0.000",
        cancelledQuantity: "0.000",
      },
    ],
  },
};

class CancelLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  closed = 0;
  override render() {
    return html`<till-cancel-sheet
        lineId="dish"
        name="Croquetas"
        .consent=${read}
        .approval=${{ authorizers: [{ personId: "m-1", displayName: "Marta" }], error: null }}
        @cancel-item-close=${() => this.closed++}
      ></till-cancel-sheet
      >${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("cancel-leave-test-app", CancelLeaveApp);

usePressClock();
beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

async function mountStep() {
  const { el: app } = await mountWidget<CancelLeaveApp>("cancel-leave-test-app", {});
  const sheet = app.shadowRoot!.querySelector<TillCancelSheet>("till-cancel-sheet")!;
  await sheet.updateComplete;
  const form = sheet.shadowRoot!.querySelector("till-supervisor-override-dialog")!;
  await form.updateComplete;
  await slidIn(actionSheetPart(sheet.shadowRoot!));
  await chooseApprover(form, "m-1");
  return { app, sheet, form };
}
async function question(app: CancelLeaveApp) {
  await app.updateComplete;
  const q = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await q.updateComplete;
  await q.shadowRoot!.querySelector("wt-modal")!.updateComplete;
  return q;
}
async function answer(app: CancelLeaveApp, decision: "keep" | "discard") {
  const q = await question(app);
  q.shadowRoot!.querySelector<HTMLElement>(`[data-choice=${decision}]`)!.click();
  await expect.poll(() => q.open).toBe(false);
}
const tapOutside = () =>
  userEvent.click(page.elementLocator(document.body), { position: { x: 5, y: 5 } });

it("Escape with digits typed asks first, and closes the sheet only on Discard", async () => {
  const { app, form } = await mountStep();
  await typeApproverPin(form, "12");
  form.shadowRoot!.querySelector<HTMLElement>("till-numeric-pad")!.focus();
  await userEvent.keyboard("{Escape}");
  expect((await question(app)).open).toBe(true);
  expect(app.closed).toBe(0);
  await answer(app, "keep");
  expect(app.closed).toBe(0);
  expect(form.shadowRoot!.querySelectorAll("[data-pin-dot]")).toHaveLength(2);
  form.shadowRoot!.querySelector<HTMLElement>("till-numeric-pad")!.focus();
  await userEvent.keyboard("{Escape}");
  await answer(app, "discard");
  await expect.poll(() => app.closed).toBe(1);
});

it("a tap outside with nothing typed closes the sheet at once", async () => {
  const { app } = await mountStep();
  await tapOutside();
  expect(app.closed).toBe(1);
  expect((await question(app)).open).toBe(false);
});

it("a tap outside while Who approves is open closes only the list", async () => {
  const { app, form } = await mountStep();
  const field = form.shadowRoot!.querySelector("wt-combobox")!;
  await userEvent.click(page.elementLocator(field.shadowRoot!.querySelector(".trigger")!));
  await expect
    .poll(() => field.shadowRoot!.querySelector("[popover]")!.matches(":popover-open"))
    .toBe(true);
  await tapOutside();
  await expect
    .poll(() => field.shadowRoot!.querySelector("[popover]")!.matches(":popover-open"))
    .toBe(false);
  expect(app.closed).toBe(0);
  await tapOutside();
  expect(app.closed).toBe(1);
});
