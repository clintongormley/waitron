import { afterEach, beforeEach, expect, it } from "vitest";
import { currentLocale, setLocale } from "@waitron/dashboard-kit";
import { CONFLICT_RECOVERY_STRINGS as recovery } from "./conflict-recovery-strings.js";
import { t } from "./strings.js";

let locale = "";

beforeEach(() => {
  locale = currentLocale();
  setLocale("en");
});
afterEach(() => {
  setLocale(locale);
});

it("fills each placeholder, and leaves one with no value as written", () => {
  expect(t("aeat_certificate.days_left", { days: 12 })).toBe("12 days left");
  expect(t("aeat_certificate.days_left")).toBe("{days} days left");
});

it("names the till search after issuing a replacement in Galician", () => {
  setLocale("gl-ES");
  expect(t("fiscal_filing.put_right.replace.issued")).toContain("«Busca unha conta ou tícket»");
  expect(t("fiscal_filing.put_right.replace.issued_not_emailed")).toContain(
    "«Busca unha conta ou tícket»",
  );
});

it.each(["ca-ES", "ca-ES-valencia"] as const)(
  "stages every recovery message and the countdown in %s",
  (locale) => {
    const words = recovery[locale];
    expect(words).toBeDefined();
    expect(Object.keys(words).sort()).toEqual(Object.keys(recovery.en).sort());
    expect(words["conflict_recovery.wait"].match(/\{seconds\}/g)).toEqual(["{seconds}"]);
    expect(words["conflict_recovery.stop"]).toBe(locale === "ca-ES" ? "Atura" : "Para");
  },
);
