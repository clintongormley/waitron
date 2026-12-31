import { describe, expect, it } from "vitest";
import { dayEditorRows, previewDayMinutes } from "./attendance-day-edit.js";
import { projectTimeRecord } from "./record-projection.js";
import type { AttendanceDayView } from "./attendance-contract.js";
import {
  localWallClock,
  projectWorkSessions,
  type TimeEntryRecord,
  type WorkforceEntryKind,
} from "./projection.js";

let seq = 0;

/** `entryId`, `sequenceNo` and `recordedAt` ascend together by default, on one node; a cross-node
 * case spells them out. */
function entry(
  personId: string,
  entryKind: WorkforceEntryKind,
  eventAt: string,
  opts: {
    nodeId?: string;
    offsetMinutes?: number;
    entryId?: string;
    recordedAt?: string;
    sequenceNo?: number;
    correctsEntryId?: string;
    correctionStatus?: "requested" | "approved";
  } = {},
): TimeEntryRecord {
  seq += 1;
  const sequenceNo = opts.sequenceNo ?? seq;
  return {
    entryId: opts.entryId ?? `e${seq}`,
    personId,
    nodeId: opts.nodeId ?? "node-1",
    entryKind,
    eventAt,
    recordedAt:
      opts.recordedAt ??
      new Date(Date.parse("2026-01-01T00:00:00Z") + sequenceNo * 1000).toISOString(),
    offsetMinutes: opts.offsetMinutes ?? 0,
    sequenceNo,
    correctsEntryId: opts.correctsEntryId,
    correctionStatus: opts.correctionStatus,
  };
}

it("previews corrections to an overnight day using its effective times and paid break rule", () => {
  const date = "2026-01-05";
  const initial = entry("p1", "in", "2026-01-05T20:00:00Z", { entryId: "in" });
  const start = entry("p1", "correction", "2026-01-05T20:30:00Z", {
    entryId: "corrected-in",
    correctsEntryId: initial.entryId,
    correctionStatus: "approved",
  });
  const end = entry("p1", "out", "2026-01-06T03:00:00Z", { entryId: "out" });
  const paidBreakPolicy = { thresholdMinutes: 360, allowanceMinutes: 15, splitGapMinutes: 120 };
  const record = projectTimeRecord(
    [initial, start, end].map((time) => ({
      ...time,
      recordedByPersonId: "p1",
      extension: {
        authorKind: "worker",
        direction: null,
        missingEntryKind: null,
        respondsToEntryId: null,
        payPeriodClosureId: null,
      },
    })),
  );
  const view: AttendanceDayView = {
    personId: "p1",
    date,
    timeZone: "UTC",
    revision: "day",
    record,
    items: [],
    paidBreakPolicy,
  };
  const rows = dayEditorRows(view, [
    { target: { entryId: "out" }, at: "2026-01-06T04:00:00Z", offsetMinutes: 0 },
    { target: { missingKind: "break_start" }, at: "2026-01-06T00:00:00Z", offsetMinutes: 0 },
    { target: { missingKind: "break_end" }, at: "2026-01-06T00:30:00Z", offsetMinutes: 0 },
  ]);
  expect(rows).toHaveLength(4);
  expect(rows[0]?.target).toEqual({ entryId: "corrected-in" });
  expect(previewDayMinutes(view, rows)).toBe(435);
  expect(
    previewDayMinutes(view, [
      ...rows,
      { target: { entryId: initial.entryId }, at: initial.eventAt, offsetMinutes: 0 },
    ]),
  ).toBe(435);
});

describe("localWallClock", () => {
  it("renders the local time with a +01:00 offset, crossing into the next day (art. 34.9 concrete local start)", () => {
    expect(localWallClock("2026-01-05T23:30:00Z", 60)).toBe("2026-01-06T00:30:00+01:00");
  });

  it("renders a summer +02:00 (CEST) offset", () => {
    expect(localWallClock("2026-07-05T22:30:00Z", 120)).toBe("2026-07-06T00:30:00+02:00");
  });

  it("renders a negative offset as -HH:MM", () => {
    expect(localWallClock("2026-01-05T12:00:00Z", -300)).toBe("2026-01-05T07:00:00-05:00");
  });

  it("renders a zero offset as +00:00 (UTC)", () => {
    expect(localWallClock("2026-01-05T09:00:00Z", 0)).toBe("2026-01-05T09:00:00+00:00");
  });
});

