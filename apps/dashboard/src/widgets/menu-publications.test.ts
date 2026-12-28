import { EMPTY_REQUIRED } from "@waitron/ui";
import { LiveData } from "@waitron/dashboard-kit";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import type { DataTableColumn } from "@waitron/ui";
import { page, userEvent } from "vitest/browser";
import { chooseOption, formMessageOf } from "@waitron/ui/src/test-helpers.js";
import {
  cleanupWidgets,
  closeReportsDelivered,
  mountMenuPublications as mountWidget,
} from "./test-helpers.js";
import "./menu-publications.js";
import { overtakeSentence, type MenuPublicationsPanel } from "./menu-publications.js";
import type { DashboardApi, MenuPreview, MenuPublicationsAnswer } from "../api/client.js";
import type { ActivationTime } from "../api/menu-api.js";
import { setLocale } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";

type Edition = MenuPublicationsAnswer["editions"][number];

function edition(
  number: number,
  state: Edition["state"],
  activatesAt: string,
  local: Partial<Edition["local"]> & { date: string; time: string },
): Edition {
  return {
    versionId: `v-lunch-${number}`,
    number,
    state,
    activatesAt,
    queuedAt: "2026-10-07T08:00:00.000Z",
    cancelledAt: state === "cancelled" ? "2026-10-07T08:30:00.000Z" : null,
    contentHash: String(number).repeat(64),
    local: { offset: "+02:00", repeated: false, ...local },
  };
}

/** As the route lists them: the queued editions soonest first, then the settled ones. */
function queue(): MenuPublicationsAnswer {
  return {
    timeZone: "Europe/Madrid",
    live: {
      versionId: "v-lunch-1",
      number: 1,
      since: "2026-10-07T08:00:00.000Z",
      local: { date: "2026-10-07", time: "10:00", offset: "+02:00", repeated: false },
    },
    editions: [
      edition(2, "queued", "2026-10-08T06:00:00.000Z", { date: "2026-10-08", time: "08:00" }),
      edition(4, "queued", "2026-10-25T01:30:00.000Z", {
        date: "2026-10-25",
        time: "02:30",
        offset: "+01:00",
        repeated: true,
      }),
      edition(3, "cancelled", "2026-10-09T06:00:00.000Z", { date: "2026-10-09", time: "08:00" }),
      edition(1, "activated", "2026-10-07T08:00:00.000Z", { date: "2026-10-07", time: "10:00" }),
    ],
  };
}

function stubApi(overrides: Partial<Record<keyof DashboardApi, unknown>> = {}) {
  return {
    getMenuPublications: vi.fn(async () => queue()),
    cancelMenuPublication: vi.fn().mockResolvedValue(undefined),
    scheduleMenuPublication: vi.fn().mockResolvedValue({
      versionId: "v-lunch-5",
      number: 5,
      activatesAt: "2026-10-10T10:00:00.000Z",
    }),
    rescheduleMenuPublication: vi.fn().mockResolvedValue({
      versionId: "v-lunch-2",
      number: 2,
      activatesAt: "2026-10-08T07:00:00.000Z",
    }),
    ...overrides,
  } as unknown as DashboardApi & {
    getMenuPublications: ReturnType<typeof vi.fn>;
    cancelMenuPublication: ReturnType<typeof vi.fn>;
    scheduleMenuPublication: ReturnType<typeof vi.fn>;
    rescheduleMenuPublication: ReturnType<typeof vi.fn>;
  };
}

const DRAFT_HASH = "d".repeat(64);

/** The open menu's preview: no clashes, v1 live, and a draft unlike every listed edition. */
function draftPreview(overrides: Partial<MenuPreview> = {}): MenuPreview {
  return {
    setMenuProblems: [],
    clashes: [],
    hash: DRAFT_HASH,
    changes: [],
    warnings: [],
    status: {
      state: "changed",
      clashes: 0,
      version: 1,
      publishedAt: "2026-10-07T08:00:00.000Z",
      hash: "1".repeat(64),
    },
    document: {} as MenuPreview["document"],
    live: null,
    ...overrides,
  };
}

async function flush(el: MenuPublicationsPanel): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
  const table = el.shadowRoot!.querySelector("wt-data-table");
  if (table) await table.updateComplete;
}

async function mount(
  api: DashboardApi = stubApi(),
  props: Partial<MenuPublicationsPanel> = {},
): Promise<MenuPublicationsPanel> {
  const { el } = await mountWidget<MenuPublicationsPanel>("dashboard-menu-publications", {
    api,
    menuId: "menu-lunch",
    menuName: "Lunch Menu",
    ...props,
  });
  await flush(el);
  return el;
}

function table(el: MenuPublicationsPanel) {
  return el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-data-table"]>(
    'wt-data-table[data-test="editions"]',
  )!;
}

function cell(el: MenuPublicationsPanel, testId: string): string | null {
  const found = table(el)?.shadowRoot!.querySelector(`[data-test="${testId}"]`) ?? null;
  return found === null ? null : found.textContent!.replace(/\s+/g, " ").trim();
}

function rowMenu(el: MenuPublicationsPanel, versionId: string) {
  return table(el)?.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
    `tr[data-row-key="${versionId}"] wt-row-actions`,
  );
}

function dialog(el: MenuPublicationsPanel): HTMLElementTagNameMap["wt-dialog"] {
  return el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-dialog"]>(
    'wt-dialog[data-test="cancel-dialog"]',
  )!;
}

function inShadow(el: MenuPublicationsPanel, testId: string): HTMLElement | null {
  return el.shadowRoot!.querySelector<HTMLElement>(`[data-test="${testId}"]`);
}
function editionsPanel(el: MenuPublicationsPanel): Element | null {
  return (
    inShadow(el, "editions-error")?.querySelector("[data-first-read-failed]") ??
    table(el)?.shadowRoot?.querySelector("[data-first-read-failed]") ??
    null
  );
}
function editionsRetry(el: MenuPublicationsPanel): HTMLElement | null {
  return editionsPanel(el)?.querySelector("[data-first-read-retry]") ?? null;
}

async function openCancel(el: MenuPublicationsPanel, versionId = "v-lunch-2"): Promise<void> {
  rowMenu(el, versionId)!.shadowRoot!.querySelector<HTMLButtonElement>("button")!.click();
  rowMenu(el, versionId)!.querySelector<HTMLElement>(`[data-test="cancel-${versionId}"]`)!.click();
  await flush(el);
}

async function messageIn(confirmation: HTMLElementTagNameMap["wt-dialog"]): Promise<string> {
  return (
    (await formMessageOf(confirmation.querySelector("wt-form-actions")!))?.textContent?.trim() ?? ""
  );
}

beforeEach(async () => {
  await page.viewport(1280, 900);
  setLocale("en");
  vi.setSystemTime(new Date("2026-10-01T12:00:00Z"));
});
afterEach(async () => {
  vi.useRealTimers();
  await closeReportsDelivered();
  cleanupWidgets();
  setLocale("es-ES");
});

