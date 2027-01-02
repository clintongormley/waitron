import { browserTimeZone } from "@waitron/shared";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { page, userEvent } from "vitest/browser";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { codeMessage } from "../i18n/codes.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { catalanDiagnostics } from "../i18n/strings/diagnostics.js";
import type { DashboardApi } from "../api/client.js";
import type { DiagnosticsLine, DiagnosticsLog } from "../api/servers-api.js";
import { DiagnosticsScreen } from "./diagnostics-screen.js";

afterEach(cleanupWidgets);

const SEED: DiagnosticsLine[] = [
  { at: "2026-08-31T10:00:00Z", level: "info", event: "http.request", requestId: "r1" },
  {
    at: "2026-08-31T10:00:01Z",
    level: "error",
    event: "db.timeout",
    requestId: "a1b2-c3d4",
    reason: "Timed out",
  },
];

function stubApi(
  overrides: Partial<DashboardApi> = {},
  lines: DiagnosticsLine[] = SEED,
): DashboardApi {
  return {
    getSavedReports: vi.fn().mockResolvedValue([]),
    getRecentLogs: vi.fn().mockResolvedValue({
      lines: lines.filter((line) => line.level !== "info"),
      timeZone: "Asia/Tokyo",
      oldestScannedAt: lines[0]?.at ?? null,
    }),
    getVerbosity: vi.fn().mockResolvedValue({ level: "info", revertsAt: null }),
    setVerbosity: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  } as unknown as DashboardApi;
}

function deferredRead<T = DiagnosticsLog>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((finish, fail) => {
    resolve = finish;
    reject = fail;
  });
  return { promise, resolve, reject };
}

async function flush(el: DiagnosticsScreen): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

const q = (el: DiagnosticsScreen, sel: string) => el.shadowRoot!.querySelector<HTMLElement>(sel);
const errorKey = (el: DiagnosticsScreen): string | null =>
  (el as unknown as { errorKey: string | null }).errorKey;

