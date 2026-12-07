import { afterEach, beforeEach, expect, it } from "vitest";
import { LitElement, html } from "lit";
import { LeaveController } from "@waitron/ui";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { invoiceBack } from "../../test/invoice-screen.js";
import { fill, screenProps } from "../../test/customer-change-screen.js";
import { setLocale, t } from "../i18n/t.js";
import "./customer-change-screen.js";
import type { TillCustomerChangeScreen } from "./customer-change-screen.js";

class CustomerChangeLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  readonly props = screenProps();
  closes = 0;
  override render() {
    return html`<till-customer-change-screen
        .change=${this.props.change}
        .api=${this.props.api}
        .backLabel=${"F/7"}
        @customer-change-cancel=${() => this.closes++}
      ></till-customer-change-screen
      >${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("customer-change-leave-test-app", CustomerChangeLeaveApp);
beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

async function mount() {
  const { el: app } = await mountWidget<CustomerChangeLeaveApp>(
    "customer-change-leave-test-app",
    {},
  );
  const screen = app.shadowRoot!.querySelector<TillCustomerChangeScreen>(
    "till-customer-change-screen",
  )!;
  await screen.updateComplete;
  await screen.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
  return { app, screen };
}

async function question(app: CustomerChangeLeaveApp) {
  await app.updateComplete;
  const q = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await q.updateComplete;
  await q.shadowRoot!.querySelector("wt-modal")!.updateComplete;
  return q;
}

it("Back with a change asks, keeps the edit, then discards once", async () => {
  const { app, screen } = await mount();
  const input = await fill(screen, "legalName", "Acme Restauración SL");
  invoiceBack(screen).click();
  const q = await question(app);
  await expect.poll(() => q.open).toBe(true);
  expect(app.closes).toBe(0);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await expect.poll(() => q.open).toBe(false);
  expect(input.value).toBe("Acme Restauración SL");
  invoiceBack(screen).click();
  await expect.poll(() => q.open).toBe(true);
  q.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await expect.poll(() => app.closes).toBe(1);
  expect(screen.shadowRoot!.querySelector("wt-dialog")!.open).toBe(false);
});

it("Back without a change leaves without asking", async () => {
  const { app, screen } = await mount();
  invoiceBack(screen).click();
  await expect.poll(() => app.closes).toBe(1);
  expect((await question(app)).open).toBe(false);
});
