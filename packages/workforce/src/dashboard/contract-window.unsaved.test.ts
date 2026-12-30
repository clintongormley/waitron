import { it, expect } from "vitest";
import { LitElement, html } from "lit";
import { LeaveController } from "@waitron/ui";
import { show } from "./contract-window.fixture.js";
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
