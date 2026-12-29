import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { DashboardApi } from "../api/client.js";
import type { GoLiveView } from "../api/servers-api.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { GoLiveProgress } from "./go-live-progress.js";
import { goLivePage } from "./go-live-screen.test-support.js";
import "./go-live-progress.js";

const TIMERS = ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "performance"];
beforeEach(() => {
  setLocale("en-GB");
  vi.useFakeTimers({ toFake: TIMERS as ("setTimeout" | "performance")[] });
});
afterEach(() => {
  vi.useRealTimers();
  cleanupWidgets();
  setLocale("es-ES");
});

const shutdown = { phase: "idle" };
const at = (step: GoLiveView["step"], remainingMs?: number): GoLiveView => ({
  status: "running",
  step,
  remainingMs,
  shutdown,
});
const saved: GoLiveView = { status: "saved", shutdown };
const idle: GoLiveView = { status: "idle", shutdown };
const lost = { code: "connection.failed" };
const bootPage = { code: "server.internal", status: 503 };
const failedStart = { failures: 3, level: "recovery", lastErrorCode: null };

/** The box answers with what `box` holds; `{ lost }` in `box.now` is no answer. */
async function follow(from: GoLiveView = at("checking")) {
  const box: { now: GoLiveView | { lost: unknown }; page: unknown; recovery?: unknown } = {
    now: from,
    page: goLivePage,
  };
  const api = {
    getGoLive: vi.fn(async () => {
      if ("lost" in box.now) throw box.now.lost;
      return box.now;
    }),
    getGoLivePage: vi.fn(async () => box.page),
    getRecoveryStatus: vi.fn(async () => {
      if (box.recovery === undefined) throw bootPage;
      return box.recovery;
    }),
  };
  const page = { assign: vi.fn() };
  const ended = vi.fn();
  const { el, host } = await mountWidget<GoLiveProgress>("dashboard-go-live-progress", {
    api: api as unknown as DashboardApi,
    from,
    page,
  });
  host.addEventListener("go-live-ended", (event) => ended((event as CustomEvent).detail));
  const pass = async (ms: number) => {
    await vi.advanceTimersByTimeAsync(ms);
    await el.updateComplete;
  };
  /** The next answer is `now`. */
  const next = async (now: typeof box.now) => {
    box.now = now;
    await pass(2_000);
  };
  await pass(0);
  const root = el.shadowRoot!;
  return {
    ...{ box, api, page, ended, el, host, pass, next },
    steps: () =>
      [...root.querySelectorAll<HTMLElement>("ol.progress li")].map(
        (row) => `${row.dataset.state} ${row.querySelector(".label")!.textContent}`,
      ),
    said: () => root.querySelector("[role=status]")!.textContent!.trim(),
    text: () => root.textContent!.replace(/\s+/g, " "),
    timer: () => root.querySelector("[role=timer]")?.textContent!.trim(),
  };
}

const LAST = ["waiting Setting up the live restaurant", "waiting Restarting the box"];
const CHECKING = [
  "working Checking your certificate with the tax agency",
  "waiting Getting new invoice numbers",
  ...LAST,
];
const WAITING = ["done Certificate checked", "working Getting new invoice numbers", ...LAST];
const SAVING = [
  "done Certificate checked",
  "done New invoice numbers ready",
  "working Setting up the live restaurant",
  "waiting Restarting the box",
];
const RESTARTING = [...SAVING.slice(0, 2), "done Live restaurant set up"];

it("draws each step from the box's answers, and reads each step's end once, never the list", async () => {
  const m = await follow();
  expect(m.steps()).toEqual(CHECKING);
  expect(m.said()).toBe("");
  expect(m.text()).toContain("Keep this page open.");
  await m.next(at("waiting", 102_000));
  expect(m.steps()).toEqual(WAITING);
  expect(m.said()).toBe("Done: Certificate checked");
  await m.next(at("saving"));
  expect(m.steps()).toEqual(SAVING);
  expect(m.said()).toBe("Done: New invoice numbers ready");
  expect(m.timer()).toBeUndefined();
  await m.next(saved);
  expect(m.steps()).toEqual([...RESTARTING, "working Restarting the box"]);
  expect(m.said()).toBe("Done: Live restaurant set up");
  expect(m.el.shadowRoot!.querySelector("[role=status] ol, [aria-live] ol")).toBeNull();
  expect(m.ended).not.toHaveBeenCalled();
});

it("asks one question at a time", async () => {
  const m = await follow();
  let answer!: (view: GoLiveView) => void;
  m.api.getGoLive.mockImplementationOnce(() => new Promise((done) => (answer = done)));
  const asked = m.api.getGoLive.mock.calls.length;
  await m.pass(20_000);
  expect(m.api.getGoLive).toHaveBeenCalledTimes(asked + 1);
  answer(at("saving"));
  await m.pass(0);
  expect(m.steps()).toEqual(SAVING);
});

it.each([
  [at("checking"), CHECKING],
  [at("waiting", 60_000), WAITING],
  [at("saving"), [...RESTARTING, "working Restarting the box"]],
  [saved, [...RESTARTING, "working Restarting the box"]],
])("asks again after a lost answer: %o", async (from, drawn) => {
  const m = await follow(from);
  await m.next({ lost });
  await m.next({ lost });
  expect(m.steps()).toEqual(drawn);
  expect(m.ended).not.toHaveBeenCalled();
  await m.next(at("saving"));
  expect(m.steps()).toEqual(SAVING);
});