describe("a menu's scheduled versions", () => {
  it("A547 moves focus from the first schedule's disappearing opener to its new heading", async () => {
    let refresh!: (answer: MenuPublicationsAnswer) => void;
    const read = vi
      .fn()
      .mockResolvedValueOnce({ ...queue(), editions: [] })
      .mockImplementationOnce(
        () =>
          new Promise<MenuPublicationsAnswer>((resolve) => {
            refresh = resolve;
          }),
      );
    const api = stubApi({ getMenuPublications: read });
    const el = await mount(api, { preview: draftPreview() });
    await openSchedule(el);
    await enter(el, "date", "2030-01-01");
    await enter(el, "time", "12:00");
    const closed = new Promise((resolve) =>
      scheduleDialog(el).addEventListener("wt-close", resolve, { once: true }),
    );
    await submit(el);
    await closed;
    await new Promise(requestAnimationFrame);
    expect(el.shadowRoot!.activeElement).toBe(inShadow(el, "schedule-open"));
    refresh({ ...queue(), editions: [{ ...queue().editions[0]!, contentHash: DRAFT_HASH }] });
    await vi.waitFor(() => expect(inShadow(el, "schedule-open")).toBeNull());
    await vi.waitFor(() =>
      expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector("h2")),
    );
  });

  it("reads the open menu's editions and lists each with its venue-local time and state", async () => {
    vi.setSystemTime(new Date("2026-10-07T22:30:00Z"));
    const api = stubApi();
    const el = await mount(api);
    expect(api.getMenuPublications).toHaveBeenCalledWith("menu-lunch");
    expect(cell(el, "version-v-lunch-2")).toBe("Version 2");
    expect(cell(el, "time-v-lunch-2")).toBe("Today 08:00");
    expect(cell(el, "version-v-lunch-2")).not.toBeNull();
    expect(cell(el, "time-v-lunch-4")).toBe("25 Oct 02:30 (UTC+01:00)");
    expect(cell(el, "version-v-lunch-4")).not.toBeNull();
    expect(cell(el, "version-v-lunch-3")).toBeNull();
    expect(cell(el, "time-v-lunch-3")).toBeNull();
    expect(cell(el, "state-v-lunch-3")).toBeNull();
    expect(cell(el, "state-v-lunch-1")).toBeNull();
    expect(
      [...table(el).shadowRoot!.querySelectorAll("tbody tr")].map((row) =>
        row.getAttribute("data-row-key"),
      ),
    ).toEqual(["v-lunch-2", "v-lunch-4"]);
  });

  it("lists them in Spanish", async () => {
    setLocale("es-ES");
    const el = await mount();
    expect(cell(el, "version-v-lunch-2")).toBe("Versión 2");
    expect(cell(el, "time-v-lunch-2")).toBe("8 oct 08:00");
    expect(cell(el, "version-v-lunch-2")).not.toBeNull();
    expect(cell(el, "time-v-lunch-4")).toBe("25 oct 02:30 (UTC+01:00)");
    expect(cell(el, "state-v-lunch-3")).toBeNull();
    expect(cell(el, "state-v-lunch-1")).toBeNull();
  });

  it.each([
    ["ca-ES", "Avui 08:00"],
    ["ca-ES-valencia", "Hui 08:00"],
  ])(
    "uses the menu screen language for dates and preserves venue time in %s",
    async (locale, today) => {
      setLocale(locale);
      vi.setSystemTime(new Date("2026-10-07T22:30:00Z"));
      const el = await mount();
      expect.soft(cell(el, "time-v-lunch-2")).toBe(today);
      const repeated = cell(el, "time-v-lunch-4");
      expect.soft(repeated).toContain("25 d’oct.");
      expect.soft(repeated).toMatch(/02:30 \(UTC\+01:00\)$/);
      await openCancel(el, "v-lunch-4");
      expect(inShadow(el, "cancel-question")?.textContent?.trim()).toContain(
        "25 d’oct. 2026, 02:30 (UTC+01:00)?",
      );
    },
  );

  it.each([
    ["ca-ES", "01", "1"],
    ["ca-ES-valencia", "11", "11"],
  ])(
    "uses an article before the scheduled date in the %s cancel question",
    async (locale, day, shownDay) => {
      setLocale(locale);
      const date = `2026-11-${day}`;
      const listed = {
        ...queue(),
        editions: [
          edition(2, "queued", `${date}T07:00:00.000Z`, { date, time: "08:00", offset: "+01:00" }),
        ],
      };
      const el = await mount(stubApi({ getMenuPublications: vi.fn().mockResolvedValue(listed) }));
      await openCancel(el);
      expect(inShadow(el, "cancel-question")?.textContent?.trim()).toContain(
        `el dia ${shownDay} de nov. 2026, 08:00?`,
      );
    },
  );

  it("formats dates in English when the publication text falls back to English", async () => {
    setLocale("fr-FR");
    const el = await mount();
    expect(cell(el, "time-v-lunch-2")).toBe("8 Oct 08:00");
    await openCancel(el);
    expect(inShadow(el, "cancel-question")?.textContent?.trim()).toContain(
      "scheduled for 8 Oct 2026, 08:00",
    );
  });

  it("keeps a row menu, pinned at the end, on the queued rows alone", async () => {
    const el = await mount();
    const columns = table(el).columns as DataTableColumn<unknown>[];
    expect(columns.at(-1)).toMatchObject({ key: "actions", pinned: "end" });
    for (const queued of ["v-lunch-2", "v-lunch-4"]) {
      const menu = rowMenu(el, queued)!;
      expect(menu.querySelector(`[data-test="cancel-${queued}"]`)!.textContent!.trim()).toBe(
        "Cancel this version…",
      );
    }
    expect(rowMenu(el, "v-lunch-2")!.getAttribute("label")).toBe("Actions: Version 2");
    expect(rowMenu(el, "v-lunch-3")).toBeNull();
    expect(rowMenu(el, "v-lunch-1")).toBeNull();
  });

  it("does not render a status column or settled rows", async () => {
    const el = await mount();
    expect(table(el).columns.map((column) => column.key)).toEqual(["version", "time", "actions"]);
    expect(cell(el, "version-v-lunch-3")).toBeNull();
    expect(cell(el, "version-v-lunch-1")).toBeNull();
  });

  it("shows the Actions icon with its accessible name inside text that may break anywhere", async () => {
    const api = stubApi();
    const { el, host } = await mountWidget<MenuPublicationsPanel>("dashboard-menu-publications", {
      api,
      menuId: "menu-lunch",
      menuName: "Lunch Menu",
    });
    host.style.overflowWrap = "anywhere";
    await flush(el);
    const heading = table(el).shadowRoot!.querySelector("th[data-actions]")!;
    await expect.element(page.elementLocator(heading)).toHaveAccessibleName("Actions");
    const icon = heading.querySelector('wt-icon[name="kebab"]')!;
    await expect.element(page.elementLocator(icon.shadowRoot!.querySelector("svg")!)).toBeVisible();
  });

  it("asks before cancelling, and Keep it sends nothing", async () => {
    const api = stubApi();
    const el = await mount(api);
    await openCancel(el);
    expect(dialog(el).open).toBe(true);
    expect(inShadow(el, "cancel-question")!.textContent!.trim()).toBe(
      "Cancel version 2, scheduled for 8 Oct 2026, 08:00? Its number is not used again.",
    );
    inShadow(el, "cancel-keep")!.click();
    await flush(el);
    expect(dialog(el).open).toBe(false);
    expect(api.cancelMenuPublication).not.toHaveBeenCalled();
  });

  it("asks in Spanish", async () => {
    setLocale("es-ES");
    const el = await mount();
    await openCancel(el);
    expect(inShadow(el, "cancel-question")!.textContent!.trim()).toBe(
      "¿Cancelar la versión 2, programada para el 8 oct 2026, 08:00? Su número no se vuelve a usar.",
    );
  });

  it("cancels the version once on confirmation, closes the dialog and reads the list again", async () => {
    const api = stubApi();
    const el = await mount(api);
    await openCancel(el);
    inShadow(el, "cancel-confirm")!.click();
    await flush(el);
    await flush(el);
    expect(api.cancelMenuPublication.mock.calls).toEqual([["menu-lunch", "v-lunch-2"]]);
    expect(dialog(el).open).toBe(false);
    expect(api.getMenuPublications).toHaveBeenCalledTimes(2);
  });

  it("closes the dialog after a cancel whose list read then fails, and shows that as a load failure", async () => {
    const read = vi
      .fn()
      .mockResolvedValueOnce(queue())
      .mockRejectedValue({ code: "connection.failed" });
    const api = stubApi({ getMenuPublications: read });
    const el = await mount(api);
    await openCancel(el);
    inShadow(el, "cancel-confirm")!.click();
    await flush(el);
    await flush(el);
    expect(api.cancelMenuPublication).toHaveBeenCalledTimes(1);
    expect(dialog(el).open).toBe(false);
    expect(editionsPanel(el)?.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      "Can't reach the box.",
    );
    expect(editionsRetry(el)).not.toBeNull();
  });

  it("hands focus back to the row menu after Keep it, and to the heading after a cancel", async () => {
    const el = await mount();
    await openCancel(el);
    inShadow(el, "cancel-keep")!.click();
    await flush(el);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const trigger = rowMenu(el, "v-lunch-2")!.shadowRoot!.querySelector("button")!;
    expect(rowMenu(el, "v-lunch-2")!.shadowRoot!.activeElement).toBe(trigger);
    await openCancel(el);
    inShadow(el, "cancel-confirm")!.click();
    await flush(el);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector("h2"));
  });

  it("closes on Escape, sending nothing", async () => {
    const api = stubApi();
    const el = await mount(api);
    await openCancel(el);
    dialog(el).shadowRoot!.querySelector("dialog")!.close();
    await closeReportsDelivered();
    await flush(el);
    expect(dialog(el).open).toBe(false);
    expect(api.cancelMenuPublication).not.toHaveBeenCalled();
  });

  it("sends one cancel however often the confirmation is pressed while it is out", async () => {
    let answer!: () => void;
    const api = stubApi({
      cancelMenuPublication: vi.fn(() => new Promise<void>((resolve) => (answer = resolve))),
    });
    const el = await mount(api);
    await openCancel(el);
    inShadow(el, "cancel-confirm")!.click();
    await flush(el);
    inShadow(el, "cancel-confirm")!.click();
    await flush(el);
    expect(api.cancelMenuPublication).toHaveBeenCalledTimes(1);
    answer();
    await flush(el);
    await flush(el);
    expect(dialog(el).open).toBe(false);
  });

  it("drops a list that arrives for a menu it no longer follows, and waits for the new one", async () => {
    let lunch!: (value: MenuPublicationsAnswer) => void;
    let dinner!: (value: MenuPublicationsAnswer) => void;
    const read = vi.fn(
      (menuId: string) =>
        new Promise<MenuPublicationsAnswer>((resolve) => {
          if (menuId === "menu-lunch") lunch = resolve;
          else dinner = resolve;
        }),
    );
    const el = await mount(stubApi({ getMenuPublications: read }), { preview: draftPreview() });
    el.menuId = "menu-dinner";
    await flush(el);
    await flush(el);
    lunch(queue());
    await flush(el);
    expect(cell(el, "version-v-lunch-2")).toBeNull();
    expect(table(el)).toBeNull();
    expect(inShadow(el, "schedule-open")).toBeNull();
    dinner({ timeZone: "Europe/Madrid", live: null, editions: [] });
    await flush(el);
    await flush(el);
    expect(table(el)).toBeNull();
    expect(inShadow(el, "schedule-open")).not.toBeNull();
  });

  it("does not show the list read after a cancel once it follows another menu", async () => {
    let refreshed!: (value: MenuPublicationsAnswer) => void;
    const read = vi
      .fn()
      .mockResolvedValueOnce(queue())
      .mockImplementationOnce(
        () => new Promise<MenuPublicationsAnswer>((resolve) => (refreshed = resolve)),
      )
      .mockResolvedValue({ timeZone: "Europe/Madrid", live: null, editions: [] });
    const el = await mount(stubApi({ getMenuPublications: read }));
    await openCancel(el);
    inShadow(el, "cancel-confirm")!.click();
    await flush(el);
    el.menuId = "menu-dinner";
    await flush(el);
    await flush(el);
    refreshed(queue());
    await flush(el);
    expect(read.mock.calls).toEqual([["menu-lunch"], ["menu-lunch"], ["menu-dinner"]]);
    expect(cell(el, "version-v-lunch-2")).toBeNull();
  });

  it("clears a failed re-read's error once a later live read succeeds", async () => {
    const live = new LiveData();
    const read = vi
      .fn()
      .mockResolvedValueOnce(queue())
      .mockRejectedValueOnce({ code: "connection.failed" })
      .mockResolvedValue(queue());
    const el = await mount(stubApi({ liveData: live, getMenuPublications: read }));
    await openCancel(el);
    inShadow(el, "cancel-confirm")!.click();
    await flush(el);
    await flush(el);
    expect(inShadow(el, "editions-error")).toBeNull();
    expect(
      table(el)
        ?.shadowRoot?.querySelector("[data-first-read-failed]")
        ?.querySelector('[role="alert"]')
        ?.textContent?.trim(),
    ).toBe("Can't reach the box.");
    live.invalidate([{ type: "menu_releases" }]);
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(3));
    await flush(el);
    await flush(el);
    expect(editionsPanel(el)).toBeNull();
    expect(editionsRetry(el)).toBeNull();
    expect(cell(el, "version-v-lunch-2")).toBe("Version 2");
  });

  it.each(["menu_publication.not_queued", "menu_publication.not_found"])(
    "reads the list again after a %s refusal, keeping the dialog and its sentence",
    async (code) => {
      const settled = queue();
      settled.editions[0] = { ...settled.editions[0]!, state: "activated" };
      const read = vi.fn().mockResolvedValueOnce(queue()).mockResolvedValue(settled);
      const api = stubApi({
        getMenuPublications: read,
        cancelMenuPublication: vi.fn().mockRejectedValue({ code, params: {} }),
      });
      const el = await mount(api);
      await openCancel(el);
      inShadow(el, "cancel-confirm")!.click();
      await flush(el);
      await flush(el);
      expect(read).toHaveBeenCalledTimes(2);
      expect(cell(el, "version-v-lunch-2")).toBeNull();
      expect(rowMenu(el, "v-lunch-2")).toBeNull();
      expect(dialog(el).open).toBe(true);
      expect(await messageIn(dialog(el))).toBe(codeMessage(code));
    },
  );

  it("keeps the dialog's refusal when a live read succeeds after it", async () => {
    const live = new LiveData();
    const api = stubApi({
      liveData: live,
      cancelMenuPublication: vi.fn().mockRejectedValue({ code: "connection.failed" }),
    });
    const el = await mount(api);
    await openCancel(el);
    inShadow(el, "cancel-confirm")!.click();
    await flush(el);
    await flush(el);
    live.invalidate([{ type: "menu_releases" }]);
    await vi.waitFor(() => expect(api.getMenuPublications).toHaveBeenCalledTimes(2));
    await flush(el);
    expect(dialog(el).open).toBe(true);
    expect(await messageIn(dialog(el))).toBe(codeMessage("connection.failed"));
  });

  it("follows another menu when it is given one, dropping the first menu's list", async () => {
    const other = { timeZone: "Europe/Madrid", live: null, editions: [] };
    const read = vi.fn(async (menuId: string) => (menuId === "menu-lunch" ? queue() : other));
    const el = await mount(stubApi({ getMenuPublications: read }));
    expect(cell(el, "version-v-lunch-2")).toBe("Version 2");
    el.menuId = "menu-dinner";
    await flush(el);
    await flush(el);
    expect(read).toHaveBeenLastCalledWith("menu-dinner");
    expect(cell(el, "version-v-lunch-2")).toBeNull();
    expect(table(el)).toBeNull();
  });

  it("shows a refusal above the dialog's buttons and keeps it open", async () => {
    const api = stubApi({
      cancelMenuPublication: vi.fn().mockRejectedValue({
        code: "menu_publication.not_queued",
        params: { menuId: "menu-lunch", versionId: "v-lunch-2", state: "activated" },
      }),
    });
    const el = await mount(api);
    await openCancel(el);
    inShadow(el, "cancel-confirm")!.click();
    await flush(el);
    await flush(el);
    expect(api.cancelMenuPublication).toHaveBeenCalledTimes(1);
    expect(dialog(el).open).toBe(true);
    expect(await messageIn(dialog(el))).toBe(codeMessage("menu_publication.not_queued"));
  });

  it.each([
    { editions: [] },
    { editions: queue().editions.filter((edition) => edition.state !== "queued") },
  ])("A547 hides the heading and table without queued editions (%j)", async ({ editions }) => {
    const el = await mount(
      stubApi({
        getMenuPublications: vi.fn(async () => ({
          timeZone: "Europe/Madrid",
          live: null,
          editions,
        })),
      }),
    );
    expect(el.shadowRoot!.querySelector("h2")).toBeNull();
    expect(table(el)).toBeNull();
  });

  it.each([false, true])(
    "shows a failed read with Try again, recovering to an empty queue: %s",
    async (empty) => {
      const read = vi
        .fn()
        .mockRejectedValueOnce({ code: "time_zone.unreadable", params: {} })
        .mockResolvedValue(empty ? { ...queue(), editions: [] } : queue());
      const el = await mount(stubApi({ getMenuPublications: read }));
      expect(editionsPanel(el)?.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
        `The publications could not be loaded. ${codeMessage("time_zone.unreadable")}`,
      );
      editionsRetry(el)!.click();
      await flush(el);
      await flush(el);
      expect(read).toHaveBeenCalledTimes(2);
      expect(editionsPanel(el)).toBeNull();
      expect(editionsRetry(el)).toBeNull();
      expect(cell(el, "version-v-lunch-2")).toBe(empty ? null : "Version 2");
    },
  );

  it("reads the list again when the schedule changes", async () => {
    const live = new LiveData();
    let answer = queue();
    const read = vi.fn(async () => answer);
    const el = await mount(stubApi({ liveData: live, getMenuPublications: read }));
    expect(cell(el, "version-v-lunch-2")).not.toBeNull();
    answer = queue();
    answer.editions[0] = { ...answer.editions[0]!, state: "cancelled" };
    live.invalidate([{ type: "menu_releases" }]);
    await vi.waitFor(() => expect(cell(el, "version-v-lunch-2")).toBeNull());
    expect(read).toHaveBeenCalledTimes(2);
  });
});

