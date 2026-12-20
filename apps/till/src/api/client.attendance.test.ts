import { describe, expect, it, vi } from "vitest";
import { TillApi, type AttendanceInbox } from "./client.js";

describe("attendance client", () => {
  it("retains the automatic time and linked proposal history across midnight with their stored offsets", async () => {
    const original = {
      entryId: "automatic",
      personId: "ana",
      nodeId: "node",
      entryKind: "out" as const,
      eventAt: "2026-10-15T00:15:00Z",
      recordedAt: "2026-10-15T02:00:00Z",
      offsetMinutes: 120,
      sequenceNo: 2,
      recordedByPersonId: null,
      extension: {
        authorKind: "automatic" as const,
        direction: null,
        missingEntryKind: null,
        respondsToEntryId: null,
        payPeriodClosureId: null,
      },
    };
    const proposed = {
      ...original,
      entryId: "proposal",
      entryKind: "correction" as const,
      eventAt: "2026-10-15T00:45:00Z",
      recordedAt: "2026-10-16T08:00:00Z",
      sequenceNo: 3,
      correctsEntryId: "automatic",
      correctionStatus: "requested" as const,
      recordedByPersonId: "manager",
      correctionActorId: "manager",
      correctionReason: "Later finish",
      extension: {
        ...original.extension,
        authorKind: "manager" as const,
        direction: "manager_proposal" as const,
      },
    };
    const body: AttendanceInbox = {
      personId: "ana",
      revision: "r1",
      timeZone: "Europe/Madrid",
      prompts: [
        {
          id: "prompt",
          questionId: "question",
          itemId: "proposal",
          personId: "ana",
          businessDay: "2026-10-14",
          day: {
            businessDay: "2026-10-14",
            startAt: "2026-10-14T02:00:00Z",
            endAt: "2026-10-15T02:00:00Z",
          },
          kind: "proposal",
          automaticEntryId: "automatic",
          missingKinds: [],
          timeZone: "Europe/Madrid",
          history: [original, proposed],
        },
      ],
      items: [
        {
          id: "proposal",
          requestEntryIds: ["proposal"],
          personId: "ana",
          direction: "manager_proposal",
          status: "waiting-worker",
          readyToApply: true,
          responseEntryIds: [],
          changes: [
            { target: { entryId: "automatic" }, at: "2026-10-15T00:45:00Z", offsetMinutes: 120 },
          ],
          reason: "Later finish",
          requestedByPersonId: "manager",
          selfApproved: false,
          history: [original, proposed],
        },
      ],
    };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(body)));
    const answer = await new TillApi("", fetcher).getAttendanceInbox();
    expect(answer.prompts[0]).toMatchObject({
      businessDay: "2026-10-14",
      timeZone: "Europe/Madrid",
      history: [
        {
          eventAt: "2026-10-15T00:15:00Z",
          offsetMinutes: 120,
          extension: { authorKind: "automatic" },
        },
        {
          eventAt: "2026-10-15T00:45:00Z",
          correctsEntryId: "automatic",
          correctionStatus: "requested",
        },
      ],
    });
    expect(answer.items[0]).toMatchObject({
      status: "waiting-worker",
      changes: [{ at: "2026-10-15T00:45:00Z", offsetMinutes: 120 }],
      history: [original, proposed],
    });
  });
  it.each([
    [
      "getAttendanceInbox",
      [],
      "/api/attendance/inbox",
      { personId: "ana", revision: "r1", prompts: [], items: [], timeZone: "Europe/Madrid" },
    ],
    [
      "getAttendanceDay",
      ["2026-10-25"],
      "/api/attendance/day?date=2026-10-25",
      {
        personId: "ana",
        date: "2026-10-25",
        timeZone: "Europe/Madrid",
        revision: "r2",
        record: { sessions: [], entries: [], closures: [], closedPeriodImpacts: [] },
        items: [],
      },
    ],
    ["getAttendanceCommand", ["command/id"], "/api/attendance/commands/command%2Fid", null],
  ] as const)(
    "%s preserves scope, cancellation and credentials",
    async (method, args, path, body) => {
      const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(body)));
      const api = new TillApi("https://box.test", fetcher);
      expect(api[method]).toBeTypeOf("function");
      const signal = new AbortController().signal;
      const call = api[method] as (...args: unknown[]) => Promise<unknown>;
      expect(await call.call(api, ...args, { signal })).toEqual(body);
      expect(fetcher.mock.calls).toEqual([
        [`https://box.test${path}`, { method: "GET", credentials: "include", signal }],
      ]);
    },
  );

  it("posts a worker response once, with cancellation and credentials", async () => {
    const answer = { commandId: "command", entryIds: ["saved"], replayed: false };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(answer)));
    const api = new TillApi("", fetcher);
    const signal = new AbortController().signal;
    const command = {
      action: "accept" as const,
      commandId: "command",
      itemId: "proposal",
      expectedRevision: "revision",
    };
    expect(await api.sendAttendanceCommand(command, { signal })).toEqual(answer);
    expect(fetcher.mock.calls).toEqual([
      [
        "/api/attendance/commands",
        {
          method: "POST",
          credentials: "include",
          signal,
          headers: { "content-type": "application/json" },
          body: JSON.stringify(command),
        },
      ],
    ]);
  });

  it("does not replay a lost answer or turn a refusal into a network failure", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError("lost"))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { code: "attendance.state_changed", params: {} } }), {
          status: 409,
        }),
      );
    const api = new TillApi("", fetcher);
    expect(api.sendAttendanceCommand).toBeTypeOf("function");
    const command = {
      action: "confirm" as const,
      commandId: "command",
      questionId: "question",
      expectedRevision: "r1",
    };
    await expect(api.sendAttendanceCommand(command)).rejects.toBeInstanceOf(TypeError);
    expect(fetcher).toHaveBeenCalledTimes(1);
    await expect(api.sendAttendanceCommand(command)).rejects.toEqual({
      code: "attendance.state_changed",
      status: 409,
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});