describe("projectWorkSessions", () => {
  it("computes worked minutes for a single in→out shift", () => {
    const sessions = projectWorkSessions([
      entry("p1", "in", "2026-01-05T09:00:00Z"),
      entry("p1", "out", "2026-01-05T17:00:00Z"),
    ]);
    expect(sessions).toEqual([
      {
        personId: "p1",
        workDate: "2026-01-05",
        startedAt: "2026-01-05T09:00:00Z",
        startOffsetMinutes: 0,
        endedAt: "2026-01-05T17:00:00Z",
        endOffsetMinutes: 0,
        breakMinutes: 0,
        workedMinutes: 480,
      },
    ]);
  });

  it("subtracts a closed break from worked minutes", () => {
    const [session] = projectWorkSessions([
      entry("p1", "in", "2026-01-05T09:00:00Z"),
      entry("p1", "break_start", "2026-01-05T13:00:00Z"),
      entry("p1", "break_end", "2026-01-05T13:30:00Z"),
      entry("p1", "out", "2026-01-05T17:00:00Z"),
    ]);
    expect(session?.breakMinutes).toBe(30);
    expect(session?.workedMinutes).toBe(450);
  });

  it("sums multiple breaks within one shift", () => {
    const [session] = projectWorkSessions([
      entry("p1", "in", "2026-01-05T09:00:00Z"),
      entry("p1", "break_start", "2026-01-05T11:00:00Z"),
      entry("p1", "break_end", "2026-01-05T11:15:00Z"),
      entry("p1", "break_start", "2026-01-05T14:00:00Z"),
      entry("p1", "break_end", "2026-01-05T14:45:00Z"),
      entry("p1", "out", "2026-01-05T17:00:00Z"),
    ]);
    expect(session?.breakMinutes).toBe(60);
    expect(session?.workedMinutes).toBe(420);
  });

  it("derives the LOCAL calendar date from the wall offset, not UTC", () => {
    // Art. 34.9 files by the worker's local day.
    const [session] = projectWorkSessions([
      entry("p1", "in", "2026-01-05T23:30:00Z", { offsetMinutes: 60 }),
      entry("p1", "out", "2026-01-06T02:30:00Z", { offsetMinutes: 60 }),
    ]);
    expect(session?.workDate).toBe("2026-01-06");
    expect(session?.workedMinutes).toBe(180);
  });

  it("carries each end's wall offset while startedAt/endedAt stay the UTC instants", () => {
    // A non-zero offset: at offset 0 the local and UTC renders look identical.
    const [session] = projectWorkSessions([
      entry("p1", "in", "2026-01-05T23:30:00Z", { offsetMinutes: 60 }),
      entry("p1", "out", "2026-01-06T02:30:00Z", { offsetMinutes: 60 }),
    ]);
    expect(session?.startedAt).toBe("2026-01-05T23:30:00Z");
    expect(session?.endedAt).toBe("2026-01-06T02:30:00Z");
    expect(session?.startOffsetMinutes).toBe(60);
    expect(session?.endOffsetMinutes).toBe(60);
  });

  it("carries different offsets across a DST fall-back while workedMinutes stays true UTC elapsed", () => {
    // Madrid fall-back night: 02:30 local happens twice, once at +120 and once at +60. Worked time is
    // the true elapsed hour, not the 0-minute wall-clock difference.
    const [session] = projectWorkSessions([
      entry("p1", "in", "2026-10-25T00:30:00Z", { offsetMinutes: 120 }),
      entry("p1", "out", "2026-10-25T01:30:00Z", { offsetMinutes: 60 }),
    ]);
    expect(session?.startOffsetMinutes).toBe(120);
    expect(session?.endOffsetMinutes).toBe(60);
    expect(session?.workedMinutes).toBe(60);
    const inRender = localWallClock(session!.startedAt, session!.startOffsetMinutes);
    const outRender = localWallClock(session!.endedAt, session!.endOffsetMinutes);
    expect(inRender).toBe("2026-10-25T02:30:00+02:00");
    expect(outRender).toBe("2026-10-25T02:30:00+01:00");
    expect(inRender.slice(0, 19)).toBe(outRender.slice(0, 19));
    expect(session?.startOffsetMinutes).not.toBe(session?.endOffsetMinutes);
  });

  it("orders out-of-order arrivals by event time before pairing (design §5: project by event_at)", () => {
    // Offline capture appends in ingest order, which need not be event-time order.
    const [session] = projectWorkSessions([
      entry("p1", "out", "2026-01-05T17:00:00Z"),
      entry("p1", "in", "2026-01-05T09:00:00Z"),
    ]);
    expect(session?.startedAt).toBe("2026-01-05T09:00:00Z");
    expect(session?.workedMinutes).toBe(480);
  });

  it("keeps each person's sessions separate", () => {
    const sessions = projectWorkSessions([
      entry("p1", "in", "2026-01-05T09:00:00Z"),
      entry("p2", "in", "2026-01-05T10:00:00Z"),
      entry("p1", "out", "2026-01-05T17:00:00Z"),
      entry("p2", "out", "2026-01-05T14:00:00Z"),
    ]);
    expect(sessions.map((s) => [s.personId, s.workedMinutes])).toEqual([
      ["p1", 480],
      ["p2", 240],
    ]);
  });

  it("ignores a break_start with no open shift", () => {
    expect(projectWorkSessions([entry("p1", "break_start", "2026-01-05T13:00:00Z")])).toEqual([]);
  });

  it("ignores a break_end with no open shift", () => {
    expect(projectWorkSessions([entry("p1", "break_end", "2026-01-05T13:00:00Z")])).toEqual([]);
  });

  it("ignores a break_end that has no matching break_start in the shift", () => {
    const [session] = projectWorkSessions([
      entry("p1", "in", "2026-01-05T09:00:00Z"),
      entry("p1", "break_end", "2026-01-05T13:00:00Z"),
      entry("p1", "out", "2026-01-05T17:00:00Z"),
    ]);
    expect(session?.breakMinutes).toBe(0);
    expect(session?.workedMinutes).toBe(480);
  });

  it("ignores an out with no open shift", () => {
    expect(projectWorkSessions([entry("p1", "out", "2026-01-05T17:00:00Z")])).toEqual([]);
  });
});

