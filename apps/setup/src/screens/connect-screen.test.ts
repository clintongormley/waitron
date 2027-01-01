import { EMPTY_REQUIRED } from "@waitron/ui";
import { userEvent } from "vitest/browser";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanupWidgets, mountWidget, mountWithLeave } from "../widgets/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import { catalogues, es } from "../i18n/strings.js";
import "./connect-screen.js";
import type { SetupConnectScreen } from "./connect-screen.js";
import type { JoinStarted, JoinState } from "../api/client.js";

const q = (el: SetupConnectScreen, sel: string) => el.shadowRoot!.querySelector<HTMLElement>(sel);
const text = (el: SetupConnectScreen, sel: string) => q(el, sel)?.textContent?.trim() ?? "";

async function type(el: SetupConnectScreen, value: string): Promise<void> {
  q(el, "[data-test=primaryUrl]")!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await el.updateComplete;
}

async function press(el: SetupConnectScreen, button: string): Promise<void> {
  q(el, `[data-test=${button}]`)!.click();
  await el.updateComplete;
}

/** The form's one message, as `wt-form-actions` shows it. */
async function bottomOf(el: SetupConnectScreen): Promise<string> {
  const actions = el.shadowRoot!.querySelector("wt-form-actions")!;
  await actions.updateComplete;
  return actions.shadowRoot!.querySelector("[data-error]")?.textContent?.trim() ?? "";
}

const MAIN = "https://waitron.local";
const STARTED: JoinStarted = {
  code: "482913",
  timeLeftMs: 14.5 * 60_000,
  handle: "h1",
};
const WAITING: JoinState = {
  state: "waiting",
  code: "482913",
  primaryUrl: MAIN,
  timeLeftMs: STARTED.timeLeftMs,
  confirmed: false,
};
const CONFIRMED: JoinState = { ...WAITING, confirmed: true };
const APPROVED: JoinState = { state: "approved" };
const OPEN_MAIN =
  "Open the Servers page on the main box and choose Check beside this box's request.";

function stubApi(state: JoinState = { state: "none" }) {
  return {
    startJoin: vi.fn().mockResolvedValue(STARTED),
    joinState: vi.fn().mockResolvedValue(state),
    cancelJoin: vi.fn().mockResolvedValue(undefined),
    confirmJoin: vi.fn().mockResolvedValue(undefined),
  };
}

async function mount(api = stubApi(), props: Partial<SetupConnectScreen> = {}) {
  const mounted = await mountWidget<SetupConnectScreen>("setup-connect-screen", {
    api,
    ...props,
  });
  await vi.waitFor(() => expect(q(mounted.el, "[data-test=reading]")).toBeNull());
  return { ...mounted, api };
}

/** The buttons drawn, in order, by their `data-test` names. */
const buttons = (el: SetupConnectScreen) =>
  [...el.shadowRoot!.querySelectorAll("wt-button")].map((b) => b.getAttribute("data-test"));

const disabled = (el: SetupConnectScreen, button: string) =>
  q(el, `[data-test=${button}]`)!.hasAttribute("disabled");

function handles(el: SetupConnectScreen): (string | undefined)[] {
  const seen: (string | undefined)[] = [];
  el.addEventListener("join-handle", (e) =>
    seen.push((e as CustomEvent<{ handle?: string }>).detail.handle),
  );
  return seen;
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(reason: unknown): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
}

afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
  vi.useRealTimers();
});

