import { ClockingController } from "../state/clocking.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TillApi } from "./client.js";
import { ServerRouter, withServerTarget } from "./server-router.js";
import {
  DEV_DEVICE_HEADER,
  clearDevDeviceId,
  setDevDeviceId,
  withDevDeviceHeader,
} from "./dev-device.js";

const state = {
  personId: "operator",
  businessDay: "2026-10-14",
  state: "working",
  lastEntryId: "entry",
  firstClockIn: false,
  shiftStart: { eventAt: "2026-10-14T08:00:00.000Z", offsetMinutes: 120 },
  breakStart: null,
};
afterEach(() => clearDevDeviceId());

describe("own clock client", () => {
  it.each([
    ["getClockState", "state", "GET"],
    ["clockIn", "in", "POST"],
    ["clockOut", "out", "POST"],
    ["startBreak", "break-start", "POST"],
    ["endBreak", "break-end", "POST"],
  ] as const)(
    "%s sends no person or timestamp and carries its abort signal",
    async (method, path, verb) => {
      const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(state)));
      const api = new TillApi("https://box.test", fetcher);
      const signal = new AbortController().signal;
      const answer =
        method === "getClockState"
          ? await api[method]({ signal })
          : await api[method](null, { signal });
      expect(answer).toEqual(state);
      expect(fetcher.mock.calls).toEqual([
        [
          `https://box.test/api/clock/${path}`,
          {
            method: verb,
            credentials: "include",
            signal,
            ...(verb === "POST"
              ? {
                  headers: { "content-type": "application/json" },
                  body: '{"expectedEntryId":null}',
                }
              : {}),
          },
        ],
      ]);
    },
  );

  it("noteTillUse posts the sign-in's till use with no body", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
    await new TillApi("https://box.test", fetcher).noteTillUse();
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0]!;
    expect([url, init?.method, init?.body]).toEqual([
      "https://box.test/api/session/till-use",
      "POST",
      undefined,
    ]);
  });

  it("keeps routing and the dev-device header without replaying a refused POST", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ error: { code: "attendance.state_changed", params: {} } }), {
        status: 409,
      }),
    );
    const router = new ServerRouter({
      origin: "https://primary.test",
      fetchImpl: fetcher,
      storage: { getItem: () => null, setItem: () => {} },
    });
    setDevDeviceId("clock-device");
    const api = new TillApi("", withDevDeviceHeader(withServerTarget(fetcher, router)));
    await expect(api.clockOut("old-entry")).rejects.toEqual({
      code: "attendance.state_changed",
      status: 409,
    });
    expect(fetcher.mock.calls).toHaveLength(1);
    expect(fetcher.mock.calls[0]![0]).toBe("https://primary.test/api/clock/out");
    const init = fetcher.mock.calls[0]![1]!;
    expect(new Headers(init.headers).get(DEV_DEVICE_HEADER)).toBe("clock-device");
    expect(init.body).toBe('{"expectedEntryId":"old-entry"}');
    expect(init.method).toBe("POST");
  });

  it("never replays a POST whose response is lost", async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(new TypeError("connection lost"));
    await expect(new TillApi("", fetcher).clockIn(null)).rejects.toBeInstanceOf(TypeError);
    expect(fetcher.mock.calls).toHaveLength(1);
  });
});

it.each(["bar", null])("posts the clock-in department answer %s", async (tipDepartment) => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({ ...state, state: "out", lastEntryId: "previous", shiftStart: null }),
      ),
    )
    .mockResolvedValueOnce(new Response(JSON.stringify(state)));
  const controller = new ClockingController(
    new TillApi("https://box.test", fetcher),
    vi.fn(),
    vi.fn(),
  );
  try {
    await controller.start("operator");
    await controller.act("in", tipDepartment);
    expect(JSON.parse(String(fetcher.mock.calls[1]?.[1]?.body))).toEqual({
      expectedEntryId: "previous",
      tipDepartment,
    });
  } finally {
    controller.stop();
  }
});

it.each([
  ["deli", "deli", true],
  [null, null, true],
  [null, "bar", false],
] as const)(
  "checks a lost department change to %s against %s on break",
  async (tipDepartment, currentTipDepartment, confirmed) => {
    const before = { ...state, state: "on_break", currentTipDepartment: "bar" };
    const after = { ...before, currentTipDepartment };
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(before))
      .mockRejectedValueOnce(new TypeError("response lost"))
      .mockResolvedValueOnce(Response.json(after));
    const controller = new ClockingController(new TillApi("", fetcher), vi.fn(), vi.fn());
    try {
      await controller.start("operator");
      const result = await controller.act("department", tipDepartment);
      expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
        "/api/clock/state",
        "/api/clock/department",
        "/api/clock/state",
      ]);
      expect(fetcher.mock.calls[1]?.[1]).toMatchObject({
        method: "POST",
        body: JSON.stringify({ expectedEntryId: "entry", tipDepartment }),
      });
      expect(result).toEqual(confirmed ? after : null);
    } finally {
      controller.stop();
    }
  },
);