describe("diagnostics-screen", () => {
  it.each([
    ["ca-ES", "Cerca al registre", "no coincideix amb la cerca"],
    ["ca-ES-valencia", "Busca en el registre", "no coincidix amb la busca"],
  ])("localises the log search and its empty result in %s", async (locale, search, noMatches) => {
    setLocale(locale);
    const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", {
      api: stubApi(),
    });
    await flush(el);
    const input = q(el, "wt-input[name=log-search]")!.shadowRoot!.querySelector("input")!;
    expect(input.placeholder).toBe(search);
    input.value = "outside this log";
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await el.updateComplete;
    expect(q(el, "[data-test=no-matches] .empty-read-message")?.textContent).toContain(noMatches);
  });

  it.each([
    [350, "en-GB"],
    [390, "en-GB"],
    [350, "es-ES"],
    [390, "es-ES"],
  ])("fits the log search at %i px in %s", async (width, locale) => {
    const viewport = [innerWidth, innerHeight] as const;
    const previousLocale = currentLocale();
    await page.viewport(width, 800);
    try {
      setLocale(locale);
      const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", {
        api: stubApi(),
      });
      const search = page.getByRole("searchbox", { name: t("diagnostics.filter.search") });
      const logging = q(el, "[data-test=raise-verbosity]")!;
      await expect.element(search).toBeVisible();
      await document.fonts.ready;
      const pause = q(el, "[data-test=toggle-pause]")!;
      const clear = q(el, "[data-test=clear]")!;
      expect(logging.nextElementSibling).toBe(pause);
      expect(pause.nextElementSibling).toBe(clear);
      await vi.waitFor(() => {
        const first = logging.getBoundingClientRect();
        const last = clear.getBoundingClientRect();
        if (last.top === first.top) expect(last.left).toBe(pause.getBoundingClientRect().right + 8);
        else
          for (const button of [logging, pause, clear])
            expect(button.clientWidth).toBe(logging.parentElement!.clientWidth);
      });
      const input = search.element() as HTMLInputElement;
      const style = getComputedStyle(input);
      const metrics = document.createElement("canvas").getContext("2d")!;
      metrics.font = style.font;
      const available =
        input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      expect(available).toBeGreaterThanOrEqual(metrics.measureText(input.placeholder).width);
      const { top } = input.getBoundingClientRect();
      await search.fill("timeout");
      await expect.element(page.getByRole("button", { name: t("search.clear") })).toBeVisible();
      expect(search.element().getBoundingClientRect().top).toBe(top);
      expect(el.shadowRoot!.querySelector("wt-input")!.shadowRoot!.activeElement).toBe(
        search.element(),
      );
    } finally {
      setLocale(previousLocale);
      await page.viewport(...viewport);
    }
  });

  it("polls recent logs on connect and renders lines", async () => {
    const api = stubApi();
    const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", { api });
    await flush(el);
    expect(api.getRecentLogs).toHaveBeenCalledWith(200, "warn");
    expect(api.getVerbosity).toHaveBeenCalled();
    const log = q(el, "[data-test=log]")!;
    expect(log.textContent).not.toContain("http.request");
    expect(log.textContent).toContain("db.timeout");
    expect(log.textContent).toContain("19:00:01");
    expect(log.textContent).toContain("reason=Timed out");
    expect(log.textContent).toContain("a1b2-c3d4");
    expect(el.shadowRoot!.querySelectorAll("h1").length).toBe(1);
  });

  it.each([
    ["en-GB", "Yesterday 19:00:01"],
    ["es-ES", "Ayer 19:00:01"],
  ])("dates yesterday's Tokyo log line in %s", async (locale, label) => {
    setLocale(locale);
    // Tokyo has crossed midnight and the UTC test browser has not.
    vi.setSystemTime(new Date("2026-08-31T16:00:00Z"));
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", {
      api: stubApi(),
    });
    await flush(el);
    expect(q(el, "li.lvl-error time")?.textContent).toBe(label);
  });

  it("requests all levels and searches visible details and request IDs", async () => {
    const response = { timeZone: "Asia/Tokyo", oldestScannedAt: SEED[0]!.at };
    const api = stubApi({
      getRecentLogs: vi
        .fn()
        .mockResolvedValueOnce({ ...response, lines: [SEED[1]] })
        .mockResolvedValue({ ...response, lines: SEED }),
    });
    const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", { api });
    await flush(el);
    const filter = q(el, "wt-combobox[name=log-level]");
    expect(filter).not.toBeNull();
    await chooseOption(filter!, "all");
    await vi.waitFor(() => {
      expect(api.getRecentLogs).toHaveBeenLastCalledWith(200, "all");
      expect(q(el, "[data-test=log]")?.textContent).toContain("http.request");
    });

    const search = q(el, "wt-input[name=log-search]")!.shadowRoot!.querySelector("input")!;
    for (const term of ["timed OUT", "b2-c3", "outside this log"]) {
      search.value = term;
      search.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      await el.updateComplete;
      if (term === "outside this log") {
        expect(q(el, "[data-test=no-matches]")).not.toBeNull();
      } else {
        const text = q(el, "[data-test=log]")?.textContent;
        expect(text).toContain("db.timeout");
        expect(text).not.toContain("http.request");
      }
    }
  });

  it("finds an accented log detail without accents", async () => {
    const api = stubApi({}, [{ ...SEED[1]!, reason: "Caf\u00e9" }]);
    const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", { api });
    await flush(el);
    const input = q(el, "wt-input[name=log-search]")!.shadowRoot!.querySelector("input")!;
    input.value = "cafe";
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await el.updateComplete;
    expect(q(el, "[data-test=log]")?.textContent ?? "").toContain("reason=Caf\u00e9");
  });

  it("keeps a late response for the old level out of the current log", async () => {
    const warning = deferredRead();
    const all = deferredRead();
    const getRecentLogs = vi.fn().mockReturnValueOnce(warning.promise).mockReturnValue(all.promise);
    const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", {
      api: stubApi({ getRecentLogs }),
    });
    await chooseOption(el.shadowRoot!.querySelector("wt-combobox")!, "all");

    const info = { timeZone: "Europe/Madrid", oldestScannedAt: SEED[0]!.at };
    warning.resolve({ ...info, lines: [SEED[1]!] });
    await vi.waitFor(() => expect(getRecentLogs).toHaveBeenLastCalledWith(200, "all"));
    await el.updateComplete;
    expect(el.shadowRoot!.textContent).not.toContain("db.timeout");

    all.resolve({ ...info, lines: SEED });
    await vi.waitFor(() => expect(q(el, "[data-test=log]")?.textContent).toContain("http.request"));
  });

  it("sets the log lines in the design system's monospace font", async () => {
    const { el, host } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", {
      api: stubApi(),
    });
    await flush(el);
    host.style.setProperty("--wt-font-family-mono", "serif");
    expect(getComputedStyle(q(el, "[data-test=log]")!).fontFamily).toBe("serif");
  });

  it("shows log loading shapes before an empty answer", async () => {
    const read = deferredRead();
    const api = stubApi({ getRecentLogs: vi.fn().mockReturnValue(read.promise) });
    const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", { api });
    await expect.poll(() => q(el, "wt-placeholder")?.checkVisibility()).toBe(true);
    expect(q(el, "[data-test=empty]")).toBeNull();
    expect(q(el, "h1")?.checkVisibility()).toBe(true);
    expect(q(el, "[name=log-search]")?.checkVisibility()).toBe(true);
    read.resolve({ timeZone: "UTC", oldestScannedAt: null, lines: [] });
    await flush(el);
    expect(q(el, "[data-test=empty]")?.closest("ol, [role=list]")).toBeNull();
    expect(q(el, "[data-test=empty]")?.checkVisibility()).toBe(true);
    expect(getComputedStyle(q(el, "[data-test=empty]")!).borderTopStyle).toBe("solid");
    expect(q(el, "[data-test=empty] .empty-read-message")?.textContent?.trim()).toBe(
      t("diagnostics.empty"),
    );
    expect(q(el, "wt-placeholder")).toBeNull();
    expect(q(el, "[data-test=log]")).toBeNull();
  });

  it("raising verbosity posts debug + a window, then refreshes", async () => {
    const api = stubApi();
    const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", { api });
    await flush(el);
    const before = (api.getRecentLogs as ReturnType<typeof vi.fn>).mock.calls.length;
    q(el, "[data-test=raise-verbosity]")!.click();
    await flush(el);
    expect(api.setVerbosity).toHaveBeenCalledWith("debug", expect.any(Number));
    // The raise refreshes, so the ring is re-pulled at least once more.
    expect((api.getRecentLogs as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(
      before,
    );
  });

  it("reports when detailed logging ends in the venue time zone", async () => {
    const api = stubApi({
      getVerbosity: vi
        .fn()
        .mockResolvedValue({ level: "debug", revertsAt: "2026-08-31T10:15:00Z" }),
    });
    const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", { api });
    await flush(el);
    const window = q(el, "[data-test=verbosity-window]");
    expect(window?.textContent).toContain("19:15");
  });

  it("does not render the verbosity banner while the level is the standing default", async () => {
    const api = stubApi();
    const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", { api });
    await flush(el);
    expect(q(el, "[data-test=verbosity-on]")).toBeNull();
  });

  it("clear empties the rendered rows locally", async () => {
    const api = stubApi();
    const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", { api });
    await flush(el);
    expect(q(el, "[data-test=log]")).not.toBeNull();
    q(el, "[data-test=clear]")!.click();
    await el.updateComplete;
    expect(q(el, "[data-test=log]")).toBeNull();
    expect(q(el, "[data-test=empty]")).not.toBeNull();
  });

  it("polls on the interval, pauses/resumes, and stops after disconnect (no leak)", async () => {
    vi.useFakeTimers();
    try {
      const api = stubApi();
      const { el, host } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", {
        api,
      });
      // Settle the immediate refresh fired from connectedCallback.
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
      const calls = () => (api.getRecentLogs as ReturnType<typeof vi.fn>).mock.calls.length;
      expect(calls()).toBe(1);

      // One interval tick re-polls.
      await vi.advanceTimersByTimeAsync(1500);
      expect(calls()).toBe(2);

      // Pausing freezes the tail: the interval still fires but skips the fetch.
      q(el, "[data-test=toggle-pause]")!.click();
      await el.updateComplete;
      await vi.advanceTimersByTimeAsync(1500 * 3);
      expect(calls()).toBe(2);

      // Resuming restarts the fetch on the next tick.
      q(el, "[data-test=toggle-pause]")!.click();
      await el.updateComplete;
      await vi.advanceTimersByTimeAsync(1500);
      expect(calls()).toBe(3);

      // Disconnect clears the interval, so no further polls fire.
      host.remove();
      await vi.advanceTimersByTimeAsync(1500 * 5);
      expect(calls()).toBe(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it("redraws a paused log at midnight without another read", async () => {
    const previousLocale = currentLocale();
    setLocale("en-GB");
    vi.useFakeTimers({
      toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"],
    });
    vi.setSystemTime(new Date(2026, 8, 30, 23, 59, 59));
    onTestFinished(() => {
      cleanupWidgets();
      vi.useRealTimers();
      setLocale(previousLocale);
    });
    const at = new Date(2026, 8, 30, 13, 9, 7).toISOString();
    const getRecentLogs = vi.fn().mockResolvedValue({
      lines: [{ at, level: "warn", event: "printer.retry" }],
      timeZone: browserTimeZone(),
      oldestScannedAt: null,
    });
    const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", {
      api: stubApi({ getRecentLogs }),
    });
    q(el, "[data-test=toggle-pause]")!.click();
    await el.updateComplete;
    const label = () => q(el, "[data-test=log] time")?.textContent;
    expect(label()).toBe("13:09:07");
    expect(getRecentLogs).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1500);
    await el.updateComplete;
    expect(label()).toBe("Yesterday 13:09:07");
    expect(getRecentLogs).toHaveBeenCalledTimes(1);
  });

  it("single-flights the poll: a tick while a refresh is in flight is skipped", async () => {
    vi.useFakeTimers();
    try {
      // The first getRecentLogs is DEFERRED (a promise we resolve by hand); later calls resolve at
      // once. So the connect refresh stays in flight until we release it.
      const first = deferredRead();
      const empty = { lines: [], timeZone: "Europe/Madrid", oldestScannedAt: null };
      const getRecentLogs = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue(empty);
      const api = stubApi({ getRecentLogs });
      await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", { api });
      await vi.advanceTimersByTimeAsync(0);
      const calls = () => getRecentLogs.mock.calls.length;
      // connectedCallback fired one refresh, now awaiting the deferred first response.
      expect(calls()).toBe(1);

      // Two ticks fire WHILE the first refresh is still in flight: both guarded, no new fetch.
      await vi.advanceTimersByTimeAsync(1500);
      await vi.advanceTimersByTimeAsync(1500);
      expect(calls()).toBe(1);

      // Release the first response; the guard clears once it settles.
      first.resolve(empty);
      await vi.advanceTimersByTimeAsync(0);

      // The next tick is now free to poll again.
      await vi.advanceTimersByTimeAsync(1500);
      expect(calls()).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("surfaces a rejected poll as a localised role=alert (never the raw code)", async () => {
    const api = stubApi({
      getRecentLogs: vi.fn().mockRejectedValue({ code: "management_session.required" }),
    });
    const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", { api });
    await flush(el);
    expect(q(el, "[data-first-read-failed]")).not.toBeNull();
    expect(q(el, ".form-message")).toBeNull();
    const banner = q(el, "[role=alert]")?.textContent;
    expect(banner).toContain(codeMessage("management_session.required", "es-ES"));
    expect(banner).not.toContain("management_session.required");
  });

  it.each([{ code: undefined }, { code: "connection.failed", status: 502 }])(
    "names the log when a poll is refused with %j",
    async (failure) => {
      const getVerbosity = vi
        .fn()
        .mockResolvedValueOnce({ level: "info", revertsAt: null })
        .mockRejectedValue(failure);
      const api = stubApi({ getVerbosity });
      const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", { api });
      await expect.poll(() => q(el, "[data-test=log]")).not.toBeNull();
      await expect.poll(() => q(el, "[data-first-read-retry]"), { timeout: 4000 }).not.toBeNull();
      await el.updateComplete;
      expect(q(el, ".filters + [data-first-read-failed] [role=alert]")?.textContent?.trim()).toBe(
        t("diagnostics.load_error"),
      );
      expect(q(el, "[data-test=log]")).not.toBeNull();
    },
  );

  it("names the log, with no error line, when the first read is rejected with no code", async () => {
    const api = stubApi({ getVerbosity: vi.fn().mockRejectedValue({}) });
    const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", { api });
    await flush(el);
    expect(el.shadowRoot!.querySelectorAll("[data-first-read-retry]")).toHaveLength(1);
    expect(q(el, "[data-first-read-failed] [role=alert]")?.textContent?.trim()).toBe(
      t("diagnostics.load_error"),
    );
    expect(q(el, ".form-message")).toBeNull();
  });

  it("surfaces a rejected raise as a localised role=alert", async () => {
    const api = stubApi({
      setVerbosity: vi.fn().mockRejectedValue({ code: "authorization.not_permitted" }),
    });
    const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", { api });
    await flush(el);
    q(el, "[data-test=raise-verbosity]")!.click();
    await flush(el);
    expect(errorKey(el)).toBe("authorization.not_permitted");
    const banner = q(el, "[role=alert]")?.textContent;
    expect(banner).toContain(codeMessage("authorization.not_permitted", "es-ES"));
  });
});

describe("diagnostics-screen verbosity and polling details", () => {
  it("shows debug verbosity without a revert window when no revert is pending", async () => {
    const api = stubApi({
      getVerbosity: vi.fn().mockResolvedValue({ level: "debug", revertsAt: null }),
    });
    const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", { api });
    await vi.waitFor(() => expect(q(el, "[data-test=verbosity-on]")).not.toBeNull());

    expect(q(el, "[data-test=verbosity-window]")).toBeNull();
  });

  it("takes the interval poll through the passive background client, and the first load through the active one", async () => {
    vi.useFakeTimers();
    try {
      const background = stubApi();
      const api = stubApi({ background } as Partial<DashboardApi>);
      await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", { api });
      await vi.advanceTimersByTimeAsync(0);
      expect(api.getRecentLogs).toHaveBeenCalledTimes(1);
      expect(background.getRecentLogs).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1500);

      expect(background.getRecentLogs).toHaveBeenCalledTimes(1);
      expect(background.getVerbosity).toHaveBeenCalledTimes(1);
      expect(api.getRecentLogs).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("diagnostics-screen messages across an outage", () => {
  it("takes away the first log shapes when the read fails behind a raise refusal", async () => {
    const read = deferredRead();
    const api = stubApi({
      getRecentLogs: vi.fn().mockReturnValue(read.promise),
      setVerbosity: vi.fn().mockRejectedValue({ code: "authorization.not_permitted" }),
    });
    const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", { api });
    await expect.poll(() => q(el, "wt-placeholder")?.checkVisibility()).toBe(true);
    q(el, "[data-test=raise-verbosity]")!.click();
    await flush(el);
    read.reject({ code: "connection.failed" });
    await flush(el);
    expect(q(el, "wt-placeholder")).toBeNull();
    expect(q(el, "[data-test=empty]")).toBeNull();
    expect(q(el, ".form-message")?.textContent).toBe(codeMessage("authorization.not_permitted"));
    expect(q(el, "[data-first-read-failed] [role=alert]")?.textContent?.trim()).toBe(
      readStateCopy(currentLocale()).unreachable,
    );
  });

  it("offers Try again when the first log read fails, and moves focus to the heading once it loads", async () => {
    const retried = deferredRead();
    const getRecentLogs = vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockReturnValueOnce(retried.promise);
    const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", {
      api: stubApi({ getRecentLogs }),
    });
    await expect.poll(() => q(el, "[data-first-read-retry]")).not.toBeNull();
    expect(q(el, "[data-first-read-failed] [role=alert]")?.textContent?.trim()).toBe(
      t("diagnostics.load_error"),
    );
    expect(q(el, ".form-message")).toBeNull();
    expect(q(el, "wt-placeholder")).toBeNull();
    q(el, "[data-first-read-retry]")!.focus();
    await userEvent.keyboard("{Enter}");
    expect(getRecentLogs).toHaveBeenCalledTimes(2);
    retried.resolve({ timeZone: "UTC", oldestScannedAt: null, lines: SEED });
    await expect.poll(() => q(el, "[data-test=log]")).not.toBeNull();
    expect(q(el, "[data-first-read-failed]")).toBeNull();
    await expect.poll(() => el.shadowRoot!.activeElement).toBe(q(el, "h1"));
  });

  it("moves focus to the heading when Try again is pressed during a poll that then loads the log", async () => {
    const held = deferredRead();
    const getRecentLogs = vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockReturnValueOnce(held.promise);
    const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", {
      api: stubApi({ getRecentLogs }),
    });
    await expect.poll(() => q(el, "[data-first-read-retry]")).not.toBeNull();
    await expect.poll(() => getRecentLogs.mock.calls.length, { timeout: 4000 }).toBe(2);
    q(el, "[data-first-read-retry]")!.focus();
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(getRecentLogs).toHaveBeenCalledTimes(2);
    held.resolve({ timeZone: "UTC", oldestScannedAt: null, lines: SEED });
    await expect.poll(() => q(el, "[data-test=log]")).not.toBeNull();
    await expect.poll(() => el.shadowRoot!.activeElement).toBe(q(el, "h1"));
  });

  it("leaves the screen undrawn while polls keep failing the same way", async () => {
    vi.useFakeTimers();
    try {
      const getRecentLogs = vi.fn().mockRejectedValue({ code: "server.internal" });
      const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", {
        api: stubApi({ getRecentLogs }),
      });
      await vi.advanceTimersByTimeAsync(0);
      await el.updateComplete;
      expect(q(el, "[data-first-read-failed]")).not.toBeNull();
      const render = vi.spyOn(el, "render");
      await vi.advanceTimersByTimeAsync(1500);
      await vi.advanceTimersByTimeAsync(1500);
      await el.updateComplete;
      expect(getRecentLogs).toHaveBeenCalledTimes(3);
      expect(render).not.toHaveBeenCalled();
      expect(q(el, "[data-first-read-failed]")).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps a raise's connection failure when the polls recover", async () => {
    vi.useFakeTimers();
    try {
      const getRecentLogs = vi
        .fn()
        .mockResolvedValueOnce({ lines: SEED })
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockResolvedValue({
          lines: [{ at: "2026-08-31T10:00:02Z", level: "info", event: "poll.recovered" }],
        });
      const api = stubApi({
        getRecentLogs,
        setVerbosity: vi.fn().mockRejectedValue({ code: "connection.failed" }),
      });
      const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", { api });
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(1500);
      await el.updateComplete;
      expect(q(el, "[data-first-read-failed] [role=alert]")?.textContent?.trim()).toBe(
        readStateCopy(currentLocale()).unreachable,
      );

      q(el, "[data-test=raise-verbosity]")!.click();
      await vi.advanceTimersByTimeAsync(0);
      expect(api.setVerbosity).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1500);
      await vi.advanceTimersByTimeAsync(1500);
      await el.updateComplete;

      expect(getRecentLogs).toHaveBeenCalledTimes(4);
      expect(el.shadowRoot!.textContent).toContain("poll.recovered");
      expect(q(el, "[role=alert]")?.textContent).toBe(codeMessage("connection.failed"));
    } finally {
      vi.useRealTimers();
    }
  });

  it("clears a failed raise's message when the next raise succeeds", async () => {
    const api = stubApi({
      setVerbosity: vi
        .fn()
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockResolvedValue(undefined),
    });
    const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", { api });
    await flush(el);
    q(el, "[data-test=raise-verbosity]")!.click();
    await vi.waitFor(() =>
      expect(q(el, "[role=alert]")?.textContent).toBe(codeMessage("connection.failed")),
    );
    q(el, "[data-test=raise-verbosity]")!.click();
    await vi.waitFor(() => expect(api.setVerbosity).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(q(el, "[role=alert]")).toBeNull();
  });
});

let previousLocale: string;
beforeEach(() => {
  previousLocale = currentLocale();
  setLocale("es-ES");
});
afterEach(() => setLocale(previousLocale));

it("draws an empty or unmatched log inside the frame the filled log draws, in English", async () => {
  setLocale("en");
  const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", {
    api: stubApi(),
  });
  await expect.poll(() => q(el, "[data-test=log]")).not.toBeNull();
  const frameOf = (node: HTMLElement) => {
    const style = getComputedStyle(node);
    return [
      style.borderTopStyle,
      style.borderTopWidth,
      style.borderTopColor,
      style.borderTopLeftRadius,
      style.backgroundColor,
    ];
  };
  const filled = frameOf(q(el, "[data-test=log]")!);
  expect(filled[0]).toBe("solid");
  const input = q(el, "wt-input[name=log-search]")!.shadowRoot!.querySelector("input")!;
  input.value = "outside this log";
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await el.updateComplete;
  const frame = q(el, "[data-test=no-matches]")!;
  expect(frameOf(frame)).toEqual(filled);
  const sentence = frame.querySelector<HTMLElement>(".empty-read-message")!;
  expect(sentence.textContent?.trim()).toBe("No log lines match.");
  const outer = frame.getBoundingClientRect();
  const inner = sentence.getBoundingClientRect();
  expect(inner.top).toBeGreaterThan(outer.top);
  expect(inner.bottom).toBeLessThan(outer.bottom);
  expect(t("diagnostics.empty")).toBe("No log lines yet.");
});