describe("setup-connect-screen: the address", () => {
  it("asks only for the main box's address: no password, email or code field", async () => {
    const { el } = await mount();
    const fields = [...el.shadowRoot!.querySelectorAll("wt-input")].map((f) =>
      f.getAttribute("name"),
    );
    expect(fields).toEqual(["primaryUrl"]);
    expect(el.shadowRoot!.querySelector("[type=password]")).toBeNull();
    expect(text(el, "[data-test=join]")).toBe("Join");
  });

  it.each([
    [
      "en-GB",
      "This box joins the main box as a spare. It keeps an up-to-date copy of the restaurant's data and can take over if the main box fails.",
    ],
    ["es-ES", es["connect.intro"]],
    ["ca-ES-valencia", catalogues["ca-ES-valencia"]!["connect.intro"]],
  ] as const)(
    "says what joining does in one paragraph, with the address example as the field's placeholder (%s)",
    async (locale, intro) => {
      setLocale(locale);
      const { el } = await mount();
      expect(text(el, "[data-test=connect-intro]")).toBe(intro);
      const field = q(el, "[data-test=primaryUrl]")!;
      await (field as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
      const input = field.shadowRoot!.querySelector("input")!;
      expect(input.getAttribute("placeholder")).toBe("https://waitron.local");
      expect(input.matches(":placeholder-shown")).toBe(true);
    },
  );

  it("marks a blank address on Join and sends nothing", async () => {
    const { el, api } = await mount();
    await press(el, "join");
    expect(q(el, "[data-test=primaryUrl]")!.getAttribute("error")).toBe(EMPTY_REQUIRED);
    expect(q(el, "[data-test=primaryUrl]")!.hasAttribute("invalid")).toBe(true);
    expect(await bottomOf(el)).toBe("");
    expect(api.startJoin).not.toHaveBeenCalled();
  });

  it.each([
    [{ code: "mirror.primary_url_invalid" }],
    [{ code: "setup.request_invalid", params: { field: "primaryUrl" } }],
  ])("shows a refusal of the address under the field (%o)", async (refusal) => {
    const api = stubApi();
    api.startJoin.mockRejectedValue(refusal);
    const { el } = await mount(api);
    await type(el, "https://10.0.0.1");
    await press(el, "join");
    await vi.waitFor(() =>
      expect(q(el, "[data-test=primaryUrl]")!.getAttribute("error")).toMatch(/can't be used/),
    );
    expect(await bottomOf(el)).toBe("");
  });
});

describe("setup-connect-screen: the address as typed", () => {
  it.each([["waitron.local"], ["ftp://waitron.local/servers"]])(
    "sends an address that is not an http or https web address as typed (%s)",
    async (typed) => {
      const { el, api } = await mount();
      await type(el, typed);
      await press(el, "join");
      await vi.waitFor(() => expect(api.startJoin).toHaveBeenCalledWith(typed, undefined));
    },
  );

  it("presses Join when Enter is pressed in the address field", async () => {
    const { el, api } = await mount();
    const field = q(el, "[data-test=primaryUrl]") as HTMLElement & {
      updateComplete: Promise<unknown>;
    };
    await field.updateComplete;
    const input = field.shadowRoot!.querySelector("input")!;
    input.value = MAIN;
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await el.updateComplete;
    input.focus();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(text(el, "[data-test=code]")).toBe("482\u00a0913"));
    expect(api.startJoin).toHaveBeenCalledWith(MAIN, undefined);
  });

  it("puts back the address it opened with, unmarked, when the person discards their change", async () => {
    const { el, discard } = await mountWithLeave<SetupConnectScreen>("setup-connect-screen", {
      api: stubApi(),
    });
    await vi.waitFor(() => expect(q(el, "[data-test=primaryUrl]")).not.toBeNull());
    await press(el, "join");
    expect(q(el, "[data-test=primaryUrl]")!.hasAttribute("invalid")).toBe(true);
    await type(el, "https://typed.local");
    await discard();
    expect((q(el, "[data-test=primaryUrl]") as HTMLElement & { value: string }).value).toBe("");
    expect(q(el, "[data-test=primaryUrl]")!.hasAttribute("invalid")).toBe(false);
    expect(await bottomOf(el)).toBe("");
  });
});

const GENERIC = "Request unsuccessful, please try again.";

describe("setup-connect-screen: refusals whose details are missing or unreadable", () => {
  it.each<[{ code?: unknown; params?: Record<string, unknown> }, string]>([
    [{ code: "mirror.join_full", params: { limit: "recent" } }, GENERIC],
    [
      {
        code: "mirror.join_full",
        params: { limit: "recent", retryAt: "2026-11-23T10:00:00Z", max: 7 },
      },
      GENERIC,
    ],
    [
      { code: "mirror.join_full", params: { limit: "recent", retryAt: "", max: 7, minutes: 20 } },
      GENERIC,
    ],
    [{ code: "mirror.join_full", params: { limit: "listed", max: "4" } }, GENERIC],
    [
      { code: "mirror.join_full", params: { limit: "listed", max: 4 } },
      "4 other boxes are already asking to join the main box, which is the limit. Answer or dismiss them on the main box's Servers page, then try again.",
    ],
    [
      { code: "mirror.join_full", params: { limit: "address" } },
      "The main box has had too many requests from this box in the last minute. Wait a minute, then try again.",
    ],
    [
      {
        code: "mirror.join_full",
        params: { limit: "recent", retryAt: "soon", max: 7, minutes: 20 },
      },
      "The main box has had 7 requests to join in the last 20 minutes, which is the limit. That includes requests that have already ended. Try again after soon.",
    ],
    [
      { code: "mirror.clocks_apart", params: { primaryAt: "noon", standbyAt: "half past" } },
      "This box couldn't join, because its clock and the main box's are 10 minutes or more apart (the main box reads noon, this box half past). Correct the clock that is wrong, then try again.",
    ],
    [{ code: 409 }, GENERIC],
  ])("%o", async (refusal, words) => {
    const api = stubApi();
    api.startJoin.mockRejectedValue(refusal);
    const { el } = await mount(api);
    await type(el, MAIN);
    await press(el, "join");
    await vi.waitFor(async () => expect(await bottomOf(el)).toBe(words));
  });
});

describe("setup-connect-screen: waiting", () => {
  it("joins the origin of the typed address and shows a link to the main box's Servers page, the code and the time left", async () => {
    const { el, api } = await mount();
    const seen = handles(el);
    await type(el, `${MAIN}/dashboard?x=1`);
    await press(el, "join");
    await vi.waitFor(() => expect(text(el, "[data-test=code]")).toBe("482\u00a0913"));
    expect(api.startJoin).toHaveBeenCalledWith(MAIN, undefined);
    expect(seen).toEqual(["h1"]);
    expect(text(el, "[data-test=state]").replace(/\s+/g, " ")).toBe(OPEN_MAIN);
    expect(text(el, "[data-test=question]")).toBe("Does the main box show this code?");
    const link = q(el, "[data-test=state] a[data-test=servers-page]")!;
    expect(link.getAttribute("href")).toBe(`${MAIN}/servers`);
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(link.textContent!.trim()).toBe("Open the Servers page on the main box");
    expect(q(el, "[data-test=addresses]")).toBeNull();
    expect(q(el, "[data-test=main]")).toBeNull();
    expect(el.shadowRoot!.textContent).not.toMatch(/Main box:/);
    expect(text(el, "[data-test=time-left]")).toBe("Time left: 15 min");
    expect(buttons(el)).toEqual(["no", "yes"]);
    expect(text(el, "[data-test=no]")).toBe("No");
    expect(text(el, "[data-test=yes]")).toBe("Join");
    expect(q(el, "[data-test=no]")!.getAttribute("variant")).toBe("secondary");
    expect(q(el, "[data-test=yes]")!.getAttribute("variant")).toBe("primary");
    expect(el.shadowRoot!.querySelector("wt-input")).toBeNull();
  });

  it("shows the instruction without a link when the main box's address is not a web address", async () => {
    // serversPageOf answers undefined for an address with no http: or https: scheme.
    const { el } = await mount(stubApi({ ...WAITING, primaryUrl: "waitron.local" }), {
      handle: "h1",
    });
    await vi.waitFor(() => expect(text(el, "[data-test=code]")).toBe("482\u00a0913"));
    expect(q(el, "[data-test=state] a")).toBeNull();
    expect(text(el, "[data-test=state]").replace(/\s+/g, " ")).toBe(OPEN_MAIN);
  });

  it("shows the instruction without a link when the main box's address is a web address of another kind", async () => {
    const { el } = await mount(stubApi({ ...WAITING, primaryUrl: "ftp://waitron.local" }), {
      handle: "h1",
    });
    await vi.waitFor(() => expect(text(el, "[data-test=code]")).toBe("482\u00a0913"));
    expect(q(el, "[data-test=state] a")).toBeNull();
  });

  it("reads the join with this tab's handle on opening, and shows its waiting code", async () => {
    const { el, api } = await mount(stubApi(WAITING), { handle: "h1" });
    expect(api.joinState).toHaveBeenCalledWith("h1");
    expect(text(el, "[data-test=code]")).toBe("482\u00a0913");
  });

  it("never draws a code without the handle, even when an answer carries one", async () => {
    for (const state of [WAITING, APPROVED]) {
      const { el } = await mount(stubApi(state));
      expect(el.shadowRoot!.textContent).not.toMatch(/482/);
      expect(text(el, "[data-test=state]")).toMatch(/^This box started joining from another page/);
      cleanupWidgets();
    }
  });

  it.each([[null], [""]])(
    "counts only a non-empty string as a handle (%o): no code is drawn and the read names none",
    async (handle) => {
      const { el, api } = await mount(stubApi(WAITING), {
        handle: handle as unknown as string,
      });
      expect(api.joinState).toHaveBeenCalledWith(undefined);
      expect(el.shadowRoot!.textContent).not.toMatch(/482/);
      expect(text(el, "[data-test=state]")).toMatch(/^This box started joining from another page/);
    },
  );

  it("keeps the time left moving while its reads fail", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "performance"] });
    const api = stubApi({ ...WAITING, timeLeftMs: 3 * 60_000 });
    const { el } = await mount(api, { handle: "h1" });
    expect(text(el, "[data-test=time-left]")).toBe("Time left: 3 min");
    api.joinState.mockRejectedValue({ code: "server.internal" });
    await vi.advanceTimersByTimeAsync(2 * 60_000 + 1_000);
    await el.updateComplete;
    expect(text(el, "[data-test=time-left]")).toBe("Time left: 1 min");
  });

  it("counts the time left from this box's answer, whatever the browser's clock says", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 8 * 60_000 });
    const { el } = await mount(stubApi({ ...WAITING, timeLeftMs: 15 * 60_000 }), { handle: "h1" });
    expect(text(el, "[data-test=time-left]")).toBe("Time left: 15 min");
  });

  it("treats a reopened tab's address, filled in by its read, as unchanged", async () => {
    const api = stubApi(WAITING);
    const { el, host } = await mountWithLeave<SetupConnectScreen>("setup-connect-screen", {
      api,
      handle: "h1",
    });
    await vi.waitFor(() => expect(q(el, "[data-test=code]")).not.toBeNull());
    await el.updateComplete;
    const shell = host.querySelector("setup-test-leave-shell") as HTMLElement & {
      leave: { coordinator: { isDirty(scopes?: readonly object[]): boolean } };
    };
    expect(shell.leave.coordinator.isDirty([el])).toBe(false);
  });

  it("reads the join every 2 seconds while it waits, but never while its own start is still waiting", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const api = stubApi(WAITING);
    api.joinState
      .mockResolvedValueOnce(WAITING)
      .mockResolvedValue({ state: "ended", reason: "dismissed" });
    let finishStart!: (answer: JoinStarted) => void;
    api.startJoin.mockReturnValue(new Promise((resolve) => (finishStart = resolve)));
    const { el } = await mount(api, { handle: "h0" });
    expect(api.joinState.mock.calls).toEqual([["h0"]]);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(api.joinState.mock.calls).toEqual([["h0"], ["h0"]]);
    await press(el, "start-again");
    await vi.waitFor(() => expect(api.startJoin).toHaveBeenCalled());
    await vi.advanceTimersByTimeAsync(10_000);
    expect(api.joinState).toHaveBeenCalledTimes(2);
    finishStart({ ...STARTED, handle: "h2" });
    await vi.waitFor(() => expect(text(el, "[data-test=code]")).toBe("482\u00a0913"));
    await vi.advanceTimersByTimeAsync(2_000);
    expect(api.joinState.mock.calls.at(-1)).toEqual(["h2"]);
  });
});

