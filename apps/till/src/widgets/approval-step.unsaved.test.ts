// The Discount and extra sheets' approval step: a dismiss with a PIN half typed asks first.
import { afterEach, beforeEach, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { LitElement, html } from "lit";
import { LeaveController } from "@waitron/ui";
import type { AdjustTarget } from "../state/adjust-target.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import "./discount-sheet.js";
import "./extra-cancel-sheet.js";
import type { TillSupervisorOverrideDialog } from "./supervisor-override-dialog.js";
import { chooseApprover, typeApproverPin } from "./approval-step.test-helpers.js";
import { usePressClock } from "./early-press.test-helpers.js";

const cheese: AdjustTarget = {
  lineId: "cheese",
  name: "Cheese",
  quantity: "1",
  total: "2.00",
  unitTotal: null,
  extra: true,
};

class ApprovalLeaveApp extends LitElement {
  static override properties = { sheet: {}, busy: { type: Boolean } };
  readonly leave = new LeaveController(this);
  sheet: "till-discount-sheet" | "till-extra-cancel-sheet" = "till-discount-sheet";
  busy = false;
  closed = 0;
  override render() {
    const approval = { authorizers: [{ personId: "m-1", displayName: "Marta" }], error: null };
    const close = () => this.closed++;
    return html`${
      this.sheet === "till-discount-sheet"
        ? html`<till-discount-sheet
            .target=${cheese}
            .approval=${approval}
            .busy=${this.busy}
            @adjust-close=${close}
          ></till-discount-sheet>`
        : html`<till-extra-cancel-sheet
            .target=${cheese}
            .approval=${approval}
            .busy=${this.busy}
            @adjust-close=${close}
          ></till-extra-cancel-sheet>`
    }${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("approval-leave-test-app", ApprovalLeaveApp);

usePressClock();
beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

async function mountStep(sheet: ApprovalLeaveApp["sheet"]) {
  const { el: app } = await mountWidget<ApprovalLeaveApp>("approval-leave-test-app", { sheet });
  const host = app.shadowRoot!.querySelector<LitElement>(sheet)!;
  await host.updateComplete;
  const form = host.shadowRoot!.querySelector<TillSupervisorOverrideDialog>(
    "till-supervisor-override-dialog",
  )!;
  await form.updateComplete;
  await chooseApprover(form, "m-1");
  return { app, form };
}
async function question(app: ApprovalLeaveApp) {
  await app.updateComplete;
  const q = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await q.updateComplete;
  await q.shadowRoot!.querySelector("wt-modal")!.updateComplete;
  return q;
}
async function answer(app: ApprovalLeaveApp, decision: "keep" | "discard") {
  const q = await question(app);
  q.shadowRoot!.querySelector<HTMLElement>(`[data-choice=${decision}]`)!.click();
  await expect.poll(() => q.open).toBe(false);
}
/** What the till does on the browser's Back while the sheet is the latest window open. */
async function back(app: ApprovalLeaveApp, sheet: ApprovalLeaveApp["sheet"]) {
  const host = app.shadowRoot!.querySelector(sheet)!;
  await host.shadowRoot!.querySelector("wt-step-sheet")!.requestClose("navigation");
}
/** What the sheet sends when it is swiped down by its grip. */
async function swipe(app: ApprovalLeaveApp, sheet: ApprovalLeaveApp["sheet"]) {
  const host = app.shadowRoot!.querySelector(sheet)!;
  await host.shadowRoot!.querySelector("wt-step-sheet")!.requestClose("swipe");
}
async function escape(form: TillSupervisorOverrideDialog) {
  form.shadowRoot!.querySelector<HTMLElement>("till-numeric-pad")!.focus();
  await userEvent.keyboard("{Escape}");
}

it.each(["till-discount-sheet", "till-extra-cancel-sheet"] as const)(
  "%s: Escape with digits typed asks first, and closes the sheet only on Discard",
  async (sheet) => {
    const { app, form } = await mountStep(sheet);
    await typeApproverPin(form, "12");
    await escape(form);
    expect((await question(app)).open).toBe(true);
    expect(app.closed).toBe(0);
    await answer(app, "keep");
    expect(app.closed).toBe(0);
    expect(form.shadowRoot!.querySelectorAll("[data-pin-dot][data-filled]")).toHaveLength(2);
    await escape(form);
    await answer(app, "discard");
    await expect.poll(() => app.closed).toBe(1);
  },
);

it.each(["till-discount-sheet", "till-extra-cancel-sheet"] as const)(
  "%s: Escape while the PIN is checked closes nothing and asks nothing",
  async (sheet) => {
    const { app, form } = await mountStep(sheet);
    await typeApproverPin(form, "12");
    app.busy = true;
    await app.updateComplete;
    await form.updateComplete;
    await escape(form);
    expect((await question(app)).open).toBe(false);
    expect(app.closed).toBe(0);
  },
);

it.each(["till-discount-sheet", "till-extra-cancel-sheet"] as const)(
  "%s: the browser's Back with digits typed asks first, and closes the sheet only on Discard",
  async (sheet) => {
    const { app, form } = await mountStep(sheet);
    await typeApproverPin(form, "12");
    await back(app, sheet);
    expect((await question(app)).open).toBe(true);
    expect(app.closed).toBe(0);
    await answer(app, "keep");
    expect(app.closed).toBe(0);
    expect(form.shadowRoot!.querySelectorAll("[data-pin-dot][data-filled]")).toHaveLength(2);
    await back(app, sheet);
    await answer(app, "discard");
    await expect.poll(() => app.closed).toBe(1);
  },
);

it.each(["till-discount-sheet", "till-extra-cancel-sheet"] as const)(
  "%s: the browser's Back while the PIN is checked closes nothing and asks nothing",
  async (sheet) => {
    const { app, form } = await mountStep(sheet);
    await typeApproverPin(form, "12");
    app.busy = true;
    await app.updateComplete;
    await form.updateComplete;
    await back(app, sheet);
    expect((await question(app)).open).toBe(false);
    expect(app.closed).toBe(0);
  },
);

it.each(["till-discount-sheet", "till-extra-cancel-sheet"] as const)(
  "%s: a swipe down with digits typed asks first, and closes the sheet only on Discard",
  async (sheet) => {
    const { app, form } = await mountStep(sheet);
    await typeApproverPin(form, "12");
    await swipe(app, sheet);
    expect((await question(app)).open).toBe(true);
    expect(app.closed).toBe(0);
    await answer(app, "keep");
    expect(app.closed).toBe(0);
    expect(form.shadowRoot!.querySelectorAll("[data-pin-dot][data-filled]")).toHaveLength(2);
    await swipe(app, sheet);
    await answer(app, "discard");
    await expect.poll(() => app.closed).toBe(1);
  },
);