it("names the manager and day routes and sends only the displayed day keys for approval", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockImplementation(async (_url, options) =>
      options?.method === "POST" ? new Response(null, { status: 204 }) : Response.json({}),
    );
  const api = new TillApi("", fetcher);
  const stop = new AbortController();
  const days = [{ personId: "p", date: "2026-10-13", digest: "A".repeat(64) }];

  await api.getAttendanceManagerLookups();
  await api.getAttendanceManagerQueue();
  await api.getAttendanceManagerDay("p", "2026-10-13", { signal: stop.signal });
  await api.approveAttendanceDays(days);
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
    "/api/attendance/manager/lookups",
    "/api/attendance/manager/queue",
    "/api/attendance/manager/day?personId=p&date=2026-10-13",
    "/api/attendance/manager/approve-days",
  ]);
  stop.abort();
  expect(fetcher.mock.calls[2]?.[1]?.signal?.reason).toBe(stop.signal.reason);
  expect(fetcher.mock.calls[3]?.[1]).toMatchObject({
    method: "POST",
    body: JSON.stringify({ days }),
  });
});

it("sends a manager's decision to the manager command route with its signal", async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValue(Response.json({ commandId: "c1", entryIds: ["e1"], replayed: false }));
  const api = new TillApi("", fetcher);
  const stop = new AbortController();
  const command = {
    action: "approve" as const,
    itemId: "item",
    commandId: "c1",
    expectedRevision: "rev",
  };

  await expect(api.sendAttendanceManagerCommand(command, { signal: stop.signal })).resolves.toEqual(
    { commandId: "c1", entryIds: ["e1"], replayed: false },
  );
  expect(fetcher).toHaveBeenCalledExactlyOnceWith(
    "/api/attendance/manager/commands",
    expect.objectContaining({ method: "POST", body: JSON.stringify(command), signal: stop.signal }),
  );
});
