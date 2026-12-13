import { expect, it } from "vitest";
import {
  attendanceInbox,
  attendanceItem,
  attendancePrompt,
  attendanceTillUsePrompt,
} from "../../test/attendance-fixtures.js";
import type { AttendanceSnapshot } from "../state/attendance.js";
import { questionDay } from "./own-time-questions.js";

const settled = (inbox: AttendanceSnapshot["inbox"], reading = false): AttendanceSnapshot => ({
  inbox,
  reading,
  busy: false,
  uncertainCommandId: null,
  readError: null,
  actionError: null,
  result: null,
  retryCommand: null,
  day: null,
  dayReading: false,
  dayError: null,
});
/** The inbox's own shape for a proposal: no business day, no day. */
const proposal = (itemId: string) =>
  attendancePrompt({
    id: itemId,
    questionId: null,
    itemId,
    kind: "proposal",
    businessDay: null,
    day: null,
    automaticEntryId: null,
  });

it("waits for the inbox read, and opens no day when it settles with no question", () => {
  expect(questionDay(settled(attendanceInbox([]), true))).toBeUndefined();
  expect(questionDay(settled(attendanceInbox([])))).toBeNull();
  expect(questionDay(settled(null))).toBeNull();
});

it("opens on the first open question's day, a manager's proposal by its item's day", () => {
  const question = attendanceTillUsePrompt();
  const dated = attendanceItem({ date: "2026-11-20" });
  expect(questionDay(settled(attendanceInbox([question, proposal(dated.id)], [dated])))).toBe(
    "2026-11-26",
  );
  expect(questionDay(settled(attendanceInbox([proposal(dated.id), question], [dated])))).toBe(
    "2026-11-20",
  );
});

it("dates a proposal with no date of its own by its first change's wall-clock day", () => {
  const item = attendanceItem({
    changes: [
      { target: { entryId: "original-out" }, at: "2026-10-13T22:30:00.000Z", offsetMinutes: 120 },
    ],
  });
  expect(item.date).toBeUndefined();
  expect(questionDay(settled(attendanceInbox([proposal(item.id)], [item])))).toBe("2026-10-14");
});

it("passes over a proposal whose item the inbox does not hold", () => {
  const question = attendanceTillUsePrompt();
  expect(questionDay(settled(attendanceInbox([proposal("gone"), question], [])))).toBe(
    "2026-11-26",
  );
});
