import { it, expect } from "vitest";
import { LitElement, html } from "lit";
import { LeaveController } from "@waitron/ui";
import { show } from "../../test/contract-window.js";
class ContractHost extends LitElement {
  readonly leave = new LeaveController(this);
  override render() {
    return html`<slot></slot>`;
  }
}
customElements.define("contract-test-host", ContractHost);
it("tracks the draft through the date question until the box accepts it", async () => {
  const parent = new ContractHost();
  const { type, save, ready, apply } = await show(undefined, "light", parent);
  await type("hours", "20");
  await save();
  await ready();
  expect(parent.leave.coordinator.isDirty()).toBe(true);
  await apply();
  expect(parent.leave.coordinator.isDirty()).toBe(false);
});
it("guards a correction on close and after reconnect", async () => {
  const parent = new ContractHost();
  const { type, press, ready, root, el } = await show(undefined, "light", parent);
  await press("wt-menu-row");
  await ready();
  await type("hours", "22");
  expect(parent.leave.coordinator.isDirty()).toBe(true);
  el.remove();
  expect(parent.leave.coordinator.isDirty()).toBe(false);
  parent.append(el);
  await el.updateComplete;
  expect(parent.leave.coordinator.isDirty()).toBe(true);
  void [...root.querySelectorAll("wt-modal")].at(-1)!.requestClose("escape");
  await expect.poll(() => parent.leave.coordinator.isAsking()).toBe(true);
});
it("asks before leaving the main contract with a change", async () => {
  const parent = new ContractHost();
  const { type, root } = await show(undefined, "light", parent);
  await type("hours", "20");
  void root.querySelector("wt-modal")!.requestClose("escape");
  await expect.poll(() => parent.leave.coordinator.isAsking()).toBe(true);
});
it("asks on Escape from an edited rule and keeps the contract open", async () => {
  const parent = new ContractHost();
  const { root, press, ready, el } = await show(undefined, "light", parent);
  await press("[data-add-rule]");
  await ready();
  const modal = root.querySelector("[data-rule-done]")!.closest("wt-modal")!;
  expect(parent.leave.coordinator.isDirty()).toBe(false);
  modal.querySelector("wt-switch")!.shadowRoot!.querySelector("input")!.click();
  await el.updateComplete;
  expect(parent.leave.coordinator.isDirty()).toBe(true);
  void modal.requestClose("escape");
  await expect.poll(() => parent.leave.coordinator.isAsking()).toBe(true);
  expect(root.querySelector("wt-modal")!.open).toBe(true);
});

it("cancels just the rule inside a correction", async () => {
  const parent = new ContractHost();
  const { root, press, ready, el, type } = await show(undefined, "light", parent);
  await press("wt-menu-row");
  await ready();
  await type("hours", "22");
  root.querySelectorAll<HTMLElement>("[data-add-rule]")[1]!.click();
  await el.updateComplete;
  await ready();
  const modal = root.querySelector("[data-rule-done]")!.closest("wt-modal")!;
  modal.querySelector("wt-switch")!.shadowRoot!.querySelector("input")!.click();
  await el.updateComplete;
  await press("wt-modal:last-of-type [slot=cancel]");
  await expect.poll(() => root.querySelectorAll("wt-modal").length).toBe(2);
  expect(parent.leave.coordinator.isDirty()).toBe(true);
  expect(parent.leave.coordinator.isAsking()).toBe(false);
  expect(root.textContent).not.toContain("Most hours in a day: Not checked");
});