describe("setup-connect-screen: Start again", () => {
  it("cancels with the handle, forgets it, and asks the same main box for a new code", async () => {
    const api = stubApi(WAITING);
    api.startJoin.mockResolvedValue({ ...STARTED, code: "105377", handle: "h2" });
    const { el } = await mount(api, { handle: "h1" });
    const seen = handles(el);
    api.joinState.mockResolvedValue({ state: "ended", reason: "dismissed" });
    await vi.waitFor(() => expect(q(el, "[data-test=start-again]")).not.toBeNull(), {
      timeout: 5_000,
    });
    await press(el, "start-again");
    await vi.waitFor(() => expect(text(el, "[data-test=code]")).toBe("105\u00a0377"));
    expect(api.cancelJoin).toHaveBeenCalledWith("h1");
    expect(api.startJoin).toHaveBeenCalledWith(MAIN, undefined);
    expect(seen).toEqual([undefined, "h2"]);
  });

  it("shows the full-list refusal, Servers link and same-box retry after reload", async () => {
    const api = stubApi({ state: "ended", reason: "membership_full", primaryUrl: MAIN });
    api.startJoin.mockResolvedValue({ ...STARTED, code: "105377", handle: "h2" });
    const { el } = await mount(api, { handle: "h1" });

    expect(text(el, "[data-test=state]").replace(/\s+/g, " ")).toBe(
      "The main box's list of boxes is full, so this box couldn't join. On the main box's Servers page, choose Clear from list for a box that was removed, then press Start again here. Open the Servers page on the main box",
    );
    expect(q(el, "[data-test=state] a[data-test=servers-page]")?.getAttribute("href")).toBe(
      `${MAIN}/servers`,
    );
    await press(el, "start-again");
    await vi.waitFor(() => expect(text(el, "[data-test=code]")).toBe("105\u00a0377"));
    expect(api.startJoin).toHaveBeenCalledWith(MAIN, undefined);
  });

  it("returns to the address when it does not know the main box", async () => {
    const { el, api } = await mount(stubApi({ state: "elsewhere" }));
    await press(el, "start-again");
    await vi.waitFor(() => expect(q(el, "[data-test=primaryUrl]")).not.toBeNull());
    expect(api.cancelJoin).toHaveBeenCalledWith(undefined);
    expect(api.startJoin).not.toHaveBeenCalled();
  });

  it("shows join_in_use's words when the other page still holds the join, and stays put", async () => {
    const api = stubApi({ state: "elsewhere" });
    api.cancelJoin.mockRejectedValue({ code: "mirror.join_in_use" });
    const { el } = await mount(api);
    await press(el, "start-again");
    await vi.waitFor(async () =>
      expect(await bottomOf(el)).toBe(
        "This box is already joining from another page or device. Continue there, or press Start again to begin here.",
      ),
    );
    expect(text(el, "[data-test=state]")).toMatch(/^This box started joining from another page/);
  });
});

describe("setup-connect-screen: the main box's join limits", () => {
  it("fills in the limits the main box sends, in Spanish too", async () => {
    expect(es["connect.refusal.join_full_listed"]).toContain("{max}");
    expect(es["connect.refusal.join_full_recent"]).toContain("{minutes}");
    setLocale("es-ES");
    vi.setSystemTime(new Date(2026, 10, 21, 10));
    const api = stubApi();
    api.startJoin
      .mockRejectedValueOnce({
        code: "mirror.join_full",
        params: { limit: "listed", retryAt: "2026-11-21T10:15:00.000Z", max: 4, minutes: 20 },
      })
      .mockRejectedValueOnce({
        code: "mirror.join_full",
        params: { limit: "recent", retryAt: RETRY_AT, max: 7, minutes: 20 },
      });
    const { el } = await mount(api);
    await type(el, MAIN);
    await press(el, "join");
    await vi.waitFor(async () =>
      expect(await bottomOf(el)).toBe(es["connect.refusal.join_full_listed"].replace("{max}", "4")),
    );
    await press(el, "join");
    const recent = es["connect.refusal.join_full_recent"]
      .replace("{max}", "7")
      .replace("{minutes}", "20")
      .replace("{retryAt}", "21 nov 2026 10:15");
    await vi.waitFor(async () => expect(await bottomOf(el)).toBe(recent));
  });
});

