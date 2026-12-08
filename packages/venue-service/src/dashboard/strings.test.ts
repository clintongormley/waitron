import { expect, it } from "vitest";
import { VENUE_SERVICE_STRINGS } from "./strings.js";

// Weaker than its name: reads venue-service's dashboard catalogue only, not its starter content
// (starter-content.ts) or any other module's Spanish strings.
it("calls a restaurant menu a carta in Spanish, never a menú", () => {
  const menu = /(?<!\p{L})men[úu]s?(?!\p{L})/iu;
  const saysMenu = Object.entries(VENUE_SERVICE_STRINGS.es)
    .filter(([, text]) => menu.test(text.replace(/\{[^}]*\}/g, "")))
    .map(([key]) => key);
  expect(saysMenu).toEqual([]);
});

// A refusal says what failed, never what to do next.
it("says only that the business-day start changed, one sentence in English and Spanish", () => {
  expect(VENUE_SERVICE_STRINGS.en["hours.clock_changed"]).toBe("The business-day start changed.");
  expect(VENUE_SERVICE_STRINGS.es["hours.clock_changed"]).toMatch(/^[^.]+\.$/);
});
