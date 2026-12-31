import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  boxHostClient,
  DEFAULT_RETRY_MS,
  DEFAULT_SET_MS,
  DEFAULT_SOCKET_PATH,
  DEFAULT_STATUS_MS,
} from "./box-host-client.js";

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const undo of cleanups.splice(0).reverse()) await undo();
});

/** A stand-in for the host's handler: `reply` answers the one line it reads, or never answers. */
async function host(
  reply: (line: string, socket: Socket) => void,
): Promise<{ path: string; lines: string[] }> {
  const dir = mkdtempSync(join(tmpdir(), "box-host-"));
  const path = join(dir, "box.sock");
  const lines: string[] = [];
  const sockets = new Set<Socket>();
  const server: Server = createServer((socket) => {
    sockets.add(socket);
    let buffered = "";
    socket.on("data", (chunk) => {
      buffered += chunk.toString("utf8");
      const end = buffered.indexOf("\n");
      if (end === -1) return;
      const line = buffered.slice(0, end);
      lines.push(line);
      reply(line, socket);
    });
    socket.on("error", () => {});
  });
  await new Promise<void>((resolve) => server.listen(path, resolve));
  cleanups.push(async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    rmSync(dir, { recursive: true, force: true });
  });
  return { path, lines };
}

const answer = (json: unknown) => (_line: string, socket: Socket) =>
  socket.end(`${JSON.stringify(json)}\n`);

const STATUS = {
  ok: true,
  service: "on",
  unit: "chrony.service",
  synchronised: false,
  lastSyncAt: 1793425000123,
  nowMs: 1793425411088,
};

describe("boxHostClient().powerOff", () => {
  const actor = { source: "person", person: "00000000-0000-4000-8000-000000000111" } as const;

  it("sends one power-off request carrying the administrator's id", async () => {
    const h = await host(answer({ ok: true }));
    expect(await boxHostClient({ socketPath: h.path }).powerOff(actor)).toEqual({
      available: true,
    });
    expect(h.lines).toEqual([
      'poweroff {"source":"person","person":"00000000-0000-4000-8000-000000000111"}',
    ]);
  });

  it.each([
    ['{"ok":false,"reason":"unknown_request"}\n', "refused"],
    ["invalid\n", "malformed"],
    ["", "lost"],
    [null, "timeout"],
  ] as const)("preserves the host's %s outcome as %s", async (reply, reason) => {
    const h = await host((_line, socket) => {
      if (reply !== null) socket.end(reply);
    });
    const result = await boxHostClient({ socketPath: h.path, statusMs: 60 }).powerOff(actor);
    expect(result).toMatchObject({ available: false, reason });
    if (reason === "refused") expect(result).toHaveProperty("refusal", "unknown_request");
    expect(h.lines).toHaveLength(1);
  });
});

it.each([
  [{ ok: true, notLocked: true }, true],
  [{ ok: true }, false],
  [{ ok: true, notLocked: "true" }, false],
  [{ ok: false, reason: "header_unreadable" }, false],
] as const)("reads the installed disk warning from %j", async (reply, expected) => {
  const h = await host(answer(reply));
  expect(await boxHostClient({ socketPath: h.path }).diskNotLocked()).toBe(expected);
  expect(h.lines).toEqual(["disk.status"]);
});

it("keeps a confirmed disk warning through failed reads and logs once until recovery", async () => {
  const failed = { ok: false, reason: "header_unreadable" };
  const replies = [
    { ok: true, notLocked: true },
    failed,
    { ok: true, notLocked: "true" },
    { ok: true },
    failed,
  ];
  const h = await host((line, socket) => answer(replies.shift())(line, socket));
  const events: unknown[] = [];
  const client = boxHostClient({ socketPath: h.path, log: (...args) => events.push(args) });
  const warning = ["warn", "disk.status_unavailable", { reason: "header_unreadable" }];
  expect(await client.diskNotLocked()).toBe(true);
  expect(await client.diskNotLocked()).toBe(true);
  expect(await client.diskNotLocked()).toBe(true);
  expect(events).toEqual([warning]);
  expect(await client.diskNotLocked()).toBe(false);
  expect(await client.diskNotLocked()).toBe(false);
  expect(events).toEqual([warning, warning]);
});