describe("setup-connect-screen: Spanish join refusals", () => {
  it.each([
    [
      "mirror.join_full",
      { limit: "recent", retryAt: "soon", max: 7, minutes: 20 },
      "Incluye las solicitudes que ya han terminado.",
    ],
    ["mirror.join_in_use", undefined, es["connect.refusal.join_in_use"]],
  ] as const)("shows the Spanish refusal for %s", async (code, params, words) => {
    setLocale("es-ES");
    const api = stubApi();
    api.startJoin.mockRejectedValue({ code, params });
    const { el } = await mount(api);
    await type(el, MAIN);
    await press(el, "join");
    await vi.waitFor(async () => expect(await bottomOf(el)).toContain(words));
  });

  it("explains a refused Finish joining when the join belongs to another page", async () => {
    setLocale("es-ES");
    const { el } = await mount(stubApi(APPROVED), { handle: "h1" });
    el.refusal = { code: "mirror.join_handle_invalid" };
    await vi.waitFor(async () =>
      expect(await bottomOf(el)).toBe(es["connect.refusal.join_handle_invalid"]),
    );
  });
});

describe("setup-connect-screen: No", () => {
  it("ends the request with the handle, forgets it, and stops at the address without asking again", async () => {
    const api = stubApi(WAITING);
    const { el } = await mount(api, { handle: "h1" });
    const seen = handles(el);
    await press(el, "no");
    await vi.waitFor(() => expect(q(el, "[data-test=primaryUrl]")).not.toBeNull());
    expect(api.cancelJoin).toHaveBeenCalledExactlyOnceWith("h1");
    expect(seen).toEqual([undefined]);
    expect((q(el, "[data-test=primaryUrl]") as HTMLElement & { value: string }).value).toBe(MAIN);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(api.startJoin).not.toHaveBeenCalled();
    expect(buttons(el)).toEqual(["back", "join"]);
  });

  it.each([
    ["mirror.join_in_use", WAITING],
    ["mirror.join_in_use", CONFIRMED],
  ] as const)(
    "reads the join again, showing no words naming Start again over No, when No is refused with %s",
    async (code, state) => {
      const api = stubApi(state);
      api.cancelJoin.mockRejectedValue({ code });
      const { el } = await mount(api, { handle: "h1" });
      api.joinState.mockResolvedValue({ state: "replaced" });
      await press(el, "no");
      await vi.waitFor(() =>
        expect(text(el, "[data-test=state]")).toBe(
          "This page no longer has this join. It may have been ended or replaced from another page or device, or this box may have restarted. Press Start again to get a new join code.",
        ),
      );
      expect(await bottomOf(el)).toBe("");
      expect(buttons(el)).toEqual(["back", "start-again"]);
    },
  );

  it("ends the request after this box's Join too", async () => {
    const api = stubApi(CONFIRMED);
    const { el } = await mount(api, { handle: "h1" });
    expect(buttons(el)).toEqual(["no"]);
    await press(el, "no");
    await vi.waitFor(() => expect(q(el, "[data-test=primaryUrl]")).not.toBeNull());
    expect(api.cancelJoin).toHaveBeenCalledExactlyOnceWith("h1");
    expect(api.startJoin).not.toHaveBeenCalled();
  });

  it.each([
    [
      "en-GB",
      "The main box has already started adding this box, so this join can't be cancelled here now. Wait for this page to show the result. If this box then appears on the main box's Servers page, choose Remove from venue there.",
    ],
    ["es-ES", es["connect.refusal.join_approving"]],
  ])(
    "says so in %s when the main box is already adding this box, keeps the code and goes on reading",
    async (locale, words) => {
      setLocale(locale as "en-GB" | "es-ES");
      const api = stubApi(CONFIRMED);
      api.cancelJoin.mockRejectedValue({ code: "mirror.join_approving" });
      const { el } = await mount(api, { handle: "h1" });
      const finished = vi.fn();
      el.addEventListener("join-finish-requested", finished);
      await press(el, "no");
      await vi.waitFor(async () => expect(await bottomOf(el)).toBe(words));
      expect(text(el, "[data-test=code]")).toBe("482 913");
      api.joinState.mockResolvedValue(APPROVED);
      await vi.waitFor(() => expect(finished).toHaveBeenCalledOnce(), { timeout: 5_000 });
    },
  );
});

describe("setup-connect-screen: Join on the code", () => {
  it("sends this box's Join with the handle, then asks for Add as spare on the main box", async () => {
    const api = stubApi(WAITING);
    const { el } = await mount(api, { handle: "h1" });
    api.joinState.mockResolvedValue(CONFIRMED);
    await press(el, "yes");
    await vi.waitFor(() =>
      expect(text(el, "[data-test=question]")).toBe("Now choose Add as spare on the main box."),
    );
    expect(api.confirmJoin).toHaveBeenCalledExactlyOnceWith("h1");
    expect(text(el, "[data-test=code]")).toBe("482 913");
    expect(text(el, "[data-test=time-left]")).toBe("Time left: 15 min");
    expect(q(el, "[data-test=servers-page]")).not.toBeNull();
    expect(buttons(el)).toEqual(["no"]);
    expect(await bottomOf(el)).toBe("");
  });

  it("shows Join working and No unavailable while the Join is out, and sends it once", async () => {
    const api = stubApi(WAITING);
    let answer!: () => void;
    api.confirmJoin.mockReturnValue(new Promise<void>((resolve) => (answer = resolve)));
    const { el } = await mount(api, { handle: "h1" });
    q(el, "[data-test=yes]")!.click();
    q(el, "[data-test=yes]")!.click();
    await el.updateComplete;
    expect(api.confirmJoin).toHaveBeenCalledOnce();
    expect((q(el, "[data-test=yes]") as HTMLElement & { loading: boolean }).loading).toBe(true);
    expect(disabled(el, "no")).toBe(true);
    api.joinState.mockResolvedValue(CONFIRMED);
    answer();
    await vi.waitFor(() => expect(buttons(el)).toEqual(["no"]));
    expect(disabled(el, "no")).toBe(false);
  });

  it("shows a refused Join in the bottom message, naming no address field, and offers it again", async () => {
    const api = stubApi(WAITING);
    api.confirmJoin.mockRejectedValueOnce({ code: "mirror.bundle_fetch_failed" });
    const { el } = await mount(api, { handle: "h1" });
    await press(el, "yes");
    await vi.waitFor(async () =>
      expect(await bottomOf(el)).toBe(
        "This box didn't get a usable reply from the main box after you pressed Join. Ensure that both boxes are online and can talk to each other, then press Join again.",
      ),
    );
    setLocale("es-ES");
    await vi.waitFor(async () =>
      expect(await bottomOf(el)).toBe(es["connect.confirm.bundle_fetch_failed"]),
    );
    setLocale("en-GB");
    await el.updateComplete;
    expect(buttons(el)).toEqual(["no", "yes"]);
    expect(disabled(el, "yes")).toBe(false);
    await press(el, "yes");
    await vi.waitFor(() => expect(api.confirmJoin).toHaveBeenCalledTimes(2));
    await vi.waitFor(async () => expect(await bottomOf(el)).toBe(""));
  });

  it.each(["mirror.join_in_use"])(
    "reads the join again, showing no words naming Start again over No and Join, when Join is refused with %s",
    async (code) => {
      const api = stubApi(WAITING);
      api.confirmJoin.mockRejectedValue({ code });
      const { el } = await mount(api, { handle: "h1" });
      api.joinState.mockResolvedValue({ state: "replaced" });
      await press(el, "yes");
      await vi.waitFor(() =>
        expect(text(el, "[data-test=state]")).toBe(
          "This page no longer has this join. It may have been ended or replaced from another page or device, or this box may have restarted. Press Start again to get a new join code.",
        ),
      );
      expect(await bottomOf(el)).toBe("");
      expect(buttons(el)).toEqual(["back", "start-again"]);
    },
  );

  it("reads the join again, showing no error, when the request is no longer waiting", async () => {
    const api = stubApi(WAITING);
    api.confirmJoin.mockRejectedValue({
      code: "setup.request_invalid",
      params: { field: "join" },
    });
    const { el } = await mount(api, { handle: "h1" });
    api.joinState.mockResolvedValue({ state: "ended", reason: "dismissed" });
    await press(el, "yes");
    await vi.waitFor(() =>
      expect(text(el, "[data-test=state]")).toMatch(/dismissed the request or pressed No/),
    );
    expect(await bottomOf(el)).toBe("");
  });
});

