import { html, render } from "lit";
import { RESET_BOX } from "@waitron/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, mount } from "../test-helpers.js";
import { resetConfirmation, waitForSetup } from "./wt-reset-confirmation.js";

afterEach(cleanup);

async function draw(options: Partial<Parameters<typeof resetConfirmation>[0]> = {}) {
  const root = await mount("<section></section>");
  render(
    resetConfirmation({
      t: (key) => RESET_BOX.en[key],
      word: "",
      busy: false,
      error: "",
      change: vi.fn(),
      stop: vi.fn(),
      reset: vi.fn(),
      ...options,
    }),
    root,
  );
  const field = root.querySelector("wt-input")!;
  const [stop, reset] = root.querySelectorAll("wt-button");
  await Promise.all([field, stop!, reset!].map((el) => el.updateComplete));
  return { root, field, stop: stop!, reset: reset! };
}

const input = (field: Element) => field.shadowRoot!.querySelector("input")!;
const button = (el: Element) => el.shadowRoot!.querySelector("button")!;

describe("the question before a box is reset", () => {
  it("says what is erased and when the box restarts, then the caller's own note, and names the word to type", async () => {
    const { root, field } = await draw({ beforeInput: html`<p>Export first</p>` });
    expect([...root.querySelectorAll("p")].map((line) => line.textContent)).toEqual([
      "This erases the restaurant's data, the backups on this box and the connection to Waitron Cloud.",
      "The box restarts, ready to be set up again.",
      "Export first",
    ]);
    expect(field.label).toBe("Type “reset” to confirm");
  });

  it.each([
    ["", false, true, "secondary"],
    ["rese", false, true, "secondary"],
    ["reset", false, false, "danger"],
    ["reset", true, true, "danger"],
  ])(
    "with %j typed and sending %s, Reset is disabled %s and drawn %s, and Stop is disabled only while sending",
    async (word, busy, disabled, variant) => {
      const { stop, reset } = await draw({ word, busy });
      expect([button(reset).disabled, reset.variant]).toEqual([disabled, variant]);
      expect(button(stop).disabled).toBe(busy);
    },
  );

  it("passes on what is typed, and each button's own press", async () => {
    const calls = { change: vi.fn(), stop: vi.fn(), reset: vi.fn() };
    const { field, stop, reset } = await draw({ word: "reset", ...calls });
    input(field).value = "res";
    input(field).dispatchEvent(new Event("input", { bubbles: true }));
    expect(calls.change).toHaveBeenCalledExactlyOnceWith("res");
    button(reset).click();
    expect(calls.reset).toHaveBeenCalledOnce();
    expect(calls.stop).not.toHaveBeenCalled();
    button(stop).click();
    expect(calls.stop).toHaveBeenCalledOnce();
    expect(calls.reset).toHaveBeenCalledOnce();
  });

  it("keeps Stop on the leading side, and puts Reset beside it only on the box's own page", async () => {
    const slots = ({ stop, reset }: Awaited<ReturnType<typeof draw>>) => [stop.slot, reset.slot];
    const box = await draw({ boxPage: true });
    expect(box.field.hasAttribute("label-above")).toBe(false);
    expect(slots(box)).toEqual(["cancel", "cancel"]);
    expect(slots(await draw())).toEqual(["cancel", ""]);
  });

  it("shows the error it is given", async () => {
    const { root } = await draw({ error: "The box did not answer." });
    const actions = root.querySelector("wt-form-actions")!;
    await actions.updateComplete;
    expect(actions.shadowRoot!.querySelector("[role=alert]")?.textContent).toBe(
      "The box did not answer.",
    );
  });

  function press(field: Element, init: KeyboardEventInit) {
    const outside = vi.fn();
    field.parentElement!.addEventListener("keydown", outside, { once: true });
    const event = new KeyboardEvent("keydown", {
      bubbles: true,
      composed: true,
      cancelable: true,
      ...init,
    });
    input(field).dispatchEvent(event);
    return { prevented: event.defaultPrevented, reachedPage: outside.mock.calls.length === 1 };
  }

  it("takes Enter as Stop, never as Reset, even with the word typed", async () => {
    const calls = { stop: vi.fn(), reset: vi.fn() };
    const { field } = await draw({ word: "reset", ...calls });
    expect(press(field, { key: "Enter" })).toEqual({ prevented: true, reachedPage: false });
    expect(calls.stop).toHaveBeenCalledOnce();
    expect(calls.reset).not.toHaveBeenCalled();
  });

  it("does nothing on Enter while the reset is being sent", async () => {
    const calls = { stop: vi.fn(), reset: vi.fn() };
    const { field } = await draw({ word: "reset", busy: true, ...calls });
    expect(press(field, { key: "Enter" })).toEqual({ prevented: true, reachedPage: false });
    expect(calls.stop).not.toHaveBeenCalled();
    expect(calls.reset).not.toHaveBeenCalled();
  });

  it.each([
    ["another key", { key: "r" }],
    ["the Enter that ends a composed character", { key: "Enter", isComposing: true }],
  ])("leaves %s to the field", async (_what, init) => {
    const stop = vi.fn();
    const { field } = await draw({ stop });
    expect(press(field, init)).toEqual({ prevented: false, reachedPage: true });
    expect(stop).not.toHaveBeenCalled();
  });
});

