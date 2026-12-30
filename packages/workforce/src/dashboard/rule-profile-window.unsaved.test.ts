import { expect, it } from "vitest";
import { LitElement, html } from "lit";
import { LeaveController } from "@waitron/ui";
import { show } from "../../test/profile-window.js";
class ProfileHost extends LitElement {
  readonly leave = new LeaveController(this);
  override render() {
    return html`<slot></slot>`;
  }
}
customElements.define("profile-test-host", ProfileHost);
it("tracks a name until a successful save", async () => {
  const parent = new ProfileHost();
  const { type, save } = await show("light", parent);
  await type("name", "Floor");
  expect(parent.leave.coordinator.isDirty()).toBe(true);
  await save();
  expect(parent.leave.coordinator.isDirty()).toBe(false);
});
