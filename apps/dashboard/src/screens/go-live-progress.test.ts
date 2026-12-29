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
    getGoLivePage: vi.fn(async (passive: boolean) => (passive ? box.page : goLivePage)),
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
    ...{ box, api, page, ended, el, pass, next },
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

it.each([
  [at("checking"), CHECKING],
  [at("waiting", 60_000), WAITING],
  // The phone slept over the end of the wait.
  [at("waiting", 3_000), [...RESTARTING, "working Restarting the box"]],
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
  let answer!: (view: GoLiveView) => void;
  m.api.getGoLive.mockImplementationOnce(() => new Promise((done) => (answer = done)));
  await m.pass(5_200);
  answer(at("waiting", 36_000));
  await m.pass(0);
  expect(m.timer()).toBe("0:33");
  await m.next(at("waiting", 60_000));
  expect(m.timer()).toBe("1:00");
});

it("calls a wait of over five minutes no short one, to its end", async () => {
  const m = await follow(at("waiting", 300_001));
  for (const left of [299_000, 100_000]) {
    await m.next(at("waiting", left));
    expect(m.text()).toContain("The box needs to wait before it can generate new invoice numbers.");
  }
});

it("says after a minute that the restart takes longer, and goes on until the box is back", async () => {
  const m = await follow(at("saving"));
  await m.pass(90_000);
  await m.next({ lost });
  await m.pass(56_000);
  expect(m.text()).toContain("Keep this page open.");
  await m.pass(6_000);
  expect(m.steps()[3]).toBe("working Restarting is taking longer than expected.");
  const keep =
    "Keep the box on and this page open. When the box is back, the page continues or says that the restart failed.";
  expect(m.said()).toBe(`In progress: Restarting is taking longer than expected. ${keep}`);
  expect(m.el.shadowRoot!.querySelector("[role=status] + p")!.textContent).toBe(keep);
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

const why = { code: "go_live.refused", params: { reason: "space_low" } };
const pressed = { legalName: "Casa Delgado S.L.", taxId: "B12345674", certificateRevision: null };
const failed = (shutdown: object) =>
  ({ status: "failed", error: why, pressed, shutdown }) as GoLiveView;
const noRight = (code: string) => ({ lost: { code, params: {}, status: 403 } });
it.each([
  ["the box's reason", failed(shutdown), { failed: why, stopped: false, pressed }],
  [
    "Preparation closed",
    failed({ phase: "paused", goLive: true }),
    { failed: why, stopped: true, pressed },
  ],
  ["no right to go live", noRight("authorization.not_permitted"), { refused: true }],
  ["a suspended person", noRight("person.suspended"), { refused: true }],
  // Saved and gone between two questions.
  ["the live box", idle, { live: true }],
] as const)("ends once, and asks no more: %s", async (_with, answer, detail) => {
  const m = await follow(at("waiting", 1_000));
  m.box.page = { live: true };
  await m.next(answer);
  await m.pass(60_000);
  expect(m.ended.mock.calls).toEqual([[detail]]);
  expect(m.api.getGoLive).toHaveBeenCalledTimes(1);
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

it("asks one question at a time, and none once it is off the page", async () => {
  const m = await follow();
  let answer!: (view: GoLiveView) => void;
  m.api.getGoLive.mockImplementationOnce(() => new Promise((done) => (answer = done)));
  const asked = m.api.getGoLive.mock.calls.length + 1;
  await m.pass(20_000);
  expect(m.api.getGoLive).toHaveBeenCalledTimes(asked);
  m.el.remove();
  answer(idle);
  await m.pass(60_000);
  expect(m.api.getGoLive).toHaveBeenCalledTimes(asked);
  expect(m.api.getGoLivePage).not.toHaveBeenCalled();
  expect(m.ended).not.toHaveBeenCalled();
});
