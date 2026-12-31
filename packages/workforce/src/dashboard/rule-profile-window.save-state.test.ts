import { expect, it } from "vitest";
import { show } from "../../test/profile-window.js";
it("returns Save to quiet when hours are restored with a decimal comma", async () => {
  const { button, type } = await show();
  expect(button.disabled).toBe(true);
  await type("minRestMinutes", "11");
  expect(button.variant).toBe("primary");
  await type("minRestMinutes", "12,0");
  expect(button.disabled).toBe(true);
});