it("names the log when its read fails, in English", async () => {
  setLocale("en");
  const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", {
    api: stubApi({ getRecentLogs: vi.fn().mockRejectedValue({ code: "server.internal" }) }),
  });
  await expect
    .poll(() => q(el, "[data-first-read-failed] [role=alert]")?.textContent?.trim())
    .toBe("The log could not be loaded.");
});

it.each(["es-ES", "ca-ES", "ca-ES-valencia"])(
  "ends the log's sentences with a full stop, and names the log when it fails, in %s",
  (locale) => {
    const keys = ["diagnostics.empty", "diagnostics.no_matches", "diagnostics.load_error"] as const;
    setLocale("en");
    const english = keys.map((key) => t(key));
    setLocale(locale);
    const words = keys.map((key) => t(key));
    words.forEach((sentence, index) => {
      expect(sentence).toMatch(/\.$/);
      expect(sentence).not.toBe(english[index]);
    });
    expect(words[2]).not.toBe(codeMessage("server.internal"));
  },
);

it("says when no description waits for review", async () => {
  const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", {
    api: stubApi({ getProblemDescriptions: async () => [] }),
    canReviewDescriptions: true,
  });
  await expect
    .poll(() => q(el, ".empty-read-message")?.textContent?.trim())
    .toBe(t("problem_report.review_empty"));
});

