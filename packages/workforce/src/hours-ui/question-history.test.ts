import { expect, it } from "vitest";
import { render } from "lit";
import {
  attendanceEntry,
  attendanceItem,
  attendancePrompt,
} from "../../test/attendance-questions.js";
import {
  questionAttendanceHistory,
  questionAttendanceProposal,
  questionSentence,
} from "./question-history.js";
import { hoursViewCatalan, hoursViewGalician, hoursViewValencian } from "./strings.js";

const extension = {
  authorKind: "worker" as const,
  direction: null,
  missingEntryKind: null,
  respondsToEntryId: null,
  payPeriodClosureId: null,
};

function lines(locale: string, ...history: ReturnType<typeof attendanceEntry>[]) {
  const host = document.createElement("ul");
  render(questionAttendanceHistory(locale, attendancePrompt({ history }), []), host);
  return [...host.querySelectorAll("li")].map((li) => li.textContent!.replace(/\s+/g, " ").trim());
}

it("shows the worker's own pending change with its reason", () => {
  expect(
    lines(
      "en-GB",
      attendanceEntry({
        entryId: "asked",
        entryKind: "correction",
        eventAt: "2026-10-13T10:00:00.000Z",
        correctsEntryId: "original",
        correctionStatus: "requested",
        correctionReason: "I forgot to clock in.",
        extension: { ...extension, direction: "worker_request" },
      }),
    ),
  ).toEqual(["You asked to change it to 12:00: I forgot to clock in."]);
});

it("shows a settled correction by its status", () => {
  expect(
    lines(
      "en-GB",
      attendanceEntry({
        entryId: "approved",
        entryKind: "correction",
        eventAt: "2026-10-13T10:00:00.000Z",
        correctionStatus: "approved",
        extension: { ...extension, authorKind: "manager", direction: "manager_proposal" },
      }),
    ),
  ).toEqual(["Approved 12:00"]);
});

const regionalBreakLine = `${hoursViewCatalan["attendance.original"]}: 12:00 · ${hoursViewCatalan["attendance.author_manager"]}: Lunch`;

it.each([
  ["en-GB", "Original time: 12:00 · Manager: Lunch"],
  ["ca-ES", regionalBreakLine],
  ["ca-ES-valencia", regionalBreakLine],
  [
    "gl-ES",
    `${hoursViewGalician["attendance.original"]}: 12:00 · ${hoursViewGalician["attendance.author_manager"]}: Lunch`,
  ],
])("identifies the person who recorded a break in %s", (locale, expected) => {
  const recorded = attendanceEntry({
    entryId: "break",
    entryKind: "break_start",
    eventAt: "2026-10-13T10:00:00.000Z",
    correctionReason: "Lunch",
    extension: { ...extension, authorKind: "manager" },
  });
  expect(lines(locale, recorded)).toEqual([expected]);
});

it.each([
  ["ca-ES", "2026-10-12T23:00:00.000Z", hoursViewCatalan, "la", "01:00"],
  ["ca-ES-valencia", "2026-10-13T10:00:00.000Z", hoursViewValencian, "les", "12:00"],
])(
  "uses the hour's article and the local clock-out wording in %s",
  (locale, eventAt, copy, article, time) => {
    const entry = attendanceEntry({ eventAt, extension });
    const host = document.createElement("div");
    const prompt = attendancePrompt({ history: [entry] });
    render(questionSentence(locale, "attendance.missing_out_question", entry, prompt), host);
    const template = copy["attendance.missing_out_question"]!;
    expect(host.textContent).toBe(
      template.replace("{hourArticle}", article).replace("{time}", time),
    );
  },
);

it.each([
  ["2026-10-12T23:00:00.000Z", "", "01:00"],
  ["2026-10-13T10:00:00.000Z", "s", "12:00"],
])(
  "shows the Galician hour article in a missing clock-out question for %s",
  (eventAt, suffix, time) => {
    const entry = attendanceEntry({ eventAt, extension });
    const host = document.createElement("div");
    const prompt = attendancePrompt({ history: [entry] });
    render(questionSentence("gl-ES", "attendance.missing_out_question", entry, prompt), host);
    const template = hoursViewGalician["attendance.missing_out_question"];
    expect(template).toContain("{plural}");
    expect(host.textContent).toBe(template.replace("{plural}", suffix).replace("{time}", time));
  },
);

