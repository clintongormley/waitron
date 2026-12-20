import { expect, it } from "vitest";
import { guideRoot, readGuide } from "../apps/server/src/guide-catalogue.js";
import { t } from "../apps/till/src/i18n/t.js";

it.each([
  ["en", "en"],
  ["es", "es"],
  ["ca", "ca-ES"],
  ["ca-ES-valencia", "ca-ES-valencia"],
])("names the till's pairing screens as the till does in the %s About guide", (guide, locale) => {
  const source = readGuide(guideRoot(), guide, "about");
  expect(source, `${guide}/about.md`).toBeDefined();
  const about = source!.replace(/\s+/g, " ").normalize("NFC");
  for (const key of ["device.join_name_title", "device.join_waiting_title"] as const) {
    const name = t(key, locale);
    if (locale !== "en") expect(name).not.toBe(t(key, "en"));
    expect(about).toContain(`**${name.normalize("NFC")}**`);
  }
});
