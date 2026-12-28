import { expect, it } from "vitest";
import { settingsChangeType } from "./live-updates.js";

it("names one module's settings apart from the settings as a whole", () => {
  expect(settingsChangeType("bookings")).toBe("settings.bookings");
});