it.each([
  ["2026-10-13", /d’oct[.] Un responsable/],
  ["2026-03-03", /de \p{L}+[.] Un responsable/u],
])("ends the proposal date with one period for %s", (day, expected) => {
  const at = `${day}T16:00:00.000Z`;
  const host = document.createElement("ul");
  for (const target of [{ entryId: "original-out" }, { missingKind: "in" }] as const) {
    const item = attendanceItem({ changes: [{ target, at, offsetMinutes: 60 }] });
    render(questionAttendanceProposal("ca-ES", item, "Europe/Madrid"), host);
    expect(host.textContent!.replace(/\s+/g, " ")).toMatch(expected);
  }
});

it("keeps a declined request to add a break as a declined correction, not an ask to add", () => {
  expect(
    lines(
      "en-GB",
      attendanceEntry({
        entryId: "declined",
        entryKind: "correction",
        eventAt: "2026-10-13T10:00:00.000Z",
        correctionStatus: "declined",
        extension: {
          ...extension,
          authorKind: "manager",
          direction: "worker_request",
          missingEntryKind: "break_start",
          respondsToEntryId: "request",
        },
      }),
    ),
  ).toEqual(["Declined 12:00"]);
});

it("shows the short time when the day's time zone cannot be read", () => {
  const host = document.createElement("ul");
  render(
    questionAttendanceHistory(
      "en-GB",
      attendancePrompt({
        timeZone: "Not/A_Zone",
        history: [attendanceEntry({ eventAt: "2026-10-13T10:00:00.000Z", extension })],
      }),
      [],
    ),
    host,
  );
  expect(host.querySelector("time")!.textContent).toBe("12:00");
});

it("quotes the manager once on the last declined time for a break-only request", () => {
  const history = (["break_start", "break_end"] as const).map((kind, index) =>
    attendanceEntry({
      entryId: kind,
      entryKind: "correction",
      eventAt: index ? "2026-10-13T10:30:00.000Z" : "2026-10-13T10:00:00.000Z",
      correctionStatus: "declined",
      extension: {
        ...extension,
        authorKind: "manager",
        direction: "worker_request",
        missingEntryKind: kind,
        respondsToEntryId: "request-" + kind,
      },
    }),
  );
  const item = attendanceItem({
    status: "declined",
    responseEntryIds: history.map((entry) => entry.entryId),
    declineReason: "Already recorded",
  });
  const host = document.createElement("ul");
  render(questionAttendanceHistory("en-GB", attendancePrompt({ history }), [item]), host);
  expect(
    [...host.querySelectorAll("li")].map((li) => li.textContent!.replace(/\s+/g, " ").trim()),
  ).toEqual(["Declined 12:00", "Declined 12:30 · “Already recorded”"]);
});

it("shows a missing lunch finish and both dinner edits beside the recorded times", () => {
  const host = document.createElement("ul");
  const time = (hour: string) => "2026-10-13T" + hour + ":00:00Z";
  const item = attendanceItem({
    changes: [
      { target: { missingKind: "out" }, at: "2026-10-13T12:00:00Z", offsetMinutes: 120 },
      { target: { entryId: "start" }, at: "2026-10-13T16:30:00Z", offsetMinutes: 120 },
      { target: { entryId: "end" }, at: "2026-10-13T20:30:00Z", offsetMinutes: 120 },
    ],
    history: [
      attendanceEntry({ entryId: "start", entryKind: "in", eventAt: time("16") }),
      attendanceEntry({ entryId: "end", entryKind: "out", eventAt: time("20") }),
    ],
  });
  render(questionAttendanceProposal("en-GB", item, "Europe/Madrid"), host);
  expect(
    [...host.querySelectorAll("li")].map((li) => li.textContent!.replace(/\s+/g, " ")),
  ).toEqual([
    expect.stringContaining("clocking out at 14:00"),
    expect.stringContaining("18:30 instead of 18:00"),
    expect.stringContaining("22:30 instead of 22:00"),
  ]);
});

it("labels a finish kept as recorded without comparing it to itself", () => {
  const host = document.createElement("ul");
  const at = "2026-10-13T16:00:00.000Z";
  const item = attendanceItem({
    changes: [{ target: { entryId: "end" }, at, offsetMinutes: 120 }],
    history: [attendanceEntry({ entryId: "end", eventAt: "2026-10-13T16:00:37.000Z" })],
  });
  render(questionAttendanceProposal("en-GB", item, "Europe/Madrid"), host);
  expect(host.textContent!.replace(/\s+/g, " ")).toContain("Proposed time: 18:00 · Manager");
});