const OVERTAKES = "menu_publication.overtakes_queued";
const V2_IN_THE_WAY = {
  versionId: "v-lunch-2",
  number: 2,
  activatesAt: "2026-10-08T06:00:00.000Z",
};
const V3_IN_THE_WAY = {
  versionId: "v-lunch-3",
  number: 3,
  activatesAt: "2026-10-09T06:00:00.000Z",
};
const V4_IN_THE_WAY = {
  versionId: "v-lunch-4",
  number: 4,
  activatesAt: "2026-10-25T01:30:00.000Z",
};
const REPEATED = {
  code: "menu_publication.time_repeated",
  params: {
    date: "2026-10-25",
    time: "02:30",
    occurrences: [
      { at: "2026-10-25T00:30:00.000Z", offset: "+02:00" },
      { at: "2026-10-25T01:30:00.000Z", offset: "+01:00" },
    ],
  },
};

type Field = HTMLElementTagNameMap["wt-input"];
type Choice = HTMLElementTagNameMap["wt-combobox"];

function scheduleDialog(el: MenuPublicationsPanel): HTMLElementTagNameMap["wt-dialog"] {
  return el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-dialog"]>(
    'wt-dialog[data-test="schedule-dialog"]',
  )!;
}

function field(el: MenuPublicationsPanel, name: "date" | "time"): Field {
  return scheduleDialog(el).querySelector<Field>(`wt-input[name="${name}"]`)!;
}

function occurrence(el: MenuPublicationsPanel): Choice | null {
  return scheduleDialog(el).querySelector<Choice>('wt-combobox[name="occurrence"]');
}

function submitButton(el: MenuPublicationsPanel): HTMLElementTagNameMap["wt-button"] {
  return scheduleDialog(el).querySelector<HTMLElementTagNameMap["wt-button"]>(
    '[data-test="schedule-submit"]',
  )!;
}

async function openSchedule(el: MenuPublicationsPanel): Promise<void> {
  inShadow(el, "schedule-open")!.click();
  await flush(el);
  await scheduleDialog(el).updateComplete;
}

async function enter(el: MenuPublicationsPanel, name: "date" | "time", value: string) {
  const input = field(el, name);
  await input.updateComplete;
  await userEvent.fill(page.elementLocator(input.shadowRoot!.querySelector("input")!), value);
  await flush(el);
}

async function submit(el: MenuPublicationsPanel): Promise<void> {
  submitButton(el).click();
  await flush(el);
  await flush(el);
  await flush(el);
}

async function bottom(el: MenuPublicationsPanel): Promise<string> {
  return messageIn(scheduleDialog(el));
}

/** Opens the form on a draft unlike every edition, enters the time and submits it. */
async function scheduleAt(
  api: ReturnType<typeof stubApi>,
  date: string,
  time: string,
): Promise<MenuPublicationsPanel> {
  const el = await mount(api, { preview: draftPreview() });
  await openSchedule(el);
  await enter(el, "date", date);
  await enter(el, "time", time);
  await submit(el);
  return el;
}