it("draws the empty descriptions sentence in the frame the empty log draws", async () => {
  const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", {
    api: stubApi({ getProblemDescriptions: async () => [] }),
    canReviewDescriptions: true,
  });
  const sentence = () =>
    [...el.shadowRoot!.querySelectorAll<HTMLElement>(".empty-read-message")].find(
      (node) => node.textContent?.trim() === t("problem_report.review_empty"),
    );
  await expect.poll(() => sentence()).toBeDefined();
  const frame = sentence()!.closest<HTMLElement>(".log-frame");
  expect(frame).not.toBeNull();
  expect(getComputedStyle(frame!).borderTopStyle).toBe("solid");
});

it("spaces the empty descriptions frame from the log filters below it", async () => {
  const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", {
    api: stubApi({ getProblemDescriptions: async () => [] }),
    canReviewDescriptions: true,
  });
  const sentence = () =>
    [...el.shadowRoot!.querySelectorAll<HTMLElement>(".empty-read-message")].find(
      (node) => node.textContent?.trim() === t("problem_report.review_empty"),
    );
  await expect.poll(() => sentence()).toBeDefined();
  await expect.poll(() => q(el, ".filters")).not.toBeNull();
  const heading = q(el, "[data-description-heading]")!;
  expect(
    q(el, "[data-description-refresh]")!.getBoundingClientRect().top -
      heading.getBoundingClientRect().bottom,
  ).toBeGreaterThanOrEqual(12);
  const frame = sentence()!.closest<HTMLElement>(".log-frame")!;
  const probe = document.createElement("div");
  probe.style.height = "var(--wt-space-4)";
  el.shadowRoot!.append(probe);
  const space4 = probe.getBoundingClientRect().height;
  probe.remove();
  expect(space4).toBeGreaterThan(0);
  const gap = q(el, ".filters")!.getBoundingClientRect().top - frame.getBoundingClientRect().bottom;
  expect(gap).toBeGreaterThanOrEqual(space4);
});