describe("setup-connect-screen: added by the main box", () => {
  it("hands Finish joining to the shell by itself, once, however often the join is read", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const api = stubApi(WAITING);
    const { el } = await mount(api, { handle: "h1" });
    const finished = vi.fn();
    el.addEventListener("join-finish-requested", finished);
    api.joinState.mockResolvedValue(APPROVED);
    await vi.advanceTimersByTimeAsync(2_000);
    await el.updateComplete;
    expect(finished).toHaveBeenCalledOnce();
    expect(el.finishing).toBe(true);
    expect(text(el, "[data-test=state]")).toBe(
      "The main box added this box. This box is finishing joining…",
    );
    await vi.advanceTimersByTimeAsync(6_000);
    el.requestUpdate();
    await el.updateComplete;
    expect(api.joinState.mock.calls.length).toBeGreaterThanOrEqual(4);
    expect(finished).toHaveBeenCalledOnce();
    expect(q(el, "[data-test=finish]")).toBeNull();
    expect(disabled(el, "start-again")).toBe(true);
    expect(disabled(el, "back")).toBe(true);
  });

  it("does not hand it on again when a refusal comes back, but offers Try again, which does", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const { el, api } = await mount(stubApi(APPROVED), { handle: "h1" });
    const finished = vi.fn();
    el.addEventListener("join-finish-requested", finished);
    el.errorMessage = "The shell's words.";
    el.refusal = { code: "mirror.vault_not_empty" };
    await el.updateComplete;
    await vi.advanceTimersByTimeAsync(6_000);
    await el.updateComplete;
    expect(api.joinState.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(finished).not.toHaveBeenCalled();
    expect(el.finishing).toBe(false);
    expect(text(el, "[data-test=state]")).toBe("The main box added this box.");
    expect(await bottomOf(el)).toBe("The shell's words.");
    expect(text(el, "[data-test=finish]")).toBe("Try again");
    expect(disabled(el, "back")).toBe(false);
    q(el, "[data-test=finish]")!.click();
    q(el, "[data-test=finish]")!.click();
    await el.updateComplete;
    expect(finished).toHaveBeenCalledOnce();
    expect(el.finishing).toBe(true);
    expect((q(el, "[data-test=finish]") as HTMLElement & { loading: boolean }).loading).toBe(true);
  });

  it("does not hand it on by itself when mounted with a refusal the shell routed back", async () => {
    const finished = vi.fn();
    document.addEventListener("join-finish-requested", finished);
    try {
      const { el } = await mount(stubApi(APPROVED), {
        handle: "h1",
        refusal: { code: "mirror.vault_not_empty" },
      });
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(finished).not.toHaveBeenCalled();
      expect(q(el, "[data-test=finish]")).not.toBeNull();
    } finally {
      document.removeEventListener("join-finish-requested", finished);
    }
  });

  it("hands Finish joining on again for a new join, which has a new handle", async () => {
    const api = stubApi(WAITING);
    const { el } = await mount(api, { handle: "h1" });
    const finished = vi.fn();
    el.addEventListener("join-finish-requested", finished);
    api.joinState.mockResolvedValue(APPROVED);
    await vi.waitFor(() => expect(finished).toHaveBeenCalledOnce(), { timeout: 5_000 });
    el.refusal = { code: "mirror.bundle_fetch_failed" };
    await el.updateComplete;
    api.joinState.mockResolvedValue({ state: "ended", reason: "stopped" });
    await vi.waitFor(
      () => expect(text(el, "[data-test=state]")).toMatch(/couldn't finish adding this box/),
      {
        timeout: 5_000,
      },
    );
    api.startJoin.mockResolvedValue({ ...STARTED, handle: "h2" });
    await press(el, "start-again");
    await vi.waitFor(() => expect(q(el, "[data-test=code]")).not.toBeNull());
    expect(api.startJoin).toHaveBeenCalledWith(MAIN, undefined);
    api.joinState.mockResolvedValue(APPROVED);
    await vi.waitFor(() => expect(finished).toHaveBeenCalledTimes(2), { timeout: 5_000 });
  });

  it("reads the join again, showing no error, when Finish joining finds it no longer approved", async () => {
    const api = stubApi(APPROVED);
    const { el } = await mount(api, { handle: "h1" });
    api.joinState.mockResolvedValue({ state: "ended", reason: "dismissed" });
    el.errorMessage = "The server rejected the details.";
    el.refusal = { code: "setup.request_invalid", params: { field: "join" } };
    await vi.waitFor(() =>
      expect(text(el, "[data-test=state]")).toMatch(/dismissed the request or pressed No/),
    );
    expect(await bottomOf(el)).toBe("");
    expect(q(el, "[data-test=finish]")).toBeNull();
  });

  it("shows the generic words for a routed-back refusal that comes with no words", async () => {
    const { el } = await mount(stubApi(APPROVED), { handle: "h1" });
    el.refusal = { code: "mirror.vault_not_empty" };
    await vi.waitFor(async () =>
      expect(await bottomOf(el)).toBe("Request unsuccessful, please try again."),
    );
  });

  it.each([
    [
      { code: "mirror.join_handle_invalid" },
      "This page no longer has this join, so this page can't finish it. If you continued on another page or device, finish there. Otherwise, start the join again.",
    ],
    [{ code: "mirror.vault_not_empty" }, "The shell's words."],
  ])("shows a refusal of Finish joining in the bottom message (%o)", async (refusal, words) => {
    const { el } = await mount(stubApi(APPROVED), { handle: "h1" });
    el.errorMessage = "The shell's words.";
    el.refusal = refusal;
    await vi.waitFor(async () => expect(await bottomOf(el)).toBe(words));
  });

  it("shows Start again when Finish joining cannot check the main box's copy", async () => {
    const { el } = await mount(stubApi(APPROVED), { handle: "h1" });
    el.refusal = { code: "mirror.bundle_fetch_failed" };
    await vi.waitFor(async () =>
      expect(await bottomOf(el)).toBe(
        "This box couldn't get a copy of the venue's data from the main box that passed its checks, so nothing was installed. Ensure that both boxes are online and can talk to each other, then press Try again.",
      ),
    );
    expect(q(el, "[data-test=start-again]")).not.toBeNull();
    setLocale("es-ES");
    await vi.waitFor(async () =>
      expect(await bottomOf(el)).toBe(es["connect.finish.bundle_fetch_failed"]),
    );
  });
});