describe("projectWorkSessions applies corrections (reprojection, latest-approved-wins)", () => {
  it("supersedes a base event's timestamp with an approved correction", () => {
    const out = entry("p1", "out", "2026-01-05T17:00:00Z", { entryId: "out-1" });
    const [session] = projectWorkSessions([
      entry("p1", "in", "2026-01-05T09:00:00Z"),
      out,
      entry("p1", "correction", "2026-01-05T18:00:00Z", {
        correctsEntryId: "out-1",
        correctionStatus: "approved",
      }),
    ]);
    expect(session?.endedAt).toBe("2026-01-05T18:00:00Z");
    expect(session?.workedMinutes).toBe(540);
  });

  it("ignores a requested (not yet approved) correction", () => {
    const [session] = projectWorkSessions([
      entry("p1", "in", "2026-01-05T09:00:00Z"),
      entry("p1", "out", "2026-01-05T17:00:00Z", { entryId: "out-1" }),
      entry("p1", "correction", "2026-01-05T18:00:00Z", {
        correctsEntryId: "out-1",
        correctionStatus: "requested",
      }),
    ]);
    expect(session?.endedAt).toBe("2026-01-05T17:00:00Z");
    expect(session?.workedMinutes).toBe(480);
  });

  it("lets the latest approved correction of the same entry win (single chain reduces to sequenceNo-max)", () => {
    // Single chain: recordedAt ascends with sequenceNo, so seq 4 (18:30) beats seq 3 (18:00).
    const [session] = projectWorkSessions([
      entry("p1", "in", "2026-01-05T09:00:00Z", { sequenceNo: 1 }),
      entry("p1", "out", "2026-01-05T17:00:00Z", { entryId: "out-1", sequenceNo: 2 }),
      entry("p1", "correction", "2026-01-05T18:00:00Z", {
        entryId: "corr-1",
        sequenceNo: 3,
        correctsEntryId: "out-1",
        correctionStatus: "approved",
      }),
      entry("p1", "correction", "2026-01-05T18:30:00Z", {
        entryId: "corr-2",
        sequenceNo: 4,
        correctsEntryId: "out-1",
        correctionStatus: "approved",
      }),
    ]);
    expect(session?.endedAt).toBe("2026-01-05T18:30:00Z");
  });

  it("picks the correction with the greatest (recordedAt, nodeId, sequenceNo) across nodes — later recorded_at wins", () => {
    // Precedence is (recordedAt, nodeId, sequenceNo). The box's correction has the higher
    // sequenceNo but was recorded earlier, so a sequenceNo-only rule would give a different answer.
    const [session] = projectWorkSessions([
      entry("p1", "in", "2026-01-05T09:00:00Z", { sequenceNo: 1 }),
      entry("p1", "out", "2026-01-05T17:00:00Z", { entryId: "out-1", sequenceNo: 2 }),
      entry("p1", "correction", "2026-01-05T18:05:00Z", {
        entryId: "corr-box",
        nodeId: "node-A",
        sequenceNo: 9,
        recordedAt: "2026-01-05T10:05:00Z",
        correctsEntryId: "out-1",
        correctionStatus: "approved",
      }),
      entry("p1", "correction", "2026-01-05T18:20:00Z", {
        entryId: "corr-cloud",
        nodeId: "node-B",
        sequenceNo: 2,
        recordedAt: "2026-01-05T10:06:00Z",
        correctsEntryId: "out-1",
        correctionStatus: "approved",
      }),
    ]);
    expect(session?.endedAt).toBe("2026-01-05T18:20:00Z");
  });

  it("breaks a same-recorded_at cross-node tie on nodeId (before sequenceNo)", () => {
    // recorded_at ties, so nodeId decides: node-B wins despite the lower sequenceNo.
    const [session] = projectWorkSessions([
      entry("p1", "in", "2026-01-05T09:00:00Z", { sequenceNo: 1 }),
      entry("p1", "out", "2026-01-05T17:00:00Z", { entryId: "out-1", sequenceNo: 2 }),
      entry("p1", "correction", "2026-01-05T18:05:00Z", {
        entryId: "corr-A",
        nodeId: "node-A",
        sequenceNo: 9,
        recordedAt: "2026-01-05T10:05:00Z",
        correctsEntryId: "out-1",
        correctionStatus: "approved",
      }),
      entry("p1", "correction", "2026-01-05T18:20:00Z", {
        entryId: "corr-B",
        nodeId: "node-B",
        sequenceNo: 2,
        recordedAt: "2026-01-05T10:05:00Z",
        correctsEntryId: "out-1",
        correctionStatus: "approved",
      }),
    ]);
    expect(session?.endedAt).toBe("2026-01-05T18:20:00Z");
  });

  it("breaks a same-node, same-recorded_at tie on sequenceNo (the last key)", () => {
    // Same chain, same second: recordedAt and nodeId tie, so sequenceNo decides.
    const [session] = projectWorkSessions([
      entry("p1", "in", "2026-01-05T09:00:00Z", { sequenceNo: 1 }),
      entry("p1", "out", "2026-01-05T17:00:00Z", { entryId: "out-1", sequenceNo: 2 }),
      entry("p1", "correction", "2026-01-05T18:00:00Z", {
        entryId: "corr-lo",
        sequenceNo: 3,
        recordedAt: "2026-01-05T10:05:00Z",
        correctsEntryId: "out-1",
        correctionStatus: "approved",
      }),
      entry("p1", "correction", "2026-01-05T18:30:00Z", {
        entryId: "corr-hi",
        sequenceNo: 4,
        recordedAt: "2026-01-05T10:05:00Z",
        correctsEntryId: "out-1",
        correctionStatus: "approved",
      }),
    ]);
    expect(session?.endedAt).toBe("2026-01-05T18:30:00Z");
  });

  it("follows a chain — a correction that corrects an earlier correction", () => {
    // corr-2 corrects corr-1, which corrects the original out.
    const [session] = projectWorkSessions([
      entry("p1", "in", "2026-01-05T09:00:00Z", {}),
      entry("p1", "out", "2026-01-05T17:00:00Z", { entryId: "out-1" }),
      entry("p1", "correction", "2026-01-05T18:00:00Z", {
        entryId: "corr-1",
        correctsEntryId: "out-1",
        correctionStatus: "approved",
      }),
      entry("p1", "correction", "2026-01-05T18:45:00Z", {
        entryId: "corr-2",
        correctsEntryId: "corr-1",
        correctionStatus: "approved",
      }),
    ]);
    expect(session?.endedAt).toBe("2026-01-05T18:45:00Z");
  });

  it("corrects the start of a shift, not only the end", () => {
    const [session] = projectWorkSessions([
      entry("p1", "in", "2026-01-05T09:00:00Z", { entryId: "in-1" }),
      entry("p1", "out", "2026-01-05T17:00:00Z"),
      entry("p1", "correction", "2026-01-05T08:00:00Z", {
        correctsEntryId: "in-1",
        correctionStatus: "approved",
      }),
    ]);
    expect(session?.startedAt).toBe("2026-01-05T08:00:00Z");
    expect(session?.workedMinutes).toBe(540);
  });

  it("ignores an approved correction carrying no target id", () => {
    // The DB shape check forbids this row; this guards a malformed in-memory record.
    const [session] = projectWorkSessions([
      entry("p1", "in", "2026-01-05T09:00:00Z"),
      entry("p1", "out", "2026-01-05T17:00:00Z"),
      entry("p1", "correction", "2026-01-05T18:00:00Z", { correctionStatus: "approved" }),
    ]);
    expect(session?.endedAt).toBe("2026-01-05T17:00:00Z");
  });

  it("ignores a correction whose target is not present (dangling)", () => {
    // Resolution walks FROM base events, so a correction nothing chains to is inert.
    const [session] = projectWorkSessions([
      entry("p1", "in", "2026-01-05T09:00:00Z"),
      entry("p1", "out", "2026-01-05T17:00:00Z", { entryId: "out-1" }),
      entry("p1", "correction", "2026-01-05T18:00:00Z", {
        correctsEntryId: "ghost",
        correctionStatus: "approved",
      }),
    ]);
    expect(session?.endedAt).toBe("2026-01-05T17:00:00Z");
  });
});