it("ends as live when the box was saved and gone between two questions", async () => {
  const m = await follow(at("waiting", 1_000));
  m.box.page = { live: true };
  await m.next(idle);
  expect(m.ended.mock.calls).toEqual([[{ live: true }]]);
  const asked = m.api.getGoLive.mock.calls.length;
  await m.pass(60_000);
  expect(m.api.getGoLive).toHaveBeenCalledTimes(asked);
});

it("counts the time left between the answers, and follows one that says otherwise", async () => {
  const m = await follow(at("waiting", 102_000));
  expect(m.text()).toContain(
    "The box needs a short wait before it can generate new invoice numbers.",
  );
  expect(m.text()).toContain("Continues in 1:42");
  await m.pass(1_000);
  expect(m.timer()).toBe("1:41");
  m.box.now = at("waiting", 100_900);
  await m.pass(1_000);
  expect(m.timer()).toBe("1:40");
  m.box.now = at("waiting", 40_000);
  await m.pass(2_000);
  expect(m.timer()).toBe("0:40");
  m.box.now = { lost };
  await m.pass(2_000);
  expect(m.timer()).toBe("0:38");
});

it("calls a wait of over five minutes no short one, to its end", async () => {
  const m = await follow(at("waiting", 300_001));
  const sentence = "The box needs to wait before it can generate new invoice numbers.";
  expect(m.text()).toContain(sentence);
  await m.next(at("waiting", 100_000));
  expect(m.text()).toContain(sentence);
});

it("says after a minute that the restart takes longer, and goes on until the box is back", async () => {
  const m = await follow(at("saving"));
  await m.pass(90_000);
  await m.next({ lost });
  await m.pass(56_000);
  expect(m.text()).toContain("Keep this page open.");
  await m.pass(6_000);
  expect(m.steps()[3]).toBe("working Restarting is taking longer than expected.");
  expect(m.said()).toBe("In progress: Restarting is taking longer than expected.");
  expect(m.text()).toContain(
    "Keep the box on and this page open. When the box is back, the page continues or says that the restart failed.",
  );
  expect(m.text()).not.toContain("Keep this page open.");
  await m.pass(3_600_000);
  expect(m.ended).not.toHaveBeenCalled();
  m.box.page = { live: true };
  await m.next(idle);
  expect(m.ended.mock.calls).toEqual([[{ live: true }]]);
});

it.each([at("checking"), saved])(
  "opens the box's own page once it says that its start failed, and asks no more: %o",
  async (from) => {
    const m = await follow(from);
    await m.next({ lost: bootPage });
    expect(m.page.assign).not.toHaveBeenCalled();
    m.box.recovery = failedStart;
    await m.pass(2_000);
    expect(m.page.assign.mock.calls).toEqual([["/"]]);
    const asked = m.api.getGoLive.mock.calls.length;
    await m.pass(60_000);
    expect(m.api.getGoLive).toHaveBeenCalledTimes(asked);
    expect(m.ended).not.toHaveBeenCalled();
  },
);

it.each([
  [shutdown, false],
  [{ phase: "paused", goLive: true as const }, true],
])("ends with the box's reason, and whether it is still closed: %o", async (held, stopped) => {
  const error = { code: "go_live.refused", params: { reason: "space_low" } };
  const m = await follow();
  await m.next({ status: "failed", error, shutdown: held });
  expect(m.ended.mock.calls).toEqual([[{ failed: error, stopped }]]);
});

it("ends as failed when Preparation is back with no run, and only once the page says which it is", async () => {
  const m = await follow(saved);
  m.api.getGoLivePage.mockRejectedValueOnce(lost);
  await m.next(idle);
  expect(m.ended).not.toHaveBeenCalled();
  await m.pass(2_000);
  const failed = { code: "server.internal", params: {} };
  expect(m.ended.mock.calls).toEqual([[{ failed, stopped: false }]]);
});

it.each(["authorization.not_permitted", "person.suspended"])(
  "ends when the person may no longer go live: %s",
  async (code) => {
    const m = await follow();
    await m.next({ lost: { code, params: { permission: "node.manage" }, status: 403 } });
    await m.pass(4_000);
    const refused = { code, params: { permission: "node.manage" } };
    expect(m.ended.mock.calls).toEqual([[{ refused }]]);
    expect(m.api.getGoLive).toHaveBeenCalledTimes(2);
  },
);

it("asks no more once it is off the page, not even about an answer still to come", async () => {
  const m = await follow();
  let answer!: (view: GoLiveView) => void;
  m.api.getGoLive.mockImplementationOnce(() => new Promise((done) => (answer = done)));
  await m.pass(2_000);
  const asked = m.api.getGoLive.mock.calls.length;
  m.el.remove();
  answer(idle);
  await m.pass(60_000);
  expect(m.api.getGoLive).toHaveBeenCalledTimes(asked);
  expect(m.api.getGoLivePage).not.toHaveBeenCalled();
  expect(m.ended).not.toHaveBeenCalled();
  m.host.append(m.el);
  await m.pass(0);
  expect(m.api.getGoLive).toHaveBeenCalledTimes(asked + 1);
});