describe("waiting for Setup after a reset", () => {
  const SETUP = new URL("#setup-opened", location.href).href;
  let opened: string[];
  // Cancelled, so the test page's address and history stay as they were.
  const catchNavigation = (event: NavigateEvent) => {
    event.preventDefault();
    opened.push(event.destination.url);
  };
  const question = vi.fn<typeof fetch>();
  // Not a real Response: the paused clock runs ahead of reading its body, and the minute-long
  // test below then times out when run alone.
  const answer = (body: unknown, status = 200) =>
    ({ ok: status === 200, status, json: async () => body }) as Response;

  /** A request the box leaves open until it is given up. */
  const unanswered: typeof fetch = (_url, init) =>
    new Promise((_resolve, reject) =>
      init!.signal!.addEventListener("abort", () => reject(new Error("abandoned"))),
    );

  beforeEach(() => {
    opened = [];
    navigation.addEventListener("navigate", catchNavigation);
    question.mockReset();
    vi.stubGlobal("fetch", question);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    navigation.removeEventListener("navigate", catchNavigation);
  });

  it("asks each second and opens Setup only once the box says it has no venue", async () => {
    question
      .mockRejectedValueOnce(new TypeError("restarting"))
      .mockResolvedValueOnce(answer({ provisioned: false }, 503))
      .mockResolvedValueOnce(answer({ provisioned: true }))
      .mockResolvedValueOnce(answer({}))
      .mockResolvedValueOnce(answer({ provisioned: false }));
    const waiting = waitForSetup(new AbortController().signal, SETUP);
    for (let asked = 1; asked <= 4; asked += 1) {
      await vi.advanceTimersByTimeAsync(asked === 1 ? 0 : 1000);
      expect(question).toHaveBeenCalledTimes(asked);
      expect(opened).toEqual([]);
    }
    await vi.advanceTimersByTimeAsync(1000);
    await waiting;
    expect(opened).toEqual([SETUP]);
    expect(question).toHaveBeenCalledTimes(5);
    expect(question).toHaveBeenLastCalledWith(
      "/setup-api/status",
      expect.objectContaining({ cache: "no-store" }),
    );
  });

  it("reports a slow restart after a minute and keeps asking until Setup is ready", async () => {
    question.mockImplementation(async () => answer({ provisioned: true }));
    const slow = vi.fn();
    const waiting = waitForSetup(new AbortController().signal, SETUP, slow);
    await vi.advanceTimersByTimeAsync(59_999);
    expect(slow).not.toHaveBeenCalled();
    expect(question).toHaveBeenCalledTimes(60);
    await vi.advanceTimersByTimeAsync(1);
    expect(slow).toHaveBeenCalledOnce();
    expect(opened).toEqual([]);
    question.mockResolvedValueOnce(answer({ provisioned: false }));
    await vi.advanceTimersByTimeAsync(1000);
    await waiting;
    expect(opened).toEqual([SETUP]);
    expect(slow).toHaveBeenCalledOnce();
  });

  it("asks nothing more once the person has left", async () => {
    question.mockImplementation(async () => answer({ provisioned: true }));
    const left = new AbortController();
    const waiting = waitForSetup(left.signal, SETUP);
    await vi.advanceTimersByTimeAsync(0);
    left.abort();
    await vi.advanceTimersByTimeAsync(5000);
    await waiting;
    expect(question).toHaveBeenCalledOnce();
  });

  it("does not open Setup for a person who left while the answer was on its way", async () => {
    const left = new AbortController();
    question.mockImplementation(async () => {
      left.abort();
      return answer({ provisioned: false });
    });
    await waitForSetup(left.signal, SETUP);
    expect(opened).toEqual([]);
  });

  it("gives up the question still open when the person leaves", async () => {
    question.mockImplementation(unanswered);
    const left = new AbortController();
    const waiting = waitForSetup(left.signal, SETUP);
    left.abort();
    expect(question.mock.lastCall![1]!.signal!.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    await waiting;
    expect(question).toHaveBeenCalledOnce();
    expect(opened).toEqual([]);
  });

  it("abandons a question the restarting box never answers, and asks again", async () => {
    const limit = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(limit.signal);
    question
      .mockImplementationOnce(unanswered)
      .mockResolvedValueOnce(answer({ provisioned: false }));
    const waiting = waitForSetup(new AbortController().signal, SETUP);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(question).toHaveBeenCalledOnce();
    expect(timeout).toHaveBeenCalledWith(3000);
    limit.abort();
    await vi.advanceTimersByTimeAsync(1000);
    await waiting;
    expect(opened).toEqual([SETUP]);
  });

  const ordinary = "https://management.example/";
  it.each([
    ["WaitronBox", "https://waitron.local", ordinary, "/box-screen"],
    ["WaitronBox", "https://waitron.local", "/", "/box-screen"],
    ["WaitronBox", "https://box-b.waitron.local", ordinary, ordinary],
    ["Chrome", "https://waitron.local", ordinary, ordinary],
  ])("returns %s on %s after resetting to %s", async (agent, origin, supplied, expected) => {
    vi.spyOn(Navigator.prototype, "userAgent", "get").mockReturnValue(agent);
    vi.stubGlobal("origin", origin);
    question.mockResolvedValueOnce(answer({ provisioned: false }));
    await waitForSetup(new AbortController().signal, supplied);
    expect(opened).toEqual([new URL(expected, location.href).href]);
  });
});
