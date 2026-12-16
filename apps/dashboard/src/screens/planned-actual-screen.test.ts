import { deferred } from "../testing/backup-settings-evidence-fixture.js";
import { useLocale } from "../testing/locale-setup.js";
import { LiveData } from "@waitron/dashboard-kit";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import type { DashboardApi } from "../api/client.js";
import type { PersonSummary, PlannedVsActualRow } from "../api/staff-api.js";
import { PlannedActualScreen } from "./planned-actual-screen.js";
import { MS_PER_DAY, mondayOf, today } from "../date-utils.js";
import { formatDateRange } from "@waitron/shared";

useLocale("es-ES");

const staff: PersonSummary[] = [
  {
    personId: "p1",
    displayName: "Ana",
    roleIds: ["staff"],
    status: "active",
    hasPassword: false,
    hasTotp: false,
    email: null,
  },
];
const rows: PlannedVsActualRow[] = [
  {
    personId: "p1",
    workDate: "2026-03-02",
    plannedMinutes: 240,
    workedMinutes: 225,
    lateMinutes: 15,
    noShow: false,
    unplanned: false,
  },
];

function stubApi(overrides: Partial<DashboardApi> = {}): DashboardApi {
  return {
    listStaff: vi.fn().mockResolvedValue(staff),
    getPlannedVsActual: vi.fn().mockResolvedValue(rows),
    ...overrides,
  } as unknown as DashboardApi;
}
async function flush(el: PlannedActualScreen): Promise<void> {
  await new Promise((r) => setTimeout(r, 0));
  await el.updateComplete;
}
afterEach(() => {
  cleanupWidgets();
  localStorage.removeItem("waitron.planned-actual:columns");
  sessionStorage.removeItem("waitron.planned-actual");
});

function reportRoot(el: PlannedActualScreen): ShadowRoot {
  return el.shadowRoot!.querySelector("wt-data-table")!.shadowRoot!;
}

const emptyText = (el: PlannedActualScreen) =>
  reportRoot(el).querySelector(".empty-read-message")?.textContent?.trim();
/** The words of the table's panel, `undefined` when it is not shown. */
const panelText = (el: PlannedActualScreen) =>
  reportRoot(el)
    .querySelector("[data-first-read-failed] [role=alert]")
    ?.textContent?.replace(/\s+/g, " ")
    .trim();
const cannotReach = () => readStateCopy(document.documentElement.lang).unreachable;
const refused = (code: string) => `${t("planned.load_failed")} ${codeMessage(code)}`;
const placeholders = (el: PlannedActualScreen) =>
  reportRoot(el).querySelectorAll("wt-placeholder").length;

const days = (el: PlannedActualScreen) =>
  [...reportRoot(el).querySelectorAll("tbody tr")].map((row) =>
    row.children[1]?.textContent?.trim(),
  );

function step(el: PlannedActualScreen, direction: "previous" | "next" | "today"): void {
  const button = el.shadowRoot!.querySelector<HTMLElement>(`[data-step=${direction}]`);
  expect(button).not.toBeNull();
  button!.click();
}