describe("setup-connect-screen: the words of every state", () => {
  it.each<[JoinState, string]>([
    [
      { state: "elsewhere" },
      "This box started joining from another page or device, so this page can't show the join code. Continue there, or press Start again to begin here.",
    ],
    [
      { state: "replaced" },
      `This page no longer has this join. It may have been ended or replaced from another page or device, or this box may have restarted. Press Start again to get a new join code.`,
    ],
    [
      { state: "ended", reason: "dismissed" },
      "This join was refused on the main box: someone dismissed the request or pressed No. Press Start again to ask again.",
    ],
    [
      { state: "ended", reason: "replaced" },
      `This page no longer has this join. It may have been ended or replaced from another page or device, or this box may have restarted. Press Start again to get a new join code.`,
    ],
    [
      { state: "ended", reason: "cancelled" },
      `This join was cancelled, so this join code no longer works and no data was sent. Press Start again to get a new one.`,
    ],
    [
      { state: "ended", reason: "code_taken" },
      "Another box is already using this join code. Press Start again to get a new one.",
    ],
    [
      { state: "ended", reason: "invalid" },
      "The main box didn't accept a message from this box, so the main box ended this join. Press Start again to begin a new one.",
    ],
    [
      { state: "ended", reason: "stopped" },
      "The main box couldn't finish adding this box, so nothing was installed. On the main box's Servers page, choose Remove from venue if this box appears there, then press Start again here.",
    ],
    [
      { state: "ended", reason: "unknown" },
      `The main box ended this join, so this join code no longer works and no data was sent. Press Start again to get a new one.`,
    ],
    [
      { state: "failed", error: "mirror.join_invalid" },
      "The main box approved this box, but this box couldn't use the main box's reply, so nothing was installed. Press Start again to try again.",
    ],
    [
      { state: "failed", error: "mirror.join_not_found" },
      "The main box no longer has this box's request, because it expired or ended, or the main box restarted. Press Start again to send a new one.",
    ],
    [
      { state: "failed", error: "mirror.join_code_taken" },
      `This join stopped, so this join code no longer works and no data was sent. Press Start again to get a new one.`,
    ],
    [
      { state: "failed", error: "server.internal" },
      `This join stopped, so this join code no longer works and no data was sent. Press Start again to get a new one.`,
    ],
  ])("%o", async (state, words) => {
    const { el } = await mount(stubApi(state), { handle: "h1" });
    expect(text(el, "[data-test=state]")).toBe(words);
    expect(q(el, "[data-test=code]")).toBeNull();
    expect(q(el, "[data-test=finish]")).toBeNull();
    expect(q(el, "[data-test=start-again]")).not.toBeNull();
  });
});

const RETRY_AT = new Date(2026, 10, 21, 10, 15).toISOString();
const PRIMARY_AT = new Date(2026, 10, 21, 10).toISOString();
const STANDBY_AT = new Date(2026, 10, 21, 10, 30).toISOString();

const JOIN_ONLY = ["back", "join"];
const START_AGAIN_TOO = ["back", "start-again", "join"];

