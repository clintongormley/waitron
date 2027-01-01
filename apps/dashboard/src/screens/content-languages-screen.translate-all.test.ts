import { onTestFinished, afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { LiveData } from "@waitron/dashboard-kit";
import type { ContentSuggestionRead, DashboardApi, SuggestionRunView } from "../api/client.js";
import type { TranslationItemPage } from "@waitron/menu/src/content-translation-types.js";
import { codeMessage } from "../i18n/codes.js";
import { setLocale, t } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import "./content-languages-screen.js";
import type { ContentLanguagesScreen } from "./content-languages-screen.js";
import type { ContentSuggestionsBar } from "../widgets/content-suggestions-bar.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("es-ES");
});

const config = { defaultLanguage: "en", languages: ["en", "es"] };
const translations = (): TranslationItemPage => ({
  config,
  required: [],
  configuration: "suggestion-config",
  next: null,
  total: 1,
  rows: [
    {
      kind: "product",
      id: "one",
      name: "STAFF one",
      owners: { kind: "product", parentId: null },
      cells: [
        {
          kind: "product",
          id: "one",
          language: "es",
          field: "name",
          owners: { kind: "product", parentId: null },
          text: null,
          inheritedText: null,
          effectiveText: null,
          defaultText: null,
          inheritedDefaultText: null,
          effectiveDefaultText: null,
          expected: "baseline-one",
          staffText: "STAFF one",
          eligible: true,
          unavailableReason: null,
        },
      ],
    },
  ],
});
const run = (overrides: Partial<SuggestionRunView> = {}): SuggestionRunView => ({
  state: "running",
  total: 358,
  progress: 180,
  done: 180,
  failed: 0,
  code: null,
  fits: null,
  waiting: 0,
  finishedAt: null,
  ...overrides,
});
const SENDING = run({ state: "sending", progress: 0, done: 0 });
const read = (overrides: Partial<ContentSuggestionRead> = {}): ContentSuggestionRead => ({
  config: { defaultLanguage: "en", languages: ["en", "es"] },
  required: [],
  configuration: "suggestion-config",
  run: null,
  suggestions: [],
  next: null,
  service: "on",
  cloudOrigin: "https://cloud.example.test",
  ...overrides,
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

async function mount(overrides: Record<string, unknown> = {}, liveData?: LiveData) {
  const api = {
    getContentLanguages: vi.fn(async () => config),
    getContentLanguageRules: vi.fn(async () => ({
      required: [],
      official: [],
      requiredNote: null,
    })),
    getContentTranslationGaps: vi.fn(async () => [{ language: "es", count: 1 }]),
    getContentTranslationReferences: vi.fn(async () => [{ kind: "product", id: "one" }]),
    getContentTranslationTargets: vi.fn(async () => translations()),
    saveContentTranslations: vi.fn(),
    getContentSuggestions: vi.fn(async () => read()),
    startContentSuggestions: vi.fn(async () => ({ run: SENDING })),
    ...(liveData ? { liveData } : {}),
    ...overrides,
  } as unknown as DashboardApi;
  const { el } = await mountWidget<ContentLanguagesScreen>("dashboard-content-languages-screen", {
    api,
  });
  await vi.waitFor(() => expect(bar(el)).not.toBeNull());
  return { el, api };
}
const bar = (el: ContentLanguagesScreen) =>
  el.shadowRoot!.querySelector<ContentSuggestionsBar>("dashboard-content-suggestions-bar")!;
const button = (el: ContentLanguagesScreen) =>
  bar(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
    "[data-test=translate-all]",
  )!;
async function drawn(el: ContentLanguagesScreen): Promise<void> {
  await el.updateComplete;
  await bar(el).updateComplete;
  await button(el).updateComplete;
}
/** One task later: every microtask a read or a LiveData schedule queued has run. */
const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("Translate all on the Translations page", () => {
  it.each([
    ["en-GB", "This box is not connected to Waitron Cloud"],
    ["es-ES", "Este servidor no está conectado a Waitron Cloud"],
  ])(
    "explains a missing Cloud connection in %s for a refused start and a failed run",
    async (locale, message) => {
      setLocale(locale);
      const { el } = await mount({
        startContentSuggestions: vi.fn().mockRejectedValue({ code: "cloud.not_configured" }),
      });
      await vi.waitFor(() => expect(bar(el).service).toBe("on"));
      await drawn(el);
      await userEvent.click(button(el));
      await vi.waitFor(() => expect(bar(el).shadowRoot!.textContent).toContain(message));
      expect(button(el).disabled).toBe(false);

      cleanupWidgets();
      const failed = await mount({
        getContentSuggestions: vi.fn(async () =>
          read({
            run: run({ state: "failed", code: "cloud.not_configured" }),
          }),
        ),
      });
      await vi.waitFor(() => expect(bar(failed.el).shadowRoot!.textContent).toContain(message));
    },
  );

  it("reads the run, the service and the Cloud origin into the bar, and follows the run live", async () => {
    const liveData = new LiveData();
    let current = read({ run: run() });
    const getContentSuggestions = vi.fn(async () => current);
    const { el, api } = await mount({ background: { getContentSuggestions } }, liveData);
    await vi.waitFor(() => expect(bar(el).run?.state).toBe("running"));
    expect(api.getContentSuggestions).not.toHaveBeenCalled();
    expect(getContentSuggestions).toHaveBeenCalledWith({});
    expect(bar(el).service).toBe("on");
    expect(bar(el).cloudOrigin).toBe("https://cloud.example.test");
    const translationReads = vi.mocked(api.getContentTranslationTargets).mock.calls.length;
    const suggestionReads = getContentSuggestions.mock.calls.length;
    current = read({ run: run({ state: "done", progress: 358, done: 358, waiting: 358 }) });
    liveData.invalidate([{ type: "content_suggestion_jobs" }]);
    await vi.waitFor(() => expect(bar(el).run?.state).toBe("done"));
    expect(getContentSuggestions).toHaveBeenCalledTimes(suggestionReads + 1);
    expect(api.getContentTranslationTargets).toHaveBeenCalledTimes(translationReads);
  });

  it("starts one run per press, is busy while it is sent, and shows the run it started", async () => {
    const sent = deferred<{ run: SuggestionRunView | null }>();
    const startContentSuggestions = vi.fn(() => sent.promise);
    const { el } = await mount({ startContentSuggestions });
    await vi.waitFor(() => expect(bar(el).service).toBe("on"));
    await drawn(el);
    const native = button(el).shadowRoot!.querySelector("button")!;
    native.focus();
    await userEvent.keyboard("{Enter}");
    await drawn(el);
    expect(startContentSuggestions).toHaveBeenCalledOnce();
    expect(startContentSuggestions).toHaveBeenCalledWith();
    expect(bar(el).busy).toBe(true);
    expect(button(el).loading).toBe(true);
    expect(native.matches(":focus")).toBe(true);
    expect(native.getAttribute("aria-disabled")).toBe("true");
    expect(button(el).getAttribute("variant")).toBe("secondary");
    bar(el).dispatchEvent(new CustomEvent("translate-all", { bubbles: true, composed: true }));
    expect(startContentSuggestions).toHaveBeenCalledOnce();
    sent.resolve({ run: SENDING });
    await vi.waitFor(() => expect(bar(el).busy).toBe(false));
    await drawn(el);
    expect(bar(el).run?.state).toBe("sending");
    expect(native.matches(":focus")).toBe(true);
    expect(native.getAttribute("aria-disabled")).toBe("true");
    expect(button(el).getAttribute("variant")).toBe("secondary");
  });

  it("tells a refusal in the bar and leaves the button and the page's own message alone", async () => {
    const startContentSuggestions = vi
      .fn()
      .mockRejectedValue({ code: "content.suggestion_job_running" });
    const { el } = await mount({ startContentSuggestions });
    await vi.waitFor(() => expect(bar(el).service).toBe("on"));
    await drawn(el);
    await userEvent.click(button(el));
    await vi.waitFor(() =>
      expect(bar(el).error).toBe(codeMessage("content.suggestion_job_running")),
    );
    await drawn(el);
    expect(button(el).disabled).toBe(false);
    expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
  });

  it("says nothing was missing, and the next press clears it", async () => {
    setLocale("en-GB");
    const startContentSuggestions = vi
      .fn()
      .mockResolvedValueOnce({ run: null })
      .mockResolvedValueOnce({ run: SENDING });
    const { el } = await mount({ startContentSuggestions });
    await vi.waitFor(() => expect(bar(el).service).toBe("on"));
    await drawn(el);
    await userEvent.click(button(el));
    await vi.waitFor(() => expect(bar(el).nothing).toBe(true));
    await drawn(el);
    expect(bar(el).shadowRoot!.textContent).toContain(t("suggestions.nothing"));
    expect(button(el).disabled).toBe(false);
    await userEvent.click(button(el));
    await vi.waitFor(() => expect(bar(el).run?.state).toBe("sending"));
    expect(bar(el).nothing).toBe(false);
  });

  it("keeps the nothing-missing line when a read that began before the press answered shows another run", async () => {
    setLocale("en-GB");
    const liveData = new LiveData();
    const late = deferred<ContentSuggestionRead>();
    let held: Promise<ContentSuggestionRead> | undefined;
    const getContentSuggestions = vi.fn(() => {
      const answer = held ?? Promise.resolve(read());
      held = undefined;
      return answer;
    });
    const { el } = await mount(
      { getContentSuggestions, startContentSuggestions: vi.fn(async () => ({ run: null })) },
      liveData,
    );
    await vi.waitFor(() => expect(bar(el).service).toBe("on"));
    const before = getContentSuggestions.mock.calls.length;
    held = late.promise;
    liveData.invalidate([{ type: "content_suggestion_jobs" }]);
    await vi.waitFor(() => expect(getContentSuggestions).toHaveBeenCalledTimes(before + 1));
    await drawn(el);
    await userEvent.click(button(el));
    await vi.waitFor(() => expect(bar(el).nothing).toBe(true));
    late.resolve(read({ run: run(), cloudOrigin: "https://later.example.test" }));
    await vi.waitFor(() => expect(bar(el).cloudOrigin).toBe("https://later.example.test"));
    await drawn(el);
    expect(bar(el).run).toBeNull();
    expect(bar(el).shadowRoot!.textContent).toContain(t("suggestions.nothing"));
  });

  it("keeps the nothing-missing line while reads show the run the press saw, and replaces it with a newer run", async () => {
    setLocale("en-GB");
    const liveData = new LiveData();
    const finished = run({
      state: "done",
      progress: 358,
      done: 358,
      waiting: 4,
      finishedAt: "2026-10-14T10:00:00.000Z",
    });
    let current = read({ run: finished });
    const getContentSuggestions = vi.fn(async () => current);
    const { el } = await mount(
      { getContentSuggestions, startContentSuggestions: vi.fn(async () => ({ run: null })) },
      liveData,
    );
    await vi.waitFor(() => expect(bar(el).run?.state).toBe("done"));
    await drawn(el);
    await userEvent.click(button(el));
    await vi.waitFor(() => expect(bar(el).nothing).toBe(true));
    const reads = getContentSuggestions.mock.calls.length;
    current = read({ run: { ...finished, waiting: 3 } });
    liveData.invalidate([{ type: "content_suggestion_jobs" }]);
    await vi.waitFor(() => expect(getContentSuggestions.mock.calls.length).toBeGreaterThan(reads));
    await vi.waitFor(() => expect(bar(el).run?.waiting).toBe(3));
    await drawn(el);
    expect(bar(el).shadowRoot!.textContent).toContain(t("suggestions.nothing"));
    current = read({
      run: run({
        state: "refused",
        total: 1,
        progress: 0,
        done: 0,
        code: "content.suggestion_consent_required",
        finishedAt: "2026-10-14T10:05:00.000Z",
      }),
    });
    liveData.invalidate([{ type: "content_suggestion_jobs" }]);
    await vi.waitFor(() => expect(bar(el).run?.state).toBe("refused"));
    await drawn(el);
    const text = bar(el).shadowRoot!.textContent!;
    expect(text).toContain(codeMessage("content.suggestion_consent_required"));
    expect(text).not.toContain(t("suggestions.nothing"));
    expect(
      bar(el).shadowRoot!.querySelector("[data-test=suggestions-consent]")!.getAttribute("href"),
    ).toBe("https://cloud.example.test/account");
  });

  it("replaces the nothing-missing line with a run another tab started while the press was being sent", async () => {
    const liveData = new LiveData();
    const press = deferred<{ run: SuggestionRunView | null }>();
    let current = read();
    const getContentSuggestions = vi.fn(async () => current);
    const { el } = await mount(
      { getContentSuggestions, startContentSuggestions: vi.fn(() => press.promise) },
      liveData,
    );
    await vi.waitFor(() => expect(bar(el).service).toBe("on"));
    await drawn(el);
    await userEvent.click(button(el));
    current = read({ run: run() });
    liveData.invalidate([{ type: "content_suggestion_jobs" }]);
    await vi.waitFor(() => expect(bar(el).run?.state).toBe("running"));
    press.resolve({ run: null });
    await vi.waitFor(() => expect(bar(el).nothing).toBe(true));
    current = read({ run: run({ progress: 200, done: 200 }) });
    liveData.invalidate([{ type: "content_suggestion_jobs" }]);
    await vi.waitFor(() => expect(bar(el).run?.progress).toBe(200));
    expect(bar(el).nothing).toBe(false);
  });

  it.each(["retry", "refresh"])(
    "keeps translations usable until suggestions recover by %s",
    async (via) => {
      const liveData = new LiveData();
      const getContentSuggestions = vi
        .fn()
        .mockRejectedValueOnce({ code: "cloud.unavailable" })
        .mockResolvedValue(read());
      const { el } = await mount({ getContentSuggestions }, liveData);
      const panel = () => el.shadowRoot!.querySelector("[data-first-read-failed]");
      await vi.waitFor(() =>
        expect(panel()?.textContent).toContain(codeMessage("cloud.unavailable")),
      );
      await drawn(el);
      expect(panel()?.textContent).toContain(t("suggestions.load_error"));
      expect(bar(el).service).toBeNull();
      expect(button(el).disabled).toBe(true);
      expect(el.shadowRoot!.querySelector("wt-data-table")).not.toBeNull();
      if (via === "retry") panel()!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
      else liveData.invalidate([{ type: "content_suggestions" }]);
      await vi.waitFor(() => expect(bar(el).service).toBe("on"));
      expect(panel()).toBeNull();
      expect(bar(el).error).toBe("");
    },
  );

  it("does not let a read that began before the press answered put back the run it replaced", async () => {
    const liveData = new LiveData();
    const late = deferred<ContentSuggestionRead>();
    let current = read();
    let held: Promise<ContentSuggestionRead> | undefined;
    const getContentSuggestions = vi.fn(() => {
      const answer = held ?? Promise.resolve(current);
      held = undefined;
      return answer;
    });
    const { el } = await mount({ getContentSuggestions }, liveData);
    await vi.waitFor(() => expect(bar(el).service).toBe("on"));
    const before = getContentSuggestions.mock.calls.length;
    held = late.promise;
    liveData.invalidate([{ type: "content_suggestion_jobs" }]);
    await vi.waitFor(() => expect(getContentSuggestions).toHaveBeenCalledTimes(before + 1));
    await drawn(el);
    await userEvent.click(button(el));
    await vi.waitFor(() => expect(bar(el).run?.state).toBe("sending"));
    // Were the late answer's run applied, the bar would show "done" here.
    late.resolve(
      read({
        run: run({ state: "done", progress: 358, done: 358, waiting: 12 }),
        cloudOrigin: "https://later.example.test",
      }),
    );
    await vi.waitFor(() => expect(bar(el).cloudOrigin).toBe("https://later.example.test"));
    expect(bar(el).run?.state).toBe("sending");
    current = read({ run: run() });
    liveData.invalidate([{ type: "content_suggestion_jobs" }]);
    await vi.waitFor(() => expect(bar(el).run?.state).toBe("running"));
  });

  it.each([
    [
      "answered",
      (sent: ReturnType<typeof deferred<{ run: SuggestionRunView | null }>>) =>
        sent.resolve({ run: null }),
    ],
    [
      "refused",
      (sent: ReturnType<typeof deferred<{ run: SuggestionRunView | null }>>) =>
        sent.reject({ code: "content.suggestion_job_running" }),
    ],
  ] as const)("keeps a press %s after leaving the page out of the bar", async (_name, answer) => {
    const sent = deferred<{ run: SuggestionRunView | null }>();
    const { el } = await mount({ startContentSuggestions: vi.fn(() => sent.promise) });
    await vi.waitFor(() => expect(bar(el).service).toBe("on"));
    await drawn(el);
    await userEvent.click(button(el));
    await vi.waitFor(() => expect(bar(el).busy).toBe(true));
    el.remove();
    await el.updateComplete;
    answer(sent);
    await sent.promise.catch(() => undefined);
    await nextTask();
    await el.updateComplete;
    expect(bar(el).nothing).toBe(false);
    expect(bar(el).error).toBe("");
    expect(bar(el).busy).toBe(false);
  });

  it("stops reading suggestions once the page is left", async () => {
    const liveData = new LiveData();
    const { el, api } = await mount({}, liveData);
    await vi.waitFor(() => expect(bar(el).service).toBe("on"));
    expect(api.getContentSuggestions).toHaveBeenCalledWith({});
    const reads = vi.mocked(api.getContentSuggestions).mock.calls.length;
    el.remove();
    liveData.invalidate([{ type: "content_suggestion_jobs" }]);
    await nextTask();
    expect(api.getContentSuggestions).toHaveBeenCalledTimes(reads);
  });

  it.each([
    ["en", "1 to review", ["en"]],
    ["es", "2 to review", ["en", "es"]],
  ] as const)(
    "opens only the items counted for %s with the main language visible",
    async (code, label, shown) => {
      const url = location.href;
      const state = history.state;
      onTestFinished(() => history.replaceState(state, "", url));
      history.replaceState(null, "", "/translations");
      setLocale("en-GB");
      const { el, api } = await mount({
        getContentTranslationGaps: async () => [
          { language: "en", count: 0 },
          { language: "es", count: 1 },
        ],
        getContentSuggestions: async () =>
          read({
            run: run({ state: "done", waiting: 3, waitingByLanguage: { en: 1, es: 2 } }),
          }),
      });
      await vi.waitFor(() => expect(el.shadowRoot!.querySelector("wt-data-table")).toBeTruthy());
      const link = () =>
        el
          .shadowRoot!.querySelector("wt-data-table")!
          .shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
            `[data-test=review-translations-${code}]`,
          );
      await vi.waitFor(() => expect(link()?.textContent?.trim()).toBe(label));
      const table = el.shadowRoot!.querySelector("wt-data-table")!.shadowRoot!;
      expect.soft(table.textContent).not.toContain("Nothing missing");
      expect(table.querySelector("[data-test=missing-translations-es]")?.textContent?.trim()).toBe(
        "1 missing",
      );
      expect(link()!.querySelector('wt-icon[name="chevron-right"]')).toBeTruthy();
      expect(link()!.href).toBe(`/translations/language/${code}/view/review`);
      await userEvent.click(link()!);
      await vi.waitFor(() =>
        expect(api.getContentTranslationReferences).toHaveBeenCalledExactlyOnceWith({
          languages: [code],
          show: "review",
        }),
      );
      expect(api.getContentTranslationTargets).toHaveBeenCalledExactlyOnceWith({
        languages: shown,
        targets: [{ kind: "product", id: "one" }],
      });
      expect(api.startContentSuggestions).not.toHaveBeenCalled();
    },
  );

  it("reviews waiting suggestions across the languages without another Translate all button", async () => {
    const { el, api } = await mount({
      getContentSuggestions: vi.fn(async () =>
        read({
          run: run({ state: "done", waiting: 3 }),
        }),
      ),
    });
    const review = () =>
      bar(el).shadowRoot!.querySelector<HTMLElement>(`[data-test=review-suggestions]`);
    await vi.waitFor(() => expect(review()).not.toBeNull());
    await userEvent.click(review()!);
    const dialog = el.shadowRoot!.querySelector("dashboard-content-translations-dialog")!;
    await vi.waitFor(() =>
      expect(dialog.shadowRoot!.querySelector("[data-test=skip]")).not.toBeNull(),
    );
    expect(api.getContentTranslationReferences).toHaveBeenCalledWith({
      languages: ["en", "es"],
      show: "review",
    });
    expect(api.getContentTranslationTargets).toHaveBeenCalledWith({
      languages: ["en", "es"],
      targets: [{ kind: "product", id: "one" }],
    });
    expect(api.getContentSuggestions).toHaveBeenCalledWith();
    expect(dialog.shadowRoot!.querySelector("[data-test=translate-all]")).toBeNull();
    expect(dialog.shadowRoot!.querySelector("dashboard-content-suggestions-bar")).toBeNull();
  });

  it("offers both actions while items wait, even during a new run, then removes the bar", async () => {
    setLocale("en-GB");
    const live = new LiveData();
    let current = read({ run: run({ waiting: 3 }) });
    const { el } = await mount({ getContentSuggestions: vi.fn(async () => current) }, live);
    const strip = () => bar(el).shadowRoot!.querySelector('wt-banner[tone="suggestion"]');
    await vi.waitFor(() => expect(strip()).not.toBeNull());
    expect(strip()!.querySelector("[slot=message]")?.textContent?.trim()).toBe("3 items to review");
    expect(strip()!.querySelector("strong")?.textContent).toBe("3 items");
    const accept = strip()!.querySelector<HTMLElement>("[data-test=accept-all]")!;
    expect(strip()!.querySelector("[data-test=review-suggestions]")?.getAttribute("variant")).toBe(
      "primary",
    );
    expect(accept.textContent?.trim()).toBe("Accept all");
    expect(strip()!.querySelector("[data-test=review-suggestions]")?.textContent?.trim()).toBe(
      "Review",
    );
    const requested = vi.fn();
    el.addEventListener("accept-all", requested);
    await userEvent.click(accept);
    expect(requested).toHaveBeenCalledOnce();
    current = read({ run: run({ state: "done", waiting: 0 }) });
    live.invalidate([{ type: "content_suggestions" }]);
    await vi.waitFor(() => expect(strip()).toBeNull());
    expect(bar(el).shadowRoot!.textContent).not.toContain("0 items to review");
  });

  it("keeps review disabled until the language settings can open the editor", async () => {
    const { el } = await mount({
      getContentLanguages: vi
        .fn()
        .mockRejectedValueOnce(new Error("offline"))
        .mockResolvedValue(config),
      getContentSuggestions: vi.fn(async () => read({ run: run({ state: "done", waiting: 3 }) })),
    });
    const review = () =>
      bar(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
        "[data-test=review-suggestions]",
      );
    await vi.waitFor(() => expect(review()).not.toBeNull());
    expect(review()!.disabled).toBe(true);
    const accept = () =>
      bar(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
        "[data-test=accept-all]",
      );
    expect(accept()?.disabled).toBe(true);
    el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    const dialog = () => el.shadowRoot!.querySelector("dashboard-content-translations-dialog");
    await vi.waitFor(() => expect(dialog()).not.toBeNull());
    expect(dialog()!.open).toBe(false);
    await vi.waitFor(() => expect(review()!.disabled).toBe(false));
    expect(accept()?.disabled).toBe(false);
  });
});

function offered(
  id: string,
  language = "es",
  correction = false,
): ContentSuggestionRead["suggestions"][number] {
  return {
    id,
    kind: "product",
    itemId: id,
    item: { name: "Bread" },
    language,
    offered: true,
    stale: false,
    placeholder: false,
    cell: { kind: "product", id, language, field: "name" },
    expected: "before-" + id,
    text: correction ? null : "Suggested",
    fix: correction ? { field: language, wrong: "Bred", right: "Bread" } : null,
  };
}

it("confirms offered names across pages, leaving both kinds of correction for review by default", async () => {
  setLocale("en-GB");
  const first = read({
    run: run({ state: "done", waiting: 3 }),
    suggestions: [offered("one"), { ...offered("hidden"), offered: false }],
    next: "more",
  });
  const getContentSuggestions = vi.fn(async (query: { after?: string }) =>
    query.after
      ? read({ suggestions: [offered("two", "es", true), offered("three", "en", true)] })
      : first,
  );
  const { el, api } = await mount({ getContentSuggestions });
  const dialog = () => el.shadowRoot!.querySelector("dashboard-content-accept-dialog");
  await vi.waitFor(() => expect(bar(el).run?.waiting).toBe(3));
  await userEvent.click(bar(el).shadowRoot!.querySelector("[data-test=accept-all]")!);
  await vi.waitFor(() => expect(dialog()).not.toBeNull());
  expect(getContentSuggestions).toHaveBeenCalledWith({
    after: "more",
    configuration: first.configuration,
  });
  const root = dialog()!.shadowRoot!;
  expect(root.querySelector("li")!.textContent).toContain("Spanish: 1 name");
  expect(root.querySelectorAll("wt-switch")).toHaveLength(2);
  expect(api.saveContentTranslations).not.toHaveBeenCalled();
  await userEvent.click(root.querySelector("wt-button:not([slot])")!);
  await vi.waitFor(() => expect(dialog()).toBeNull());
  expect(api.saveContentTranslations).toHaveBeenCalledWith({
    edits: [{ ...offered("one").cell, expected: "before-one", text: "Suggested" }],
  });
  expect(el.shadowRoot!.querySelector("wt-toast")?.message).toBe("1 suggestion accepted.");
  expect(el.shadowRoot!.querySelector("wt-toast")?.matches(":popover-open")).toBe(true);
});

it.each(["later", "now", "away"])("reports a refused second save (%s)", async (when) => {
  setLocale("en-GB");
  const live = new LiveData();
  let first = read({
    run: run({ state: "done", waiting: 102 }),
    suggestions: Array.from({ length: 100 }, (_, i) => offered(String(i))),
    next: "more",
  });
  const { el, api } = await mount(
    {
      getContentSuggestions: async (query: { after?: string }) =>
        query.after ? read({ suggestions: [offered("a"), offered("b")] }) : first,
      saveContentTranslations: vi
        .fn()
        .mockImplementationOnce(async () => {
          if (when === "away") el.remove();
          if (when === "now") first = read();
        })
        .mockRejectedValueOnce({
          code: "content.translation_refused",
          params: { causeCode: "content.translation_stale" },
        }),
    },
    live,
  );
  await vi.waitFor(() => expect(bar(el).run?.waiting).toBe(102));
  await userEvent.click(bar(el).shadowRoot!.querySelector("[data-test=accept-all]")!);
  const dialog = () => el.shadowRoot!.querySelector("dashboard-content-accept-dialog");
  await vi.waitFor(() => expect(dialog()).not.toBeNull());
  await userEvent.click(dialog()!.shadowRoot!.querySelector("wt-button:not([slot])")!);
  await vi.waitFor(() => expect(api.saveContentTranslations).toHaveBeenCalledTimes(2));
  if (when === "away") return;
  if (when === "now") {
    await vi.waitFor(() => expect(bar(el).run).toBeNull());
    expect(bar(el).shadowRoot!.textContent).toContain(
      "These names or their language settings changed.",
    );
    return;
  }
  await vi.waitFor(() => expect(bar(el).shadowRoot!.textContent).toContain("2 suggestions left."));
  expect(el.shadowRoot!.querySelector("wt-toast")?.message).toBe("100 suggestions accepted.");
  expect
    .soft(bar(el).error)
    .toBe("These names or their language settings changed. 2 suggestions left.");
  first = read();
  live.invalidate([{ type: "content_suggestion_jobs" }]);
  await vi.waitFor(() => expect(bar(el).run).toBeNull());
  expect(bar(el).error).toBe("These names or their language settings changed.");
});

it.each([SENDING, run()])("says staff can leave the page while $state", async (active) => {
  setLocale("en-GB");
  const { el } = await mount({ getContentSuggestions: async () => read({ run: active }) });
  await vi.waitFor(() => expect(bar(el).run?.state).toBe(active.state));
  expect(bar(el).shadowRoot!.querySelector('[role="status"]')?.textContent).toContain(
    "You can leave this page.",
  );
});

it("keeps keyboard focus on each working action and returns it to Accept all", async () => {
  const more = deferred<ContentSuggestionRead>();
  const saved = deferred<void>();
  const first = read({ run: run({ waiting: 1, state: "done" }), next: "more" });
  const { el } = await mount({
    getContentSuggestions: async (query: { after?: string }) =>
      query.after ? more.promise : first,
    saveContentTranslations: () => saved.promise,
  });
  const strip = bar(el).shadowRoot!;
  const opener = () => strip.querySelector<HTMLElement>("[data-test=accept-all]")!;
  await vi.waitFor(() => expect(opener()).toBeTruthy());
  await userEvent.click(opener());
  expect.soft(opener().hasAttribute("loading")).toBe(true);
  expect.soft(strip.activeElement).toBe(opener());
  expect
    .soft(strip.querySelector("[data-test=review-suggestions]")?.getAttribute("variant"))
    .toBe("secondary");
  more.resolve(read({ suggestions: [offered("bread")] }));
  const dialog = () => el.shadowRoot!.querySelector("dashboard-content-accept-dialog");
  await vi.waitFor(() => expect(dialog()).not.toBeNull());
  const root = dialog()!.shadowRoot!;
  const confirm = root.querySelector("wt-button:not([slot])")!;
  await userEvent.click(confirm);
  expect.soft(confirm.hasAttribute("loading")).toBe(true);
  expect.soft(root.querySelector("wt-modal")!.dismissible).toBe(false);
  expect.soft(root.activeElement).toBe(confirm);
  saved.resolve();
  await vi.waitFor(() => expect(dialog()).toBeNull());
  expect.soft(strip.activeElement).toBe(opener());
  expect(
    button(el).compareDocumentPosition(opener()) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

it("returns focus to the heading when accepting the last name removes the banner", async () => {
  const { el } = await mount({
    getContentSuggestions: vi
      .fn()
      .mockResolvedValueOnce(
        read({
          run: run({ waiting: 1, state: "done" }),
          suggestions: [offered("bread")],
        }),
      )
      .mockResolvedValue(read()),
  });
  await vi.waitFor(() => expect(bar(el).run?.waiting).toBe(1));
  await userEvent.click(bar(el).shadowRoot!.querySelector("[data-test=accept-all]")!);
  const root = el.shadowRoot!;
  const dialog = root.querySelector("dashboard-content-accept-dialog")!;
  await userEvent.click(dialog.shadowRoot!.querySelector("wt-button:not([slot])")!);
  await vi.waitFor(() => expect(bar(el).run).toBeNull());
  await vi.waitFor(() => expect(root.activeElement).toBe(root.querySelector("h1")));
});

it.each(["connection.failed", "cloud.unavailable", "content.translation_stale", "refresh"])(
  "recovers from a failed confirmation read without saving (%s)",
  async (code) => {
    const live = new LiveData();
    const first = read({ run: run({ waiting: 1, state: "done" }), next: "more" });
    const getContentSuggestions = vi
      .fn()
      .mockResolvedValueOnce(first)
      .mockRejectedValueOnce({ code: code === "refresh" ? "connection.failed" : code })
      .mockResolvedValue(read({ suggestions: [offered("bread")] }));
    const { el, api } = await mount({ getContentSuggestions }, live);
    await vi.waitFor(() => expect(bar(el).run?.waiting).toBe(1));
    await userEvent.click(bar(el).shadowRoot!.querySelector("[data-test=accept-all]")!);
    const root = el.shadowRoot!;
    await vi.waitFor(() => expect(root.querySelector("[data-first-read-failed]")).not.toBeNull());
    expect(bar(el).error).toBe("");
    expect(root.querySelector("dashboard-content-accept-dialog")).toBeNull();
    if (code === "refresh") {
      live.invalidate([{ type: "content_suggestion_jobs" }]);
      await vi.waitFor(() => expect(root.querySelector("[data-first-read-failed]")).toBeNull());
      expect(api.saveContentTranslations).not.toHaveBeenCalled();
      return;
    }
    root.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await vi.waitFor(() =>
      expect(root.querySelector("dashboard-content-accept-dialog")).not.toBeNull(),
    );
    expect(root.querySelector("[data-first-read-failed]")).toBeNull();
    expect(api.getContentSuggestions).toHaveBeenLastCalledWith({});
    expect(api.saveContentTranslations).not.toHaveBeenCalled();
  },
);

it.each([
  [102, "The save could not be confirmed. Names: 100. Not sent: 2."],
  [13, "The save could not be confirmed. Names: 13."],
  [1, null],
] as const)(
  "distinguishes a lost reply from names never sent for %i names",
  async (count, message) => {
    setLocale("en-GB");
    const { el } = await mount({
      getContentSuggestions: async () =>
        read({
          run: run({ state: "done", waiting: count }),
          suggestions: Array.from({ length: count }, (_, i) => offered(String(i))),
        }),
      saveContentTranslations: async () => {
        if (message === null) el.remove();
        throw { code: "connection.timed_out" };
      },
      getContentTranslationCells: vi.fn().mockRejectedValue({ code: "connection.failed" }),
    });
    await vi.waitFor(() => expect(bar(el).run?.waiting).toBe(count));
    await userEvent.click(bar(el).shadowRoot!.querySelector("[data-test=accept-all]")!);
    const dialog = el.shadowRoot!.querySelector("dashboard-content-accept-dialog")!;
    await userEvent.click(dialog.shadowRoot!.querySelector("wt-button:not([slot])")!);
    if (message === null) {
      expect(el.isConnected).toBe(false);
      await el.updateComplete;
      expect(bar(el).error).toBe("");
    } else await vi.waitFor(() => expect(bar(el).error).toBe(message));
  },
);

it("refreshes the strip if no offered names remain when Accept all reads the list", async () => {
  const first = read({ run: run({ state: "done", waiting: 1 }) });
  const getContentSuggestions = vi.fn().mockResolvedValueOnce(first).mockResolvedValue(read());
  const { el } = await mount({ getContentSuggestions });
  await vi.waitFor(() => expect(bar(el).run?.waiting).toBe(1));
  await userEvent.click(bar(el).shadowRoot!.querySelector("[data-test=accept-all]")!);
  await vi.waitFor(() => expect(bar(el).run).toBeNull());
  expect(el.shadowRoot!.querySelector("dashboard-content-accept-dialog")).toBeNull();
});

it("opens the last image name from its language even when Accept all excludes it", async () => {
  const url = location.href;
  const state = history.state;
  history.replaceState(null, "", "/translations");
  try {
    const owners = { kind: "image" } as const;
    const target = translations();
    const photo = {
      ...target.rows[0]!.cells[0]!,
      kind: owners.kind,
      owners,
      staffText: "Cake",
      defaultText: "Cake",
      effectiveDefaultText: "Cake",
    };
    const text = "A".repeat(201);
    const suggestion = {
      ...offered(photo.id),
      kind: owners.kind,
      item: { name: "Cake" },
      cell: { kind: owners.kind, id: photo.id, language: photo.language, field: photo.field },
      expected: photo.expected,
      offered: false,
      text,
    };
    const { el } = await mount({
      getContentTranslationReferences: async () => [{ kind: owners.kind, id: photo.id }],
      getContentTranslationTargets: async () => ({
        ...target,
        rows: [{ kind: owners.kind, id: photo.id, name: "Cake", owners, cells: [photo] }],
      }),
      getContentSuggestions: async () =>
        read({ run: run({ state: "done" }), suggestions: [suggestion] }),
    });
    const root = el.shadowRoot!;
    const missing = () =>
      root
        .querySelector("wt-data-table")
        ?.shadowRoot?.querySelector("[data-test=missing-translations-es]");
    await vi.waitFor(() => expect(missing()).toBeInstanceOf(HTMLElement));
    await userEvent.click(missing()!);
    await vi.waitFor(() => {
      const field = root
        .querySelector("dashboard-content-translations-dialog")
        ?.shadowRoot?.querySelector("dashboard-content-translation-window")
        ?.shadowRoot?.querySelector('wt-input[lang="es"]')
        ?.shadowRoot?.querySelector("input");
      expect(field?.value).toBe(text);
      expect(field).toBeEnabled();
    });
    expect(bar(el).shadowRoot!.querySelector("[data-test=accept-all]")).toBeNull();
  } finally {
    history.replaceState(state, "", url);
  }
});

it.each(["skip", "save"])(
  "finishes Review on the last %s and shows what still waits",
  async (action) => {
    const cell = translations().rows[0]!.cells[0]!;
    let saved = false;
    const { el } = await mount({
      getContentSuggestions: async () =>
        saved
          ? read()
          : read({
              run: run({ state: "done", waiting: 1 }),
              suggestions: [{ ...offered(cell.id), expected: cell.expected }],
            }),
      saveContentTranslations: async () => {
        saved = true;
        return { saved: [{ ...cell, text: "Suggested", effectiveText: "Suggested" }] };
      },
    });
    const review = () => bar(el).shadowRoot!.querySelector("[data-test=review-suggestions]");
    await vi.waitFor(() => expect(review()).toBeTruthy());
    await userEvent.click(review()!);
    const root = el.shadowRoot!.querySelector("dashboard-content-translations-dialog")!.shadowRoot!;
    const button = () =>
      root.querySelector<HTMLElementTagNameMap["wt-button"]>(`[data-test=${action}]`);
    await vi.waitFor(() => expect(button()?.disabled).toBe(false));
    await userEvent.click(button()!);
    await vi.waitFor(() => expect(root.querySelector("[data-test=complete]")).toBeTruthy());
    expect(saved).toBe(action === "save");
    await vi.waitFor(() => expect(Boolean(review())).toBe(action === "skip"));
  },
);

it("opens the amber count with Show on Out of date, between To review and Missing", async () => {
  const url = location.href;
  const state = history.state;
  onTestFinished(() => history.replaceState(state, "", url));
  history.replaceState(null, "", "/translations");
  setLocale("en-GB");
  const { el, api } = await mount({
    getContentTranslationGaps: async () => [{ language: "es", count: 0, outOfDate: 1 }],
  });
  const link = () =>
    el
      .shadowRoot!.querySelector("wt-data-table")
      ?.shadowRoot?.querySelector<HTMLElementTagNameMap["wt-button"]>(
        "[data-test=outdated-translations-es]",
      );
  await vi.waitFor(() => expect(link()).toBeTruthy());
  expect(link()!.href).toBe("/translations/language/es/view/outdated");
  await userEvent.click(link()!);
  await vi.waitFor(() =>
    expect(api.getContentTranslationReferences).toHaveBeenCalledExactlyOnceWith({
      languages: ["es"],
      show: "outdated",
    }),
  );
  expect(location.pathname).toBe("/translations/language/es/view/outdated");
  const dialog = el.shadowRoot!.querySelector("dashboard-content-translations-dialog")!.shadowRoot!;
  const show =
    dialog.querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox[name=show]")!;
  await vi.waitFor(() =>
    expect(show.options.map(({ label }) => label)).toEqual([
      "To review",
      "Out of date",
      "Missing",
      "Everything",
    ]),
  );
  expect(show.value).toBe("outdated");
});

it("combines Show, Kind and Search and ends Everything with Save alone", async () => {
  setLocale("en-GB");
  const { el, api } = await mount({
    getContentSuggestions: async () => read({ run: run({ state: "done", waiting: 1 }) }),
  });
  const review = () => bar(el).shadowRoot!.querySelector("[data-test=review-suggestions]");
  await vi.waitFor(() => expect(review()).toBeTruthy());
  await userEvent.click(review()!);
  const root = el.shadowRoot!.querySelector("dashboard-content-translations-dialog")!.shadowRoot!;
  const change = async (name: string, value: string) => {
    const field = root.querySelector(`[name="${name}"]`);
    expect(field, name).toBeTruthy();
    field!.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
    await nextTask();
  };
  await vi.waitFor(() => expect(root.querySelector("[data-test=skip]")).toBeTruthy());
  await change("show", "missing");
  await change("kind", "product");
  await change("search", "one");
  const filter = { languages: ["en", "es"], kind: "product", search: "one" };
  await vi.waitFor(() =>
    expect(api.getContentTranslationReferences).toHaveBeenLastCalledWith({
      ...filter,
      show: "missing",
    }),
  );
  await change("search", "one more");
  await change("show", "everything");
  expect(api.getContentTranslationReferences).toHaveBeenLastCalledWith({
    ...filter,
    search: "one more",
    show: "everything",
  });
  expect(root.querySelector("[data-test=skip]")).toBeNull();
  expect(root.querySelector("[data-test=save]")?.textContent?.trim()).toBe("Save");
});

it.each(["missing", "everything"])(
  "opens %s from the Spanish row without starting a run",
  async (show) => {
    const url = location.href;
    const state = history.state;
    onTestFinished(() => history.replaceState(state, "", url));
    history.replaceState(null, "", "/translations");
    const { el, api } = await mount({
      getContentSuggestions: async () =>
        read({
          suggestions: [
            {
              ...offered("one"),
              language: null,
              cell: null,
              expected: null,
              text: null,
              offered: false,
              fix: { field: "internal", wrong: "STAFF one", right: "STAFF One" },
            },
          ],
        }),
    });
    const link = () =>
      el
        .shadowRoot!.querySelector("wt-data-table")
        ?.shadowRoot?.querySelector(
          show === "missing"
            ? "[data-test=missing-translations-es]"
            : 'a[href="/translations/language/es"]',
        );
    await vi.waitFor(() => expect(link()).toBeTruthy());
    await userEvent.click(link()!);
    const dialog = el.shadowRoot!.querySelector(
      "dashboard-content-translations-dialog",
    )!.shadowRoot!;
    await vi.waitFor(() =>
      expect(dialog.querySelector("dashboard-content-translation-window")).toBeTruthy(),
    );
    expect(api.getContentTranslationReferences).toHaveBeenCalledExactlyOnceWith({
      languages: ["es"],
      show,
    });
    expect(dialog.querySelector("wt-combobox[name=show]")).toHaveProperty("value", show);
    const item = dialog.querySelector("dashboard-content-translation-window")!.shadowRoot!;
    expect(item.querySelector(".staff-note")?.textContent).toContain("STAFF One");
    expect(item.querySelector("a")?.getAttribute("href")).toContain("one");
    expect(dialog.querySelector("[data-test=save]")).toHaveProperty("disabled", true);
    expect(api.startContentSuggestions).not.toHaveBeenCalled();
  },
);
