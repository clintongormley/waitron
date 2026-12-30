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