it.each(["send", "discard"] as const)(
  "shows a draft for the administrator to %s",
  async (decision) => {
    const decideProblemDescription = vi.fn(async () => {});
    const api = stubApi({
      getProblemDescriptions: async () => [
        { reportId: "report", description: "Printer jammed", time: 1767225600000 },
      ],
      decideProblemDescription,
    });
    const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", {
      api,
      canReviewDescriptions: true,
    });
    await expect
      .poll(() => q(el, "[data-problem-description]")?.textContent ?? "")
      .toContain("Printer jammed");
    await userEvent.click(q(el, `[data-description-decision="${decision}"]`)!);
    expect(decideProblemDescription).toHaveBeenCalledExactlyOnceWith("report", decision);
    await expect.poll(() => q(el, "[data-problem-description]")).toBeNull();
    await expect.poll(() => el.shadowRoot!.activeElement).toBe(q(el, "[data-description-heading]"));
  },
);

const reviewFailures = ["authorization.not_permitted", "server.internal"];
it.each(reviewFailures)("keeps review hidden after %s", async (code) => {
  const load = vi.fn().mockRejectedValue({ code });
  const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", {
    api: stubApi({ getProblemDescriptions: load }),
    canReviewDescriptions: true,
  });
  await flush(el);
  expect(load).toHaveBeenCalledOnce();
  expect(q(el, "[data-description-refresh]")).toBeNull();
  expect(Boolean(q(el, "[data-first-read-retry]"))).toBe(code === "server.internal");
  if (code === "server.internal")
    expect(q(el, ".filters")!.getBoundingClientRect().top).toBeGreaterThan(
      q(el, "[data-first-read-failed]")!.getBoundingClientRect().bottom,
    );
});