describe("scheduling a publication", () => {
  it.each([
    ["ca-ES", "triïs"],
    ["ca-ES-valencia", "tries"],
  ])("localises the scheduling dialog in %s", async (locale, choose) => {
    setLocale(locale);
    const el = await mount(stubApi(), { preview: draftPreview() });
    await openSchedule(el);
    const form = scheduleDialog(el);
    expect(form.heading).toBe("Programa Lunch Menu");
    expect(form.textContent).toContain(
      `el dia i a l’hora que ${choose}, segons el rellotge del local (hora d’Europa central).`,
    );
    expect(field(el, "date").label).toBe("Data");
    expect(field(el, "time").label).toBe("Hora");
    expect(submitButton(el).textContent?.trim()).toBe("Programa");
  });

  it("opens a form with a required date and a required time, both marked", async () => {
    const el = await mount(stubApi(), { preview: draftPreview() });
    expect(inShadow(el, "schedule-open")!.textContent!.trim()).toBe("Publish later");
    await openSchedule(el);
    expect(scheduleDialog(el).open).toBe(true);
    for (const [name, type, label] of [
      ["date", "date", "Date"],
      ["time", "time", "Time"],
    ] as const) {
      const input = field(el, name);
      expect(input.type).toBe(type);
      expect(input.badInputMessage).toBe(
        name === "date" ? "Enter a valid date." : "Enter a valid time.",
      );
      expect(input.label).toBe(label);
      expect(input.required).toBe(true);
      expect(input.shadowRoot!.querySelector("label [data-required]")).not.toBeNull();
      expect(input.shadowRoot!.querySelector("input")!.name).toBe(name);
    }
    expect(occurrence(el)).toBeNull();
    expect(submitButton(el).textContent!.trim()).toBe("Schedule");
    expect(submitButton(el).disabled).toBe(true);
    expect(submitButton(el).variant).toBe("secondary");
    expect(await bottom(el)).toBe("");
  });

  it("marks empty fields without a sentence, focuses the first, and holds the action until both are filled", async () => {
    const api = stubApi();
    const el = await mount(api, { preview: draftPreview() });
    await openSchedule(el);
    await enter(el, "time", "12:00");
    await submit(el);
    expect(api.scheduleMenuPublication).not.toHaveBeenCalled();
    expect(field(el, "date").error).toBe(EMPTY_REQUIRED);
    expect(field(el, "time").error).toBe("");
    expect(await bottom(el)).toBe("");
    expect(el.shadowRoot!.activeElement).toBe(field(el, "date"));
    expect(submitButton(el).disabled).toBe(true);
    await enter(el, "time", "");
    expect(field(el, "date").error).toBe(EMPTY_REQUIRED);
    expect(field(el, "time").error).toBe(EMPTY_REQUIRED);
    expect(await bottom(el)).toBe("");
    expect(submitButton(el).disabled).toBe(true);
    await enter(el, "date", "2026-10-10");
    expect(field(el, "date").error).toBe("");
    expect(field(el, "time").error).toBe(EMPTY_REQUIRED);
    expect(submitButton(el).disabled).toBe(true);
    await enter(el, "time", "12:00");
    expect(field(el, "time").error).toBe("");
    expect(await bottom(el)).toBe("");
    expect(submitButton(el).disabled).toBe(false);
  });

  it("schedules the previewed menu once at the entered venue time, closes, and reads the list again", async () => {
    const api = stubApi();
    const el = await scheduleAt(api, "2026-10-10", "12:00");
    expect(api.scheduleMenuPublication.mock.calls).toEqual([
      [
        "menu-lunch",
        { expectedHash: DRAFT_HASH, activatesAt: { date: "2026-10-10", time: "12:00" } },
      ],
    ]);
    expect(scheduleDialog(el).open).toBe(false);
    expect(api.getMenuPublications).toHaveBeenCalledTimes(2);
  });

  it("schedules on Enter in a field", async () => {
    const api = stubApi();
    const el = await mount(api, { preview: draftPreview() });
    await openSchedule(el);
    await enter(el, "date", "2026-10-10");
    await enter(el, "time", "12:00");
    await userEvent.keyboard("{Enter}");
    await flush(el);
    await flush(el);
    expect(api.scheduleMenuPublication).toHaveBeenCalledTimes(1);
    expect(scheduleDialog(el).open).toBe(false);
  });

  it("sends one schedule however often the action is pressed while it is out", async () => {
    let answer!: (value: unknown) => void;
    const api = stubApi({
      scheduleMenuPublication: vi.fn(() => new Promise((resolve) => (answer = resolve))),
    });
    const el = await mount(api, { preview: draftPreview() });
    await openSchedule(el);
    await enter(el, "date", "2026-10-10");
    await enter(el, "time", "12:00");
    submitButton(el).click();
    submitButton(el).click();
    await flush(el);
    expect(api.scheduleMenuPublication).toHaveBeenCalledTimes(1);
    answer({ versionId: "v-lunch-5", number: 5, activatesAt: "2026-10-10T10:00:00.000Z" });
    await flush(el);
    await flush(el);
    expect(scheduleDialog(el).open).toBe(false);
  });

  it.each([
    ["en", "Version 2, scheduled for 8 Oct 2026, 08:00, must go live first."],
    ["es-ES", "La versión 2, programada para el 8 oct 2026, 08:00, debe publicarse antes."],
  ])(
    "names the version in the way under the time field when a schedule would overtake it (%s)",
    async (locale, sentence) => {
      setLocale(locale);
      const api = stubApi({
        scheduleMenuPublication: vi.fn().mockRejectedValue({
          code: OVERTAKES,
          params: { menuId: "menu-lunch", overtaken: [V2_IN_THE_WAY] },
        }),
      });
      const el = await scheduleAt(api, "2026-10-08", "08:00");
      expect(api.scheduleMenuPublication).toHaveBeenCalledTimes(1);
      expect(api.getMenuPublications).toHaveBeenCalledTimes(2);
      expect(field(el, "time").error).toBe(sentence);
      expect(field(el, "date").error).toBe("");
      expect(await bottom(el)).toBe("");
      expect(field(el, "date").value).toBe("2026-10-08");
      expect(field(el, "time").value).toBe("08:00");
      expect(scheduleDialog(el).open).toBe(true);
      expect(submitButton(el).disabled).toBe(false);
      expect(api.cancelMenuPublication).not.toHaveBeenCalled();
      expect(
        [...scheduleDialog(el).querySelectorAll("wt-button")].map((button) =>
          button.getAttribute("data-test"),
        ),
      ).toEqual(["schedule-close", "schedule-submit"]);
      await enter(el, "time", "07:00");
      expect(field(el, "time").error).toBe("");
      expect(await bottom(el)).toBe("");
    },
  );

  it("names every version in the way in one sentence when there are several", async () => {
    const listed = queue();
    listed.editions[2] = { ...listed.editions[2]!, state: "queued", cancelledAt: null };
    const api = stubApi({
      getMenuPublications: vi.fn(async () => listed),
      scheduleMenuPublication: vi.fn().mockRejectedValue({
        code: OVERTAKES,
        params: { menuId: "menu-lunch", overtaken: [V2_IN_THE_WAY, V3_IN_THE_WAY] },
      }),
    });
    const el = await scheduleAt(api, "2026-10-08", "07:00");
    expect(field(el, "time").error).toBe(
      "Versions 2 (8 Oct 2026, 08:00) and 3 (9 Oct 2026, 08:00) must go live first.",
    );
  });

  it("falls back to the code's sentence when the list cannot be read after the refusal", async () => {
    const api = stubApi({
      getMenuPublications: vi
        .fn()
        .mockResolvedValueOnce(queue())
        .mockRejectedValue({ code: "connection.failed" }),
      scheduleMenuPublication: vi.fn().mockRejectedValue({
        code: OVERTAKES,
        params: { menuId: "menu-lunch", overtaken: [V2_IN_THE_WAY] },
      }),
    });
    const el = await scheduleAt(api, "2026-10-08", "08:00");
    expect(api.getMenuPublications).toHaveBeenCalledTimes(2);
    expect(field(el, "time").error).toBe(codeMessage(OVERTAKES));
    expect(await bottom(el)).toBe("");
    expect(submitButton(el).disabled).toBe(false);
  });

  it("falls back to the code's sentence when the list read after the refusal no longer has the version", async () => {
    const changed = queue();
    changed.editions.shift();
    const api = stubApi({
      getMenuPublications: vi.fn().mockResolvedValueOnce(queue()).mockResolvedValue(changed),
      scheduleMenuPublication: vi.fn().mockRejectedValue({
        code: OVERTAKES,
        params: { menuId: "menu-lunch", overtaken: [V2_IN_THE_WAY] },
      }),
    });
    const el = await scheduleAt(api, "2026-10-08", "08:00");
    expect(field(el, "time").error).toBe(codeMessage(OVERTAKES));
  });

  it.each([
    ["en", "The clock skips 02:30 on 28 Mar 2027."],
    ["es-ES", "El reloj se salta las 02:30 el 28 mar 2027."],
  ])("says under the time field when the venue clock skips it (%s)", async (locale, sentence) => {
    setLocale(locale);
    const api = stubApi({
      scheduleMenuPublication: vi.fn().mockRejectedValue({
        code: "menu_publication.time_skipped",
        params: { date: "2027-03-28", time: "02:30" },
      }),
    });
    const el = await scheduleAt(api, "2027-03-28", "02:30");
    expect(field(el, "time").error).toBe(sentence);
    expect(submitButton(el).disabled).toBe(false);
  });

  it("says under the time field when the time has passed", async () => {
    const api = stubApi({
      scheduleMenuPublication: vi.fn().mockRejectedValue({
        code: "menu_publication.time_past",
        params: { activatesAt: "2026-10-07T07:59:00.000Z" },
      }),
    });
    const el = await scheduleAt(api, "2026-10-07", "09:59");
    expect(field(el, "time").error).toBe(codeMessage("menu_publication.time_past"));
    expect(await bottom(el)).toBe("");
    expect(submitButton(el).disabled).toBe(false);
  });

  it("stops an open schedule when a new preview reports set-menu problems", async () => {
    const scheduleMenuPublication = vi.fn();
    const el = await mount(stubApi({ scheduleMenuPublication }), { preview: draftPreview() });
    await openSchedule(el);
    await enter(el, "date", "2026-10-10");
    await enter(el, "time", "12:00");
    expect(submitButton(el).disabled).toBe(false);
    el.preview = draftPreview({
      setMenuProblems: [{ menuId: "daily", name: "Daily menu", problems: [{ kind: "no_lines" }] }],
    });
    await flush(el);
    expect(submitButton(el).disabled).toBe(true);
    expect(await bottom(el)).toBe("See Fix before publishing in Preview.");
    submitButton(el).dispatchEvent(new MouseEvent("click"));
    await flush(el);
    expect(scheduleMenuPublication).not.toHaveBeenCalled();
    const dialog = scheduleDialog(el);
    const closed = new Promise<void>((resolve) =>
      dialog.addEventListener("wt-close", () => resolve(), { once: true }),
    );
    void dialog.closeAfter("saved");
    await closed;
    await vi.waitFor(() =>
      expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector("h2")),
    );
  });

  it("names the set menu whose problems prevent scheduling", async () => {
    const api = stubApi({
      scheduleMenuPublication: vi.fn().mockRejectedValue({
        code: "set_menu.not_publishable",
        params: { menuId: "daily", count: 2 },
      }),
    });
    const el = await mount(api, {
      preview: draftPreview({
        document: {
          ...draftPreview().document,
          setMenus: {
            daily: {
              name: "Daily menu",
              courses: {},
              terms: { names: {}, price: "24.00", lines: [] },
              root: { members: [] },
              offers: {},
              changedAt: "2026-10-07T08:00:00.000Z",
            },
          },
        },
      }),
    });
    await openSchedule(el);
    await enter(el, "date", "2026-10-10");
    await enter(el, "time", "12:00");
    await submit(el);
    expect(await bottom(el)).toContain("Daily menu has 2 problems");
    expect(scheduleDialog(el).open).toBe(true);
  });

  it.each(["menu.changed_since_preview", "menu_publication.unchanged"])(
    "shows a %s refusal in the bottom message alone",
    async (code) => {
      const api = stubApi({
        scheduleMenuPublication: vi.fn().mockRejectedValue({ code, params: {} }),
      });
      const el = await scheduleAt(api, "2026-10-10", "12:00");
      expect(field(el, "date").error).toBe("");
      expect(field(el, "time").error).toBe("");
      expect(await bottom(el)).toBe(codeMessage(code));
      expect(scheduleDialog(el).open).toBe(true);
      expect(submitButton(el).disabled).toBe(false);
    },
  );

  it("asks which of a repeated time, holds the action until one is chosen, and sends the choice", async () => {
    const api = stubApi({
      scheduleMenuPublication: vi
        .fn()
        .mockRejectedValueOnce(REPEATED)
        .mockResolvedValue({ versionId: "v-lunch-5", number: 5, activatesAt: "x" }),
    });
    const el = await scheduleAt(api, "2026-10-25", "02:30");
    const choice = occurrence(el)!;
    expect(choice).not.toBeNull();
    expect(choice.required).toBe(true);
    expect(choice.options).toEqual([
      { value: "earlier", label: "First 02:30 (UTC+02:00)" },
      { value: "later", label: "Second 02:30 (UTC+01:00)" },
    ]);
    expect(choice.error).toBe("02:30 happens twice on 25 Oct 2026, because the clocks go back.");
    expect(field(el, "time").error).toBe("");
    expect(await bottom(el)).toBe("");
    expect(submitButton(el).disabled).toBe(true);
    await chooseOption(choice, "later");
    await flush(el);
    expect(occurrence(el)!.error).toBe("");
    expect(await bottom(el)).toBe("");
    expect(submitButton(el).disabled).toBe(false);
    await submit(el);
    expect(api.scheduleMenuPublication.mock.calls[1]).toEqual([
      "menu-lunch",
      {
        expectedHash: DRAFT_HASH,
        activatesAt: { date: "2026-10-25", time: "02:30", occurrence: "later" },
      },
    ]);
    expect(scheduleDialog(el).open).toBe(false);
  });

  it.each(["date", "time"] as const)(
    "removes the choice of a repeated time when the %s changes",
    async (name) => {
      const api = stubApi({ scheduleMenuPublication: vi.fn().mockRejectedValue(REPEATED) });
      const el = await scheduleAt(api, "2026-10-25", "02:30");
      expect(occurrence(el)).not.toBeNull();
      await enter(el, name, name === "date" ? "2026-10-26" : "03:30");
      expect(occurrence(el)).toBeNull();
      expect(submitButton(el).disabled).toBe(false);
      await submit(el);
      expect(api.scheduleMenuPublication.mock.calls[1]![1].activatesAt).not.toHaveProperty(
        "occurrence",
      );
    },
  );

  it("offers the repeated time's two choices in Spanish", async () => {
    setLocale("es-ES");
    const api = stubApi({ scheduleMenuPublication: vi.fn().mockRejectedValue(REPEATED) });
    const el = await scheduleAt(api, "2026-10-25", "02:30");
    expect(occurrence(el)!.options.map((option) => option.label)).toEqual([
      "Primera 02:30 (UTC+02:00)",
      "Segunda 02:30 (UTC+01:00)",
    ]);
  });

  it("offers no schedule without a preview or when the draft is the latest edition", async () => {
    const offered = async (preview: MenuPreview | null, listed = queue()) => {
      const el = await mount(stubApi({ getMenuPublications: vi.fn(async () => listed) }), {
        preview,
      });
      const found = inShadow(el, "schedule-open") !== null;
      cleanupWidgets();
      return found;
    };
    expect(await offered(draftPreview())).toBe(true);
    expect(await offered(null)).toBe(false);
    expect(await offered(draftPreview({ hash: "4".repeat(64) }))).toBe(false);
    // v2 is queued, but v4 follows it, so a draft like v2 is a change from v4.
    expect(await offered(draftPreview({ hash: "2".repeat(64) }))).toBe(true);
    const nothingQueued = { ...queue(), editions: queue().editions.slice(2) };
    expect(await offered(draftPreview({ hash: "1".repeat(64) }), nothingQueued)).toBe(false);
    expect(await offered(draftPreview(), nothingQueued)).toBe(true);
  });
});