describe("setup-connect-screen: the words of every refusal of Join", () => {
  it.each<[{ code: string; params?: Record<string, unknown> }, string, string[]]>([
    [
      { code: "mirror.join_address_mismatch" },
      "The main box received this box's request from a network address that isn't this box's, so another device may be passing on its traffic. Connect both boxes directly to the venue's network, then try again.",
      JOIN_ONLY,
    ],
    [
      { code: "mirror.join_invalid" },
      "This join couldn't continue, because one box didn't accept a message from the other box. Try again.",
      JOIN_ONLY,
    ],
    [
      { code: "mirror.standby_invalid" },
      "This join couldn't continue, because one box didn't accept a message from the other box. Try again.",
      JOIN_ONLY,
    ],
    [
      { code: "mirror.join_code_taken" },
      "Another box is already using this join code. Try again to get a new one.",
      JOIN_ONLY,
    ],
    [
      { code: "mirror.join_not_found" },
      "The main box no longer has this box's request, because it expired or ended, or the main box restarted. Start the join again.",
      JOIN_ONLY,
    ],
    [
      { code: "mirror.join_full", params: { limit: "address", retryAt: RETRY_AT } },
      "The main box has had too many requests from this box in the last minute. Wait a minute, then try again.",
      JOIN_ONLY,
    ],
    [
      { code: "mirror.join_full", params: { limit: "network", retryAt: RETRY_AT } },
      "The main box has had too many requests to join from this network in the last minute. Wait a minute, then try again.",
      JOIN_ONLY,
    ],
    [
      {
        code: "mirror.join_full",
        params: { limit: "listed", retryAt: RETRY_AT, max: 4, minutes: 20 },
      },
      "4 other boxes are already asking to join the main box, which is the limit. Answer or dismiss them on the main box's Servers page, then try again.",
      JOIN_ONLY,
    ],
    [
      {
        code: "mirror.join_full",
        params: { limit: "recent", retryAt: RETRY_AT, max: 7, minutes: 20 },
      },
      `The main box has had 7 requests to join in the last 20 minutes, which is the limit. That includes requests that have already ended. Try again after 21 Nov 2026 10:15.`,
      JOIN_ONLY,
    ],
    [
      { code: "mirror.join_waiting" },
      "This box is already asking to join, or is still ending its last request. Press Start again to end it and begin a new one.",
      START_AGAIN_TOO,
    ],
    [
      { code: "mirror.join_in_use" },
      "This box is already joining from another page or device. Continue there, or press Start again to begin here.",
      START_AGAIN_TOO,
    ],
    [
      { code: "mirror.bundle_fetch_failed" },
      "This box didn't get a usable reply from the main box at this address. Check the address, and ensure that both boxes are online and can talk to each other, then try again.",
      JOIN_ONLY,
    ],
    [
      { code: "mirror.clocks_apart", params: { primaryAt: PRIMARY_AT, standbyAt: STANDBY_AT } },
      `This box couldn't join, because its clock and the main box's are 10 minutes or more apart (the main box reads 21 Nov 2026 10:00, this box 21 Nov 2026 10:30). Correct the clock that is wrong, then try again.`,
      JOIN_ONLY,
    ],
    [
      { code: "mirror.standby_name_taken" },
      "This box chose a name that another box in this venue already uses, so nothing was changed. Start the join again: this box will choose another name.",
      JOIN_ONLY,
    ],
    [
      { code: "setup.connection_insecure" },
      "This page isn't using a secure connection, so this box can't join from it. Open this page at an address that starts with https://, then try again.",
      JOIN_ONLY,
    ],
    [
      { code: "setup.owner_required" },
      "This box refused this request, because it didn't come from the box's own page over a secure connection. Open this box's own address, starting with https://, then try again.",
      JOIN_ONLY,
    ],
    [
      { code: "setup.already_provisioning" },
      "This box is busy with another setup step, so this request wasn't carried out. Wait for that step to finish, then reload this page.",
      JOIN_ONLY,
    ],
    [
      { code: "setup.not_ready" },
      "This box isn't ready for this step yet. Wait a minute, then try again.",
      JOIN_ONLY,
    ],
    [
      { code: "setup.adopt_incomplete" },
      "An earlier join of this box stopped partway, so this box can't join until it's reset. Reload this page to reset it.",
      JOIN_ONLY,
    ],
    [{ code: "server.internal" }, "Request unsuccessful, please try again.", JOIN_ONLY],
  ])("%o", async (refusal, words, drawn) => {
    vi.setSystemTime(new Date(PRIMARY_AT));
    const api = stubApi();
    api.startJoin.mockRejectedValue(refusal);
    const { el } = await mount(api);
    await type(el, MAIN);
    await press(el, "join");
    await vi.waitFor(async () => expect(await bottomOf(el)).toBe(words));
    expect(q(el, "[data-test=primaryUrl]")!.hasAttribute("invalid")).toBe(false);
    expect(q(el, "[data-test=join]")!.hasAttribute("disabled")).toBe(false);
    expect(buttons(el)).toEqual(drawn);
  });

  it("Start again after a refusal cancels the held join and asks the same main box again", async () => {
    const api = stubApi();
    api.startJoin.mockRejectedValueOnce({ code: "mirror.join_in_use" });
    const { el } = await mount(api);
    const seen = handles(el);
    await type(el, MAIN);
    await press(el, "join");
    await vi.waitFor(() => expect(q(el, "[data-test=start-again]")).not.toBeNull());
    await press(el, "start-again");
    await vi.waitFor(() => expect(text(el, "[data-test=code]")).toBe("482\u00a0913"));
    expect(api.cancelJoin).toHaveBeenCalledWith(undefined);
    expect(api.startJoin.mock.calls).toEqual([
      [MAIN, undefined],
      [MAIN, undefined],
    ]);
    expect(seen).toEqual([undefined, "h1"]);
  });

  it("redraws a refusal in the new language when the language changes", async () => {
    const api = stubApi();
    api.startJoin.mockRejectedValue({ code: "mirror.join_waiting" });
    const { el } = await mount(api);
    await type(el, MAIN);
    await press(el, "join");
    await vi.waitFor(async () =>
      expect(await bottomOf(el)).toMatch(/^This box is already asking to join/),
    );
    setLocale("es-ES");
    await el.updateComplete;
    await vi.waitFor(async () =>
      expect(await bottomOf(el)).toBe(es["connect.refusal.join_waiting"]),
    );
    expect(text(el, "[data-test=start-again]")).toBe(es["connect.start_again"]);
  });
});

describe("setup-connect-screen: nothing leaves the screen while a request is out", () => {
  it("disables Back while Join's start is out, and enables it again once it answers", async () => {
    const api = stubApi();
    let answer!: (started: JoinStarted) => void;
    api.startJoin.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const { el } = await mount(api);
    await type(el, MAIN);
    expect(disabled(el, "back")).toBe(false);
    await press(el, "join");
    expect(disabled(el, "back")).toBe(true);
    answer(STARTED);
    await vi.waitFor(() => expect(q(el, "[data-test=code]")).not.toBeNull());
    expect(q(el, "[data-test=back]")).toBeNull();
  });

  it("disables Back while Start again's cancel is out", async () => {
    const api = stubApi({ state: "elsewhere" });
    let ended!: () => void;
    api.cancelJoin.mockReturnValue(new Promise<void>((resolve) => (ended = resolve)));
    const { el } = await mount(api);
    await press(el, "start-again");
    expect(disabled(el, "back")).toBe(true);
    ended();
    await vi.waitFor(() => expect(q(el, "[data-test=primaryUrl]")).not.toBeNull());
    expect(disabled(el, "back")).toBe(false);
  });
});

