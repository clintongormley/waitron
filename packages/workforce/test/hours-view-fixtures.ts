import type {
  AttendanceDayView,
  AttendancePrompt,
  CorrectionItem,
  PersonHours,
} from "../src/attendance-contract.js";

function attendanceEntry(personId: string): AttendancePrompt["history"][number] {
  return {
    entryId: "automatic-out",
    personId,
    nodeId: "node",
    entryKind: "out",
    eventAt: "2026-01-05T17:00:00.000Z",
    recordedAt: "2026-01-05T17:00:00.000Z",
    offsetMinutes: 60,
    sequenceNo: 2,
    recordedByPersonId: null,
    origin: { source: "operator_script", deviceId: null },
    extension: {
      authorKind: "automatic",
      direction: null,
      missingEntryKind: null,
      respondsToEntryId: null,
      payPeriodClosureId: null,
    },
  };
}

export function attendanceItem(patch: Partial<CorrectionItem> = {}): CorrectionItem {
  return {
    id: "request",
    requestEntryIds: ["requested-out"],
    personId: "p1",
    direction: "worker_request",
    status: "waiting-manager",
    readyToApply: true,
    responseEntryIds: [],
    changes: [
      { target: { entryId: "automatic-out" }, at: "2026-01-06T17:00:00.000Z", offsetMinutes: 60 },
    ],
    reason: "Finished the stock count",
    requestedByPersonId: "p1",
    selfApproved: false,
    history: [attendanceEntry("p1")],
    ...patch,
  };
}

export function hoursView(patch: Partial<PersonHours> = {}): PersonHours {
  const personId = patch.personId ?? "p1";
  const entry = attendanceEntry(personId);
  const session = {
    personId,
    workDate: "2026-01-05",
    startedAt: "2026-01-05T09:00:00.000Z",
    startOffsetMinutes: 60,
    endedAt: "2026-01-05T17:00:00.000Z",
    endOffsetMinutes: 60,
    breakMinutes: 0,
    workedMinutes: 480,
  };
  return {
    personId,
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
        sessions: [{ ...session }],
      },
      { date: "2026-01-06", sessions: [], workedMinutes: 0 },
    ],
    record: {
      sessions: [{ ...session }],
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
      prompts: [],
      items: [],
      automaticEntryIds: [entry.entryId],
    },
    closures: [],
    ...patch,
  };
}
export function hoursWithPending(): PersonHours {
  const view = hoursView();
  view.pending = { ...view.pending, items: [attendanceItem()] };
  return view;
}

export function hoursDay(): AttendanceDayView {
  const entry = {
    ...attendanceEntry("worker"),
    eventAt: "2026-10-13T23:30:00.000Z",
    recordedAt: "2026-10-14T03:00:00.000Z",
    offsetMinutes: 120,
  };
  return {
    personId: entry.personId,
    date: "2026-10-14",
    timeZone: "Europe/Madrid",
    revision: "revision",
    record: {
      sessions: [],
      closures: [],
      closedPeriodImpacts: [],
      entries: [
        {
          entry,
          author: { kind: "automatic", personId: null },
          effective: true,
          confirmed: true,
          confirmedByWorker: false,
          selfApproved: false,
          corrected: false,
          disputed: false,
          closedPeriodIds: [],
        },
      ],
    },
    items: [],
  };
}

export function dayRequest(patch: Partial<CorrectionItem> = {}): CorrectionItem {
  const original = { ...hoursDay().record.entries[0]!.entry, entryId: "original-out" };
  const requested = {
    ...original,
    entryId: "proposed-out",
    entryKind: "correction" as const,
    correctsEntryId: original.entryId,
    eventAt: "2026-10-13T16:00:00.000Z",
  };
  return attendanceItem({
    personId: original.personId,
    requestEntryIds: [requested.entryId],
    changes: [{ target: { entryId: original.entryId }, at: requested.eventAt, offsetMinutes: 120 }],
    history: [original, requested],
    ...patch,
  });
}