describe("overtakeSentence", () => {
  it("says a lower-numbered version must go live first", () => {
    expect(overtakeSentence([V2_IN_THE_WAY], 3, queue())).toBe(
      "Version 2, scheduled for 8 Oct 2026, 08:00, must go live first.",
    );
  });

  it("says a higher-numbered version must go live after this one", () => {
    expect(overtakeSentence([V3_IN_THE_WAY], 2, queue())).toBe(
      "Version 3, scheduled for 9 Oct 2026, 08:00, must go live after this one.",
    );
  });

  it("treats every version as lower when nothing is being moved", () => {
    expect(overtakeSentence([V4_IN_THE_WAY], null, queue())).toBe(
      "Version 4, scheduled for 25 Oct 2026, 02:30 (UTC+01:00), must go live first.",
    );
  });

  it("gives a repeated local time its offset", () => {
    expect(overtakeSentence([V4_IN_THE_WAY], 3, queue())).toBe(
      "Version 4, scheduled for 25 Oct 2026, 02:30 (UTC+01:00), must go live after this one.",
    );
  });

  it.each(["ca-ES", "ca-ES-valencia"])(
    "names the repeated hour and version that must go live first in %s",
    (locale) => {
      setLocale(locale);
      expect(overtakeSentence([V4_IN_THE_WAY], "now", queue())).toContain(
        "el dia 25 d’oct. 2026, 02:30 (UTC+01:00), s’ha de publicar primer.",
      );
    },
  );

  it("names several versions on each side, the lower ones first", () => {
    expect(overtakeSentence([V4_IN_THE_WAY, V3_IN_THE_WAY, V2_IN_THE_WAY], 1, queue())).toBe(
      "Versions 2 (8 Oct 2026, 08:00), 3 (9 Oct 2026, 08:00), and 4 (25 Oct 2026, 02:30 (UTC+01:00)) must go live after this one.",
    );
    expect(overtakeSentence([V4_IN_THE_WAY, V2_IN_THE_WAY], 3, queue())).toBe(
      "Version 2, scheduled for 8 Oct 2026, 08:00, must go live first. " +
        "Version 4, scheduled for 25 Oct 2026, 02:30 (UTC+01:00), must go live after this one.",
    );
    expect(overtakeSentence([V3_IN_THE_WAY, V2_IN_THE_WAY], null, queue())).toBe(
      "Versions 2 (8 Oct 2026, 08:00) and 3 (9 Oct 2026, 08:00) must go live first.",
    );
  });

  it("names them in Spanish", () => {
    setLocale("es-ES");
    expect(overtakeSentence([V2_IN_THE_WAY, V3_IN_THE_WAY], null, queue())).toBe(
      "Las versiones 2 (8 oct 2026, 08:00) y 3 (9 oct 2026, 08:00) deben publicarse antes.",
    );
    expect(overtakeSentence([V3_IN_THE_WAY], 2, queue())).toBe(
      "La versión 3, programada para el 9 oct 2026, 08:00, debe publicarse después de esta.",
    );
    expect(overtakeSentence([V3_IN_THE_WAY, V4_IN_THE_WAY], 2, queue())).toBe(
      "Las versiones 3 (9 oct 2026, 08:00) y 4 (25 oct 2026, 02:30 (UTC+01:00)) deben publicarse después de esta.",
    );
  });

  it("asks for an immediate publish to wait, never for a version to be moved earlier", () => {
    expect(overtakeSentence([V3_IN_THE_WAY], "now", queue())).toBe(
      "Version 3, scheduled for 9 Oct 2026, 08:00, must go live first.",
    );
    expect(overtakeSentence([V3_IN_THE_WAY, V2_IN_THE_WAY], "now", queue())).toBe(
      "Versions 2 (8 Oct 2026, 08:00) and 3 (9 Oct 2026, 08:00) must go live first.",
    );
  });

  it("asks for an immediate publish to wait in Spanish", () => {
    setLocale("es-ES");
    expect(overtakeSentence([V3_IN_THE_WAY], "now", queue())).toBe(
      "La versión 3, programada para el 9 oct 2026, 08:00, debe publicarse antes.",
    );
    expect(overtakeSentence([V3_IN_THE_WAY, V2_IN_THE_WAY], "now", queue())).toBe(
      "Las versiones 2 (8 oct 2026, 08:00) y 3 (9 oct 2026, 08:00) deben publicarse antes.",
    );
  });

  it("answers null when a version the refusal names is not in the list", () => {
    const missing = { versionId: "v-lunch-9", number: 9, activatesAt: "2026-11-01T09:00:00.000Z" };
    expect(overtakeSentence([V2_IN_THE_WAY, missing], null, queue())).toBeNull();
    expect(overtakeSentence([], null, queue())).toBeNull();
  });
});

