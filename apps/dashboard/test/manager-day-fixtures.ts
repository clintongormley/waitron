import type {
  AttendanceDayView,
  AttendanceLookups,
  CorrectionItem,
} from "@waitron/dashboard-modules";

export const item: CorrectionItem = {
  id: "request-1",
  requestEntryIds: ["request-1"],
  personId: "worker",
  direction: "worker_request",
  status: "waiting-manager",
  readyToApply: true,
  responseEntryIds: [],
  changes: [{ target: { entryId: "out-1" }, at: "2026-10-14T16:30:00.000Z", offsetMinutes: 120 }],
  reason: "Closed the shop late",
  requestedByPersonId: "worker",
  selfApproved: false,
  history: [
    {
      entryId: "request-1",
      personId: "worker",
      nodeId: "node",
      entryKind: "correction",
      eventAt: "2026-10-14T16:30:00.000Z",
      recordedAt: "2026-10-15T04:00:00.000Z",
      offsetMinutes: 120,
      sequenceNo: 3,
      recordedByPersonId: "worker",
      correctionReason: "Closed the shop late",
      correctsEntryId: "out-1",
      correctionStatus: "requested",
      extension: {
        authorKind: "worker",
        direction: "worker_request",
        missingEntryKind: null,
        respondsToEntryId: null,
        payPeriodClosureId: null,
      },
    },
  ],
};
export const day: AttendanceDayView = {
  personId: "worker",
  date: "2026-10-14",
  timeZone: "Europe/Madrid",
  revision: "revision-1",
  items: [item],
  record: {
    sessions: [],
    closures: [],
    closedPeriodImpacts: [],
    entries: [
      {
        entry: {
          entryId: "out-1",
          personId: "worker",
          nodeId: "node",
          entryKind: "out",
          eventAt: "2026-10-14T16:00:00.000Z",
          recordedAt: "2026-10-14T16:00:00.000Z",
          offsetMinutes: 120,
          sequenceNo: 2,
          recordedByPersonId: null,
          extension: {
            authorKind: "automatic",
            direction: null,
            missingEntryKind: null,
            respondsToEntryId: null,
            payPeriodClosureId: null,
          },
        },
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
};
export const lookups: AttendanceLookups = {
  viewer: { personId: "manager", canSelfApprove: false },
  people: [
    { personId: "worker", displayName: "Ana Worker" },
    { personId: "manager", displayName: "Morgan Manager" },
  ],
};
