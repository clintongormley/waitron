import { EMPTY_REQUIRED } from "@waitron/ui";
import { afterEach, expect, it, vi } from "vitest";
import { encodeMasterKeyCode } from "@waitron/shared";
import { SetupApi } from "../api/client.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { type RestoreClockPage, type SetupRestoreClockWaiting } from "./restore-clock-waiting.js";
import "./restore-clock-waiting.js";

const AT = Date.parse("2026-11-13T10:00:00Z");
const KEY = encodeMasterKeyCode(new Uint8Array(16).fill(7));
const refused = { error: { code: "promotion.break_glass_invalid" } };
const config: RestoreClockPage = {
  destination: `${location.href.split("#")[0]}#restore-clock-complete`,
  boxAt: AT,
  keyLabel: "Master key",
  keyContinue: "Continue",
  keyRefused: "Wrong master key.",
  wrongKey: "Wrong master key. The expected key is dated {keyName}.",
  setRefused: "Request unsuccessful, please try again.",
  clockLines: {
    synchronised: "The box is already keeping time over the internet.",
    same_machine:
      "This page is open on the box itself, so it can't check the box's time. Open this page on a phone, a tablet or another computer.",
    challenge: "The box could not compare its time with this device's time.",
  },
};

const waiting = (confirmed = false) =>
  Response.json(
    { error: { code: "server.waiting_for_clock", params: { confirmed } } },
    { status: 503 },
  );

const clock = (el: SetupRestoreClockWaiting) => el.shadowRoot!.querySelector("wt-box-time-dialog")!;
const keyField = (el: SetupRestoreClockWaiting) =>
  el.shadowRoot!.querySelector("wt-master-key-input");
const answer = (el: SetupRestoreClockWaiting, choice: string) =>
  clock(el).shadowRoot!.querySelector<HTMLElement>(`[data-box-time="${choice}"]`);
const refusal = (el: SetupRestoreClockWaiting) =>
  clock(el).shadowRoot!.querySelector("wt-form-actions")?.error;
const refusedKey = (name?: string) =>
  Response.json(
    {
      error: { ...refused.error, ...(name === undefined ? {} : { params: { keyName: name } }) },
    },
    { status: 403 },
  );

const pageUrl = location.href;
afterEach(() => {
  cleanupWidgets();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, "", pageUrl);
});

async function open(boxAt = AT) {
  setLocale("en-GB");
  vi.spyOn(Date, "now").mockReturnValue(AT);
  const clockRoute = vi.fn<(route: string) => Promise<Response>>(async (path) => {
    if (path === "/restore-clock/challenge") return Response.json({ id: "reading-1" });
    if (path === "/restore-clock/confirm") return Response.json({ result: "confirmed" });
    if (path === "/restore-clock/set") return Response.json({ status: "set" });
    return Response.json({ result: "agrees", serverMs: AT, deviceMs: AT });
  });
  const fetchClock = vi.fn<typeof fetch>(async (url) => clockRoute(String(url)));
  const fetchPage = vi.fn<typeof fetch>(async () => waiting());
  vi.stubGlobal("fetch", fetchPage);
  const { el } = await mountWidget<SetupRestoreClockWaiting>("setup-restore-clock-waiting", {
    page: { ...config, boxAt },
    api: new SetupApi("", fetchClock),
  });
  await clock(el).updateComplete;
  return { el, clockRoute, fetchClock, fetchPage };
}

async function press(el: SetupRestoreClockWaiting, choice: string) {
  await vi.waitFor(() => expect(answer(el, choice)).not.toBeNull());
  answer(el, choice)!.click();
  await el.updateComplete;
}

async function enter(el: SetupRestoreClockWaiting, keyboard = false) {
  await vi.waitFor(() => expect(keyField(el)).not.toBeNull());
  const field = keyField(el)!;
  await field.updateComplete;
  const input = field.shadowRoot!.querySelector("wt-input")!;
  await input.updateComplete;
  const native = input.shadowRoot!.querySelector("input")!;
  native.value = KEY;
  native.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await el.updateComplete;
  if (keyboard) {
    native.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
  } else {
    el.shadowRoot!.querySelector<HTMLElement>("#continue-restore-clock")!.focus();
    el.shadowRoot!.querySelector<HTMLElement>("#continue-restore-clock")!.click();
  }
}