describe("placing a schedule refusal by what it carries", () => {
  it("puts a refused date under the date field", async () => {
    const api = stubApi({
      scheduleMenuPublication: vi.fn().mockRejectedValue({
        code: "management.request_invalid",
        params: { field: "activatesAt.date" },
      }),
    });
    const el = await scheduleAt(api, "2026-10-10", "12:00");
    expect(field(el, "date").error).toBe(codeMessage("management.request_invalid"));
    expect(field(el, "time").error).toBe("");
    expect(await bottom(el)).toBe("");
    expect(el.shadowRoot!.activeElement).toBe(field(el, "date"));
    await enter(el, "date", "2026-10-11");
    expect(field(el, "date").error).toBe("");
  });

  it("puts a refused body that names no field of the form, or no params, in the bottom message", async () => {
    const api = stubApi({
      scheduleMenuPublication: vi
        .fn()
        .mockRejectedValueOnce({
          code: "management.request_invalid",
          params: { field: "activatesAt" },
        })
        .mockRejectedValue({ code: "connection.failed" }),
    });
    const el = await scheduleAt(api, "2026-10-10", "12:00");
    expect(field(el, "date").error).toBe("");
    expect(field(el, "time").error).toBe("");
    expect(await bottom(el)).toBe(codeMessage("management.request_invalid"));
    await submit(el);
    expect(await bottom(el)).toBe(codeMessage("connection.failed"));
  });

  it("puts a refused choice of a time the form does not show in the bottom message", async () => {
    const api = stubApi({
      scheduleMenuPublication: vi.fn().mockRejectedValue({
        code: "management.request_invalid",
        params: { field: "activatesAt.occurrence" },
      }),
    });
    const el = await scheduleAt(api, "2026-10-10", "12:00");
    expect(field(el, "time").error).toBe("");
    expect(await bottom(el)).toBe(codeMessage("management.request_invalid"));
  });

  it("puts a refused choice of a repeated time under that choice", async () => {
    const api = stubApi({
      scheduleMenuPublication: vi
        .fn()
        .mockRejectedValueOnce(REPEATED)
        .mockRejectedValue({
          code: "management.request_invalid",
          params: { field: "activatesAt.occurrence" },
        }),
    });
    const el = await scheduleAt(api, "2026-10-25", "02:30");
    await chooseOption(occurrence(el)!, "earlier");
    await submit(el);
    expect(occurrence(el)!.error).toBe(codeMessage("management.request_invalid"));
    await chooseOption(occurrence(el)!, "later");
    await flush(el);
    expect(occurrence(el)!.error).toBe("");
  });

  it("keeps a refusal that names no field until the next submission, beside a marked field", async () => {
    const api = stubApi({
      scheduleMenuPublication: vi
        .fn()
        .mockRejectedValue({ code: "menu.changed_since_preview", params: {} }),
    });
    const el = await scheduleAt(api, "2026-10-10", "12:00");
    await enter(el, "time", "");
    expect(await bottom(el)).toBe(codeMessage("menu.changed_since_preview"));
    expect(field(el, "time").error).toBe(EMPTY_REQUIRED);
  });

  it("falls back without reading the list when the refusal names no editions", async () => {
    const api = stubApi({
      scheduleMenuPublication: vi
        .fn()
        .mockRejectedValue({ code: OVERTAKES, params: { menuId: "menu-lunch" } }),
    });
    const el = await scheduleAt(api, "2026-10-08", "08:00");
    expect(api.getMenuPublications).toHaveBeenCalledTimes(1);
    expect(field(el, "time").error).toBe(codeMessage(OVERTAKES));
  });

  it("falls back to the code's sentence for a repeated or skipped time it cannot read", async () => {
    const api = stubApi({
      scheduleMenuPublication: vi
        .fn()
        .mockRejectedValueOnce({ code: "menu_publication.time_repeated", params: {} })
        .mockRejectedValueOnce({
          code: "menu_publication.time_repeated",
          params: { date: "2026-10-25", time: "02:30", occurrences: [{ at: "x" }] },
        })
        .mockRejectedValue({ code: "menu_publication.time_skipped", params: {} }),
    });
    const el = await scheduleAt(api, "2026-10-25", "02:30");
    expect(occurrence(el)).toBeNull();
    expect(await bottom(el)).toBe(codeMessage("menu_publication.time_repeated"));
    await submit(el);
    expect(occurrence(el)).toBeNull();
    expect(await bottom(el)).toBe(codeMessage("menu_publication.time_repeated"));
    await submit(el);
    expect(field(el, "time").error).toBe(codeMessage("menu_publication.time_skipped"));
  });

  it.each([
    { locale: "en", label: "Close" },
    { locale: "es-ES", label: "Cerrar" },
  ] as const)(
    "labels the form's dismiss button $label, scheduling and changing a time ($locale)",
    async ({ locale, label }) => {
      setLocale(locale);
      onTestFinished(() => setLocale("en"));
      const el = await mount(stubApi(), { preview: draftPreview() });
      await openSchedule(el);
      expect(inShadow(el, "schedule-close")!.textContent!.trim()).toBe(label);
      await closeForm(el);
      await openMove(el, "v-lunch-2");
      expect(inShadow(el, "schedule-close")!.textContent!.trim()).toBe(label);
    },
  );

  it.each([
    { form: "schedule", key: "{Enter}" },
    { form: "schedule", key: " " },
    { form: "move", key: "{Enter}" },
    { form: "move", key: " " },
  ] as const)(
    "closes the $form form from the keyboard on Close ($key), sending nothing",
    async ({ form, key }) => {
      const api = stubApi();
      const el = await mount(api, { preview: draftPreview() });
      if (form === "schedule") await openSchedule(el);
      else await openMove(el, "v-lunch-2");
      const reported = new Promise((resolve) =>
        scheduleDialog(el).addEventListener("wt-close", resolve, { once: true }),
      );
      inShadow(el, "schedule-close")!.focus();
      await userEvent.keyboard(key);
      await reported;
      await flush(el);
      expect(scheduleDialog(el).open).toBe(false);
      expect(api.scheduleMenuPublication).not.toHaveBeenCalled();
      expect(api.rescheduleMenuPublication).not.toHaveBeenCalled();
    },
  );

  it("closes a clean form on Close, sending nothing, and hands focus back to its button", async () => {
    const api = stubApi();
    const el = await mount(api, { preview: draftPreview() });
    await openSchedule(el);
    inShadow(el, "schedule-close")!.click();
    await flush(el);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(scheduleDialog(el).open).toBe(false);
    expect(api.scheduleMenuPublication).not.toHaveBeenCalled();
    expect(el.shadowRoot!.activeElement).toBe(inShadow(el, "schedule-open"));
  });

  it("hands focus to the heading when the schedule leaves nothing more to schedule", async () => {
    const scheduled = queue();
    scheduled.editions.splice(2, 0, {
      ...scheduled.editions[1]!,
      versionId: "v-lunch-5",
      number: 5,
      contentHash: DRAFT_HASH,
    });
    const read = vi.fn().mockResolvedValueOnce(queue()).mockResolvedValue(scheduled);
    const el = await scheduleAt(stubApi({ getMenuPublications: read }), "2026-10-26", "12:00");
    await flush(el);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(scheduleDialog(el).open).toBe(false);
    expect(inShadow(el, "schedule-open")).toBeNull();
    expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector("h2"));
  });

  it("drops the form, and a refusal that arrives later, when it follows another menu", async () => {
    let refuse!: (reason: unknown) => void;
    const api = stubApi({
      scheduleMenuPublication: vi.fn(() => new Promise((_, reject) => (refuse = reject))),
    });
    const el = await mount(api, { preview: draftPreview() });
    await openSchedule(el);
    await enter(el, "date", "2026-10-10");
    await enter(el, "time", "12:00");
    submitButton(el).click();
    await flush(el);
    el.menuId = "menu-dinner";
    await flush(el);
    expect(scheduleDialog(el).open).toBe(false);
    refuse({ code: "menu_publication.time_past", params: {} });
    await flush(el);
    expect(field(el, "time").error).toBe("");
  });
});

describe("schedule fix round 1", () => {
  it("ignores edits while a schedule is out, and places its refusal against the values it sent", async () => {
    let refuse!: (reason: unknown) => void;
    const api = stubApi({
      scheduleMenuPublication: vi.fn(() => new Promise((_, reject) => (refuse = reject))),
    });
    const el = await mount(api, { preview: draftPreview() });
    await openSchedule(el);
    await enter(el, "date", "2026-10-25");
    await enter(el, "time", "02:30");
    submitButton(el).click();
    await flush(el);
    expect(field(el, "time").disabled).toBe(true);
    expect(field(el, "date").disabled).toBe(true);
    field(el, "time").dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "03:30" }, bubbles: true, composed: true }),
    );
    await flush(el);
    refuse(REPEATED);
    await flush(el);
    await flush(el);
    expect(field(el, "time").value).toBe("02:30");
    expect(field(el, "time").disabled).toBe(false);
    expect(occurrence(el)!.label).toBe("Which 02:30");
    await chooseOption(occurrence(el)!, "earlier");
    await flush(el);
    await submit(el);
    expect(api.scheduleMenuPublication.mock.calls[1]![1].activatesAt).toEqual({
      date: "2026-10-25",
      time: "02:30",
      occurrence: "earlier",
    });
  });

  it("says why nothing happens when the preview is gone at the press", async () => {
    const api = stubApi();
    const el = await mount(api, { preview: draftPreview() });
    await openSchedule(el);
    await enter(el, "date", "2026-10-10");
    await enter(el, "time", "12:00");
    el.preview = null;
    await flush(el);
    await submit(el);
    expect(api.scheduleMenuPublication).not.toHaveBeenCalled();
    expect(await bottom(el)).toBe("The preview could not be read, so nothing was scheduled.");
    expect(submitButton(el).disabled).toBe(false);
  });

  it("says it in Spanish too", async () => {
    setLocale("es-ES");
    const el = await mount(stubApi(), { preview: draftPreview() });
    await openSchedule(el);
    await enter(el, "date", "2026-10-10");
    await enter(el, "time", "12:00");
    el.preview = null;
    await flush(el);
    await submit(el);
    expect(await bottom(el)).toBe(
      "No se pudo leer la vista previa, así que no se ha programado nada.",
    );
  });

  it("rewords a refusal it is showing when the screen language changes", async () => {
    const api = stubApi({
      scheduleMenuPublication: vi.fn().mockRejectedValue({
        code: OVERTAKES,
        params: { menuId: "menu-lunch", overtaken: [V2_IN_THE_WAY] },
      }),
    });
    const el = await scheduleAt(api, "2026-10-08", "08:00");
    expect(field(el, "time").error).toBe(
      "Version 2, scheduled for 8 Oct 2026, 08:00, must go live first.",
    );
    try {
      setLocale("es-ES");
      await flush(el);
      expect(field(el, "time").error).toBe(
        "La versión 2, programada para el 8 oct 2026, 08:00, debe publicarse antes.",
      );
      expect(await bottom(el)).toBe("");
    } finally {
      setLocale("en");
    }
  });

  it("rewords a skipped time it is showing when the screen language changes", async () => {
    const api = stubApi({
      scheduleMenuPublication: vi.fn().mockRejectedValue({
        code: "menu_publication.time_skipped",
        params: { date: "2027-03-28", time: "02:30" },
      }),
    });
    const el = await scheduleAt(api, "2027-03-28", "02:30");
    try {
      setLocale("es-ES");
      await flush(el);
      expect(field(el, "time").error).toBe("El reloj se salta las 02:30 el 28 mar 2027.");
    } finally {
      setLocale("en");
    }
  });

  it("keeps a newer live list when an older re-read after a cancel resolves later", async () => {
    const live = new LiveData();
    const newer = queue();
    newer.editions[0] = { ...newer.editions[0]!, state: "cancelled" };
    let older!: (value: MenuPublicationsAnswer) => void;
    const read = vi
      .fn()
      .mockResolvedValueOnce(queue())
      .mockImplementationOnce(
        () => new Promise<MenuPublicationsAnswer>((resolve) => (older = resolve)),
      )
      .mockResolvedValue(newer);
    const el = await mount(stubApi({ liveData: live, getMenuPublications: read }));
    await openCancel(el);
    inShadow(el, "cancel-confirm")!.click();
    await flush(el);
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    live.invalidate([{ type: "menu_releases" }]);
    await vi.waitFor(() => expect(cell(el, "version-v-lunch-2")).toBeNull());
    older(queue());
    await flush(el);
    await flush(el);
    expect(cell(el, "version-v-lunch-2")).toBeNull();
  });

  it("keeps a newer live list when the overtake re-read resolves later", async () => {
    const live = new LiveData();
    const newer = queue();
    newer.editions[0] = { ...newer.editions[0]!, state: "cancelled" };
    let older!: (value: MenuPublicationsAnswer) => void;
    const read = vi
      .fn()
      .mockResolvedValueOnce(queue())
      .mockImplementationOnce(
        () => new Promise<MenuPublicationsAnswer>((resolve) => (older = resolve)),
      )
      .mockResolvedValue(newer);
    const api = stubApi({
      liveData: live,
      getMenuPublications: read,
      scheduleMenuPublication: vi.fn().mockRejectedValue({
        code: OVERTAKES,
        params: { menuId: "menu-lunch", overtaken: [V2_IN_THE_WAY] },
      }),
    });
    const el = await mount(api, { preview: draftPreview() });
    await openSchedule(el);
    await enter(el, "date", "2026-10-08");
    await enter(el, "time", "08:00");
    submitButton(el).click();
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    live.invalidate([{ type: "menu_releases" }]);
    await vi.waitFor(() => expect(cell(el, "version-v-lunch-2")).toBeNull());
    older(queue());
    await flush(el);
    await flush(el);
    expect(cell(el, "version-v-lunch-2")).toBeNull();
    expect(field(el, "time").error).toBe(
      "Version 2, scheduled for 8 Oct 2026, 08:00, must go live first.",
    );
  });

  it("gives the choice of a repeated time a placeholder", async () => {
    const api = stubApi({ scheduleMenuPublication: vi.fn().mockRejectedValue(REPEATED) });
    const el = await scheduleAt(api, "2026-10-25", "02:30");
    expect(occurrence(el)!.placeholder).toBe("Choose a time");
  });

  it("gives it in Spanish", async () => {
    setLocale("es-ES");
    const api = stubApi({ scheduleMenuPublication: vi.fn().mockRejectedValue(REPEATED) });
    const el = await scheduleAt(api, "2026-10-25", "02:30");
    expect(occurrence(el)!.placeholder).toBe("Elige una hora");
  });
});

