import { expect, it, onTestFinished, vi } from "vitest";
import { LitElement, html } from "lit";
import { LeaveController } from "@waitron/ui";
import "./rota-view.js";

class RuleHost extends LitElement {
  readonly leave = new LeaveController(this);
  override render() {
    return html`<rota-add-rule
        .person=${{ name: "Ana", personId: "ana" }}
        week="2027-01-11"
      ></rota-add-rule
      >${this.leave.render({ heading: "Unsaved changes", message: "Discard?", keepLabel: "Keep editing", discardLabel: "Discard" })}`;
  }
}
customElements.define("test-week-rule", RuleHost);
it("protects the edited days but not the initial week", async () => {
  const app = new RuleHost();
  document.body.append(app);
  onTestFinished(() => app.remove());
  await app.updateComplete;
  const form = app.shadowRoot!.querySelector("rota-add-rule")!;
  const unload = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
  await vi.waitFor(() => expect(form.shadowRoot?.querySelector(".toggle-pill")).toBeTruthy());
  expect(unload()).toBe(false);
  const pill = form.shadowRoot!.querySelector<HTMLButtonElement>(".toggle-pill")!;
  pill.click();
  await vi.waitFor(() => expect(unload()).toBe(true));
  const modal = form.shadowRoot!.querySelector("wt-modal")!;
  const close = modal.requestClose("escape");
  const confirm = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await vi.waitFor(() => expect(confirm.open).toBe(true));
  await confirm.updateComplete;
  confirm.shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!.click();
  expect(await close).toBe(false);
  expect(unload()).toBe(true);
  pill.click();
  await vi.waitFor(() => expect(unload()).toBe(false));
});

it("releases the unsaved changes warning as soon as the rule is saved", async () => {
  const app = new RuleHost();
  document.body.append(app);
  onTestFinished(() => app.remove());
  await app.updateComplete;
  const form = app.shadowRoot!.querySelector("rota-add-rule")!;
  const saved = vi.fn().mockResolvedValue({});
  Object.assign(form, { api: { addWeekRule: saved } });
  const unload = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
  await vi.waitFor(() => expect(form.shadowRoot?.querySelector(".toggle-pill")).toBeTruthy());
  form.shadowRoot!.querySelector<HTMLButtonElement>(".toggle-pill")!.click();
  await vi.waitFor(() => expect(unload()).toBe(true));
  form.shadowRoot!.querySelector<HTMLElement>("[data-rule-done]")!.click();
  await vi.waitFor(() => expect(saved).toHaveBeenCalledOnce());
  await vi.waitFor(() => expect(unload()).toBe(false));
});