const DRAFT = { reportId: "report", description: "Printer jammed", time: 1767225600000 };

it("keeps separate Diagnostics failures visible and retries only the descriptions", async () => {
  const api = stubApi({
    getProblemDescriptions: vi.fn().mockRejectedValueOnce({ status: 500 }).mockResolvedValue([]),
  });
  vi.mocked(api.getRecentLogs).mockRejectedValueOnce({ status: 500 });
  const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", {
    api,
    canReviewDescriptions: true,
  });
  await flush(el);
  const alerts = () =>
    [...el.shadowRoot!.querySelectorAll("[data-first-read-failed] [role=alert]")].map((node) =>
      node.textContent?.trim(),
    );
  expect(alerts()).toEqual([
    t("problem_report.descriptions_load_failed"),
    t("diagnostics.load_error"),
  ]);
  q(el, "[data-first-read-retry]")!.click();
  await expect.poll(alerts).toEqual([t("diagnostics.load_error")]);
  expect(api.getRecentLogs).toHaveBeenCalledOnce();
});

it("retries failed descriptions and logs together and retains drafts on failed refresh", async () => {
  const failure = { code: "connection.failed" };
  const load = vi
    .fn()
    .mockRejectedValueOnce(failure)
    .mockResolvedValueOnce([DRAFT])
    .mockRejectedValueOnce(failure)
    .mockResolvedValue([]);
  const api = stubApi({ getProblemDescriptions: load });
  vi.mocked(api.getRecentLogs).mockRejectedValueOnce(failure);
  const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", {
    api,
    canReviewDescriptions: true,
  });
  await flush(el);
  const retry = "[data-first-read-retry]";
  expect(el.shadowRoot!.querySelectorAll(retry)).toHaveLength(1);
  await userEvent.click(q(el, retry)!);
  await expect
    .poll(() => q(el, "[data-problem-description]")?.textContent)
    .toContain(DRAFT.description);
  expect(q(el, ".event")?.textContent).toBe("db.timeout");
  await userEvent.click(q(el, "[data-description-refresh]")!);
  await expect.poll(() => q(el, retry)).not.toBeNull();
  expect(el.shadowRoot!.activeElement).toBe(q(el, retry));
  expect(q(el, "[data-problem-description]")?.textContent).toContain(DRAFT.description);
  await userEvent.click(q(el, retry)!);
  await expect.poll(() => q(el, ".review-empty")).not.toBeNull();
  expect(q(el, retry)).toBeNull();
});

it("reloads the drafts when the screen is shown again", async () => {
  const load = vi
    .fn()
    .mockResolvedValueOnce([DRAFT])
    .mockResolvedValue([{ ...DRAFT, reportId: "later", description: "Card reader offline" }]);
  const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", {
    api: stubApi({ getProblemDescriptions: load }),
    canReviewDescriptions: true,
  });
  const drafts = () =>
    [...el.shadowRoot!.querySelectorAll("[data-problem-description] pre")].map(
      (draft) => draft.textContent,
    );
  await expect.poll(drafts).toEqual(["Printer jammed"]);
  const parent = el.parentElement!;
  el.remove();
  parent.append(el);
  await expect.poll(drafts).toEqual(["Card reader offline"]);
});

it("does not start a second draft read while the first is still loading", async () => {
  const load = vi.fn(() => new Promise<never>(() => {}));
  const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", {
    api: stubApi({ getProblemDescriptions: load }),
    canReviewDescriptions: true,
  });
  await expect
    .poll(() => q(el, "[data-test=descriptions-loading] wt-placeholder")?.checkVisibility())
    .toBe(true);
  const parent = el.parentElement!;
  el.remove();
  parent.append(el);
  await flush(el);
  expect(load).toHaveBeenCalledOnce();
});

it("sends one decision when the button is pressed twice before the screen redraws", async () => {
  const decideProblemDescription = vi.fn(() => new Promise<void>(() => {}));
  const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", {
    api: stubApi({ getProblemDescriptions: async () => [DRAFT], decideProblemDescription }),
    canReviewDescriptions: true,
  });
  await expect.poll(() => q(el, "[data-problem-description]")).not.toBeNull();
  const send = q(el, '[data-description-decision="send"]')!;
  send.click();
  send.click();
  expect(decideProblemDescription).toHaveBeenCalledOnce();
  await el.updateComplete;
  const refresh = q(el, "[data-description-refresh]")!;
  expect(refresh.hasAttribute("loading")).toBe(false);
  expect(refresh.hasAttribute("disabled")).toBe(true);
});

it.each([
  ["en-GB", "Discard description", "Request unsuccessful, please try again."],
  [
    "ca-ES",
    catalanDiagnostics["problem_report.review_discard"],
    codeMessage("server.internal", "ca-ES"),
  ],
])("keeps the draft and explains a refused decision in %s", async (locale, discard, refusal) => {
  setLocale(locale);
  const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", {
    api: stubApi({
      getProblemDescriptions: async () => [DRAFT],
      decideProblemDescription: vi.fn().mockRejectedValue({ code: "server.internal" }),
    }),
    canReviewDescriptions: true,
  });
  await expect.poll(() => q(el, "[data-problem-description]")).not.toBeNull();
  const action = q(el, '[data-description-decision="discard"]')!;
  const actionLabel = action.textContent?.trim();
  await userEvent.click(action);
  await expect.poll(() => q(el, ".form-message[role=alert]")?.textContent).toBe(refusal);
  expect(actionLabel).toBe(discard);
  expect(q(el, "[data-problem-description]")?.textContent).toContain("Printer jammed");
});