interface KeptEdition {
  versionId: string;
  number: number;
  state: Edition["state"];
  activatesAt: string;
  local: { date: string; time: string };
  contentHash: string;
}

/**
 * Keeps Lunch Menu's editions as the server does, v1 live, and refuses a placement that overtakes
 * a queued edition by the plan's rule. Every method the widget calls other than the list read is
 * recorded in `writes`, including any this stub does not define.
 */
function editionServer() {
  const kept: KeptEdition[] = [
    {
      versionId: "v-lunch-1",
      number: 1,
      state: "activated",
      activatesAt: "2026-10-07T08:00:00.000Z",
      local: { date: "2026-10-07", time: "10:00" },
      contentHash: "1".repeat(64),
    },
  ];
  const writes: string[] = [];
  // Every date these cases use is in summer time in Madrid.
  const instant = ({ date, time }: { date: string; time: string }) =>
    new Date(`${date}T${time}:00+02:00`).toISOString();
  const listed = (): MenuPublicationsAnswer => {
    const shown = (edition: KeptEdition): Edition => ({
      versionId: edition.versionId,
      number: edition.number,
      state: edition.state,
      activatesAt: edition.activatesAt,
      queuedAt: "2026-10-07T08:00:00.000Z",
      cancelledAt: edition.state === "cancelled" ? "2026-10-07T09:00:00.000Z" : null,
      contentHash: edition.contentHash,
      local: { ...edition.local, offset: "+02:00", repeated: false },
    });
    const queued = kept
      .filter((edition) => edition.state === "queued")
      .sort((a, b) => a.activatesAt.localeCompare(b.activatesAt));
    const settled = kept
      .filter((edition) => edition.state !== "queued")
      .sort((a, b) => b.number - a.number);
    const live = settled.find((edition) => edition.state === "activated")!;
    return {
      timeZone: "Europe/Madrid",
      live: {
        versionId: live.versionId,
        number: live.number,
        since: live.activatesAt,
        local: { ...live.local, offset: "+02:00", repeated: false },
      },
      editions: [...queued, ...settled].map(shown),
    };
  };
  const refuseOvertaking = (placed: KeptEdition) => {
    const overtaken = kept
      .filter(
        (other) =>
          other.state === "queued" &&
          other.versionId !== placed.versionId &&
          ((other.number < placed.number && other.activatesAt >= placed.activatesAt) ||
            (other.number > placed.number && other.activatesAt <= placed.activatesAt)),
      )
      .sort((a, b) => a.number - b.number)
      .map(({ versionId, number, activatesAt }) => ({ versionId, number, activatesAt }));
    if (overtaken.length > 0)
      throw { code: OVERTAKES, params: { menuId: "menu-lunch", overtaken } };
  };
  const calls = {
    getMenuPublications: vi.fn(async () => listed()),
    scheduleMenuPublication: vi.fn(
      async (_menuId: string, input: { expectedHash: string; activatesAt: ActivationTime }) => {
        writes.push("scheduleMenuPublication");
        const number = Math.max(...kept.map((edition) => edition.number)) + 1;
        const placed: KeptEdition = {
          versionId: `v-lunch-${number}`,
          number,
          state: "queued",
          activatesAt: instant(input.activatesAt),
          local: { date: input.activatesAt.date, time: input.activatesAt.time },
          contentHash: input.expectedHash,
        };
        refuseOvertaking(placed);
        kept.push(placed);
        return { versionId: placed.versionId, number, activatesAt: placed.activatesAt };
      },
    ),
    rescheduleMenuPublication: vi.fn(
      async (_menuId: string, versionId: string, input: { activatesAt: ActivationTime }) => {
        writes.push("rescheduleMenuPublication");
        const moved = kept.find((edition) => edition.versionId === versionId)!;
        const placed: KeptEdition = {
          ...moved,
          activatesAt: instant(input.activatesAt),
          local: { date: input.activatesAt.date, time: input.activatesAt.time },
        };
        refuseOvertaking(placed);
        Object.assign(moved, placed);
        return { versionId, number: moved.number, activatesAt: moved.activatesAt };
      },
    ),
    cancelMenuPublication: vi.fn(async (_menuId: string, versionId: string) => {
      writes.push("cancelMenuPublication");
      kept.find((edition) => edition.versionId === versionId)!.state = "cancelled";
    }),
  };
  const api = new Proxy(calls, {
    get(target, name) {
      if (name in target) return target[name as keyof typeof target];
      if (typeof name !== "string" || name === "liveData" || name === "then") return undefined;
      return async () => {
        writes.push(name);
      };
    },
  }) as unknown as DashboardApi;
  return { api, calls, writes };
}

function rowActions(el: MenuPublicationsPanel, versionId: string): string[] {
  return [...rowMenu(el, versionId)!.querySelectorAll("wt-button")].map(
    (button) => `${button.getAttribute("data-test")}: ${button.textContent!.trim()}`,
  );
}

async function openMove(el: MenuPublicationsPanel, versionId: string): Promise<void> {
  rowMenu(el, versionId)!.shadowRoot!.querySelector<HTMLButtonElement>("button")!.click();
  rowMenu(el, versionId)!.querySelector<HTMLElement>(`[data-test="move-${versionId}"]`)!.click();
  await flush(el);
  await scheduleDialog(el).updateComplete;
}

/** Schedules the preview the panel holds through the form, then draws the list it reads after. */
async function scheduleThrough(el: MenuPublicationsPanel, date: string, time: string) {
  await openSchedule(el);
  await enter(el, "date", date);
  await enter(el, "time", time);
  await submit(el);
  expect(scheduleDialog(el).open).toBe(false);
}

/** Closes the form and waits for its close report, which the browser sends a task later. */
async function closeForm(el: MenuPublicationsPanel): Promise<void> {
  const reported = new Promise((resolve) =>
    scheduleDialog(el).addEventListener("wt-close", resolve, { once: true }),
  );
  inShadow(el, "schedule-close")!.click();
  await reported;
  await flush(el);
}

/** A draft edit: the menu now differs from every edition. */
async function editDraft(el: MenuPublicationsPanel, hash: string): Promise<void> {
  el.preview = draftPreview({ hash });
  await flush(el);
}

function rows(el: MenuPublicationsPanel): string[] {
  return [...table(el).shadowRoot!.querySelectorAll("tbody tr")].map((row) =>
    [...row.querySelectorAll("td")]
      .slice(0, 3)
      .map((td) => td.textContent!.replace(/\s+/g, " ").trim())
      .join(" | "),
  );
}

