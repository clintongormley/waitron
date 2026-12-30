import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "../api/client.js";
import { DepartmentTransferMonitor } from "./department-transfer-monitor.js";
import type { DepartmentTransfer } from "../api/department-transfers-api.js";
import { TillLiveConnection, TILL_LIVE_TYPES } from "../api/live-connection.js";
import { liveConnectionFixture } from "../../test/live-connection.js";

const pending: DepartmentTransfer = {
  id: "request-1",
  tabId: "tab-1",
  sourceDepartmentId: "deli",
  destinationDepartmentId: "restaurant",
  senderId: "sender",
  resolvedBy: null,
  destinationZoneId: null,
  status: "pending",
  reason: null,
  createdAt: "2026-10-07T09:00:00.000Z",
  resolvedAt: null,
  revision: 0,
};
const monitors: { stop(): void }[] = [];
beforeEach(() =>
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] }),
);
afterEach(() => {
  for (const monitor of monitors.splice(0)) monitor?.stop();
  vi.useRealTimers();
});
async function settle() {
  await vi.advanceTimersByTimeAsync(0);
}
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}
function desk(live?: TillLiveConnection) {
  let incoming = [pending];
  let sent = [pending];
  let readError: { code: string; status: number } | undefined;
  const streams: ReadableStreamDefaultController<Uint8Array>[] = [];
  const reads: string[] = [];
  const subscriptions: string[] = [];
  const api = new client.TillApi("", async (input, init) => {
    const url = String(input);
    if (url.startsWith("/api/live/events?")) {
      subscriptions.push(url);
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          streams.push(controller);
        },
      });
      init?.signal?.addEventListener(
        "abort",
        () => {
          void body.cancel().catch(() => undefined);
        },
        { once: true },
      );
      return new Response(body);
    }
    reads.push(url);
    if (readError) return json({ error: { code: readError.code, params: {} } }, readError.status);
    if (url.endsWith("/incoming"))
      return json({ receiving: true, count: incoming.length, requests: incoming });
    if (url === "/api/working-orders/tab-1/department-transfers") return json({ requests: sent });
    throw new Error(`Unexpected read ${url}`);
  });
  const connection =
    live ??
    new TillLiveConnection({
      read: (types, onEvent, signal) => api.readLiveEvents(types, onEvent, { signal }),
    });
  if (live === undefined) {
    connection.addInterests("fixture", TILL_LIVE_TYPES.transfers!);
    connection.start();
  }
  monitors.push(connection);
  const invalid: string[] = [];
  const monitor = new DepartmentTransferMonitor({
    api,
    live: connection,
    changed() {},
    onAccessLost(code) {
      invalid.push(code);
    },
  });
  monitors.push(monitor);
  return {
    monitor,
    connection,
    streams,
    reads,
    subscriptions,
    invalid,
    queue(rows: DepartmentTransfer[]) {
      incoming = rows;
    },
    source(rows: DepartmentTransfer[]) {
      sent = rows;
    },
    refuse(code: string, status: number) {
      readError = { code, status };
    },
    recover() {
      readError = undefined;
    },
    signal(event: string, data = '[{"type":"department_transfer_requests"}]') {
      streams.at(-1)!.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${data}\n\n`));
    },
  };
}

function consumedResponse(body: unknown) {
  const response = json(body);
  const text = response.text.bind(response);
  let finish!: () => void;
  const consumed = new Promise<void>((resolve) => {
    finish = resolve;
  });
  response.text = async () => {
    const value = await text();
    finish();
    return value;
  };
  return { response, consumed };
}

describe("DepartmentTransferMonitor", () => {
  it.each(["device_profile_admission_roles"])(
    "rechecks transfer access when %s changes while connected",
    async (type) => {
      const source = desk();
      source.monitor.start();
      source.signal("ready");
      await expect.poll(() => source.connection.up).toBe(true);
      source.refuse("device_profile.not_admitted", 403);
      source.signal("change", JSON.stringify([{ type }]));
      await expect.poll(() => source.monitor.running).toBe(false);
      expect(source.monitor.snapshot.incoming).toEqual([]);
      expect(source.invalid).toEqual(["device_profile.not_admitted"]);
    },
  );
  it("refreshes transfers on a bill change through the shared stream", async () => {
    const source = desk();
    source.monitor.start();
    source.signal("ready");
    await expect.poll(() => source.reads.length).toBe(2);
    await expect.poll(() => source.monitor.snapshot.incoming).toEqual([pending]);
    const readySubscription = source.subscriptions.at(-1)!;
    expect(readySubscription).toContain("working_orders");
    expect(readySubscription).not.toContain("order_service_contexts");
    source.queue([]);
    source.signal("change", '[{"type":"working_orders"}]');
    await expect.poll(() => source.monitor.snapshot.incoming).toEqual([]);
    expect(source.reads).toHaveLength(3);
  });
  it("keeps its fifteen-second access check while the shared connection is up", async () => {
    const live = liveConnectionFixture();
    const source = desk(live.connection);
    try {
      source.monitor.start();
      live.ready();
      await settle();
      expect(live.connection.up).toBe(true);
      await expect.poll(() => source.reads.length).toBe(2);
      const before = source.reads.length;
      await vi.advanceTimersByTimeAsync(15_000);
      expect(source.reads).toHaveLength(before + 1);
    } finally {
      source.monitor.stop();
      live.connection.stop();
    }
  });
  it("loads pending requests once per desk and dismisses only the notification", async () => {
    const first = desk();
    const second = desk();
    first.monitor.start();
    second.monitor.start();
    await settle();
    await expect.poll(() => first.monitor.snapshot.incoming).toEqual([pending]);
    await expect.poll(() => second.monitor.snapshot.incoming).toEqual([pending]);
    await expect.poll(() => first.monitor.snapshot.notifications).toEqual([pending]);
    first.monitor.dismiss(pending.id);
    await expect.poll(() => first.monitor.snapshot.incoming).toEqual([pending]);
    await expect.poll(() => first.monitor.snapshot.notifications).toEqual([]);
    await expect.poll(() => second.monitor.snapshot.notifications).toEqual([pending]);
    first.signal("change");
    await settle();
    await expect.poll(() => first.monitor.snapshot.notifications).toEqual([]);
    expect(first.reads.every((url) => url.endsWith("/incoming"))).toBe(true);
  });

  it("reads nothing more for a second start or a repeated tab, and nothing once stopped", async () => {
    const source = desk();
    source.monitor.start();
    source.monitor.start();
    source.monitor.watchSource("tab-1");
    source.monitor.watchSource("tab-1");
    await settle();
    expect(source.reads).toEqual([
      "/api/department-transfers/incoming",
      "/api/working-orders/tab-1/department-transfers",
    ]);
    expect(source.monitor.snapshot.incoming).toEqual([pending]);
    source.monitor.stop();
    source.monitor.refresh();
    await settle();
    expect(source.reads).toHaveLength(2);
    expect(source.monitor.snapshot).toEqual({
      incoming: [],
      receivingAllowed: undefined,
      sent: [],
      notifications: [],
      error: undefined,
    });
  });
  it("reloads a durable request after a disconnected device reconnects", async () => {
    const source = desk();
    source.queue([]);
    source.monitor.start();
    await settle();
    source.streams[0]!.close();
    await settle();
    source.queue([pending]);
    vi.advanceTimersByTime(999);
    await settle();
    await expect.poll(() => source.monitor.snapshot.incoming).toEqual([]);
    vi.advanceTimersByTime(1);
    await settle();
    expect(source.streams).toHaveLength(2);
    source.signal("ready");
    await settle();
    await expect.poll(() => source.monitor.snapshot.incoming).toEqual([pending]);
    await expect.poll(() => source.monitor.snapshot.notifications).toEqual([pending]);
  });

  it("removes a resolved request from both receiving queues without writing", async () => {
    const first = desk();
    const second = desk();
    first.monitor.start();
    second.monitor.start();
    await settle();
    await expect.poll(() => first.monitor.snapshot.incoming).toEqual([pending]);
    await expect.poll(() => second.monitor.snapshot.incoming).toEqual([pending]);
    first.queue([]);
    second.queue([]);
    first.signal("change");
    second.signal("change");
    await settle();
    await expect.poll(() => first.monitor.snapshot.incoming).toEqual([]);
    await expect.poll(() => second.monitor.snapshot.incoming).toEqual([]);
    await expect.poll(() => first.monitor.snapshot.notifications).toEqual([]);
    expect(first.reads.every((url) => url.endsWith("/incoming"))).toBe(true);
  });

  it.each(["accepted", "declined", "withdrawn"] as const)(
    "notifies the sender of %s using source history rather than destination browsing",
    async (status) => {
      const source = desk();
      source.queue([]);
      source.monitor.watchSource("tab-1");
      source.monitor.start();
      await settle();
      await expect.poll(() => source.monitor.snapshot.sent).toEqual([pending]);
      await expect.poll(() => source.monitor.snapshot.notifications).toEqual([]);
      const resolved = {
        ...pending,
        status,
        resolvedBy: "receiver",
        resolvedAt: "2026-10-07T09:05:00.000Z",
        reason: status === "declined" ? "Closing soon" : null,
        revision: 1,
      };
      source.source([resolved]);
      source.signal("change");
      await settle();
      await expect.poll(() => source.monitor.snapshot.sent).toEqual([resolved]);
      await expect.poll(() => source.monitor.snapshot.notifications).toEqual([resolved]);
      source.monitor.dismiss(resolved.id);
      source.signal("change");
      await settle();
      await expect.poll(() => source.monitor.snapshot.sent).toEqual([resolved]);
      await expect.poll(() => source.monitor.snapshot.notifications).toEqual([]);
      expect(
        source.reads.every(
          (url) =>
            url.endsWith("/incoming") || url === "/api/working-orders/tab-1/department-transfers",
        ),
      ).toBe(true);
    },
  );

  it("keeps received history out of jobs and notices and clears it on losing desk access", async () => {
    const withdrawn = { ...pending, status: "withdrawn", resolvedAt: "2026-10-07T09:05:00.000Z" };
    let receiving = true;
    const api = new client.TillApi("", async () =>
      json({
        receiving,
        count: 0,
        requests: [],
        ...(receiving && { receivedHistory: [withdrawn] }),
      }),
    );
    const monitor = new DepartmentTransferMonitor({ api, changed() {} });
    monitors.push(monitor);
    monitor.start();
    await expect.poll(() => monitor.snapshot.receivedHistory).toEqual([withdrawn]);
    expect(monitor.snapshot.incoming).toEqual([]);
    expect(monitor.snapshot.notifications).toEqual([]);
    receiving = false;
    monitor.refresh();
    await settle();
    await expect.poll(() => monitor.snapshot.receivingAllowed).toBe(false);
    expect(monitor.snapshot.receivedHistory).toEqual([]);
  });

  it("reads a profile that is not the receiving desk from the queue's answer and keeps watching", async () => {
    const api = new client.TillApi("", async (url) => {
      if (String(url).endsWith("/incoming"))
        return json({ receiving: false, count: 0, requests: [] });
      if (String(url).endsWith("/events")) return new Response(new ReadableStream());
      return json({ requests: [pending] });
    });
    const monitor = new DepartmentTransferMonitor({ api, changed() {} });
    monitors.push(monitor);
    monitor.watchSource("tab-1");
    monitor.start();
    await settle();
    await expect.poll(() => monitor.snapshot.receivingAllowed).toBe(false);
    await expect.poll(() => monitor.snapshot.sent).toEqual([pending]);
    expect(monitor.snapshot.incoming).toEqual([]);
    expect(monitor.running).toBe(true);
  });

  it("keeps a sender's updates when only the incoming queue is refused", async () => {
    const reads: string[] = [];
    const api = new client.TillApi("", async (url) => {
      reads.push(String(url));
      if (String(url).endsWith("/incoming"))
        return json({ error: { code: "department_transfer.not_allowed", params: {} } }, 403);
      if (String(url).endsWith("/events")) return new Response(new ReadableStream());
      return json({ requests: [pending] });
    });
    const monitor = new DepartmentTransferMonitor({ api, changed() {} });
    monitors.push(monitor);
    monitor.watchSource("tab-1");
    monitor.start();
    await settle();
    await expect.poll(() => monitor.snapshot.receivingAllowed).toBe(false);
    await expect.poll(() => monitor.snapshot.incoming).toEqual([]);
    await expect.poll(() => monitor.snapshot.sent).toEqual([pending]);
    expect(monitor.running).toBe(true);
  });

  it("stops and clears another operator's rows on a transfer read permission refusal, keeping the device connection", async () => {
    const source = desk();
    source.monitor.start();
    await settle();
    source.signal("ready");
    source.refuse("device_profile.not_admitted", 403);
    source.signal("change");
    await settle();
    expect(source.monitor.running).toBe(false);
    await expect.poll(() => source.monitor.snapshot.incoming).toEqual([]);
    await expect.poll(() => source.monitor.snapshot.notifications).toEqual([]);
    expect(source.invalid).toEqual(["device_profile.not_admitted"]);
    vi.advanceTimersByTime(60_000);
    await settle();
    source.signal("ready");
    await expect.poll(() => source.connection.up).toBe(true);
  });

  it("polls durable reads when the stream sends no change and retains the last queue after a read failure", async () => {
    const source = desk();
    source.monitor.start();
    await settle();
    await expect.poll(() => source.monitor.snapshot.incoming).toEqual([pending]);
    source.refuse("server.internal", 500);
    vi.advanceTimersByTime(15_000);
    await settle();
    await expect.poll(() => source.monitor.snapshot.incoming).toEqual([pending]);
    await expect
      .poll(() => source.monitor.snapshot.error)
      .toEqual({ code: "server.internal", status: 500 });
    source.recover();
    source.queue([]);
    vi.advanceTimersByTime(15_000);
    await settle();
    await expect.poll(() => source.monitor.snapshot.incoming).toEqual([]);
    await expect.poll(() => source.monitor.snapshot.error).toBeUndefined();
  });

  it("ignores an old source response after switching tabs and loads the new tab", async () => {
    let resolve!: (response: Response) => void;
    const api = new client.TillApi("", async (url) => {
      if (String(url).endsWith("/events")) return new Response(new ReadableStream());
      if (String(url).endsWith("/incoming"))
        return json({ receiving: true, count: 0, requests: [] });
      if (String(url).includes("tab-1"))
        return new Promise<Response>((answer) => {
          resolve = answer;
        });
      return json({ requests: [] });
    });
    const monitor = new DepartmentTransferMonitor({ api, changed() {} });
    monitors.push(monitor);
    monitor.watchSource("tab-1");
    monitor.start();
    await settle();
    monitor.watchSource("tab-2");
    await settle();
    const late = consumedResponse({ requests: [pending] });
    resolve(late.response);
    await late.consumed;
    await settle();
    await expect.poll(() => monitor.snapshot.sent).toEqual([]);
  });

  it("does not apply a late queue response after stop and restart", async () => {
    let resolve!: (response: Response) => void;
    let requests = 0;
    const api = new client.TillApi("", async (url) => {
      if (String(url).endsWith("/events")) return new Response(new ReadableStream());
      if (++requests === 1)
        return new Promise<Response>((answer) => {
          resolve = answer;
        });
      return json({ receiving: true, count: 0, requests: [] });
    });
    const monitor = new DepartmentTransferMonitor({ api, changed() {} });
    monitors.push(monitor);
    monitor.start();
    await settle();
    monitor.stop();
    monitor.start();
    await settle();
    await expect.poll(() => monitor.snapshot.receivingAllowed).toBe(true);
    const late = consumedResponse({ receiving: true, count: 1, requests: [pending] });
    resolve(late.response);
    await late.consumed;
    await settle();
    await expect.poll(() => monitor.snapshot.incoming).toEqual([]);
    await expect.poll(() => monitor.snapshot.notifications).toEqual([]);
  });
  it("clears loaded rows immediately when a durable read loses person permissions", async () => {
    const source = desk();
    source.monitor.start();
    await expect.poll(() => source.monitor.snapshot.incoming).toEqual([pending]);
    source.refuse("authorization.not_permitted", 403);
    source.monitor.refresh();
    await expect.poll(() => source.monitor.running).toBe(false);
    expect(source.monitor.snapshot.incoming).toEqual([]);
    expect(source.invalid).toEqual(["authorization.not_permitted"]);
  });

  it("ends an initially forbidden transfer read without scheduling more reads", async () => {
    const api = new client.TillApi("", async (url) =>
      String(url).endsWith("/incoming")
        ? json({ error: { code: "device.forbidden_action", params: {} } }, 403)
        : json({ receiving: true, count: 0, requests: [] }),
    );
    const codes: string[] = [];
    const monitor = new DepartmentTransferMonitor({
      api,
      changed() {},
      onAccessLost(code) {
        codes.push(code);
      },
    });
    monitors.push(monitor);
    monitor.start();
    await expect.poll(() => monitor.running).toBe(false);
    expect(codes).toEqual(["device.forbidden_action"]);
    vi.advanceTimersByTime(60_000);
    await settle();
    expect(monitor.running).toBe(false);
  });

  it("coalesces repeated reloads while a read is out, then reads the newer queue", async () => {
    let resolve!: (response: Response) => void;
    let reads = 0;
    const api = new client.TillApi("", async (url) => {
      if (String(url).endsWith("/events")) return new Response(new ReadableStream());
      if (++reads === 1)
        return new Promise<Response>((answer) => {
          resolve = answer;
        });
      return json({ receiving: true, count: 1, requests: [pending] });
    });
    const monitor = new DepartmentTransferMonitor({ api, changed() {} });
    monitors.push(monitor);
    monitor.start();
    for (let i = 0; i < 10; i++) monitor.refresh();
    expect(reads).toBe(1);
    resolve(json({ receiving: true, count: 0, requests: [] }));
    await expect.poll(() => monitor.snapshot.incoming).toEqual([pending]);
    expect(reads).toBe(2);
  });

  it("bounds a read that never answers and ignores its late response", async () => {
    let resolve!: (response: Response) => void;
    let reads = 0;
    const api = new client.TillApi("", async (url) => {
      if (String(url).endsWith("/events")) return new Response(new ReadableStream());
      if (++reads === 1)
        return new Promise<Response>((answer) => {
          resolve = answer;
        });
      return json({ receiving: true, count: 0, requests: [] });
    });
    const monitor = new DepartmentTransferMonitor({ api, changed() {} });
    monitors.push(monitor);
    monitor.start();
    vi.advanceTimersByTime(25_000);
    await settle();
    await expect.poll(() => monitor.snapshot.receivingAllowed).toBe(true);
    const late = consumedResponse({ receiving: true, count: 1, requests: [pending] });
    resolve(late.response);
    await late.consumed;
    await settle();
    expect(monitor.snapshot.incoming).toEqual([]);
    expect(reads).toBe(2);
  });
  it("forgets the watched source tab when an operator's session ends", async () => {
    const source = desk();
    source.queue([]);
    source.monitor.watchSource("tab-1");
    source.monitor.start();
    await expect.poll(() => source.monitor.snapshot.sent).toEqual([pending]);
    source.monitor.stop();
    const previousReads = source.reads.length;
    source.monitor.start();
    await expect.poll(() => source.monitor.snapshot.receivingAllowed).toBe(true);
    expect(source.reads.slice(previousReads)).toEqual(["/api/department-transfers/incoming"]);
    expect(source.monitor.snapshot.sent).toEqual([]);
  });
  it("does not clear a source-history failure when the receiving queue recovers", async () => {
    let sourceState: "ready" | "failed" | "waiting" = "ready";
    let incoming: DepartmentTransfer[] = [];
    const api = new client.TillApi("", async (url) => {
      if (String(url).endsWith("/events")) return new Response(new ReadableStream());
      if (String(url).endsWith("/incoming"))
        return json({ receiving: true, count: incoming.length, requests: incoming });
      if (String(url).includes("tab-2")) return json({ requests: [] });
      if (sourceState === "failed")
        return json({ error: { code: "server.internal", params: {} } }, 500);
      if (sourceState === "waiting") return new Promise<Response>(() => {});
      return json({ requests: [pending] });
    });
    const monitor = new DepartmentTransferMonitor({ api, changed() {} });
    monitors.push(monitor);
    monitor.watchSource("tab-1");
    monitor.start();
    await expect.poll(() => monitor.snapshot.sent).toEqual([pending]);
    sourceState = "failed";
    monitor.refresh();
    await expect
      .poll(() => monitor.snapshot.error)
      .toEqual({ code: "server.internal", status: 500 });
    sourceState = "waiting";
    incoming = [{ ...pending, id: "incoming-2" }];
    monitor.refresh();
    await expect.poll(() => monitor.snapshot.incoming).toEqual([{ ...pending, id: "incoming-2" }]);
    expect(monitor.snapshot.error).toEqual({ code: "server.internal", status: 500 });
    monitor.watchSource("tab-2");
    await expect.poll(() => monitor.snapshot.error).toBeUndefined();
  });
});

it("discovers all sent tabs across reconnect without watching a selected tab, retaining dismissal separately", async () => {
  const resolved: DepartmentTransfer = {
    ...pending,
    id: "resolved-2",
    tabId: "tab-2",
    status: "accepted",
    revision: 1,
  };
  let sent = [pending];
  const streams: ReadableStreamDefaultController<Uint8Array>[] = [];
  const reads: string[] = [];
  const api = new client.TillApi("", async (input) => {
    const url = String(input);
    if (url.startsWith("/api/live/events?"))
      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            streams.push(controller);
          },
        }),
      );
    reads.push(url);
    if (url.endsWith("/incoming"))
      return json({ error: { code: "department_transfer.not_allowed", params: {} } }, 403);
    if (url === "/api/department-transfers/sent") return json({ requests: sent });
    throw new Error(`Unexpected read ${url}`);
  });
  const connection = new TillLiveConnection({
    read: (types, onEvent, signal) => api.readLiveEvents(types, onEvent, { signal }),
  });
  connection.addInterests("fixture", TILL_LIVE_TYPES.transfers!);
  connection.start();
  monitors.push(connection);
  const monitor = new DepartmentTransferMonitor({ api, live: connection, changed() {} });
  monitors.push(monitor);
  monitor.watchDepartment();
  monitor.start();
  await expect.poll(() => monitor.snapshot.sent).toEqual([pending]);
  sent = [pending, resolved];
  monitor.refresh();
  await expect.poll(() => monitor.snapshot.sent).toEqual([pending, resolved]);
  expect(monitor.snapshot.notifications).toEqual([resolved]);
  monitor.dismiss(resolved.id);
  expect(monitor.snapshot.sent).toEqual([pending, resolved]);
  expect(monitor.snapshot.notifications).toEqual([]);
  streams[0]!.close();
  await settle();
  sent = [{ ...pending, status: "declined", reason: "Closing soon", revision: 1 }, resolved];
  await vi.advanceTimersByTimeAsync(1000);
  streams.at(-1)!.enqueue(new TextEncoder().encode("event: ready\ndata: {}\n\n"));
  await expect.poll(() => monitor.snapshot.sent).toEqual(sent);
  expect(monitor.snapshot.notifications).toEqual([sent[0]]);
  expect(reads.every((url) => url.endsWith("/incoming") || url.endsWith("/sent"))).toBe(true);
});

it("forgets department-wide discovery on session end and ignores a late sent response", async () => {
  let finish!: (response: Response) => void;
  let sentReads = 0;
  const api = new client.TillApi("", async (input) => {
    const url = String(input);
    if (url.endsWith("/events")) return new Response(new ReadableStream());
    if (url.endsWith("/incoming")) return json({ receiving: true, count: 0, requests: [] });
    if (url.endsWith("/sent")) {
      sentReads++;
      return new Promise<Response>((resolve) => {
        finish = resolve;
      });
    }
    throw new Error(`Unexpected read ${url}`);
  });
  const monitor = new DepartmentTransferMonitor({ api, changed() {} });
  monitors.push(monitor);
  monitor.watchDepartment();
  monitor.start();
  expect(sentReads).toBe(1);
  monitor.stop();
  monitor.start();
  const late = consumedResponse({ requests: [pending] });
  finish(late.response);
  await late.consumed;
  await expect.poll(() => monitor.snapshot.receivingAllowed).toBe(true);
  expect(sentReads).toBe(1);
  expect(monitor.snapshot.sent).toEqual([]);
  expect(monitor.snapshot.notifications).toEqual([]);
});

it("discovers the selected tab's older acceptance outside the bounded department history", async () => {
  const old = { ...pending, id: "old-acceptance", status: "accepted" as const, revision: 1 };
  const api = new client.TillApi("", async (input) => {
    const url = String(input);
    if (url.endsWith("/events")) return new Response(new ReadableStream());
    if (url.endsWith("/incoming")) return json({ receiving: true, count: 0, requests: [] });
    if (url === "/api/department-transfers/sent") return json({ requests: [] });
    if (url === "/api/working-orders/tab-1/department-transfers") return json({ requests: [old] });
    throw new Error(`Unexpected read ${url}`);
  });
  const options = { api, changed() {}, currentSource: () => "tab-1" };
  const monitor = new DepartmentTransferMonitor(options);
  monitors.push(monitor);
  monitor.watchDepartment();
  monitor.start();
  await settle();
  await expect.poll(() => monitor.snapshot.selected).toEqual([old]);
  expect(monitor.snapshot.notifications).toEqual([]);
});

it("does not announce an old selected-tab acceptance after the operator selects another tab", async () => {
  let selected = "tab-1";
  let answer!: (response: Response) => void;
  const seen: string[] = [];
  const api = new client.TillApi("", async (input) => {
    const url = String(input);
    if (url.endsWith("/events")) return new Response(new ReadableStream());
    if (url.endsWith("/incoming")) return json({ receiving: true, count: 0, requests: [] });
    if (url === "/api/department-transfers/sent") return json({ requests: [] });
    if (url === "/api/working-orders/tab-1/department-transfers")
      return new Promise<Response>((resolve) => {
        answer = resolve;
      });
    if (url === "/api/working-orders/tab-2/department-transfers")
      return json({ requests: [{ ...pending, tabId: "tab-2" }] });
    throw new Error(`Unexpected read ${url}`);
  });
  const options = {
    api,
    changed() {
      seen.push(...(monitor.snapshot.selected ?? []).map((row) => row.id));
    },
    currentSource: () => selected,
  };
  const monitor = new DepartmentTransferMonitor(options);
  monitors.push(monitor);
  monitor.watchDepartment();
  monitor.start();
  await settle();
  await expect.poll(() => typeof answer).toBe("function");
  selected = "tab-2";
  monitor.refresh();
  answer(
    json({ requests: [{ ...pending, id: "old-acceptance", status: "accepted", revision: 1 }] }),
  );
  await expect.poll(() => monitor.snapshot.selected).toEqual([{ ...pending, tabId: "tab-2" }]);
  expect(seen).not.toContain("old-acceptance");
});

it.each(["department_transfer.not_allowed", "authorization.not_permitted"])(
  "clears source history after a source-only %s refusal",
  async (code) => {
    let refused = false;
    const codes: string[] = [];
    const api = new client.TillApi("", async (input) => {
      const url = String(input);
      if (url.endsWith("/events")) return new Response(new ReadableStream());
      if (url.endsWith("/incoming"))
        return json({ receiving: true, count: 1, requests: [pending] });
      return refused
        ? json({ error: { code, params: {} } }, 403)
        : json({ requests: [{ ...pending, status: "accepted" }] });
    });
    const monitor = new DepartmentTransferMonitor({
      api,
      changed() {},
      onAccessLost(value) {
        codes.push(value);
      },
    });
    monitors.push(monitor);
    monitor.watchSource("tab-1");
    monitor.start();
    await expect.poll(() => monitor.snapshot.sent).toHaveLength(1);
    refused = true;
    monitor.refresh();
    await expect.poll(() => monitor.snapshot.sent).toEqual([]);
    if (code === "department_transfer.not_allowed") {
      expect(monitor.running).toBe(true);
      expect(monitor.snapshot.incoming).toEqual([pending]);
      expect(codes).toEqual([]);
    } else {
      expect(monitor.running).toBe(false);
      expect(monitor.snapshot.incoming).toEqual([]);
      expect(codes).toEqual([code]);
    }
  },
);

it("drops deleted hierarchy requests on a snapshot while keeping unaffected incoming work", async () => {
  const source = desk();
  const survivor = {
    ...pending,
    id: "surviving-request",
    destinationDepartmentId: "surviving-department",
  };
  source.queue([pending, survivor]);
  source.monitor.start();
  await expect.poll(() => source.monitor.snapshot.incoming).toEqual([pending, survivor]);
  source.queue([survivor]);
  source.signal("change");
  await expect.poll(() => source.monitor.snapshot.incoming).toEqual([survivor]);
  expect(source.monitor.snapshot.notifications).toEqual([survivor]);
  expect(source.monitor.running).toBe(true);
});

it("ignores an older pending reply after withdrawal even if the new read fails", async () => {
  let finish!: (response: Response) => void;
  const late = new Promise<Response>((resolve) => (finish = resolve));
  const reads = vi
    .fn()
    .mockResolvedValueOnce(json({ requests: [pending] }))
    .mockReturnValueOnce(late)
    .mockRejectedValue(new TypeError("Offline"));
  const api = new client.TillApi("", async (url) =>
    String(url).endsWith("/sent") ? reads() : json({ receiving: false, count: 0, requests: [] }),
  );
  const monitor = new DepartmentTransferMonitor({ api, changed() {} });
  monitors.push(monitor);
  monitor.watchDepartment();
  monitor.start();
  await expect.poll(() => monitor.snapshot.sent).toEqual([pending]);
  monitor.refresh();
  expect(reads).toHaveBeenCalledTimes(2);
  monitor.refresh({ ...pending, status: "withdrawn" });
  finish(json({ requests: [pending] }));
  await expect.poll(() => monitor.snapshot.error).toBeDefined();
  expect(monitor.snapshot.sent[0]?.status).toBe("withdrawn");
});

it("keeps waiting and visible answers through sign-out, without replaying history or dismissals", async () => {
  const venue = crypto.randomUUID();
  const old = { ...pending, id: "earlier", status: "accepted" as const, revision: 1 };
  const answer = { ...pending, status: "declined" as const, revision: 1 };
  let sent: DepartmentTransfer[] = [pending, old];
  const api = new client.TillApi("", async (url) =>
    String(url).endsWith("/sent")
      ? json({ requests: sent })
      : json({ receiving: false, count: 0, requests: [] }),
  );
  async function signIn(nif = venue, sending = false) {
    const monitor = new DepartmentTransferMonitor({ api, issuerNif: () => nif, changed() {} });
    monitors.push(monitor);
    monitor.watchDepartment();
    monitor.start();
    if (sending) monitor.refresh({ ...pending, id: "just-sent", tabId: "another" });
    await expect.poll(() => monitor.snapshot.sent).toEqual(sent);
    return monitor;
  }
  const first = await signIn();
  expect(first.snapshot.notifications).toEqual([]);
  first.stop();
  sent = [answer, old];
  const other = await signIn(crypto.randomUUID());
  expect(other.snapshot.notifications).toEqual([]);
  other.stop();
  const second = await signIn(venue, true);
  expect(second.snapshot.notifications).toEqual([answer]);
  second.stop();
  const reloaded = await signIn();
  expect(reloaded.snapshot.notifications).toEqual([answer]);
  reloaded.dismiss(answer.id);
  reloaded.stop();
  expect((await signIn()).snapshot.notifications).toEqual([]);
});
