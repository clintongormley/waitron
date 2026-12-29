import { afterEach, beforeEach, expect, it } from "vitest";
import { currentLocale, setLocale } from "@waitron/dashboard-kit";
import { certificateAnswer } from "./certificate-answer.js";

let locale = "";
beforeEach(() => {
  locale = currentLocale();
  setLocale("en");
});
afterEach(() => {
  setLocale(locale);
});

const UNCHECKED = "warning Could not be checked";

it.each([
  ["valid", "success Valid", undefined],
  ["expired", "danger Not valid", "This certificate expired on 3 Oct 2026."],
  ["not_yet_valid", "danger Not valid", "This certificate is valid only from 3 Oct 2026."],
  ["other_taxpayer", "danger Not valid", "This certificate is for another tax ID."],
  ["not_accepted", "danger Not valid", "AEAT did not accept this certificate."],
  ["aeat_refused", "danger Not valid", "This certificate cannot submit records for your tax ID."],
  ["unreadable", UNCHECKED, "Waitron cannot read this certificate file."],
  ["unreachable", UNCHECKED, "Waitron could not reach AEAT."],
  ["closed", UNCHECKED, "AEAT did not answer, so it may have refused this certificate."],
  ["aeat_fault", UNCHECKED, "AEAT answered with an error."],
  ["aeat_http", UNCHECKED, "AEAT answered with an error."],
])("answers %s", (reason, dotAndWord, sentence) => {
  const { tone, word, ...rest } = certificateAnswer({ reason, date: "2026-10-03" }, false)!;
  expect(`${tone} ${word}`).toBe(dotAndWord);
  expect(rest).toEqual({ sentence });
});

it("names AEAT's test service in Preparation, and only there", () => {
  expect(certificateAnswer({ reason: "unreachable" }, true)?.sentence).toBe(
    "Waitron could not reach AEAT's test service.",
  );
  expect(certificateAnswer({ reason: "closed" }, true)?.sentence).toBe(
    "AEAT did not answer, so it may have refused this certificate.",
  );
});

it.each(["check_failed", "future_reason", "constructor", "expired", "not_yet_valid"])(
  "has nothing to draw for %s without a date",
  (reason) => {
    expect(certificateAnswer({ reason }, false)).toBeNull();
  },
);