describe("boxHostClient().upgradeStatus", () => {
  const result = {
    attemptId: "attempt-1",
    finishedAt: "2026-11-21T03:45:00.000Z",
    fromVersion: "1.2.2",
    toVersion: "1.2.3",
    status: "rolled-back",
  };

  it.each([undefined, true, "yes"])("asks for the last upgrade: %j", async (notOpened) => {
    const h = await host(answer({ ok: true, result: { ...result, notOpened } }));
    const read = (await boxHostClient({ socketPath: h.path }).upgradeStatus()).result;
    expect(read).toEqual(notOpened === true ? { ...result, notOpened } : result);
    expect(h.lines).toEqual(["upgrade.status"]);
  });

  it.each([
    { ok: false, reason: "unknown_request" },
    { ok: true, result: null },
    { ok: true, result: { ...result, finishedAt: "not a time" } },
    { ok: true, result: { ...result, status: "deferred" } },
    { ok: true, result: { ...result, toVersion: "main" } },
    { ok: true, result: { ...result, toVersion: "1.2.3-rc.1" } },
    { ok: true, result: { ...result, fromVersion: 12 } },
    { ok: true, result: { ...result, attemptId: "" } },
  ])("omits an absent or invalid result %j", async (reply) => {
    const h = await host(answer(reply));
    const read = await boxHostClient({ socketPath: h.path }).upgradeStatus();
    expect(read).toEqual({ result: null, waiting: null, ...(!reply.ok && { unread: true }) });
  });

  it.each<[unknown, string?]>([["2026-12-28", "2026-12-28"], ["2026-12-32"], [20261228]])(
    "reads %j as the date of the box's own system only when it is a day",
    async (system, read) => {
      const h = await host(answer({ ok: true, result: null, system }));
      expect((await boxHostClient({ socketPath: h.path }).upgradeStatus()).system).toBe(read);
    },
  );

  const waiting = { version: "1.2.3", since: "2026-11-21T02:30:00.000Z", reason: "space" };
  const cloud = { ...waiting, reason: "cloud" };
  const spare = { ...waiting, reason: "spare" };

  const failedAt = "2026-11-22T02:30:00.000Z";
  const permission = { personId: "manager", at: "2026-11-22T09:00:00.000Z" };
  it.each(["1.2.3", "1.2.4", undefined])(
    "applies permission for %s only to its own version",
    async (version) => {
      const h = await host(
        answer({
          ok: true,
          installing: true,
          trial: true,
          waiting: { ...waiting, failedAt },
          permission: version && { version, ...permission },
        }),
      );
      const reading = await boxHostClient({ socketPath: h.path }).upgradeStatus();
      expect(reading).toMatchObject({ installing: true, trial: true });
      expect(reading.waiting).toEqual(
        version === "1.2.3"
          ? { ...waiting, permission }
          : { ...waiting, reason: "backup", since: failedAt },
      );
    },
  );

  it.each([
    [{ ok: true, changed: false }, "unchanged"],
    [{ ok: true, changed: true }, "saved"],
    [{ ok: false, reason: "offer_changed" }, "replaced"],
    [{ ok: false, reason: "busy" }, "unavailable"],
  ] as const)("reads the decision reply %j", async (reply, result) => {
    const h = await host(answer(reply));
    expect(
      await boxHostClient({ socketPath: h.path }).setUpgradePermission("1.2.3", "manager", true),
    ).toBe(result);
    expect(h.lines).toEqual([
      'upgrade.permission {"version":"1.2.3","personId":"manager","allow":true}',
    ]);
  });

  it.each([
    [waiting, waiting],
    [cloud, cloud],
    [spare, spare],
    [
      { ...waiting, reason: "backup", failedAt: "2026-11-22T02:30:00.000Z" },
      { ...waiting, reason: "backup", since: "2026-11-22T02:30:00.000Z" },
    ],
    [
      { ...waiting, reason: "moon" },
      { ...waiting, reason: "other" },
    ],
    [undefined, null],
    [null, null],
    [{ ...waiting, version: "main" }, null],
    [{ ...waiting, since: "2026" }, null],
  ])("reads what waits, %j, as %j", async (sent, read) => {
    const h = await host(answer({ ok: true, result: null, waiting: sent }));
    expect(await boxHostClient({ socketPath: h.path }).upgradeStatus()).toEqual({
      result: null,
      waiting: read,
    });
  });
});

