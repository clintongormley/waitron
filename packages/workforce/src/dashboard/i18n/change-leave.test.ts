import { expect, it } from "vitest";
import { bookingDates, hoursText } from "../../hours-ui/strings.js";

it("joins dates across months with single spaces in the Spanish holiday refusal", () => {
  const range = bookingDates("2026-11-30", "2026-12-06", "es-ES");
  expect(hoursText("es-ES", "hours.leave_outside", { dates: range }).replace(/\s/g, " ")).toBe(
    "No está entre el 30 nov y el 6 dic 2026.",
  );
});
