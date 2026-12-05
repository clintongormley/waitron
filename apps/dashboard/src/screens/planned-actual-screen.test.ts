import { useLocale } from "../testing/locale-setup.js";
import { LiveData } from "@waitron/dashboard-kit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import type { DashboardApi } from "../api/client.js";
import type { PersonSummary, PlannedVsActualRow } from "../api/staff-api.js";
import { PlannedActualScreen } from "./planned-actual-screen.js";
import { MS_PER_DAY, mondayOf, today } from "../date-utils.js";
import type { WtInput } from "@waitron/ui";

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

/** Sends the week field's `wt-change`, as a date the operator finished typing does. */
function chooseWeek(week: HTMLElement, value: string): void {
  week.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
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

  it("passes a Monday..Monday+7 half-open window (from = Monday, to = from + 7 days)", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PlannedActualScreen>("dashboard-planned-actual-screen", {
      api,
    });
    await flush(el);
    const week = el.shadowRoot!.querySelector<WtInput>("[data-test=week-picker]")!;
    chooseWeek(week, "2026-04-08"); // a Wednesday → Monday 2026-04-06, to 2026-04-13
    await flush(el);
    expect(api.getPlannedVsActual).toHaveBeenLastCalledWith("2026-04-06", "2026-04-13");
  });

  it("shows the empty prompt when the week has no rows", async () => {
    const api = stubApi({ getPlannedVsActual: vi.fn().mockResolvedValue([]) });
    const { el } = await mountWidget<PlannedActualScreen>("dashboard-planned-actual-screen", {
      api,
    });
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-test=empty]")).not.toBeNull();
  });

  it("shows no empty prompt while the opening rows read is still pending", async () => {
    const api = stubApi({ getPlannedVsActual: vi.fn(() => new Promise<never>(() => {})) });
    const { el } = await mountWidget<PlannedActualScreen>("dashboard-planned-actual-screen", {
      api,
    });
    await flush(el);
    expect(api.getPlannedVsActual).toHaveBeenCalledTimes(1);
    expect(el.shadowRoot!.querySelector("[data-test=week-picker]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=empty]")).toBeNull();
  });

  it("shows the error banner and no empty prompt when the opening rows read fails, and the empty prompt once a read answers with no rows", async () => {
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
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=error]")?.textContent?.trim()).toBe(
        codeMessage("connection.failed"),
      ),
    );
    expect(el.shadowRoot!.querySelector("[data-test=week-picker]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=empty]")).toBeNull();
    liveData.refresh();
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=empty]")).not.toBeNull(),
    );
    expect(el.shadowRoot!.querySelector("[data-test=error]")).toBeNull();
  });

  it("shows the error banner when a load rejects", async () => {
    const api = stubApi({
      getPlannedVsActual: vi.fn().mockRejectedValue({ code: "convenio.not_found" }),
    });
    const { el } = await mountWidget<PlannedActualScreen>("dashboard-planned-actual-screen", {
      api,
    });
    await flush(el);
    expect((el as unknown as { errorKey: string | null }).errorKey).toBe("convenio.not_found");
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

  it("ignores a cleared week input (Invalid Date) without reloading", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PlannedActualScreen>("dashboard-planned-actual-screen", {
      api,
    });
    await flush(el);
    expect(api.getPlannedVsActual).toHaveBeenCalledTimes(1);
    const week = el.shadowRoot!.querySelector<WtInput>("[data-test=week-picker]")!;
    chooseWeek(week, "");
    await flush(el);
    expect(api.getPlannedVsActual).toHaveBeenCalledTimes(1);
  });

  it("surfaces a rejected week change as the error banner", async () => {
    const api = stubApi({
      getPlannedVsActual: vi
        .fn()
        .mockResolvedValueOnce(rows) // initial connect load succeeds
        .mockRejectedValue({ code: "convenio.not_found" }), // the week-change load rejects
    });
    const { el } = await mountWidget<PlannedActualScreen>("dashboard-planned-actual-screen", {
      api,
    });
    await flush(el);
    const week = el.shadowRoot!.querySelector<WtInput>("[data-test=week-picker]")!;
    chooseWeek(week, "2026-04-08");
    await flush(el);
    expect((el as unknown as { errorKey: string | null }).errorKey).toBe("convenio.not_found");
  });

  it("falls back to server.internal when a thrown error carries no code", async () => {
    const api = stubApi({ listStaff: vi.fn().mockRejectedValue(new Error("network down")) });
    const { el } = await mountWidget<PlannedActualScreen>("dashboard-planned-actual-screen", {
      api,
    });
    await flush(el);
    expect((el as unknown as { errorKey: string | null }).errorKey).toBe("server.internal");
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

describe("planned-actual-screen week field", () => {
  it("picks the week from a labelled date field showing the Monday, and a picked day loads its week", async () => {
    const api = stubApi();
    const { el } = await mountWidget<PlannedActualScreen>("dashboard-planned-actual-screen", {
      api,
    });
    await flush(el);
    const week = el.shadowRoot!.querySelector("wt-input[data-test=week-picker]") as HTMLElement & {
      type: string;
      label: string;
      name: string;
      value: string;
    };
    expect(week.type).toBe("date");
    expect(week.name).toBe("week");
    expect(week.label).toBe(t("planned.week"));
    expect(new Date(`${week.value}T00:00:00Z`).getUTCDay()).toBe(1);
    week.dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "2026-04-08" },
        bubbles: true,
        composed: true,
      }),
    );
    await flush(el);
    expect(api.getPlannedVsActual).toHaveBeenLastCalledWith("2026-04-06", "2026-04-13");
  });

  it("keeps the week field at its own width on a wide screen", async () => {
    const [width, height] = [window.innerWidth, window.innerHeight];
    await page.viewport(1280, 800);
    try {
      const { el } = await mountWidget<PlannedActualScreen>("dashboard-planned-actual-screen", {
        api: stubApi(),
      });
      await flush(el);
      const week = el.shadowRoot!.querySelector("wt-input[data-test=week-picker]")!;
      expect(week.getBoundingClientRect().width).toBeLessThan(el.getBoundingClientRect().width / 2);
    } finally {
      await page.viewport(width, height);
    }
  });
});

describe("planned-actual-screen — recovery after the server answers again", () => {
  const errorText = (el: PlannedActualScreen) =>
    el.shadowRoot!.querySelector("[data-test=error]")?.textContent?.trim();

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
    await vi.waitFor(() => expect(errorText(el)).toBe(codeMessage("connection.failed")));
    expect(el.shadowRoot!.querySelector("[data-test=empty]")).toBeNull();
    liveData.refresh();
    await vi.waitFor(() => expect(errorText(el)).toBeUndefined());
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
    await vi.waitFor(() =>
      expect((el as unknown as { errorKey: string | null }).errorKey).toBe("connection.failed"),
    );
    liveData.refresh();
    await vi.waitFor(() => expect(reportRoot(el).textContent).toContain("Ana"));
    expect(reportRoot(el).textContent).toContain("4 h");
    await vi.waitFor(() => expect(errorText(el)).toBeUndefined());
  });
});
