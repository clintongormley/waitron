import { LitElement, html } from "lit";
import { LiveData } from "@waitron/dashboard-kit";
import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { LeaveController, type WtDialog } from "@waitron/ui";
import type { DashboardApi } from "../api/client.js";
import { t } from "../i18n/t.js";
import { cleanupWidgets, dialogClosed, mountWidget } from "./test-helpers.js";
import type { FreshSignInDialog } from "./fresh-sign-in-dialog.js";
import type { FreshSignIn } from "./fresh-sign-in.js";
import "./fresh-sign-in-dialog.js";

class ProofLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  api!: DashboardApi;
  override render() {
    return html`<dashboard-fresh-sign-in-dialog .api=${this.api}></dashboard-fresh-sign-in-dialog
      >${this.leave.render({ heading: t("unsaved.heading"), message: t("unsaved.message"), keepLabel: t("unsaved.keep"), discardLabel: t("unsaved.discard") })}`;
  }
}
customElements.define("proof-leave-test-app", ProofLeaveApp);
afterEach(cleanupWidgets);
async function typeProof(confirmFreshSignIn: () => Promise<void>) {
  const { el: app } = await mountWidget<ProofLeaveApp>("proof-leave-test-app", {
    api: {
      getProfile: async () => ({
        displayName: "Marta",
        firstNames: "Marta",
        lastNames: "",
        telephone: null,
        email: "marta@example.test",
        pendingEmail: null,
        locale: null,
        hasPassword: true,
        hasTotp: false,
        hasGoogle: false,
        passkeys: [],
      }),
      confirmFreshSignIn,
      liveData: new LiveData(),
    } as unknown as DashboardApi,
  });
  const host = app.shadowRoot!.querySelector<FreshSignInDialog>("dashboard-fresh-sign-in-dialog")!;
  const result = host.show(new AbortController().signal);
  await host.updateComplete;
  const dialog = host.shadowRoot!.querySelector<WtDialog>("wt-dialog")!;
  const signIn = host.shadowRoot!.querySelector<FreshSignIn>("dashboard-fresh-sign-in")!;
  await expect.poll(() => signIn.ways).not.toBeNull();
  const password = signIn.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
    "wt-input[name=current-password]",
  )!;
  await password.updateComplete;
  password.shadowRoot!.querySelector("input")!.focus();
  await userEvent.keyboard("typed password");
  await expect.poll(() => app.leave.coordinator.isDirty()).toBe(true);
  const question = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  return { app, host, result, dialog, signIn, password, question };
}

it("a typed proof can be kept on Escape, then discarded without carrying out the action", async () => {
  const confirmFreshSignIn = vi.fn();
  const { app, result, dialog, signIn, password, question } = await typeProof(confirmFreshSignIn);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => question.open).toBe(true);
  question.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  await expect.poll(() => question.open).toBe(false);
  expect(password.value).toBe("typed password");
  expect(dialog.open).toBe(true);
  password.shadowRoot!.querySelector("input")!.focus();
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => question.open).toBe(true);
  const closed = dialogClosed(dialog);
  question.shadowRoot!.querySelector<HTMLElement>("[data-choice=discard]")!.click();
  await closed;
  expect(await result).toBe(false);
  expect(signIn.typed).toBe(false);
  expect(app.leave.coordinator.isDirty()).toBe(false);
  expect(confirmFreshSignIn).not.toHaveBeenCalled();
});

it.each([
  { choice: "discard", carriesOn: false },
  { choice: "keep", carriesOn: true },
])(
  "a password accepted while Escape's question is open waits for $choice",
  async ({ choice, carriesOn }) => {
    let accept!: () => void;
    const confirmFreshSignIn = vi.fn(() => new Promise<void>((done) => (accept = done)));
    const { host, result, question } = await typeProof(confirmFreshSignIn);
    const answered = vi.fn();
    void result.then(answered);
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => confirmFreshSignIn.mock.calls.length).toBe(1);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => question.open).toBe(true);
    accept();
    await new Promise((done) => setTimeout(done, 0));
    await host.updateComplete;
    expect(answered).not.toHaveBeenCalled();
    expect(question.open).toBe(true);
    question.shadowRoot!.querySelector<HTMLElement>(`[data-choice=${choice}]`)!.click();
    expect(await result).toBe(carriesOn);
  },
);

it("Cancel closes the window while another leave is in progress", async () => {
  let accept!: () => void;
  const confirmFreshSignIn = vi.fn(() => new Promise<void>((done) => (accept = done)));
  const { app, host, result, dialog, signIn } = await typeProof(confirmFreshSignIn);
  let release!: () => void;
  const held = new Promise<void>((done) => (release = done));
  const otherLeave = app.leave.coordinator.request({
    scopes: [],
    reason: "navigation",
    proceed: () => held,
  });
  try {
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => confirmFreshSignIn.mock.calls.length).toBe(1);
    await userEvent.click(host.shadowRoot!.querySelector("wt-button[slot=cancel]")!);
    accept();
    expect(await result).toBe(false);
    expect(dialog.open).toBe(false);
    expect(signIn.typed).toBe(false);
  } finally {
    release();
    await otherLeave;
  }
});
