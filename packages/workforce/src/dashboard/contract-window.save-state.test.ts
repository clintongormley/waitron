import { it, expect } from "vitest";
import { show } from "../../test/contract-window.js";
it("quietens Save when the same hours are typed again", async () => {
  const { button, type } = await show();
  expect(button.disabled).toBe(true);
  await type("hours", "37,5");
  expect(button.variant).toBe("primary");
  await type("hours", "40,0");
  expect(button.disabled).toBe(true);
});