it("hides the drafts when the decision is refused for lack of permission", async () => {
  const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", {
    api: stubApi({
      getProblemDescriptions: async () => [DRAFT],
      decideProblemDescription: vi.fn().mockRejectedValue({ code: "authorization.not_permitted" }),
    }),
    canReviewDescriptions: true,
  });
  await expect.poll(() => q(el, "[data-problem-description]")).not.toBeNull();
  await userEvent.click(q(el, '[data-description-decision="send"]')!);
  await expect.poll(() => q(el, "[data-description-heading]")).toBeNull();
  expect(q(el, "[data-problem-description]")).toBeNull();
});

it("clears a failed poll's message once a later poll succeeds", async () => {
  vi.useFakeTimers();
  try {
    const getRecentLogs = vi
      .fn()
      .mockRejectedValueOnce({ code: "connection.failed" })
      .mockResolvedValue({ lines: SEED, timeZone: "UTC", oldestScannedAt: null });
    const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", {
      api: stubApi({ getRecentLogs }),
    });
    await vi.advanceTimersByTimeAsync(0);
    await el.updateComplete;
    expect(q(el, "[data-first-read-failed] [role=alert]")?.textContent?.trim()).toBe(
      readStateCopy(currentLocale()).unreachable,
    );
    expect(q(el, ".form-message")).toBeNull();
    await vi.advanceTimersByTimeAsync(1500);
    await el.updateComplete;
    expect(q(el, "[role=alert]")).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it("shows only the clock for today's lines and spells out non-text details", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(new Date("2026-08-31T12:00:00Z"));
    const api = stubApi({
      getRecentLogs: vi.fn().mockResolvedValue({
        lines: [{ at: "2026-08-31T10:00:00Z", level: "warn", event: "printer.retry", attempts: 3 }],
        timeZone: "UTC",
        oldestScannedAt: null,
      }),
    });
    const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", { api });
    await flush(el);
    const row = q(el, "li.lvl-warn")!;
    expect(row.querySelector("time")!.textContent).toBe("10:00:00");
    expect(row.textContent).toContain("attempts=3");
  } finally {
    vi.useRealTimers();
  }
});