describe("boxHostClient().upgradeSettings", () => {
  const edit = { revision: 2, automatic: false, start: null, end: null };
  const settings = { ...edit, version: 1, revision: 3 };

  it("exchanges the fixed settings requests over the socket", async () => {
    const h = await host(answer({ ok: true, result: settings }));
    const client = boxHostClient({ socketPath: h.path });
    expect(await client.readUpgradeSettings()).toEqual({ ok: true, settings });
    expect(await client.saveUpgradeSettings(edit)).toEqual({ ok: true, settings });
    expect(h.lines).toEqual([
      "upgrade.settings",
      'upgrade.settings.set {"revision":2,"automatic":false,"start":null,"end":null}',
    ]);
  });

  it.each([
    [{ ok: false, reason: "unknown_request" }, "unavailable"],
    [{ ok: false, reason: "settings_stale" }, "stale"],
    [{ ok: false, reason: "settings_invalid" }, "invalid"],
    [{ ok: false, reason: "busy" }, "busy"],
    [{ ok: true, result: { ...settings, version: 2 } }, "unavailable"],
  ])("interprets a host response %j", async (reply, reason) => {
    const h = await host(answer(reply));
    expect(await boxHostClient({ socketPath: h.path }).saveUpgradeSettings(edit)).toEqual({
      ok: false,
      reason,
    });
  });
});

describe("boxHostClient().clockStatus", () => {
  it("reads the host's time service state", async () => {
    const h = await host(answer(STATUS));
    expect(await boxHostClient({ socketPath: h.path }).clockStatus()).toEqual({
      available: true,
      service: "on",
      unit: "chrony.service",
      synchronised: false,
      lastSyncAt: new Date(1793425000123).toISOString(),
    });
    expect(h.lines).toEqual(["clock.status"]);
  });

  it("reads a host whose time service never synchronised and runs no unit", async () => {
    const h = await host(answer({ ...STATUS, service: "stopped", unit: null, lastSyncAt: null }));
    expect(await boxHostClient({ socketPath: h.path }).clockStatus()).toMatchObject({
      available: true,
      service: "stopped",
      unit: null,
      lastSyncAt: null,
    });
  });

  it("answers missing at once when no socket is there, naming the error", async () => {
    const dir = mkdtempSync(join(tmpdir(), "box-host-"));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    const started = performance.now();
    expect(await boxHostClient({ socketPath: join(dir, "box.sock") }).clockStatus()).toEqual({
      available: false,
      reason: "missing",
      detail: "ENOENT",
    });
    expect(performance.now() - started).toBeLessThan(50);
  });

  it("answers timeout at its limit when the host never answers", async () => {
    const h = await host(() => {});
    const started = performance.now();
    expect(await boxHostClient({ socketPath: h.path, statusMs: 200 }).clockStatus()).toEqual({
      available: false,
      reason: "timeout",
    });
    const took = performance.now() - started;
    expect(took).toBeGreaterThanOrEqual(190);
    expect(took).toBeLessThan(1000);
  });

  for (const [name, text] of [
    ["not JSON", "clock is fine\n"],
    ["JSON of the wrong shape", `${JSON.stringify({ ...STATUS, service: "maybe" })}\n`],
    ["a unit that is not a name", `${JSON.stringify({ ...STATUS, unit: 5 })}\n`],
    [
      "a synchronised that is not true or false",
      `${JSON.stringify({ ...STATUS, synchronised: "no" })}\n`,
    ],
    [
      "a last synchronisation that is not a time",
      `${JSON.stringify({ ...STATUS, lastSyncAt: -1 })}\n`,
    ],
    [
      "a last synchronisation past the latest date",
      `${JSON.stringify({ ...STATUS, lastSyncAt: 9e15 })}\n`,
    ],
    ["a JSON list", "[]\n"],
    ["JSON null", "null\n"],
    ["an answer that is neither yes nor no", `${JSON.stringify({ ok: "maybe" })}\n`],
    ["an answer after a line that is not one", `Failed to set time\n${JSON.stringify(STATUS)}\n`],
    ["no end of line", JSON.stringify(STATUS)],
  ] as const) {
    it(`answers malformed for ${name}`, async () => {
      const h = await host((_line, socket) => socket.end(text));
      expect(await boxHostClient({ socketPath: h.path }).clockStatus()).toEqual({
        available: false,
        reason: "malformed",
      });
    });
  }

  it("answers malformed, and stops reading, for a reply over 4 KiB", async () => {
    let closed = false;
    const h = await host((_line, socket) => {
      socket.on("close", () => (closed = true));
      socket.write("x".repeat(5000));
    });
    expect(await boxHostClient({ socketPath: h.path }).clockStatus()).toEqual({
      available: false,
      reason: "malformed",
    });
    await expect.poll(() => closed).toBe(true);
  });

  it("answers lost when the host drops the connection as soon as it is made", async () => {
    const dir = mkdtempSync(join(tmpdir(), "box-host-"));
    const path = join(dir, "box.sock");
    const server = createServer((socket) => socket.destroy());
    await new Promise<void>((resolve) => server.listen(path, resolve));
    cleanups.push(async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      rmSync(dir, { recursive: true, force: true });
    });
    expect(await boxHostClient({ socketPath: path }).clockStatus()).toEqual({
      available: false,
      reason: "lost",
    });
  });

  it("asks the box's own socket when given no path", async () => {
    expect(DEFAULT_SOCKET_PATH).toBe("/run/waitron-box/box.sock");
    // No machine running this suite has the box's service.
    expect(await boxHostClient({ statusMs: 200 }).clockStatus()).toMatchObject({
      available: false,
      reason: "missing",
    });
  });

  it("waits two seconds by default", () => {
    expect(DEFAULT_STATUS_MS).toBe(2_000);
  });
});