it("rechecks the waiting page before it has a key and asks Yes when the new clocks agree", async () => {
  const { el, fetchPage, fetchClock } = await open(45_000 + AT);
  await press(el, "both-wrong");
  expect(fetchClock).not.toHaveBeenCalled();
  fetchPage.mockResolvedValueOnce(new Response("<p>Waiting</p>"));
  await press(el, "check-again");
  await vi.waitFor(() => expect(refusal(el)).toBe(config.setRefused));
  fetchPage.mockResolvedValueOnce(
    new Response(`<div id="restore-clock-waiting" data-restore-clock='{"boxAt":${AT}}'></div>`),
  );
  await press(el, "check-again");
  await vi.waitFor(() => expect(answer(el, "yes")).not.toBeNull());
  expect(fetchPage).toHaveBeenLastCalledWith(
    location.href,
    expect.objectContaining({ headers: { accept: "text/html" } }),
  );
  expect(fetchClock).not.toHaveBeenCalled();
});

it("keeps an entered key only when the box accepts it and names a refused key beside its field", async () => {
  const { el, clockRoute, fetchClock } = await open();
  await press(el, "yes");
  const proceed = el.shadowRoot!.querySelector<HTMLButtonElement>("#continue-restore-clock")!;
  expect(proceed.disabled).toBe(false);
  proceed.click();
  await el.updateComplete;
  expect(fetchClock).not.toHaveBeenCalled();
  expect(keyField(el)?.error).toBe(EMPTY_REQUIRED);
  expect(el.shadowRoot!.activeElement).toBe(keyField(el));
  expect(proceed.disabled).toBe(true);
  let release!: (response: Response) => void;
  clockRoute.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
  await enter(el);
  await el.updateComplete;
  await vi.waitFor(() => expect(proceed.hasAttribute("loading")).toBe(true));
  await new Promise(requestAnimationFrame);
  expect(proceed.disabled).toBe(false);
  expect(el.shadowRoot!.activeElement).toBe(proceed);
  proceed.click();
  expect(fetchClock).toHaveBeenCalledTimes(1);
  release(refusedKey("2026-11-13 · QCPS"));
  await vi.waitFor(() =>
    expect(keyField(el)?.error).toBe(
      "Wrong master key. The expected key is dated 2026-11-13 · QCPS.",
    ),
  );
  expect(fetchClock).toHaveBeenCalledTimes(1);
  el.shadowRoot!.querySelector<HTMLElement>('wt-form-actions [slot="cancel"]')!.click();
  await vi.waitFor(() => expect(keyField(el)).toBeNull());
  await press(el, "yes");
  clockRoute.mockResolvedValueOnce(refusedKey());
  await enter(el);
  await vi.waitFor(() => expect(keyField(el)?.error).toBe(config.keyRefused));
  await enter(el, true);
  await vi.waitFor(() => expect(clock(el).view.kind).toBe("done"));
  expect(fetchClock).toHaveBeenLastCalledWith(
    "/restore-clock/confirm",
    expect.objectContaining({
      body: JSON.stringify({ key: KEY, challengeId: "reading-1", instantMs: AT }),
    }),
  );
});

it("keeps a clock refusal through comparison failures and forgets a key that no longer works", async () => {
  const { el, clockRoute, fetchPage } = await open(AT + 45_000);
  clockRoute.mockImplementation(async (path) => {
    if (path.endsWith("challenge")) return Response.json({ id: "reading-1" });
    if (path.endsWith("set")) return Response.json({ status: "refused", reason: "synchronised" });
    return Response.json({ result: "challenge" });
  });
  await press(el, "device");
  await enter(el);
  await vi.waitFor(() => expect(clock(el).view.kind).toBe("refused"));
  expect(refusal(el)).toBe(config.clockLines.synchronised);
  const keyedRead = () => clockRoute.mockResolvedValueOnce(Response.json({ id: "reading-1" }));
  keyedRead().mockResolvedValueOnce(
    Response.json({ result: "differs", serverMs: AT + 45_000, deviceMs: AT }),
  );
  await press(el, "check-again");
  await vi.waitFor(() => expect(answer(el, "device")).not.toBeNull());
  clockRoute.mockRejectedValueOnce(new TypeError("Connection lost"));
  await press(el, "device");
  await vi.waitFor(() => expect(refusal(el)).toBe(config.setRefused));
  expect(keyField(el)).toBeNull();
  expect(answer(el, "check-again")).toBeNull();
  await press(el, "both-wrong");
  keyedRead().mockRejectedValueOnce(new DOMException("Stalled", "TimeoutError"));
  await press(el, "check-again");
  await vi.waitFor(() => expect(refusal(el)).toBe(config.setRefused));
  expect(clock(el).view.kind).toBe("ask");
  keyedRead().mockResolvedValueOnce(refusedKey());
  await press(el, "check-again");
  await vi.waitFor(() => expect(refusal(el)).toBe(config.keyRefused));
  fetchPage.mockResolvedValueOnce(
    new Response(`<div id="restore-clock-waiting" data-restore-clock='{"boxAt":${AT}}'></div>`),
  );
  await press(el, "check-again");
  await press(el, "yes");
  expect(keyField(el)).not.toBeNull();
});

