import { render } from "lit";
import { afterEach, expect, it } from "vitest";
import { attendanceEntry } from "../../test/attendance-fixtures.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { attendanceHistory, managerAttendanceHistory } from "./attendance-history.js";

const locale = currentLocale();
afterEach(() => setLocale(locale));

function text(template: unknown): string {
  const host = document.createElement("ul");
  render(template, host);
  return host.textContent!.replace(/\s+/g, " ").trim();
}

it("names an entry without an author as the worker's own, and a confirmation as a response", () => {
  setLocale("en-GB");
  const line = text(
    attendanceHistory(attendanceEntry({ entryKind: "confirmation", extension: null })),
  );
  expect(line).toContain(`${t("attendance.response")}:`);
  expect(line).toContain(t("attendance.author_worker"));
});

it.each([
  ["break_start", t("clock.break_start")],
  ["break_end", t("clock.break_end")],
])("names a %s entry in the manager's history", (kind, words) => {
  setLocale("en-GB");
  const entry = attendanceEntry({
    entryKind: kind as "out",
    extension: null,
    recordedByPersonId: "manager",
  });
  const host = document.createElement("ul");
  render(
    managerAttendanceHistory(entry, (id) => `Person ${id}`, "Europe/Madrid", undefined, kind),
    host,
  );
  expect(host.querySelector("[data-entry-kind]")!.textContent!.trim()).toBe(words);
  expect(host.textContent).toContain("Person manager");
});

it("leaves the kind out for an entry that is not a clock time, and names an automatic author", () => {
  setLocale("en-GB");
  const host = document.createElement("ul");
  render(
    managerAttendanceHistory(
      attendanceEntry(),
      (id) => `Person ${id}`,
      "Europe/Madrid",
      undefined,
      "correction",
    ),
    host,
  );
  expect(host.querySelector("[data-entry-kind]")!.textContent!.trim()).toBe("");
  expect(host.textContent).toContain(t("attendance.author_automatic"));
  expect(host.textContent).not.toContain("Person ");
});
