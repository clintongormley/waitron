import { expect, it } from "vitest";
import { show, ProfileHost } from "../../test/profile-window.js";
it("tracks a name until a successful save", async () => {
  const parent = new ProfileHost();
  const { type, save } = await show("light", parent);
  await type("name", "Floor");
  expect(parent.leave.coordinator.isDirty()).toBe(true);
  await save();
  expect(parent.leave.coordinator.isDirty()).toBe(false);
});