describe("planned-actual-screen", () => {
  it("loads staff and the week's rows on connect, resolving the person name", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PlannedActualScreen>("dashboard-planned-actual-screen", {
      api,
    });
    await flush(el);
    const monday = mondayOf(today());
    expect(api.getPlannedVsActual).toHaveBeenCalledWith(
      monday,
      new Date(Date.parse(`${monday}T00:00:00Z`) + 7 * MS_PER_DAY).toISOString().slice(0, 10),
    );
    expect(reportRoot(el).textContent).toContain("Ana");
    const cells = [...reportRoot(el).querySelectorAll("tbody td")];
    expect(cells.slice(1, 4).map((cell) => cell.textContent?.trim())).toEqual([
      "4 h",
      "3 h 45 min",
      "15 min",
    ]);
    expect(reportRoot(el).querySelector("tfoot")).toBeNull();
  });

  it("opens by displayed person name and day, then sorts Planned by minutes", async () => {
    const reportRows = [
      { ...rows[0]!, plannedMinutes: 15 },
      { ...rows[0]!, workDate: "2026-03-04", plannedMinutes: 180 },
      { ...rows[0]!, personId: "p2", plannedMinutes: 120 },
      { ...rows[0]!, personId: "p3", workDate: "2026-03-03", plannedMinutes: 60 },
    ];
    const api = stubApi({
      listStaff: async () => [
        staff[0]!,
        { ...staff[0]!, personId: "p2", displayName: "Ada" },
        { ...staff[0]!, personId: "p3", status: "suspended" },
      ],
      getPlannedVsActual: async () => reportRows,
    });
    const { el } = await mountWidget<PlannedActualScreen>("dashboard-planned-actual-screen", {
      api,
    });
    await flush(el);
    const displayedDurations = () =>
      [...reportRoot(el).querySelectorAll("tbody tr")].map((row) =>
        row.children[2]?.textContent?.trim(),
      );
    const people = page.getByRole("rowheader").elements();
    expect(people.map((cell) => cell.textContent?.trim())).toEqual(["Ada", "Ana", "Ana", "Ana"]);
    expect(displayedDurations()).toEqual(["2 h", "15 min", "3 h", "1 h"]);

    await page.getByRole("button", { name: t("planned.planned"), exact: true }).click();
    await expect.poll(displayedDurations).toEqual(["15 min", "1 h", "2 h", "3 h"]);
  });

  it("writes each day as Hours does, with the year only outside the week's own, and again when the language changes", async () => {
    vi.setSystemTime(new Date("2026-12-30T12:00:00Z"));
    onTestFinished(() => void vi.useRealTimers());
    const api = stubApi({
      getPlannedVsActual: vi.fn().mockResolvedValue([
        { ...rows[0]!, workDate: "2026-12-28" },
        { ...rows[0]!, workDate: "2027-01-01" },
      ]),
    });
    const { el } = await mountWidget<PlannedActualScreen>("dashboard-planned-actual-screen", {
      api,
    });
    await flush(el);
    expect(days(el)).toEqual(["lun 28 dic", "vie 1 ene 2027"]);

    setLocale("en-GB");
    await expect.poll(() => days(el)).toEqual(["Mon 28 Dec", "Fri 1 Jan 2027"]);
    expect(el.shadowRoot!.querySelector("h1")!.textContent).toBe("Planned vs actual");
  });

  it("sorts Day by date, not by the words shown", async () => {
    setLocale("en-GB");
    vi.setSystemTime(new Date("2026-03-02T12:00:00Z"));
    onTestFinished(() => void vi.useRealTimers());
    const api = stubApi({
      getPlannedVsActual: vi
        .fn()
        .mockResolvedValue(
          ["2026-03-06", "2026-03-02", "2026-03-04"].map((workDate) => ({ ...rows[0]!, workDate })),
        ),
    });
    const { el } = await mountWidget<PlannedActualScreen>("dashboard-planned-actual-screen", {
      api,
    });
    await flush(el);
    await page.getByRole("button", { name: t("planned.day"), exact: true }).click();
    await expect.poll(() => days(el)).toEqual(["Mon 2 Mar", "Wed 4 Mar", "Fri 6 Mar"]);
  });

  it("right-aligns the three duration headings and values with even-width digits", async () => {
    const { el } = await mountWidget<PlannedActualScreen>("dashboard-planned-actual-screen", {
      api: stubApi(),
    });
    await flush(el);
    for (const row of reportRoot(el).querySelectorAll("thead tr, tbody tr")) {
      for (const cell of [...row.children].slice(2, 5)) {
        const style = getComputedStyle(cell);
        expect(style.textAlign).toMatch(/^(end|right)$/);
        expect(style.fontVariantNumeric).toContain("tabular-nums");
      }
    }
  });

  it("lets staff hide Flags while keeping the day and duration columns", async () => {
    const { el } = await mountWidget<PlannedActualScreen>("dashboard-planned-actual-screen", {
      api: stubApi(),
    });
    await flush(el);
    await page.getByRole("button", { name: t("table.customise_columns") }).click();
    await page
      .elementLocator(reportRoot(el).querySelector('[data-column-row="flags"] .eye-toggle')!)
      .click();
    const headings = [...reportRoot(el).querySelectorAll("thead [part^=column-heading-]")].map(
      (cell) => cell.textContent?.trim(),
    );
    expect(headings).toEqual([
      t("planned.person"),
      t("planned.day"),
      t("planned.planned"),
      t("planned.worked"),
      t("planned.late"),
    ]);
    expect(headings.slice(2).join()).not.toContain("(min)");
  });

  it("reloads Monday to Monday on each step and shows Monday through Sunday", async () => {
    vi.setSystemTime(new Date("2027-01-06T12:00:00Z"));
    try {
      const api = stubApi();
      const { el } = await mountWidget<PlannedActualScreen>("dashboard-planned-actual-screen", {
        api,
      });
      await flush(el);
      step(el, "previous");
      await flush(el);
      expect(api.getPlannedVsActual).toHaveBeenLastCalledWith("2026-12-28", "2027-01-04");
      expect(el.shadowRoot!.querySelector("[aria-live=polite]")!.textContent).toBe(
        formatDateRange("2026-12-28", "2027-01-03", "es-ES"),
      );
      step(el, "next");
      await flush(el);
      expect(api.getPlannedVsActual).toHaveBeenLastCalledWith("2027-01-04", "2027-01-11");
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows the empty prompt when the week has no rows", async () => {
    const api = stubApi({ getPlannedVsActual: vi.fn().mockResolvedValue([]) });
    const { el } = await mountWidget<PlannedActualScreen>("dashboard-planned-actual-screen", {
      api,
    });
    await flush(el);
    expect(emptyText(el)).toBe(t("planned.empty"));
  });

  it("shows no empty prompt while the opening rows read is still pending", async () => {
    const api = stubApi({ getPlannedVsActual: vi.fn(() => new Promise<never>(() => {})) });
    const { el } = await mountWidget<PlannedActualScreen>("dashboard-planned-actual-screen", {
      api,
    });
    await flush(el);
    expect(api.getPlannedVsActual).toHaveBeenCalledTimes(1);
    expect(el.shadowRoot!.querySelector("[data-test=week-picker]")).not.toBeNull();
    expect(emptyText(el)).toBeUndefined();
    await expect.poll(() => placeholders(el)).toBeGreaterThan(0);
    expect(emptyText(el)).toBeUndefined();
    expect(reportRoot(el).querySelector(".table-loading [role=status]")?.textContent?.trim()).toBe(
      t("planned.loading"),
    );
  });

  it("shows the failed-load panel and no empty prompt when the opening rows read fails, and the empty prompt once a read answers with no rows", async () => {
    const liveData = new LiveData();
    const api = Object.assign(
      stubApi({
        getPlannedVsActual: vi
          .fn()
          .mockRejectedValueOnce({ code: "connection.failed" })
          .mockResolvedValue([]),
      }),
      { liveData },
    );
    const { el } = await mountWidget<PlannedActualScreen>("dashboard-planned-actual-screen", {
      api,
    });
    await vi.waitFor(() => expect(panelText(el)).toBe(cannotReach()));
    expect(el.shadowRoot!.querySelector("[data-test=week-picker]")).not.toBeNull();
    expect(emptyText(el)).toBeUndefined();
    liveData.refresh();
    await vi.waitFor(() => expect(emptyText(el)).toBe(t("planned.empty")));
    expect(panelText(el)).toBeUndefined();
  });

  it("says in the panel why a load was refused", async () => {
    const api = stubApi({
      getPlannedVsActual: vi.fn().mockRejectedValue({ code: "convenio.not_found" }),
    });
    const { el } = await mountWidget<PlannedActualScreen>("dashboard-planned-actual-screen", {
      api,
    });
    await flush(el);
    expect(panelText(el)).toBe(refused("convenio.not_found"));
  });

  it("renders the no-show / unplanned flags, and the raw id when the person is unknown", async () => {
    const api = stubApi({
      getPlannedVsActual: vi.fn().mockResolvedValue([
        {
          personId: "ghost",
          workDate: "2026-03-03",
          plannedMinutes: 0,
          workedMinutes: 60,
          lateMinutes: 0,
          noShow: true,
          unplanned: true,
        },
      ]),
    });
    const { el } = await mountWidget<PlannedActualScreen>("dashboard-planned-actual-screen", {
      api,
    });
    await flush(el);
    const text = reportRoot(el).textContent ?? "";
    expect(text).toContain("Ausencia"); // planned.no_show, es
    expect(text).toContain("No previsto"); // planned.unplanned, es
    expect([...reportRoot(el).querySelectorAll("tbody td")][1]?.textContent?.trim()).toBe("0 min");
    expect(text).toContain("ghost"); // raw id shown when the person is not in the staff list
  });

  it("hides the old week while the next loads and shows only the panel if it fails", async () => {
    const next = deferred<PlannedVsActualRow[]>();
    const api = stubApi({
      getPlannedVsActual: vi.fn().mockResolvedValueOnce(rows).mockReturnValueOnce(next.promise),
    });
    const { el } = await mountWidget<PlannedActualScreen>("dashboard-planned-actual-screen", {
      api,
    });
    await flush(el);
    expect(reportRoot(el).textContent).toContain("Ana");
    step(el, "next");
    await flush(el);
    expect(reportRoot(el).textContent).not.toContain("Ana");
    await expect.poll(() => placeholders(el)).toBeGreaterThan(0);
    expect(emptyText(el)).toBeUndefined();
    next.reject({ code: "convenio.not_found" });
    await vi.waitFor(() => expect(panelText(el)).toBe(refused("convenio.not_found")));
    expect(placeholders(el)).toBe(0);
    expect(reportRoot(el).textContent).not.toContain("Ana");
    expect(emptyText(el)).toBeUndefined();
  });

  it("says only what could not be loaded when a thrown error carries no code", async () => {
    const api = stubApi({ listStaff: vi.fn().mockRejectedValue(new Error("network down")) });
    const { el } = await mountWidget<PlannedActualScreen>("dashboard-planned-actual-screen", {
      api,
    });
    await flush(el);
    expect(panelText(el)).toBe(t("planned.load_failed"));
  });
});

