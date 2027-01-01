import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { html, LitElement } from "lit";
import { currentLocale, setLocale } from "@waitron/dashboard-kit";
import { LeaveController } from "@waitron/ui";
import { RotaAddRule } from "./rota-add-rule.js";

class RotaRuleHost extends LitElement {
  readonly leave = new LeaveController(this);
  override render() {
    return html`<slot></slot>`;
  }
}
customElements.define("rota-rule-host", RotaRuleHost);

const locale = currentLocale();
afterEach(() => void setLocale(locale));

async function open() {
  setLocale("en");
  const host = new RotaRuleHost();
  const el = new RotaAddRule();
  const answers: { resolve: () => void; reject: (error: Error) => void }[] = [];
  const addWeekRule = vi.fn(
    () => new Promise<void>((resolve, reject) => answers.push({ resolve, reject })),
  );
  const closed = vi.fn();
  el.addEventListener("rule-close", closed);
  Object.assign(el, {
    person: { personId: "ana", name: "Ana" },
    week: "2027-01-11",
    api: { addWeekRule },
  });
  document.body.append(host);
  onTestFinished(() => host.remove());
  host.append(el);
  await el.updateComplete;
  const root = el.shadowRoot!;
  const modal = root.querySelector("wt-modal")!;
  const error = () => root.querySelector("wt-form-actions")!.error;
  const press = async (selector: string) => {
    root.querySelector<HTMLElement>(selector)!.click();
    await el.updateComplete;
  };
  return { host, el, modal, error, press, answers, addWeekRule, closed };
}

it("stays open while the rule is being saved, and saves it again after a refusal", async () => {
  const { modal, error, press, answers, addWeekRule, closed } = await open();
  await press(".toggle-pill");
  await press("[data-rule-done]");
  expect(await modal.requestClose("escape")).toBe(false);
  answers[0]!.reject(new Error("offline"));
  await expect.poll(error).toBeTruthy();
  await press("[data-rule-done]");
  expect(error()).toBeFalsy();
  const monday = { weekdays: [1], fromDate: "2027-01-11", untilDate: "2027-01-17" };
  expect(addWeekRule.mock.calls).toEqual(
    Array(2).fill(["ana", expect.objectContaining({ kind: "cannot", ...monday })]),
  );
  expect(closed).not.toHaveBeenCalled();
  answers[1]!.resolve();
  await expect.poll(() => closed.mock.calls.length).toBe(1);
});

it("closes at once when nothing was chosen", async () => {
  const { modal, closed, addWeekRule } = await open();
  expect(await modal.requestClose("escape")).toBe(true);
  await expect.poll(() => closed.mock.calls.length).toBe(1);
  expect(addWeekRule).not.toHaveBeenCalled();
});

it("drops an edited rule from the unsaved changes when the rota takes its window away", async () => {
  const { host, el, press } = await open();
  await press(".toggle-pill");
  expect(host.leave.coordinator.isDirty()).toBe(true);
  el.remove();
  expect(host.leave.coordinator.isDirty()).toBe(false);
});
