import type { PersonHours } from "../src/api/client.js";
import { attendanceEntry, attendanceItem, attendancePrompt } from "./attendance-fixtures.js";

export function ownTotals(personId: string): PersonHours["totals"] {
  return {
    personId,
    displayName: "Anna",
    today: "2026-01-06",
    hasContract: false,
    yearWorkedMinutes: 480,
    canOpenContract: false,
    runs: [],
    tips: 0,
    month: {
      month: "2026-01",
      rotaUntil: null,
      workedMinutes: 480,
      nightWorkedMinutes: 0,
      publicHolidayWorkedMinutes: 0,
      rotaMinutes: 0,
      contractMinutes: 0,
      payrollMinutes: 0,
      payrollDays: 0,
      publicHolidays: { days: 0, minutes: 0 },
      leave: [],
      differenceMinutes: null,
      beforeCountFromMinutes: 0,
      withoutHoursMinutes: 480,
      withoutHoursRotaMinutes: 0,
    },
  };
}

export function hoursView(patch: Partial<PersonHours> = {}): PersonHours {
  const personId = patch.personId ?? "p1";
  const entry = attendanceEntry({
    personId,
    eventAt: "2026-01-05T17:00:00.000Z",
    offsetMinutes: 60,
  });
  return {
    personId,
    totals: ownTotals(personId),
    selection: { kind: "week", date: "2026-01-05" },
    period: { start: "2026-01-05", end: "2026-01-12" },
    businessDay: "2026-01-06",
    clock: { timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] },
    asOf: "2026-01-06T09:00:00Z",
    workedMinutes: 480,
    days: [
      {
        date: "2026-01-05",
        workedMinutes: 480,
        sessions: [
          {
            personId,
            workDate: "2026-01-05",
            startedAt: "2026-01-05T09:00:00.000Z",
            startOffsetMinutes: 60,
            endedAt: "2026-01-05T17:00:00.000Z",
            endOffsetMinutes: 60,
            breakMinutes: 0,
            workedMinutes: 480,
          },
        ],
      },
      { date: "2026-01-06", sessions: [], workedMinutes: 0 },
    ],
    record: {
      sessions: [
        {
          personId,
          workDate: "2026-01-05",
          startedAt: "2026-01-05T09:00:00.000Z",
          startOffsetMinutes: 60,
          endedAt: "2026-01-05T17:00:00.000Z",
          endOffsetMinutes: 60,
          breakMinutes: 0,
          workedMinutes: 480,
        },
      ],
      entries: [
        {
          entry,
          author: { kind: "automatic", personId: null },
          effective: true,
          confirmed: true,
          confirmedByWorker: false,
          corrected: false,
          disputed: false,
          selfApproved: false,
          closedPeriodIds: [],
        },
      ],
      closures: [],
      closedPeriodImpacts: [],
    },
    openShifts: [],
    pending: {
      prompts: [
        attendancePrompt({
          personId,
          businessDay: "2026-01-05",
          history: [entry],
          timeZone: "Europe/Madrid",
        }),
      ],
      items: [],
      automaticEntryIds: [entry.entryId],
    },
    closures: [],
    ...patch,
  };
}
export function hoursWithPending(): PersonHours {
  const view = hoursView();
  const item = attendanceItem({
    personId: "p1",
    direction: "worker_request",
    status: "waiting-manager",
  });
  view.pending = { ...view.pending, prompts: [], items: [item] };
  return view;
}