describe("saved till reports", () => {
  const report = {
    reportId: "r1",
    description: "Printer jam",
    deviceName: "Bar",
    time: Date.UTC(2026, 11, 18, 11, 15),
  };
  function visit(url: string) {
    const { state } = history;
    const address = location.href;
    history.replaceState(null, "", url);
    onTestFinished(() => history.replaceState(state, "", address));
  }
  it("opens a linked row and downloads the unchanged file even with the technical details folded", async () => {
    visit("/diagnostics");
    const api = stubApi({
      getSavedReports: async () => [report],
      getSavedReport: async (id) => ({ text: "file for " + id }),
    });
    const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", { api });
    await flush(el);
    const table = q(el, "wt-data-table")?.shadowRoot;
    expect(table?.textContent).toContain("Printer jam");
    expect(table?.textContent).toContain("20:15");
    await userEvent.click(table!.querySelector<HTMLElement>('a[href="/diagnostics/report/r1"]')!);
    await expect.poll(() => location.pathname).toBe("/diagnostics/report/r1");
    await expect
      .poll(() => el.shadowRoot!.querySelector("wt-text-preview")?.text)
      .toBe("file for r1");
    expect(el.shadowRoot!.querySelector("wt-disclosure")!.open).toBe(false);
    expect(q(el, ".report-body")?.textContent).toBe(report.description);
    const blob = vi.spyOn(URL, "createObjectURL");
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    onTestFinished(() => {
      click.mockRestore();
      blob.mockRestore();
    });
    document.addEventListener("wt-open-on-phone", (event) => event.preventDefault(), {
      once: true,
    });
    await page.getByRole("button", { name: t("problem_report.download") }).click();
    expect(blob).not.toHaveBeenCalled();
    expect(location.pathname).toBe("/diagnostics/report/r1");
    await page.getByRole("button", { name: t("problem_report.download") }).click();
    expect(await (blob.mock.calls[0]![0] as Blob).text()).toBe("file for r1");
  });

  it.each(["en", "es", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"])(
    "says in %s what the box could not read, in its row and its window",
    async (locale) => {
      const before = currentLocale();
      onTestFinished(() => setLocale(before));
      setLocale("en");
      const english = t("problem_report.by_box");
      setLocale(locale);
      const [sentence, box] = [t("problem_report.by_box"), t("printers.agent_this_box")];
      expect(sentence === english).toBe(locale === "en");
      visit("/diagnostics/report/r2");
      const own = { ...report, reportId: "r2", description: "", deviceName: "", fromBox: true };
      const api = stubApi({
        getSavedReports: async () => [own as typeof report, report],
        getSavedReport: async () => ({ text: "Reason: HTML page" }),
      });
      const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", { api });
      await flush(el);
      const table = q(el, "wt-data-table")!.shadowRoot!;
      const rows = [...table.querySelectorAll("tbody tr")].map((row) => row.textContent);
      expect(rows[0]).toContain(sentence);
      expect(rows[0]).toContain(box);
      expect(rows[1]).toContain("Printer jam");
      expect(rows[1]).toContain("Bar");
      await expect.poll(() => q(el, ".report-body")?.textContent).toContain(sentence);
      expect(q(el, ".report-body")!.classList.contains("empty")).toBe(false);
      expect(q(el, ".report-info")?.textContent).toContain(box);
    },
  );

  it("shows shapes while the saved file loads, then its details", async () => {
    visit("/diagnostics/report/r1");
    const file = deferredRead<{ text: string }>();
    const api = stubApi({
      getSavedReports: async () => [report],
      getSavedReport: () => file.promise,
    });
    const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", { api });
    await expect.poll(() => q(el, "wt-modal .read-list-shapes")).not.toBeNull();
    file.resolve({ text: "Saved file" });
    await expect.poll(() => q(el, "wt-modal wt-disclosure")).not.toBeNull();
    expect(q(el, "wt-modal .read-list-shapes")).toBeNull();
  });

  it("names the single report when only its file fails", async () => {
    visit("/diagnostics/report/r1");
    const api = stubApi({
      getSavedReports: async () => [report],
      getSavedReport: vi.fn().mockRejectedValue({ code: "unknown" }),
    });
    const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", { api });
    await flush(el);
    expect(q(el, "wt-modal")?.textContent).toContain(t("problem_report.file_failed"));
  });

  it("explains a removed report and clears the notice on the next read", async () => {
    visit("/diagnostics/report/r1");
    const api = stubApi({
      getSavedReports: vi.fn().mockResolvedValueOnce([report]).mockResolvedValue([]),
      getSavedReport: vi.fn().mockRejectedValue({ code: "problem_report.not_found" }),
    });
    const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", { api });
    await flush(el);
    expect(
      el.shadowRoot!.querySelector('[slot="row-refusal"]')?.querySelector("wt-banner")?.message,
    ).toContain(t("problem_report.missing"));
    expect(q(el, "wt-modal")).toBeNull();
    await userEvent.click(q(el, "[data-refresh-reports]")!);
    await flush(el);
    expect(q(el, '[slot="row-refusal"]')).toBeNull();
  });

  it.each(["before", "after"])(
    "keeps the confirmation and deletion when refresh finishes %s delete",
    async (when) => {
      visit("/diagnostics");
      const late = deferredRead<(typeof report)[]>();
      const api = stubApi({
        getSavedReports: vi.fn().mockResolvedValueOnce([report]).mockReturnValue(late.promise),
        getSavedReport: async () => ({ text: "saved" }),
        deleteSavedReport: async () => {},
      });
      const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", { api });
      await flush(el);
      await userEvent.click(q(el, "[data-refresh-reports]")!);
      await userEvent.click(
        q(el, "wt-data-table")!.shadowRoot!.querySelector<HTMLElement>(
          'a[href="/diagnostics/report/r1"]',
        )!,
      );
      await page.getByRole("button", { name: t("action.delete_dialog"), exact: true }).click();
      if (when === "before") {
        late.resolve([{ ...report }]);
        await flush(el);
        expect(el.shadowRoot!.querySelector("wt-delete-dialog")?.open).toBe(true);
        expect(el.shadowRoot!.querySelector("wt-text-preview")?.text).toBe("saved");
      }
      await page.getByRole("button", { name: t("action.delete"), exact: true }).click();
      await expect.poll(() => location.pathname).toBe("/diagnostics");
      if (when === "after") late.resolve([{ ...report }]);
      await flush(el);
      expect(q(el, "wt-data-table")!.shadowRoot!.textContent).not.toContain(report.description);
    },
  );

  it("explains a link to a report no longer saved", async () => {
    visit("/diagnostics/report/gone");
    const api = stubApi({ getSavedReports: async () => [report] });
    const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", { api });
    await expect
      .poll(() => q(el, '[slot="row-refusal"]')?.querySelector("wt-banner")?.message)
      .toContain(t("problem_report.missing"));
    await expect.poll(() => location.pathname).toBe("/diagnostics");
  });

  it("says why a report was not deleted or downloaded, and keeps it", async () => {
    visit("/diagnostics/report/r1");
    const api = stubApi({
      getSavedReports: async () => [report],
      getSavedReport: async () => ({ text: "saved" }),
      deleteSavedReport: vi.fn().mockRejectedValue({ code: "connection.failed" }),
    });
    const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", { api });
    const press = (name: string) => page.getByRole("button", { name, exact: true }).click();
    await press(t("action.delete_dialog"));
    await press(t("action.delete"));
    await expect
      .element(page.getByRole("dialog").getByText(codeMessage("connection.failed")).last())
      .toBeVisible();
    await press(t("action.cancel"));
    const file = vi.spyOn(URL, "createObjectURL").mockImplementation(() => {
      throw new Error("full");
    });
    onTestFinished(() => file.mockRestore());
    await press(t("problem_report.download"));
    const actions = el.shadowRoot!.querySelector("wt-form-actions")!;
    await expect.poll(() => actions.error).toBe(t("problem_report.download_failed"));
    expect(location.pathname).toBe("/diagnostics/report/r1");
  });

  it("opens a fresh address, keeps the file on Cancel and removes only the confirmed report", async () => {
    visit("/diagnostics/report/r1");
    const remove = vi.fn().mockResolvedValue(undefined);
    const api = stubApi({
      getSavedReports: async () => [
        report,
        { ...report, reportId: "r2", description: "Missing order" },
      ],
      getSavedReport: async () => ({ text: "saved" }),
      deleteSavedReport: remove,
    });
    const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", { api });
    await flush(el);
    expect(q(el, "wt-modal")?.textContent).toContain("Printer jam");
    const press = (name: string) => page.getByRole("button", { name, exact: true }).click();
    await press(t("action.delete_dialog"));
    await press(t("action.cancel"));
    await press(t("action.delete_dialog"));
    expect(remove).not.toHaveBeenCalled();
    await press(t("action.delete"));
    await expect.poll(() => location.pathname).toBe("/diagnostics");
    expect(remove).toHaveBeenCalledWith("r1");
    const rows = q(el, "wt-data-table")!.shadowRoot!.textContent;
    expect(rows).toContain("Missing order");
    expect(rows).not.toContain("Printer jam");
  });
});

it("retries saved reports with the log and administrator drafts after one outage", async () => {
  const failure = { code: "connection.failed" };
  const api = stubApi({
    getSavedReports: vi.fn().mockRejectedValueOnce(failure).mockResolvedValue([]),
    getProblemDescriptions: vi.fn().mockRejectedValueOnce(failure).mockResolvedValue([DRAFT]),
  });
  vi.mocked(api.getRecentLogs).mockRejectedValueOnce(failure);
  const { el } = await mountWidget<DiagnosticsScreen>("dashboard-diagnostics-screen", {
    api,
    canReviewDescriptions: true,
  });
  await flush(el);
  const retry = "[data-first-read-retry]";
  expect(el.shadowRoot!.querySelectorAll(retry)).toHaveLength(1);
  await userEvent.click(q(el, retry)!);
  await flush(el);
  expect(q(el, "wt-data-table")?.shadowRoot?.textContent).toContain(t("problem_report.empty"));
  expect(q(el, "[data-problem-description]")?.textContent).toContain(DRAFT.description);
  expect(q(el, ".event")?.textContent).toBe("db.timeout");
});
