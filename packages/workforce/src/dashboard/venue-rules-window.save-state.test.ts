import { expect, it } from "vitest";
import { showVenue } from "../../test/venue-rules.js";
it("keeps Save quiet on opening and after undoing the edit", async () => {
  const { type, button, save, request } = await showVenue();
  expect(button.disabled).toBe(true);
  await type("hours", "6.5");
  expect(button.variant).toBe("primary");
  expect(button.disabled).toBe(false);
  await type("hours", "6.0");
  expect(button.variant).toBe("secondary");
  expect(button.disabled).toBe(true);
  await save();
  expect(request).not.toHaveBeenCalled();
});

it("distinguishes an empty break from the saved zero and a decimal comma from a change", async () => {
  const { type, save, button } = await showVenue();
  await type("minutes", "0");
  await type("hours", "6.5");
  await save();
  await type("hours", "6,5");
  expect(button.disabled).toBe(true);
  await type("minutes", "");
  expect(button.disabled).toBe(false);
});