it("refreshes displayed rows when their data changes elsewhere", async () => {
  const liveData = new LiveData();
  const api = Object.assign(stubApi(), { liveData });
  const { el } = await mountWidget<HTMLElement & { api: DashboardApi }>(
    "dashboard-planned-actual-screen",
    { api },
  );
  const rows = (): unknown[] => (el as unknown as Record<string, unknown[]>)["rows"]!;
  await vi.waitFor(() => expect(rows()?.length).toBeGreaterThan(0));
  vi.mocked(api.getPlannedVsActual).mockResolvedValue([]);
  liveData.invalidate([{ type: "shifts", id: "changed-elsewhere" }]);
  await vi.waitFor(() => expect(rows()).toEqual([]));
  expect(api.getPlannedVsActual).toHaveBeenCalledTimes(2);
});

describe("planned-actual-screen week stepper", () => {
  it("returns to the current week with Today", async () => {
    vi.setSystemTime(new Date("2026-04-08T12:00:00Z"));
    try {
      const api = stubApi();
      const { el } = await mountWidget<PlannedActualScreen>("dashboard-planned-actual-screen", {
        api,
      });
      await flush(el);
      step(el, "next");
      await flush(el);
      step(el, "today");
      await flush(el);
      expect(api.getPlannedVsActual).toHaveBeenCalledTimes(3);
      expect(api.getPlannedVsActual).toHaveBeenLastCalledWith("2026-04-06", "2026-04-13");
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the labelled week stepper at its own width on a wide screen", async () => {
    const [width, height] = [window.innerWidth, window.innerHeight];
    await page.viewport(1280, 800);
    try {
      const { el } = await mountWidget<PlannedActualScreen>("dashboard-planned-actual-screen", {
        api: stubApi(),
      });
      await flush(el);
      const week = el.shadowRoot!.querySelector("[data-test=week-picker]")!;
      expect(week.getAttribute("role")).toBe("group");
      expect(week.getAttribute("aria-label")).toBe(t("hours.window"));
      expect(week.getBoundingClientRect().width).toBeLessThan(el.getBoundingClientRect().width / 2);
    } finally {
      await page.viewport(width, height);
    }
  });
});

describe("planned-actual-screen — recovery after the server answers again", () => {
  it("clears a failed rows read's message once the server answers again", async () => {
    const liveData = new LiveData();
    const api = Object.assign(
      stubApi({
        getPlannedVsActual: vi
          .fn()
          .mockRejectedValueOnce({ code: "connection.failed" })
          .mockResolvedValue(rows),
      }),
      { liveData },
    );
    const { el } = await mountWidget<PlannedActualScreen>("dashboard-planned-actual-screen", {
      api,
    });
    await vi.waitFor(() => expect(panelText(el)).toBe(cannotReach()));
    expect(emptyText(el)).toBeUndefined();
    liveData.refresh();
    await vi.waitFor(() => expect(panelText(el)).toBeUndefined());
    expect(reportRoot(el).textContent).toContain("4 h");
  });

  it("shows the staff names once the staff read that failed on opening succeeds", async () => {
    const liveData = new LiveData();
    const api = Object.assign(
      stubApi({
        listStaff: vi
          .fn()
          .mockRejectedValueOnce({ code: "connection.failed" })
          .mockResolvedValue(staff),
      }),
      { liveData },
    );
    const { el } = await mountWidget<PlannedActualScreen>("dashboard-planned-actual-screen", {
      api,
    });
    await vi.waitFor(() => expect(panelText(el)).toBe(cannotReach()));
    liveData.refresh();
    await vi.waitFor(() => expect(reportRoot(el).textContent).toContain("Ana"));
    expect(reportRoot(el).textContent).toContain("4 h");
    await vi.waitFor(() => expect(panelText(el)).toBeUndefined());
  });
});

describe("planned-actual-screen — loading and failed loads", () => {
  async function pressTryAgain(el: PlannedActualScreen): Promise<void> {
    reportRoot(el).querySelector<HTMLElement>("[data-first-read-retry]")!.focus();
    await userEvent.keyboard("{Enter}");
  }

  it("draws grey shapes, not the failed week's panel, while another picked week is read", async () => {
    let answer!: (value: PlannedVsActualRow[]) => void;
    const api = stubApi({
      getPlannedVsActual: vi
        .fn()
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockReturnValueOnce(new Promise<PlannedVsActualRow[]>((resolve) => (answer = resolve))),
    });
    const { el } = await mountWidget<PlannedActualScreen>("dashboard-planned-actual-screen", {
      api,
    });
    await flush(el);
    expect(panelText(el)).toBe(cannotReach());

    step(el, "next");
    await flush(el);
    expect(panelText(el)).toBeUndefined();
    await expect.poll(() => placeholders(el)).toBeGreaterThan(0);
    expect(emptyText(el)).toBeUndefined();

    answer(rows);
    await vi.waitFor(() => expect(reportRoot(el).textContent).toContain("Ana"));
    expect(placeholders(el)).toBe(0);
  });

  it("reads the rows and the names again from Try again, then moves focus to the page's heading", async () => {
    const api = stubApi({
      getPlannedVsActual: vi
        .fn()
        .mockRejectedValueOnce({ code: "server.internal" })
        .mockResolvedValue(rows),
    });
    const { el } = await mountWidget<PlannedActualScreen>("dashboard-planned-actual-screen", {
      api,
    });
    await flush(el);
    expect(panelText(el)).toBe(t("planned.load_failed"));
    await pressTryAgain(el);
    await vi.waitFor(() => expect(reportRoot(el).textContent).toContain("Ana"));
    expect(panelText(el)).toBeUndefined();
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement?.localName).toBe("h1"));
    expect(api.getPlannedVsActual).toHaveBeenCalledTimes(2);
    expect(api.listStaff).toHaveBeenCalledTimes(2);
  });

  it("keeps the rows when a later read of the same week fails", async () => {
    const liveData = new LiveData();
    const api = Object.assign(stubApi(), { liveData });
    const { el } = await mountWidget<PlannedActualScreen>("dashboard-planned-actual-screen", {
      api,
    });
    await vi.waitFor(() => expect(reportRoot(el).textContent).toContain("Ana"));
    vi.mocked(api.getPlannedVsActual).mockRejectedValue({ code: "connection.failed" });
    liveData.refresh();
    await vi.waitFor(() => expect(panelText(el)).toBe(cannotReach()));
    expect(reportRoot(el).textContent).toContain("Ana");
  });
});