describe("boxHostClient().setClock", () => {
  it("sends one clock.set line of ids and answers the readings before and after", async () => {
    const h = await host(answer({ ok: true, beforeMs: 1793425411088, afterMs: 1793425531620 }));
    const answered = await boxHostClient({ socketPath: h.path }).setClock({
      targetMs: 1793425531250,
      requester: { source: "aeat", incidentId: "12", personId: null },
    });
    expect(answered).toEqual({ available: true, beforeMs: 1793425411088, afterMs: 1793425531620 });
    expect(h.lines).toEqual([
      'clock.set 1793425531250 {"source":"aeat","incidentId":"12","personId":null}',
    ]);
  });

  it("answers refused with the host's reason", async () => {
    const h = await host(answer({ ok: false, reason: "synchronised" }));
    expect(
      await boxHostClient({ socketPath: h.path }).setClock({
        targetMs: 1793425531250,
        requester: {},
      }),
    ).toEqual({ available: false, reason: "refused", refusal: "synchronised" });
  });

  it("answers malformed for a reading that is not a time", async () => {
    const h = await host(answer({ ok: true, beforeMs: 1793425411088, afterMs: "later" }));
    expect(
      await boxHostClient({ socketPath: h.path }).setClock({
        targetMs: 1793425531250,
        requester: {},
      }),
    ).toEqual({ available: false, reason: "malformed" });
  });

  it("answers lost, not missing, when the host closes the connection after the request without answering", async () => {
    const h = await host((_line, socket) => socket.destroy());
    expect(
      await boxHostClient({ socketPath: h.path }).setClock({
        targetMs: 1793425531250,
        requester: {},
      }),
    ).toMatchObject({ available: false, reason: "lost" });
    expect(h.lines).toHaveLength(1);
  });

  it("escapes letters outside ASCII and refuses a requester over 512 bytes without connecting", async () => {
    const h = await host(answer({ ok: true, beforeMs: 1, afterMs: 2 }));
    const client = boxHostClient({ socketPath: h.path });
    await client.setClock({ targetMs: 1793425531250, requester: { note: "José" } });
    expect(h.lines).toEqual(['clock.set 1793425531250 {"note":"Jos\\u00e9"}']);
    const over = await client.setClock({
      targetMs: 1793425531250,
      requester: { note: "x".repeat(502) },
    });
    expect(over).toEqual({ available: false, reason: "malformed" });
    expect(h.lines).toHaveLength(1);
    const at = await client.setClock({
      targetMs: 1793425531250,
      requester: { note: "x".repeat(501) },
    });
    expect(at).toMatchObject({ available: true });
  });

  it("answers missing when no socket is there", async () => {
    const dir = mkdtempSync(join(tmpdir(), "box-host-"));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    expect(
      await boxHostClient({ socketPath: join(dir, "box.sock") }).setClock({
        targetMs: 1793425531250,
        requester: {},
      }),
    ).toMatchObject({ available: false, reason: "missing" });
  });

  it("answers malformed for a host refusal without a reason", async () => {
    const h = await host(answer({ ok: false }));
    expect(
      await boxHostClient({ socketPath: h.path }).setClock({
        targetMs: 1793425531250,
        requester: {},
      }),
    ).toEqual({ available: false, reason: "malformed" });
  });

  for (const targetMs of [1793425531250.5, Number.MAX_SAFE_INTEGER + 2, Number.NaN]) {
    it(`answers malformed without connecting for a target of ${targetMs}`, async () => {
      const h = await host(answer({ ok: true, beforeMs: 1, afterMs: 2 }));
      expect(
        await boxHostClient({ socketPath: h.path }).setClock({ targetMs, requester: {} }),
      ).toEqual({
        available: false,
        reason: "malformed",
      });
      expect(h.lines).toEqual([]);
    });
  }

  it("answers timeout at its own limit", async () => {
    const h = await host(() => {});
    expect(
      await boxHostClient({ socketPath: h.path, setMs: 200 }).setClock({
        targetMs: 1793425531250,
        requester: {},
      }),
    ).toEqual({ available: false, reason: "timeout" });
  });

  it("waits longer by default than the host's 15-second limit on a request", () => {
    expect(DEFAULT_SET_MS).toBe(20_000);
    expect(DEFAULT_SET_MS).toBeGreaterThan(15_000);
  });
});