describe("changing a queued version's time", () => {
  it.each([
    {
      locale: "en",
      sentence: "Version 2, scheduled for 8 Oct 2026, 08:00, must go live first.",
      action: "Change time",
      cancelled: "Cancelled",
      scheduled: "Scheduled",
      moved: "7 Oct 16:00",
      four: "Version 4",
    },
    {
      locale: "es-ES",
      sentence: "La versión 2, programada para el 8 oct 2026, 08:00, debe publicarse antes.",
      action: "Cambiar la hora",
      cancelled: "Cancelada",
      scheduled: "Programada",
      moved: "7 oct 16:00",
      four: "Versión 4",
    },
  ] as const)(
    "refuses to move v3 before v2 until v2 is cancelled, then moves it, leaving the draft alone ($locale)",
    async ({ locale, sentence, action, moved, four }) => {
      setLocale(locale);
      onTestFinished(() => setLocale("en"));
      const server = editionServer();
      const el = await mount(server.api, { preview: draftPreview({ hash: "a".repeat(64) }) });
      await scheduleThrough(el, "2026-10-08", "08:00");
      await editDraft(el, "b".repeat(64));
      await scheduleThrough(el, "2026-10-09", "08:00");
      await editDraft(el, "c".repeat(64));
      expect(cell(el, "version-v-lunch-3")).toBe(locale === "en" ? "Version 3" : "Versión 3");
      const before = rows(el);

      await openMove(el, "v-lunch-3");
      await enter(el, "date", "2026-10-07");
      await enter(el, "time", "16:00");
      await submit(el);
      expect(field(el, "time").error).toBe(sentence);
      expect(field(el, "date").error).toBe("");
      expect(await bottom(el)).toBe("");
      expect(field(el, "date").value).toBe("2026-10-07");
      expect(field(el, "time").value).toBe("16:00");
      expect(scheduleDialog(el).open).toBe(true);
      expect(submitButton(el).textContent!.trim()).toBe(action);
      expect(submitButton(el).disabled).toBe(false);
      expect(rows(el)).toEqual(before);
      expect(
        [...scheduleDialog(el).querySelectorAll("wt-button")].map((button) =>
          button.getAttribute("data-test"),
        ),
      ).toEqual(["schedule-close", "schedule-submit"]);
      expect(server.calls.cancelMenuPublication).not.toHaveBeenCalled();
      await closeForm(el);
      expect(scheduleDialog(el).open).toBe(false);

      await openCancel(el, "v-lunch-2");
      inShadow(el, "cancel-confirm")!.click();
      await flush(el);
      await flush(el);
      expect(server.calls.cancelMenuPublication.mock.calls).toEqual([["menu-lunch", "v-lunch-2"]]);
      expect(cell(el, "version-v-lunch-2")).toBeNull();

      await openMove(el, "v-lunch-3");
      await enter(el, "date", "2026-10-07");
      await enter(el, "time", "16:00");
      await submit(el);
      expect(server.calls.rescheduleMenuPublication.mock.calls.at(-1)).toEqual([
        "menu-lunch",
        "v-lunch-3",
        { activatesAt: { date: "2026-10-07", time: "16:00" } },
      ]);
      expect(scheduleDialog(el).open).toBe(false);
      await flush(el);
      expect(cell(el, "version-v-lunch-3")).toBe(locale === "en" ? "Version 3" : "Versión 3");
      expect(cell(el, "time-v-lunch-3")).toBe(moved);
      expect(server.writes).toEqual([
        "scheduleMenuPublication",
        "scheduleMenuPublication",
        "rescheduleMenuPublication",
        "cancelMenuPublication",
        "rescheduleMenuPublication",
      ]);
      expect(el.preview!.hash).toBe("c".repeat(64));

      expect(inShadow(el, "schedule-open")).not.toBeNull();
      await scheduleThrough(el, "2026-10-10", "08:00");
      expect(await server.calls.scheduleMenuPublication.mock.results.at(-1)!.value).toMatchObject({
        number: 4,
      });
      await flush(el);
      expect(cell(el, "version-v-lunch-4")).toBe(four);
    },
  );

  it.each([
    {
      locale: "en",
      sentence: "Version 3, scheduled for 9 Oct 2026, 08:00, must go live after this one.",
    },
    {
      locale: "es-ES",
      sentence:
        "La versión 3, programada para el 9 oct 2026, 08:00, debe publicarse después de esta.",
    },
  ] as const)(
    "refuses to move v2 after v3, naming v3 as the one that must go live after it ($locale)",
    async ({ locale, sentence }) => {
      setLocale(locale);
      onTestFinished(() => setLocale("en"));
      const server = editionServer();
      const el = await mount(server.api, { preview: draftPreview({ hash: "a".repeat(64) }) });
      await scheduleThrough(el, "2026-10-08", "08:00");
      await editDraft(el, "b".repeat(64));
      await scheduleThrough(el, "2026-10-09", "08:00");
      const before = rows(el);

      await openMove(el, "v-lunch-2");
      await enter(el, "date", "2026-10-10");
      await enter(el, "time", "08:00");
      await submit(el);
      expect(field(el, "time").error).toBe(sentence);
      expect(await bottom(el)).toBe("");
      expect(scheduleDialog(el).open).toBe(true);
      expect(rows(el)).toEqual(before);
      expect(server.calls.rescheduleMenuPublication).toHaveBeenCalledTimes(1);
      expect(server.calls.cancelMenuPublication).not.toHaveBeenCalled();
    },
  );

  it.each([
    {
      locale: "en",
      actions: ["move-v-lunch-2: Change time…", "cancel-v-lunch-2: Cancel this version…"],
      heading: "Change the time of version 2",
      intro:
        "Version 2 of Lunch Menu goes live at the date and time you choose, on the venue's clock (Central European Time).",
      action: "Change time",
    },
    {
      locale: "es-ES",
      actions: ["move-v-lunch-2: Cambiar la hora…", "cancel-v-lunch-2: Cancelar esta versión…"],
      heading: "Cambiar la hora de la versión 2",
      intro:
        "La versión 2 de Lunch Menu se publica en la fecha y la hora que elijas, según el reloj del local (hora de Europa central).",
      action: "Cambiar la hora",
    },
  ] as const)(
    "offers Change time beside Cancel on queued rows, starting at the version's own time ($locale)",
    async ({ locale, actions, heading, intro, action }) => {
      setLocale(locale);
      onTestFinished(() => setLocale("en"));
      // No preview: moving a version does not depend on the draft.
      const el = await mount();
      expect(rowActions(el, "v-lunch-2")).toEqual(actions);
      expect(rowActions(el, "v-lunch-4").map((entry) => entry.split(":")[0])).toEqual([
        "move-v-lunch-4",
        "cancel-v-lunch-4",
      ]);
      expect(rowMenu(el, "v-lunch-3")).toBeNull();
      expect(rowMenu(el, "v-lunch-1")).toBeNull();
      await openMove(el, "v-lunch-2");
      expect(scheduleDialog(el).open).toBe(true);
      expect(scheduleDialog(el).heading).toBe(heading);
      expect(inShadow(el, "schedule-intro")!.textContent!.trim()).toBe(intro);
      expect(field(el, "date").value).toBe("2026-10-08");
      expect(field(el, "time").value).toBe("08:00");
      expect(field(el, "date").required).toBe(true);
      expect(field(el, "time").required).toBe(true);
      expect(submitButton(el).textContent!.trim()).toBe(action);
      expect(await bottom(el)).toBe("");
    },
  );

  it.each([
    ["no preview", null],
    [
      "set-menu problems",
      draftPreview({
        setMenuProblems: [
          { menuId: "daily", name: "Daily menu", problems: [{ kind: "no_lines" }] },
        ],
      }),
    ],
  ])("moves a saved version with %s and reads the list again", async (_, preview) => {
    const api = stubApi();
    const el = await mount(api, { preview });
    await openMove(el, "v-lunch-2");
    await enter(el, "time", "09:00");
    expect(submitButton(el).disabled).toBe(false);
    expect(await bottom(el)).toBe("");
    await submit(el);
    expect(api.rescheduleMenuPublication.mock.calls).toEqual([
      ["menu-lunch", "v-lunch-2", { activatesAt: { date: "2026-10-08", time: "09:00" } }],
    ]);
    expect(api.scheduleMenuPublication).not.toHaveBeenCalled();
    expect(scheduleDialog(el).open).toBe(false);
    expect(api.getMenuPublications).toHaveBeenCalledTimes(2);
  });

  it("explains an emptied field as the schedule form does", async () => {
    const api = stubApi();
    const el = await mount(api);
    await openMove(el, "v-lunch-2");
    await enter(el, "time", "");
    await submit(el);
    expect(field(el, "time").error).toBe(EMPTY_REQUIRED);
    expect(await bottom(el)).toBe("");
    expect(submitButton(el).disabled).toBe(true);
    expect(api.rescheduleMenuPublication).not.toHaveBeenCalled();
  });

  it.each([
    [
      "menu_publication.time_skipped",
      { date: "2027-03-28", time: "02:30" },
      "The clock skips 02:30 on 28 Mar 2027.",
    ],
    ["menu_publication.time_past", { activatesAt: "2026-10-07T07:59:00.000Z" }, null],
  ])("puts a %s refusal under the time field", async (code, params, sentence) => {
    const api = stubApi({ rescheduleMenuPublication: vi.fn().mockRejectedValue({ code, params }) });
    const el = await mount(api);
    await openMove(el, "v-lunch-2");
    await enter(el, "date", "2027-03-28");
    await enter(el, "time", "02:30");
    await submit(el);
    expect(field(el, "time").error).toBe(sentence ?? codeMessage(code));
    expect(await bottom(el)).toBe("");
    expect(scheduleDialog(el).open).toBe(true);
    expect(submitButton(el).disabled).toBe(false);
  });

  it("asks which of a repeated time and sends the choice with the move", async () => {
    const reschedule = vi
      .fn()
      .mockRejectedValueOnce(REPEATED)
      .mockResolvedValue({ versionId: "v-lunch-2", number: 2, activatesAt: "x" });
    const el = await mount(stubApi({ rescheduleMenuPublication: reschedule }));
    await openMove(el, "v-lunch-2");
    await enter(el, "date", "2026-10-25");
    await enter(el, "time", "02:30");
    await submit(el);
    expect(occurrence(el)).not.toBeNull();
    expect(submitButton(el).disabled).toBe(true);
    await chooseOption(occurrence(el)!, "earlier");
    await flush(el);
    await submit(el);
    expect(reschedule.mock.calls[1]).toEqual([
      "menu-lunch",
      "v-lunch-2",
      { activatesAt: { date: "2026-10-25", time: "02:30", occurrence: "earlier" } },
    ]);
    expect(scheduleDialog(el).open).toBe(false);
  });

  it.each(["menu_publication.not_queued", "menu_publication.not_found"])(
    "says %s in the bottom message and reads the list again",
    async (code) => {
      const api = stubApi({
        rescheduleMenuPublication: vi.fn().mockRejectedValue({ code, params: {} }),
      });
      const el = await mount(api);
      await openMove(el, "v-lunch-2");
      await enter(el, "time", "09:00");
      await submit(el);
      expect(await bottom(el)).toBe(codeMessage(code));
      expect(field(el, "time").error).toBe("");
      expect(scheduleDialog(el).open).toBe(true);
      expect(api.getMenuPublications).toHaveBeenCalledTimes(2);
    },
  );

  it("hands focus back to the row menu when the form closes", async () => {
    const el = await mount();
    await openMove(el, "v-lunch-2");
    await closeForm(el);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const trigger = rowMenu(el, "v-lunch-2")!.shadowRoot!.querySelector("button")!;
    expect(rowMenu(el, "v-lunch-2")!.shadowRoot!.activeElement).toBe(trigger);
  });

  it("opens the schedule form empty, and for a new version, after Change time", async () => {
    const api = stubApi();
    const el = await mount(api, { preview: draftPreview() });
    await openMove(el, "v-lunch-2");
    await closeForm(el);
    await openSchedule(el);
    expect(scheduleDialog(el).heading).toBe("Schedule Lunch Menu");
    expect(field(el, "date").value).toBe("");
    expect(submitButton(el).textContent!.trim()).toBe("Schedule");
    await enter(el, "date", "2026-10-10");
    await enter(el, "time", "12:00");
    await submit(el);
    expect(api.scheduleMenuPublication).toHaveBeenCalledTimes(1);
  });
});

it("A498 shows only waiting schedules without a status column and opens a compact publication dialog", async () => {
  await page.viewport(1280, 900);
  const el = await mount(stubApi(), { preview: draftPreview() });
  expect(
    [...table(el).shadowRoot!.querySelectorAll("tbody tr[data-row-key]")].map((row) =>
      row.getAttribute("data-row-key"),
    ),
  ).toEqual(["v-lunch-2", "v-lunch-4"]);
  expect(table(el).columns.map((column) => column.key)).toEqual(["version", "time", "actions"]);
  const button = inShadow(el, "schedule-open")!;
  expect(button.textContent!.trim()).toBe("Publish later");
  button.click();
  await flush(el);
  const schedule = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-dialog"]>(
    'wt-dialog[data-test="schedule-dialog"]',
  )!;
  await schedule.updateComplete;
  expect(
    schedule.shadowRoot!.querySelector("dialog")!.getBoundingClientRect().width,
  ).toBeLessThanOrEqual(480);
});

it("keeps the repeated time and schedule menu together in the phone row", async () => {
  const size = [window.innerWidth, window.innerHeight] as const;
  try {
    await page.viewport(390, 844);
    const el = await mount(stubApi(), { preview: draftPreview() });
    const versions = table(el);
    await expect.poll(() => versions.hasAttribute("phone-rows")).toBe(true);
    const row = versions.shadowRoot!.querySelector('[data-row-key="v-lunch-4"]')!;
    expect(row.querySelector('[part="phone-row-title"]')?.textContent).toContain("4");
    expect(row.querySelector('[part="phone-row-detail"]')?.textContent).toMatch(
      /02:30 \(UTC\+01:00\)/,
    );
    await userEvent.click(rowMenu(el, "v-lunch-4")!.shadowRoot!.querySelector("button")!);
    expect(rowActions(el, "v-lunch-4")).toEqual([
      "move-v-lunch-4: Change time…",
      "cancel-v-lunch-4: Cancel this version…",
    ]);
  } finally {
    await page.viewport(...size);
  }
});
