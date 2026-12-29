import { render } from "lit";
import { afterEach, beforeEach, expect, it } from "vitest";
import { currentLocale, setLocale } from "@waitron/dashboard-kit";
import { cleanup, mount } from "@waitron/ui/src/test-helpers.js";
import { certificateAnswer, certificateAnswerView } from "./certificate-answer.js";

let locale = "";
beforeEach(() => {
  locale = currentLocale();
  setLocale("en");
});
afterEach(() => {
  setLocale(locale);
  cleanup();
});

const DATE = "2026-10-03";

it.each([
  ["valid", "success", "Valid", undefined],
  ["expired", "danger", "Not valid", "This certificate expired on 3 Oct 2026."],
  ["not_yet_valid", "danger", "Not valid", "This certificate is valid only from 3 Oct 2026."],
  ["other_taxpayer", "danger", "Not valid", "This certificate is for another tax ID."],
  ["not_accepted", "danger", "Not valid", "AEAT did not accept this certificate."],
  [
    "aeat_refused",
    "danger",
    "Not valid",
    "This certificate cannot submit records for your tax ID.",
  ],
  ["unreadable", "warning", "Could not be checked", "Waitron cannot read this certificate file."],
  ["unreachable", "warning", "Could not be checked", "Waitron could not reach AEAT."],
  [
    "closed",
    "warning",
    "Could not be checked",
    "AEAT did not answer, so it may have refused this certificate.",
  ],
  ["aeat_fault", "warning", "Could not be checked", "AEAT answered with an error."],
  ["aeat_http", "warning", "Could not be checked", "AEAT answered with an error."],
])("answers %s", (reason, tone, word, sentence) => {
  expect(certificateAnswer({ reason, date: DATE }, false)).toEqual({ tone, word, sentence });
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

it("draws the dot and word, then a sentence only when there is one, in a live region", async () => {
  const box = await mount("<div></div>");
  const drawn = (reason?: string) => {
    render(
      certificateAnswerView(reason ? certificateAnswer({ reason, date: DATE }, false) : null),
      box,
    );
    const status = box.querySelector("[role=status]")!;
    return {
      status,
      tone: status.querySelector("dashboard-status-dot")?.getAttribute("tone"),
      lines: [...status.querySelectorAll("p")].map((line) => line.textContent.trim()),
    };
  };
  const { status, ...before } = drawn();
  expect(before).toEqual({ tone: undefined, lines: [] });
  expect(drawn("valid")).toEqual({ status, tone: "success", lines: ["Valid"] });
  expect(drawn("not_accepted")).toEqual({
    status,
    tone: "danger",
    lines: ["Not valid", "AEAT did not accept this certificate."],
  });
});