describe("boxHostClient().timeServiceOn", () => {
  it("sends one clock.sync-on line and answers available when the host switched it on", async () => {
    const h = await host(answer({ ok: true }));
    expect(await boxHostClient({ socketPath: h.path }).timeServiceOn()).toEqual({
      available: true,
    });
    expect(h.lines).toEqual(["clock.sync-on"]);
  });

  it("answers refused with the host's reason", async () => {
    const h = await host(answer({ ok: false, reason: "busy" }));
    expect(await boxHostClient({ socketPath: h.path }).timeServiceOn()).toEqual({
      available: false,
      reason: "refused",
      refusal: "busy",
    });
  });

  it("answers missing, naming the error, when no socket is there", async () => {
    const dir = mkdtempSync(join(tmpdir(), "box-host-"));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
    expect(await boxHostClient({ socketPath: join(dir, "box.sock") }).timeServiceOn()).toEqual({
      available: false,
      reason: "missing",
      detail: "ENOENT",
    });
  });

  it("answers lost, not missing, when the host closes the connection after the request without answering", async () => {
    const h = await host((_line, socket) => socket.destroy());
    expect(await boxHostClient({ socketPath: h.path }).timeServiceOn()).toMatchObject({
      available: false,
      reason: "lost",
    });
    expect(h.lines).toEqual(["clock.sync-on"]);
  });

  it("answers malformed for a host refusal without a reason", async () => {
    const h = await host(answer({ ok: false }));
    expect(await boxHostClient({ socketPath: h.path }).timeServiceOn()).toEqual({
      available: false,
      reason: "malformed",
    });
  });

  it("answers timeout at the set limit", async () => {
    const h = await host(() => {});
    expect(await boxHostClient({ socketPath: h.path, setMs: 200 }).timeServiceOn()).toEqual({
      available: false,
      reason: "timeout",
    });
  });
});

describe("boxHostClient().retryTimeService", () => {
  it("sends one clock.retry line and answers available when the host restarted the service", async () => {
    const h = await host(answer({ ok: true }));
    expect(await boxHostClient({ socketPath: h.path }).retryTimeService()).toEqual({
      available: true,
    });
    expect(h.lines).toEqual(["clock.retry"]);
  });

  it("answers refused with the host's reason", async () => {
    const h = await host(answer({ ok: false, reason: "saved_time_ahead" }));
    expect(await boxHostClient({ socketPath: h.path }).retryTimeService()).toEqual({
      available: false,
      reason: "refused",
      refusal: "saved_time_ahead",
    });
  });

  it("answers timeout at its own limit, not the set's", async () => {
    const h = await host(() => {});
    const started = performance.now();
    expect(
      await boxHostClient({ socketPath: h.path, setMs: 2_000, retryMs: 200 }).retryTimeService(),
    ).toEqual({ available: false, reason: "timeout" });
    const took = performance.now() - started;
    expect(took).toBeGreaterThanOrEqual(190);
    expect(took).toBeLessThan(1000);
  });

  it("waits 5 seconds by default", () => {
    expect(DEFAULT_RETRY_MS).toBe(5_000);
  });
});