describe("continuous paid breaks", () => {
  const policy = { thresholdMinutes: 300, allowanceMinutes: 20, splitGapMinutes: 90 };
  const at = (minutes: number) =>
    new Date(Date.parse("2026-01-05T08:00:00Z") + minutes * 60000).toISOString();
  const session = (span: number, pause: number) => [
    entry("paid-worker", "in", at(0)),
    entry("paid-worker", "break_start", at(120)),
    entry("paid-worker", "break_end", at(120 + pause)),
    entry("paid-worker", "out", at(span)),
  ];
  it.each([
    [400, 20, 400, 20],
    [300, 20, 280, 20],
    [301, 20, 301, 20],
    [300.5, 20, 301, 20],
    [300 + 1 / 3, 20, 300, 20],
    [400, 10, 400, 10],
    [400, 30, 390, 30],
    [400, 90, 310, 90],
    [400, 89 + 2 / 3, 330, 90],
    [400 + 1 / 3, 19 + 2 / 3, 400, 20],
    [400, 0, 400, 0],
  ])("credits exact span %s and pause %s once", (span, pause, worked, raw) => {
    expect(projectWorkSessions(session(span, pause), policy)[0]).toMatchObject({
      workedMinutes: worked,
      breakMinutes: raw,
    });
  });
  it("keeps the neutral result and credits each continuous session independently", () => {
    expect(projectWorkSessions(session(400, 20))[0]!.workedMinutes).toBe(380);
    const second = session(400, 20).map((e) => ({
      ...e,
      eventAt: new Date(Date.parse(e.eventAt) + 86400000).toISOString(),
    }));
    expect(
      projectWorkSessions([...session(400, 20), ...second], policy).map((s) => s.workedMinutes),
    ).toEqual([400, 400]);
  });
  it("caps the aggregate of short pauses without treating their sum as a split", () => {
    const events = [entry("paid-worker", "in", at(0))];
    for (const start of [60, 180, 300])
      events.push(
        entry("paid-worker", "break_start", at(start)),
        entry("paid-worker", "break_end", at(start + 30)),
      );
    events.push(entry("paid-worker", "out", at(400)));
    expect(projectWorkSessions(events, policy)[0]).toMatchObject({
      workedMinutes: 330,
      breakMinutes: 90,
    });
  });
  it("withholds credit when an automatic finish ends a long open pause", () => {
    const events = session(400, 20);
    events.splice(2, 1);
    events[2] = {
      ...events[2]!,
      recordedByPersonId: null,
      extension: {
        authorKind: "automatic",
        direction: null,
        missingEntryKind: null,
        respondsToEntryId: null,
        payPeriodClosureId: null,
      },
    };
    expect(projectWorkSessions(events, policy)[0]).toMatchObject({
      workedMinutes: 120,
      breakMinutes: 280,
    });
  });
  it("uses effective corrected pauses for split classification", () => {
    const events = session(400, 20);
    events.push(
      entry("paid-worker", "correction", at(210), {
        correctsEntryId: events[2]!.entryId,
        correctionStatus: "approved",
      }),
    );
    expect(projectWorkSessions(events, policy)[0]).toMatchObject({
      workedMinutes: 310,
      breakMinutes: 90,
    });
  });
});