it("does not send a late confirm after leaving while a challenge is in flight", async () => {
  const { el, clockRoute } = await open();
  let release!: (response: Response) => void;
  clockRoute.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
  await press(el, "yes");
  await enter(el);
  await vi.waitFor(() => expect(clockRoute).toHaveBeenCalledWith("/restore-clock/challenge"));
  el.remove();
  release(Response.json({ id: "reading-1" }));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(clockRoute).toHaveBeenCalledTimes(1);
});

it("uses a fresh confirming reading after setting and returns once the waiting replies end", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const { el, clockRoute, fetchPage } = await open(AT + 45_000);
  await press(el, "device");
  await enter(el);
  await vi.waitFor(() => expect(clock(el).view.kind).toBe("done"));
  expect(clockRoute.mock.calls.flat()).toEqual([
    "/restore-clock/challenge",
    "/restore-clock/set",
    "/restore-clock/challenge",
    "/restore-clock/confirm",
  ]);
  fetchPage.mockImplementationOnce(
    (_url, request) =>
      new Promise((_resolve, reject) => {
        const signal = request!.signal!;
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      }),
  );
  await vi.advanceTimersByTimeAsync(10_000);
  expect(clock(el).view.kind).toBe("done");
  fetchPage.mockResolvedValueOnce(waiting());
  await vi.advanceTimersByTimeAsync(5000);
  await vi.waitFor(() => expect(answer(el, "yes")).not.toBeNull());
  fetchPage.mockResolvedValueOnce(new Response("The box is ready"));
  await vi.advanceTimersByTimeAsync(5000);
  expect(location.hash).toBe("#restore-clock-complete");
});

it("keeps a valid key editable when its request fails and explains a same-box reading refusal", async () => {
  const { el, clockRoute } = await open();
  await press(el, "yes");
  clockRoute.mockRejectedValueOnce(new TypeError("Connection lost"));
  await enter(el);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("wt-form-actions")?.error).toBe(config.setRefused),
  );
  expect(keyField(el)?.error).toBe("");
  clockRoute.mockResolvedValueOnce(Response.json({ id: "reading-1" }));
  clockRoute.mockResolvedValueOnce(Response.json({ result: "same_machine" }));
  await enter(el);
  await vi.waitFor(() => expect(refusal(el)).toBe(config.clockLines.same_machine));
  expect(answer(el, "check-again")).toBeNull();
});

it("advances the box reading while setup loads and keeps the restore page's language choices", async () => {
  const host = document.createElement("div");
  host.id = "restore-clock-waiting";
  host.dataset.restoreClock = JSON.stringify(config);
  host.dataset.receivedAt = "1000";
  const languages = document.createElement("nav");
  languages.className = "box-languages";
  const previous = document.documentElement.lang;
  document.documentElement.lang = "gl-ES";
  document.body.append(host, languages);
  const listeners = new AbortController();
  const add = window.addEventListener.bind(window);
  vi.spyOn(window, "addEventListener").mockImplementation((type, listener, options) => {
    add(type, listener, {
      signal: listeners.signal,
      ...(typeof options === "boolean" ? { capture: options } : options),
    });
  });
  vi.spyOn(performance, "now").mockReturnValue(46_000);
  vi.spyOn(Date, "now").mockReturnValue(AT + 45_000);
  try {
    await import("../main.js");
    const el = host.querySelector("setup-restore-clock-waiting")!;
    await el.updateComplete;
    expect(clock(el).view).toMatchObject({ kind: "ask", boxAt: AT + 45_000, differs: false });
    expect(clock(el).locale).toBe("gl-ES");
    expect(el.contains(languages)).toBe(true);
  } finally {
    host.remove();
    languages.remove();
    listeners.abort();
    document.documentElement.lang = previous;
    setLocale("en-GB");
  }
});
