import { expect, it } from "vitest";
import { allergyGuestName, onlineLabel } from "./online-guest.js";

it("translates only the numbered phone label, keeping the whole position", () => {
  expect(allergyGuestName("Online 12", "ca-ES-valencia")).toBe(onlineLabel.ca + " 12");
  for (const name of ["Online 0", "Online 01", "Online 1 May", "May Online 1"])
    expect(allergyGuestName(name, "es")).toBe(name);
});