describe("setup-connect-screen: an answer that arrives after the screen moved on", () => {
  it("shows the address field when its first read fails, and reads no more without a handle", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const api = stubApi();
    api.joinState.mockRejectedValue({ code: "server.internal" });
    const { el } = await mount(api);
    expect(q(el, "[data-test=primaryUrl]")).not.toBeNull();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(api.joinState).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      "answers",
      (read: Deferred<JoinState>) => read.resolve({ state: "ended", reason: "cancelled" }),
    ],
    ["fails", (read: Deferred<JoinState>) => read.reject({ code: "server.internal" })],
  ] as const)(
    "keeps the new code when a read sent before No and a new Join %s afterwards",
    async (_, settle) => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      const api = stubApi(WAITING);
      api.startJoin.mockResolvedValue({ ...STARTED, code: "105377", handle: "h2" });
      const { el } = await mount(api, { handle: "h1" });
      const read = deferred<JoinState>();
      api.joinState.mockReturnValueOnce(read.promise).mockResolvedValue(WAITING);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(api.joinState).toHaveBeenCalledTimes(2);
      await press(el, "no");
      await vi.waitFor(() => expect(q(el, "[data-test=primaryUrl]")).not.toBeNull());
      await press(el, "join");
      await vi.waitFor(() => expect(text(el, "[data-test=code]")).toBe("105\u00a0377"));
      settle(read);
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
      expect(text(el, "[data-test=code]")).toBe("105\u00a0377");
      expect(q(el, "[data-test=state]")!.textContent).not.toMatch(/cancelled/);
    },
  );

  it("keeps reading when a first read sent before the screen was taken away and shown again fails, and shows the current read's answer", async () => {
    const older = deferred<JoinState>();
    const current = deferred<JoinState>();
    const api = stubApi();
    api.joinState.mockReturnValueOnce(older.promise).mockReturnValueOnce(current.promise);
    const { el, host } = await mountWidget<SetupConnectScreen>("setup-connect-screen", {
      api,
      handle: "h1",
    });
    el.remove();
    host.appendChild(el);
    await vi.waitFor(() => expect(api.joinState).toHaveBeenCalledTimes(2));
    older.reject({ code: "server.internal" });
    await older.promise.catch(() => {});
    await el.updateComplete;
    await expect.poll(() => q(el, "[data-test=reading] wt-placeholder")).not.toBeNull();
    expect(getComputedStyle(q(el, ".read-list-shapes")!).borderTopWidth).toBe("0px");
    expect(getComputedStyle(q(el, ".read-list-shapes")!).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(q(el, "[data-test=primaryUrl]")).toBeNull();
    expect(await bottomOf(el)).toBe("");
    current.resolve(WAITING);
    await vi.waitFor(() => expect(text(el, "[data-test=code]")).toBe("482\u00a0913"));
    expect(q(el, "[data-test=reading]")).toBeNull();
  });

  it.each([
    ["answers", (start: Deferred<JoinStarted>) => start.resolve(STARTED)],
    [
      "is refused",
      (start: Deferred<JoinStarted>) => start.reject({ code: "mirror.join_not_found" }),
    ],
  ] as const)(
    "drops a Join whose start %s after the screen was taken away and shown again",
    async (_, settle) => {
      const api = stubApi();
      const start = deferred<JoinStarted>();
      api.startJoin.mockReturnValue(start.promise);
      const { el, host } = await mount(api);
      const seen = handles(el);
      await type(el, MAIN);
      await press(el, "join");
      el.remove();
      host.appendChild(el);
      await vi.waitFor(() => expect(api.joinState).toHaveBeenCalledTimes(2));
      await vi.waitFor(() => expect(q(el, "[data-test=primaryUrl]")).not.toBeNull());
      settle(start);
      await start.promise.catch(() => {});
      await el.updateComplete;
      expect(seen).toEqual([]);
      expect(q(el, "[data-test=code]")).toBeNull();
      expect(await bottomOf(el)).toBe("");
    },
  );

  it.each([
    ["ends", (cancel: Deferred<void>) => cancel.resolve()],
    ["is refused", (cancel: Deferred<void>) => cancel.reject({ code: "mirror.join_in_use" })],
  ] as const)(
    "drops a Start again whose cancel %s after the screen was taken away and shown again",
    async (_, settle) => {
      const api = stubApi({ state: "elsewhere" });
      const cancel = deferred<void>();
      api.cancelJoin.mockReturnValue(cancel.promise);
      const { el, host } = await mount(api);
      const seen = handles(el);
      await press(el, "start-again");
      el.remove();
      host.appendChild(el);
      await vi.waitFor(() => expect(api.joinState).toHaveBeenCalledTimes(2));
      settle(cancel);
      await cancel.promise.catch(() => {});
      await el.updateComplete;
      expect(seen).toEqual([]);
      expect(text(el, "[data-test=state]")).toMatch(/^This box started joining from another page/);
      expect(await bottomOf(el)).toBe("");
    },
  );

  it("shows the generic words when Join is refused with nothing at all", async () => {
    const api = stubApi();
    api.startJoin.mockRejectedValue(undefined);
    const { el } = await mount(api);
    await type(el, MAIN);
    await press(el, "join");
    await vi.waitFor(async () =>
      expect(await bottomOf(el)).toBe("Request unsuccessful, please try again."),
    );
  });
});

describe("setup-connect-screen in Spanish", () => {
  it("shows the waiting code and its lines in Spanish", async () => {
    setLocale("es-ES");
    const { el } = await mount(stubApi(WAITING), { handle: "h1" });
    expect(text(el, "h1")).toBe("Unirse al servidor principal");
    await vi.waitFor(() => expect(text(el, "[data-test=code]")).toBe("482\u00a0913"));
    expect(text(el, "[data-test=state]").replace(/\s+/g, " ")).toBe(
      `${es["connect.waiting.open_link"]}${es["connect.waiting.open_after"]}`,
    );
    expect(text(el, "[data-test=question]")).toBe(es["connect.waiting.lead"]);
    expect(text(el, "[data-test=servers-page]")).toBe(es["connect.waiting.open_link"]);
    expect(q(el, "[data-test=servers-page]")!.getAttribute("href")).toBe(`${MAIN}/servers`);
    expect(q(el, "[data-test=addresses]")).toBeNull();
    expect(q(el, "[data-test=main]")).toBeNull();
    expect(text(el, "[data-test=time-left]")).toBe("Tiempo restante: 15 min");
    expect(text(el, "[data-test=no]")).toBe("No");
    expect(text(el, "[data-test=yes]")).toBe("Unirse");
  });

  it("asks for Add as spare on the main box in Spanish once this box said Join", async () => {
    setLocale("es-ES");
    const { el } = await mount(stubApi(CONFIRMED), { handle: "h1" });
    expect(text(el, "[data-test=question]")).toBe(es["connect.waiting.confirmed"]);
  });
});

describe("setup-connect-screen: Back", () => {
  it("steps back to the role screen", async () => {
    const { el } = await mount();
    const goto = vi.fn();
    el.addEventListener("setup-goto", (e) => goto((e as CustomEvent).detail));
    await press(el, "back");
    expect(goto).toHaveBeenCalledWith({ screen: "role" });
  });

  it("steps back to the first page when the shell says the person came from there", async () => {
    const { el } = await mount(stubApi(), { backScreen: "mode" } as Partial<SetupConnectScreen>);
    const goto = vi.fn();
    el.addEventListener("setup-goto", (e) => goto((e as CustomEvent).detail));
    await press(el, "back");
    expect(goto).toHaveBeenCalledWith({ screen: "mode" });
  });
});
