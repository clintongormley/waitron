import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LiveData, registerCodeMessages, setLocale, tableNoMatches } from "@waitron/dashboard-kit";
import { formatMoney } from "@waitron/shared";
import { applyTokens } from "@waitron/ui";
import { page, userEvent } from "vitest/browser";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import type { AdjustmentEntry, AdjustmentsApi } from "./client.js";
import { ADJUSTMENTS_STRINGS, kindTotalName, t, tf, type StringKey } from "./strings.js";
import type { AdjustmentReportScreen } from "./adjustment-report-screen.js";
import "./adjustment-report-screen.js";
import {
  ALEX,
  alexEntries,
  emptyReport,
  fixtureReport,
  MIA,
  onePage,
  samEntry,
  SAM,
} from "../../test/report-fixtures.js";

registerCodeMessages({
  "authorization.not_permitted": { en: "Permission denied.", es: "Permission denied." },
});

const hosts: HTMLElement[] = [];
beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  setLocale("en");
});
afterEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  setLocale("en");
  vi.useRealTimers();
  for (const host of hosts.splice(0)) host.remove();
});

type Fake = {
  getReport: ReturnType<typeof vi.fn>;
  listEntries: ReturnType<typeof vi.fn>;
  liveData: LiveData | undefined;
  background?: Fake;
};

type Range = { from: string; to: string };

/** The routes answer a request without a range with the venue's current business day. */
function answer(report: typeof fixtureReport, range?: Range) {
  return range === undefined ? report("2026-09-29") : report(range.from, range.to);
}

function fakeApi(overrides: Partial<Fake> = {}): Fake {
  const api: Fake = {
    liveData: undefined,
    getReport: vi.fn((range?: Range) => Promise.resolve(answer(fixtureReport, range))),
    listEntries: vi.fn().mockResolvedValue(onePage(alexEntries())),
    ...overrides,
  };
  api.background = api;
  return api;
}

async function settle(el: AdjustmentReportScreen): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await el.updateComplete;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  for (const table of el.shadowRoot!.querySelectorAll<
    HTMLElement & { updateComplete: Promise<unknown> }
  >("wt-data-table"))
    await table.updateComplete;
}

async function mount(api: Fake): Promise<AdjustmentReportScreen> {
  const host = document.createElement("div");
  applyTokens(host);
  document.body.appendChild(host);
  hosts.push(host);
  const el = document.createElement("dashboard-adjustment-report-screen") as AdjustmentReportScreen;
  el.api = api as unknown as AdjustmentsApi;
  host.appendChild(el);
  await settle(el);
  return el;
}

function part(el: AdjustmentReportScreen, test: string): HTMLElement | null {
  return el.shadowRoot!.querySelector<HTMLElement>(`[data-test="${test}"]`);
}

function text(node: Element | null | undefined): string {
  return (node?.textContent ?? "").replace(/\s+/g, " ").trim();
}

/** Each row's cells by column heading, in the order the table shows the rows. */
function rows(table: HTMLElement): { key: string; cells: Record<string, string> }[] {
  const root = table.shadowRoot!;
  const headings = [...root.querySelectorAll("thead th")].map((th) => text(th));
  return [...root.querySelectorAll<HTMLElement>("tbody tr[data-row-key]")].map((row) => ({
    key: row.dataset.rowKey!,
    cells: Object.fromEntries(
      [...row.querySelectorAll("td")].map((td, index) => [headings[index]!, text(td)]),
    ),
  }));
}

function row(table: HTMLElement, key: string): Record<string, string> {
  const found = rows(table).find((each) => each.key === key);
  expect(found, key).toBeDefined();
  return found!.cells;
}

async function open(el: AdjustmentReportScreen, key: string): Promise<void> {
  part(el, "people")!
    .shadowRoot!.querySelector<HTMLButtonElement>(`tr[data-row-key="${key}"] .row-activate`)!
    .click();
  await settle(el);
}

/** Each line of a breakdown table: its label, then its figures. */
function breakdown(el: AdjustmentReportScreen, test: string): string[][] {
  return [...part(el, test)!.shadowRoot!.querySelectorAll("tbody tr")].map((tr) =>
    [...tr.querySelectorAll("th, td")].map((cell) => text(cell)),
  );
}

type DayField = HTMLElement & { value: string; type: string; label: string; error: string };

const dateRange = (el: AdjustmentReportScreen) =>
  el.shadowRoot!.querySelector("wt-date-range-filter")!;

async function openCustomDates(el: AdjustmentReportScreen): Promise<void> {
  const filter = dateRange(el);
  if (filter.chosen === "custom") return;
  filter.dispatchEvent(new CustomEvent("wt-date-preset", { detail: { key: "custom" } }));
  await el.updateComplete;
  await filter.updateComplete;
}

function day(el: AdjustmentReportScreen, field: "from" | "to"): DayField {
  return dateRange(el).shadowRoot!.querySelector<DayField>(`wt-input[name="${field}"]`)!;
}

/** The native date box inside the shared field. */
function dayBox(el: AdjustmentReportScreen, field: "from" | "to"): HTMLInputElement {
  return day(el, field).shadowRoot!.querySelector<HTMLInputElement>("input")!;
}

async function pick(
  el: AdjustmentReportScreen,
  field: "from" | "to",
  value: string,
): Promise<void> {
  await openCustomDates(el);
  const input = dayBox(el, field);
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await settle(el);
}

describe("the adjustment report", () => {
  it("shows actions and stages in Basque and keeps the recorded reason", async () => {
    setLocale("eu-ES");
    const el = await mount(fakeApi());
    expect(text(part(el, "heading"))).toBe("Doikuntzen txostena");
    expect(breakdown(el, "by-action").map(([label]) => label)).toEqual([
      "Bertan behera uzteak",
      "Deskontuak",
    ]);
    expect(breakdown(el, "by-stage").map(([label]) => label)).toEqual([
      "Sukaldera bidali aurretik",
      "Sukaldera bidali ondoren",
      "Zerbitzatu ondoren",
      "Kontu osoa",
    ]);
    expect(breakdown(el, "by-reason")[0]?.[0]).toBe("Entry error");
  });

  it("uses Galician labels from the Adjustments catalogue", async () => {
    setLocale("gl-ES");
    const el = await mount(fakeApi());
    const words = ADJUSTMENTS_STRINGS["gl-ES"];

    expect(text(part(el, "heading"))).toBe(words["adjustment_report.title"]);
    expect(text(part(el, "by-reason-heading"))).toBe(words["adjustment_report.by_reason"]);
  });

  it("first asks for the venue's current business day, and shows the days the answer covers", async () => {
    const api = fakeApi();
    const el = await mount(api);
    expect(api.getReport).toHaveBeenCalledTimes(1);
    expect(api.getReport).toHaveBeenCalledWith(undefined);
    expect(dateRange(el).from?.value).toBe("2026-09-29");
    expect(dateRange(el).to?.value).toBe("2026-09-29");
  });

  it.each([
    ["2026-09-20", "2026-10-01", "1 Oct 2026"],
    ["2026-09-29", "2026-09-29", "29 Sep 2026"],
  ])(
    "resets open entries from %s to the box's business day %s",
    async (customFrom, nextDay, label) => {
      let businessDay = "2026-09-29";
      const api = fakeApi({
        getReport: vi.fn(async (range?: Range) =>
          range ? fixtureReport(range.from, range.to) : fixtureReport(businessDay),
        ),
      });
      const el = await mount(api);
      await open(el, ALEX);
      const choose = async (choice: string) => {
        await page.getByRole("button", { name: /^Business days:/ }).click({ timeout: 1000 });
        await page.getByRole("menuitemradio", { name: choice }).click();
      };
      await choose("From / To");
      await pick(el, "from", customFrom);
      expect(api.getReport).toHaveBeenLastCalledWith({ from: customFrom, to: "2026-09-29" });
      expect(api.listEntries).toHaveBeenLastCalledWith(customFrom, "2026-09-29", {
        personId: ALEX,
      });
      const entryReadsBeforeReset = api.listEntries.mock.calls.length;

      businessDay = nextDay;
      await choose("This business day");
      await settle(el);
      expect(api.getReport).toHaveBeenLastCalledWith(undefined);
      expect(api.listEntries).toHaveBeenCalledTimes(entryReadsBeforeReset + 1);
      expect(api.listEntries).toHaveBeenLastCalledWith(nextDay, nextDay, { personId: ALEX });
      expect(dateRange(el).textContent).toContain(label);
    },
  );

  it("keeps the dates and By person table free of explanatory paragraphs", async () => {
    const el = await mount(fakeApi());
    expect(part(el, "heading")!.nextElementSibling?.localName).toBe("wt-date-range-filter");
    const table = part(el, "people")!;
    expect(table.previousElementSibling).toBeNull();
    expect(table.querySelector('h2[slot="toolbar-start"]')?.textContent).toBe("By person");
  });

  it("shows the day's totals, with the cancelled items' list value apart from what was taken off", async () => {
    const el = await mount(fakeApi());
    const summary = part(el, "summary")!;
    const figure = (name: string) => text(summary.querySelector(`[data-figure="${name}"] dd`));
    expect(figure("count")).toBe("4");
    expect(figure("reduction")).toBe("€40.00");
    expect(figure("sales")).toBe("€1,000.00");
    expect(figure("rate")).toBe("4.0%");
    expect(figure("cancelled")).toBe("€37.00");
  });

  it("gives each person a row: Alex's three actions, €37.00 off, 4.6% and one approved by Mia; Sam 1.5%", async () => {
    const el = await mount(fakeApi());
    const table = part(el, "people")!;
    expect(rows(table).map((each) => each.key)).toEqual([ALEX, expect.any(String), SAM, "guests"]);
    const alex = row(table, ALEX);
    expect(alex.Name).toBe("Alex");
    expect(alex.Adjustments).toBe("3");
    expect(alex["Taken off"]).toBe("€37.00");
    expect(alex["Credited sales"]).toBe("€800.00");
    expect(alex.Rate).toBe("4.6%");
    expect(alex["List value cancelled"]).toBe("€37.00");
    expect(alex["Before firing"]).toBe("0");
    expect(alex["After firing"]).toBe("1 · €25.00");
    expect(alex["After serving"]).toBe("2 · €12.00");
    expect(alex["Approved by"]).toBe("Mia (1)");
    expect(row(table, SAM).Rate).toBe("1.5%");
    expect(row(table, SAM)["Whole bill"]).toBe("1 · €3.00");
  });

  it("shows a person with no credited sales without a rate", async () => {
    const el = await mount(fakeApi());
    const mia = rows(part(el, "people")!).find((each) => each.cells.Name === "Mia")!.cells;
    expect(mia["Credited sales"]).toBe("€0.00");
    expect(mia.Rate).toBe("—");
  });

  it("always shows the guests' row, labelled, even when guests adjusted nothing", async () => {
    const el = await mount(fakeApi());
    const guests = row(part(el, "people")!, "guests");
    expect(guests.Name).toBe("Guests");
    expect(guests.Adjustments).toBe("0");
    expect(guests["Taken off"]).toBe("€0.00");
    expect(guests["Credited sales"]).toBe("—");
    expect(guests.Rate).toBe("—");
  });

  it("names a person the directory no longer holds", async () => {
    const report = fixtureReport();
    report.people[0]!.name = null;
    const el = await mount(fakeApi({ getReport: vi.fn().mockResolvedValue(report) }));
    expect(row(part(el, "people")!, ALEX).Name).toBe("Unknown person");
  });

  it("keeps the name fixed and leaves the row link out of the per-person column chooser", async () => {
    const el = await mount(fakeApi());
    const table = part(el, "people") as HTMLElement & {
      viewKey: string;
      columns: { key: string; choosable?: string }[];
    };
    expect(table.viewKey).toBe("waitron.adjustments.report.people");
    const choosable = Object.fromEntries(table.columns.map((c) => [c.key, c.choosable]));
    expect(choosable.name).toBeUndefined();
    expect(table.shadowRoot!.querySelector('[part="column-heading-view"]')?.textContent).toBe(
      "View",
    );
    expect(Object.entries(choosable).filter(([, value]) => value === undefined)).toEqual([
      ["name", undefined],
      ["view", undefined],
    ]);
    expect(choosable.approvalsGiven).toBe("hidden");
    const trigger = table.shadowRoot!.querySelector<HTMLElement>(".columns-trigger")!;
    await userEvent.click(trigger);
    const chooser = table.shadowRoot!.querySelector(".columns-panel")!;
    expect(chooser.querySelector('[data-column-row="name"][data-fixed]')).not.toBeNull();
    expect(chooser.querySelector('[data-column-row="view"]')).toBeNull();
  });

  it("breaks the totals down by action, by stage and by reason, reasons as they were recorded", async () => {
    const el = await mount(fakeApi());
    const lines = (test: string) => breakdown(el, test);
    expect(lines("by-action")).toEqual([
      ["Cancellations", "2", "€25.00", "€37.00"],
      ["Discounts", "2", "€15.00", "€0.00"],
    ]);
    expect(lines("by-stage")).toEqual([
      ["Before firing", "0", "€0.00", "€0.00"],
      ["After firing", "1", "€25.00", "€25.00"],
      ["After serving", "2", "€12.00", "€12.00"],
      ["Whole bill", "1", "€3.00", "€0.00"],
    ]);
    expect(lines("by-reason")).toEqual([
      ["Entry error", "2", "€25.00", "€37.00", "Alex (2)", "—"],
      ["Cold food", "1", "€12.00", "€0.00", "Alex (1)", "Mia (1)"],
      ["Staff meal", "1", "€3.00", "€0.00", "Sam (1)", "—"],
    ]);
  });

  /** The people a By reason cell lists, one per line. */
  function peopleIn(el: AdjustmentReportScreen, reasonRow: number, column: number): string[] {
    const table = part(el, "by-reason")!.shadowRoot!;
    const row = table.querySelectorAll<HTMLTableRowElement>("tbody tr")[reasonRow]!;
    return row.cells[column]!.innerText.trim().split("\n");
  }

  it("lists a reason's guest requests after its people, and a person the directory no longer holds as unknown", async () => {
    const gone = "3c4d5e6f-7a8b-4c2d-8e3f-4a5b6c7d8e9f";
    const report = (from?: string, to?: string) => {
      const read = fixtureReport(from, to);
      read.overall.byReason = read.overall.byReason.map((reason) =>
        reason.reasonId === "r-staff"
          ? {
              ...reason,
              requesters: [...reason.requesters, { personId: gone, name: null, count: 1 }],
              guestRequests: 1,
              approvers: [{ personId: gone, name: null, count: 2 }],
            }
          : reason,
      );
      return read;
    };
    const el = await mount(
      fakeApi({ getReport: vi.fn((range?: Range) => Promise.resolve(answer(report, range))) }),
    );
    expect(peopleIn(el, 2, 4)).toEqual(["Sam (1)", "Unknown person (1)", "Guests (1)"]);
    expect(peopleIn(el, 2, 5)).toEqual(["Unknown person (2)"]);
    expect(peopleIn(el, 1, 5)).toEqual(["Mia (1)"]);
  });

  it("heads By reason's two people columns in Spanish, and keeps By action and By stage to four columns", async () => {
    setLocale("es-ES");
    const el = await mount(fakeApi());
    const headings = (test: string) =>
      [...part(el, test)!.shadowRoot!.querySelectorAll("thead th")].map((th) => text(th));
    expect(headings("by-reason").slice(4)).toEqual([
      ADJUSTMENTS_STRINGS.es["adjustment_report.entries.requested_by"],
      ADJUSTMENTS_STRINGS.es["adjustment_report.column.approved_by"],
    ]);
    expect(headings("by-action")).toHaveLength(4);
    expect(headings("by-stage")).toHaveLength(4);
    for (const test of ["by-action", "by-stage"]) {
      for (const line of breakdown(el, test)) expect(line).toHaveLength(4);
    }
  });

  it("breaks down only the open person's adjustments, under headings that name them", async () => {
    const el = await mount(fakeApi());
    await open(el, ALEX);
    expect(text(part(el, "by-action-heading"))).toBe("Alex's adjustments by action");
    expect(text(part(el, "by-stage-heading"))).toBe("Alex's adjustments by stage");
    expect(text(part(el, "by-reason-heading"))).toBe("Alex's adjustments by reason");
    expect(breakdown(el, "by-action")).toEqual([
      ["Cancellations", "2", "€25.00", "€37.00"],
      ["Discounts", "1", "€12.00", "€0.00"],
    ]);
    expect(breakdown(el, "by-stage")).toEqual([
      ["Before firing", "0", "€0.00", "€0.00"],
      ["After firing", "1", "€25.00", "€25.00"],
      ["After serving", "2", "€12.00", "€12.00"],
      ["Whole bill", "0", "€0.00", "€0.00"],
    ]);
    expect(breakdown(el, "by-reason")).toEqual([
      ["Entry error", "2", "€25.00", "€37.00", "Alex (2)", "—"],
      ["Cold food", "1", "€12.00", "€0.00", "Alex (1)", "Mia (1)"],
    ]);
    await open(el, SAM);
    expect(text(part(el, "by-action-heading"))).toBe("Sam's adjustments by action");
    expect(breakdown(el, "by-action")).toEqual([
      ["Cancellations", "0", "€0.00", "€0.00"],
      ["Discounts", "1", "€3.00", "€0.00"],
    ]);
    expect(breakdown(el, "by-stage")[3]).toEqual(["Whole bill", "1", "€3.00", "€0.00"]);
    expect(breakdown(el, "by-reason")).toEqual([
      ["Staff meal", "1", "€3.00", "€0.00", "Sam (1)", "—"],
    ]);
  });

  it("breaks down the guests' adjustments apart, and everyone's again once the list shows everyone or closes", async () => {
    const el = await mount(fakeApi({ listEntries: vi.fn().mockResolvedValue(onePage([])) }));
    await open(el, "guests");
    expect(text(part(el, "by-action-heading"))).toBe("Guests' adjustments by action");
    expect(text(part(el, "by-stage-heading"))).toBe("Guests' adjustments by stage");
    expect(text(part(el, "by-reason-heading"))).toBe("Guests' adjustments by reason");
    expect(breakdown(el, "by-action").map((line) => line[1])).toEqual(["0", "0"]);
    expect(part(el, "no-reasons")).not.toBeNull();
    part(el, "show-all")!.click();
    await settle(el);
    expect(text(part(el, "by-action-heading"))).toBe("By action");
    expect(breakdown(el, "by-reason")).toHaveLength(3);
    await open(el, ALEX);
    part(el, "close-entries")!.click();
    await settle(el);
    expect(text(part(el, "by-action-heading"))).toBe("By action");
    expect(text(part(el, "by-stage-heading"))).toBe("By stage");
    expect(text(part(el, "by-reason-heading"))).toBe("By reason");
    expect(breakdown(el, "by-action")[1]).toEqual(["Discounts", "2", "€15.00", "€0.00"]);
  });

  it("keeps the dates available while loading the report", async () => {
    let answer!: (report: ReturnType<typeof fixtureReport>) => void;
    const el = await mount(
      fakeApi({ getReport: vi.fn(() => new Promise((resolve) => (answer = resolve))) }),
    );
    await expect.poll(() => el.shadowRoot!.querySelector(".read-list-shapes")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("wt-date-range-filter")).not.toBeNull();
    answer(fixtureReport("2026-09-29"));
    await expect.poll(() => part(el, "summary")).not.toBeNull();
    expect(el.shadowRoot!.querySelector(".read-list-shapes")).toBeNull();
  });

  it("breaks down nothing for an open person the range holds no row for", async () => {
    const getReport = vi
      .fn()
      .mockImplementationOnce((range?: Range) => Promise.resolve(answer(fixtureReport, range)))
      .mockImplementation((range?: Range) => Promise.resolve(answer(emptyReport, range)));
    const el = await mount(fakeApi({ getReport }));
    await open(el, ALEX);
    await pick(el, "from", "2026-09-01");
    expect(text(part(el, "by-action-heading"))).toBe("Alex's adjustments by action");
    expect(breakdown(el, "by-action").map((line) => line[1])).toEqual(["0", "0"]);
    expect(part(el, "no-reasons")).not.toBeNull();
  });

  it("names the Voids and Comps rows in Spanish", async () => {
    setLocale("es-ES");
    const el = await mount(fakeApi());
    expect(breakdown(el, "by-action").map((line) => line[0])).toEqual([
      kindTotalName("void", "es"),
      kindTotalName("comp", "es"),
    ]);
  });

  it("uses the same Spanish word for cancelled value in the summary and breakdown", async () => {
    setLocale("es-ES");
    const el = await mount(fakeApi());
    expect
      .soft(text(part(el, "summary")!.querySelector('[data-figure="cancelled"] dt')))
      .toBe("Valor de carta de lo cancelado");
    expect(
      [...part(el, "by-action")!.shadowRoot!.querySelectorAll("thead th")].map(text),
    ).toContain("Valor de carta cancelado");
  });

  it("names the open person in Spanish breakdown headings", async () => {
    setLocale("es-ES");
    const el = await mount(fakeApi());
    await open(el, ALEX);
    expect(text(part(el, "by-action-heading"))).toBe(
      tf("adjustment_report.person_by_action", { name: "Alex" }, "es"),
    );
    expect(text(part(el, "by-stage-heading"))).toBe(
      tf("adjustment_report.person_by_stage", { name: "Alex" }, "es"),
    );
    expect(text(part(el, "by-reason-heading"))).toBe(
      tf("adjustment_report.person_by_reason", { name: "Alex" }, "es"),
    );
    await open(el, "guests");
    expect(text(part(el, "by-action-heading"))).toBe(
      ADJUSTMENTS_STRINGS.es["adjustment_report.guests_by_action"],
    );
  });

  it("says so in words when there were no adjustments, and keeps the guests' row", async () => {
    const el = await mount(fakeApi({ getReport: vi.fn().mockResolvedValue(emptyReport()) }));
    expect(el.shadowRoot!.querySelectorAll("wt-card .empty-read-message")).toHaveLength(2);
    expect(text(part(el, "none"))).toBe("No adjustments on these days.");
    expect(rows(part(el, "people")!).map((each) => each.key)).toEqual(["guests"]);
    expect(text(part(el, "no-reasons"))).toBe("No reason was used on these days.");
    expect(part(el, "by-reason")).toBeNull();
  });

  it("gives the people table the dashboard's one no-matches sentence in Spanish", async () => {
    setLocale("es");
    const el = await mount(fakeApi());
    const table = part(el, "people") as HTMLElement & { noMatchesMessage: string };
    expect(table.noMatchesMessage).toBe(tableNoMatches("es"));
  });

  it("writes rates with the language's decimal mark and percent sign", async () => {
    setLocale("es-ES");
    const el = await mount(fakeApi());
    const alex = rows(part(el, "people")!).find((each) => each.key === ALEX)!.cells;
    expect(alex[ADJUSTMENTS_STRINGS.es["adjustment_report.column.rate"]]).toBe("4,6 %");
    expect(alex[ADJUSTMENTS_STRINGS.es["adjustment_report.column.reduction"]]).toBe("37,00 €");
    expect(text(part(el, "heading"))).toBe(ADJUSTMENTS_STRINGS.es["adjustment_report.title"]);
  });

  async function atWidth(width: number, check: () => Promise<void>): Promise<void> {
    const before = [window.innerWidth, window.innerHeight] as const;
    await page.viewport(width, 800);
    try {
      expect(window.innerWidth).toBe(width);
      await check();
    } finally {
      await page.viewport(...before);
    }
  }

  it("gives By reason's six columns the whole row on a wide window", async () => {
    await atWidth(1280, async () => {
      const el = await mount(fakeApi());
      const row = el.shadowRoot!.querySelector(".breakdowns")!.getBoundingClientRect();
      const section = part(el, "by-reason")!.closest("section")!.getBoundingClientRect();
      expect(section.width).toBeCloseTo(row.width, 0);
      expect(part(el, "by-action")!.getBoundingClientRect().top).toBeLessThan(section.top);
    });
  });

  it("keeps all the Spanish stage totals visible on a wide window with no reasons", async () => {
    await atWidth(1440, async () => {
      setLocale("es-ES");
      const el = await mount(fakeApi({ getReport: vi.fn().mockResolvedValue(emptyReport()) }));
      const stage = part(el, "by-stage")!.shadowRoot!;
      const scroll = stage.querySelector<HTMLElement>('[role="region"]')!;
      expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth);
      expect(part(el, "no-reasons")!.getBoundingClientRect().top).toBeGreaterThan(
        scroll.getBoundingClientRect().bottom,
      );
    });
  });

  it.each([1280, 390])(
    "draws the Reason field as wide as its longest choice, uncut in Spanish, within %i pixels",
    async (width) => {
      await atWidth(width, async () => {
        setLocale("es");
        const el = await mount(fakeApi());
        part(el, "show-all")!.click();
        await settle(el);
        const field = el.shadowRoot!.querySelector('wt-combobox[name="reason"]')!;
        const shown = field.shadowRoot!.querySelector<HTMLElement>(".value")!;
        expect(shown.textContent!.trim()).toBe(
          ADJUSTMENTS_STRINGS.es["adjustment_report.entries.all_reasons"],
        );
        expect(shown.scrollWidth).toBeLessThanOrEqual(shown.clientWidth);
        const box = field.getBoundingClientRect();
        expect(box.right).toBeLessThanOrEqual(width + 0.5);
        expect(box.width).toBeLessThan(part(el, "entries")!.getBoundingClientRect().width / 2);
      });
    },
  );

  it("aligns the By action heading and rows with the page's 12 px margin on a 390 px phone", async () => {
    await atWidth(390, async () => {
      const el = await mount(fakeApi());
      const column = el.parentElement!;
      column.style.paddingInline = "12px";
      const edge = column.getBoundingClientRect();
      expect(part(el, "heading")!.getBoundingClientRect().left - edge.left).toBe(12);
      expect(part(el, "by-action-heading")!.getBoundingClientRect().left - edge.left).toBe(12);
      const rows = part(el, "by-action")!
        .shadowRoot!.querySelector('[role="region"]')!
        .getBoundingClientRect();
      expect(rows.left - edge.left).toBe(12);
      expect(edge.right - rows.right).toBe(12);
    });
  });

  it("keeps By reason on a phone's screen, its last column reached by scrolling the table", async () => {
    await atWidth(390, async () => {
      const el = await mount(fakeApi());
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
      const table = part(el, "by-reason")!.shadowRoot!;
      const box = table.querySelector<HTMLElement>('[role="region"]')!;
      box.scrollLeft = box.scrollWidth;
      const last = [...table.querySelectorAll("thead th")].at(-1)!.getBoundingClientRect();
      expect(last.right).toBeLessThanOrEqual(box.getBoundingClientRect().right + 0.5);
      expect(box.getBoundingClientRect().right).toBeLessThanOrEqual(390.5);
    });
  });

  it.each(["en-GB", "es-ES"])(
    "keeps the breakdown figures readable at 390 px in %s",
    async (locale) => {
      await atWidth(390, async () => {
        setLocale(locale);
        const el = await mount(fakeApi());
        for (const name of ["by-action", "by-stage", "by-reason"]) {
          const table = part(el, name)!.shadowRoot!;
          const box = table.querySelector<HTMLElement>('[role="region"]')!;
          const firstLabel = table.querySelector("tbody th[scope=row]")!;
          const lastFigure = table.querySelector("tfoot td:nth-child(4)")!;
          expect(lastFigure.getBoundingClientRect().right, name).toBeLessThanOrEqual(
            box.getBoundingClientRect().right + 0.5,
          );
          expect(
            parseFloat(getComputedStyle(firstLabel).paddingInlineStart),
            name,
          ).toBeGreaterThanOrEqual(12);
          expect(
            parseFloat(getComputedStyle(lastFigure).paddingInlineEnd),
            name,
          ).toBeGreaterThanOrEqual(12);
        }
      });
    },
  );

  it.each([390, 1440])(
    "places the chooser beside each breakdown heading at %i px",
    async (width) => {
      await atWidth(width, async () => {
        const el = await mount(fakeApi());
        for (const name of ["by-action", "by-stage", "by-reason"]) {
          const heading = part(el, `${name}-heading`)!.getBoundingClientRect();
          const table = part(el, name)!.shadowRoot!;
          const chooser = table.querySelector(".columns-trigger")!.getBoundingClientRect();
          const card = table.querySelector('[role="region"]')!.getBoundingClientRect();
          expect(chooser.top, name).toBeLessThan(heading.top);
          expect(chooser.bottom, name).toBeGreaterThanOrEqual(heading.bottom);
          expect(card.top - heading.bottom, name).toBeLessThanOrEqual(12);
        }
      });
    },
  );

  it("gives By reason's desktop figures similar spacing and separates them from the people", async () => {
    await atWidth(1440, async () => {
      const el = await mount(fakeApi());
      const card = part(el, "by-reason")!;
      const table = card.shadowRoot!;
      const cells = table.querySelector("tbody tr")!.children;
      const boxes = [...cells].map((cell) => cell.getBoundingClientRect());
      const countToReduction = boxes[2]!.right - boxes[1]!.right;
      const reductionToCancelled = boxes[3]!.right - boxes[2]!.right;
      expect(Math.abs(countToReduction - reductionToCancelled)).toBeLessThanOrEqual(1);
      const requestedBy = document.createRange();
      requestedBy.selectNodeContents(cells[4]!);
      const cancelledContentRight =
        boxes[3]!.right - parseFloat(getComputedStyle(cells[3]!).paddingInlineEnd);
      expect(
        requestedBy.getBoundingClientRect().left - cancelledContentRight,
      ).toBeGreaterThanOrEqual(36);
      card.style.setProperty("--wt-table-cell-padding-inline", "var(--wt-space-2)");
      const heading = table.querySelector('[part="column-heading-requestedBy"]')!;
      expect(heading.getBoundingClientRect().left).toBeCloseTo(
        requestedBy.getBoundingClientRect().left,
        0,
      );
    });
  });
});

describe("the range", () => {
  it("reads the report again when a day changes", async () => {
    const api = fakeApi();
    const el = await mount(api);
    await pick(el, "from", "2026-09-01");
    expect(api.getReport).toHaveBeenLastCalledWith({ from: "2026-09-01", to: "2026-09-29" });
    expect(api.getReport).toHaveBeenCalledTimes(2);
  });

  it("keeps a range chosen before the first answer arrives", async () => {
    let first!: (report: ReturnType<typeof fixtureReport>) => void;
    const getReport = vi
      .fn()
      .mockImplementationOnce(() => new Promise((resolve) => (first = resolve)))
      .mockImplementation((range?: Range) => Promise.resolve(answer(fixtureReport, range)));
    const el = await mount(fakeApi({ getReport }));
    await pick(el, "from", "2026-09-01");
    await pick(el, "to", "2026-09-02");
    first(fixtureReport("2026-09-29"));
    await settle(el);
    expect(getReport).toHaveBeenLastCalledWith({ from: "2026-09-01", to: "2026-09-02" });
    expect(day(el, "from").value).toBe("2026-09-01");
    expect(day(el, "to").value).toBe("2026-09-02");
  });

  it("leaves the days empty when the first read is refused, and reads the days then chosen", async () => {
    const getReport = vi
      .fn()
      .mockRejectedValueOnce({ code: "x" })
      .mockImplementation((range?: Range) => Promise.resolve(answer(fixtureReport, range)));
    const el = await mount(fakeApi({ getReport }));
    expect(el.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]")).not.toBeNull();
    await openCustomDates(el);
    expect(day(el, "from").value).toBe("");
    await pick(el, "from", "2026-09-01");
    expect(getReport).toHaveBeenCalledTimes(1);
    await pick(el, "to", "2026-09-03");
    expect(getReport).toHaveBeenLastCalledWith({ from: "2026-09-01", to: "2026-09-03" });
    expect(el.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]")).toBeNull();
    expect(part(el, "people")).not.toBeNull();
  });

  it("follows the current business day while no day has been chosen", async () => {
    const liveData = new LiveData();
    const getReport = vi
      .fn()
      .mockResolvedValueOnce(fixtureReport("2026-09-29"))
      .mockResolvedValue(fixtureReport("2026-09-30"));
    const api = fakeApi({ liveData, getReport });
    const el = await mount(api);
    await open(el, ALEX);
    liveData.invalidate([{ type: "adjustments" }]);
    await vi.waitFor(() => expect(dateRange(el).to?.value).toBe("2026-09-30"));
    await vi.waitFor(() =>
      expect(api.listEntries).toHaveBeenLastCalledWith("2026-09-30", "2026-09-30", {
        personId: ALEX,
      }),
    );
    liveData.clear();
  });

  it("draws both days as the shared date field, and a day typed into one asks for that range", async () => {
    const api = fakeApi();
    const el = await mount(api);
    await openCustomDates(el);
    expect(day(el, "from").type).toBe("date");
    expect(day(el, "to").type).toBe("date");
    expect(day(el, "from").label).toBe("From");
    expect(day(el, "to").label).toBe("To");
    await pick(el, "from", "2026-09-01");
    expect(api.getReport).toHaveBeenLastCalledWith({ from: "2026-09-01", to: "2026-09-29" });
    expect(day(el, "from").value).toBe("2026-09-01");
  });

  it("explains a backwards range only under To and clears the error after correction", async () => {
    const el = await mount(fakeApi());
    await pick(el, "from", "2026-09-30");
    const sentence = "The first day is after the last day.";
    expect.soft(day(el, "from").error).toBe("");
    expect.soft(dayBox(el, "from").getAttribute("aria-invalid")).toBe("false");
    const to = dayBox(el, "to");
    expect(to.getAttribute("aria-invalid")).toBe("true");
    expect(day(el, "to").error).toBe(sentence);
    expect(
      day(el, "to").shadowRoot!.getElementById(to.getAttribute("aria-describedby")!)!.textContent,
    ).toBe(sentence);
    expect(part(el, "range-error")).toBeNull();
    await pick(el, "from", "2026-09-29");
    for (const field of ["from", "to"] as const) {
      expect(dayBox(el, field).getAttribute("aria-invalid"), field).toBe("false");
      expect(day(el, field).error, field).toBe("");
    }
  });

  it("names the days in Spanish", async () => {
    setLocale("es");
    const el = await mount(fakeApi());
    await openCustomDates(el);
    expect(day(el, "from").label).toBe(ADJUSTMENTS_STRINGS.es["adjustment_report.from"]);
    expect(day(el, "to").label).toBe(ADJUSTMENTS_STRINGS.es["adjustment_report.to"]);
  });

  it("keeps the report, and says nothing is wrong, while a day is cleared or not yet whole", async () => {
    const el = await mount(fakeApi());
    await pick(el, "to", "");
    expect(part(el, "people")).not.toBeNull();
    expect(day(el, "from").error).toBe("");
    expect(dayBox(el, "to").getAttribute("aria-invalid")).toBe("false");
  });

  it("keeps a day's change inside the screen", async () => {
    const el = await mount(fakeApi());
    const heard = vi.fn();
    document.addEventListener("wt-change", heard);
    try {
      await pick(el, "from", "2026-09-01");
    } finally {
      document.removeEventListener("wt-change", heard);
    }
    expect(heard).not.toHaveBeenCalled();
  });

  it("ignores a cleared day", async () => {
    const api = fakeApi();
    const el = await mount(api);
    await pick(el, "to", "");
    expect(api.getReport).toHaveBeenCalledTimes(1);
  });

  it("does not request a backwards range and loads the range once corrected", async () => {
    const api = fakeApi();
    const el = await mount(api);
    await pick(el, "from", "2026-09-30");
    expect(api.getReport).toHaveBeenCalledTimes(1);
    expect(part(el, "people")).toBeNull();
    await pick(el, "to", "2026-09-30");
    expect(day(el, "to").error).toBe("");
    expect(api.getReport).toHaveBeenLastCalledWith({ from: "2026-09-30", to: "2026-09-30" });
  });

  it("shows a refusal in words and no stale report", async () => {
    const getReport = vi
      .fn()
      .mockImplementationOnce((range?: Range) => Promise.resolve(answer(fixtureReport, range)))
      .mockRejectedValue({ code: "authorization.not_permitted" });
    const el = await mount(fakeApi({ getReport }));
    await pick(el, "from", "2026-09-28");
    const alert = el.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]")!;
    expect(alert.getAttribute("role")).toBe("alert");
    expect(text(alert)).toBe("The adjustment report could not be loaded.");
    expect(part(el, "people")).toBeNull();
    expect(part(el, "summary")).toBeNull();
  });
});

describe("the drill-down", () => {
  it("lists Alex's three adjustments with reason as recorded, note, time, requester and approver apart", async () => {
    vi.setSystemTime(new Date("2026-09-29T19:20:30.000Z"));
    const api = fakeApi();
    const el = await mount(api);
    await open(el, ALEX);
    expect(api.listEntries).toHaveBeenCalledWith("2026-09-29", "2026-09-29", { personId: ALEX });
    expect(text(part(el, "entries-heading"))).toBe("Adjustments by Alex");
    const list = rows(part(el, "entries")!);
    expect(list.map((each) => each.key)).toEqual(["e3", "e2", "e1"]);
    const comp = list[2]!.cells;
    const at = new Date("2026-09-29T19:20:00.000Z");
    const time = at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    expect(comp.Time).toBe(`Today ${time}`);
    expect(comp.Action).toBe("Discount 100%");
    expect(comp.When).toBe("After serving");
    expect(comp.Reason).toBe("Cold food");
    expect(comp.Note).toBe("Came out cold");
    expect(comp.Item).toBe("Burger");
    expect(comp.Quantity).toBe("1");
    expect(comp["Taken off"]).toBe("€12.00");
    expect(comp["List value"]).toBe("€12.00");
    expect(comp["Requested by"]).toBe("Alex");
    expect(comp["Approved by"]).toBe("Mia");
    expect(comp.Order).toBe("40");
    const cancel = list[1]!.cells;
    expect(cancel.Action).toBe("Cancelled");
    expect(cancel["Taken off"]).toBe("€0.00");
    expect(cancel["List value"]).toBe("€12.00");
    expect(cancel.Note).toBe("—");
    expect(cancel["Approved by"]).toBe("—");
    expect(list[0]!.cells.When).toBe("After firing");
  });

  it("moves focus to the list's heading, and closes back to the report", async () => {
    const el = await mount(fakeApi());
    await open(el, ALEX);
    expect(el.shadowRoot!.activeElement).toBe(part(el, "entries-heading"));
    part(el, "close-entries")!.click();
    await settle(el);
    expect(part(el, "entries")).toBeNull();
  });

  it("lists every adjustment from the summary, and a whole-bill discount without an item", async () => {
    const api = fakeApi({ listEntries: vi.fn().mockResolvedValue(onePage([samEntry()])) });
    const el = await mount(api);
    part(el, "show-all")!.click();
    await settle(el);
    expect(api.listEntries).toHaveBeenCalledWith("2026-09-29", "2026-09-29", "everyone");
    expect(text(part(el, "entries-heading"))).toBe("Every adjustment");
    const cells = row(part(el, "entries")!, "e4");
    expect(cells.Action).toBe("Discount €3.00");
    expect(cells.When).toBe("Whole bill");
    expect(cells.Item).toBe("Whole bill");
    expect(cells.Quantity).toBe("—");
  });

  it("writes a percentage comp's percentage after Comp", async () => {
    const entry = { ...samEntry(), action: "discount_percent" as const, percentBp: 1250 };
    const el = await mount(fakeApi({ listEntries: vi.fn().mockResolvedValue(onePage([entry])) }));
    part(el, "show-all")!.click();
    await settle(el);
    expect(row(part(el, "entries")!, "e4").Action).toBe("Discount 12.5%");
  });

  it("calls an amount comp that left its item at zero Discount 100%, and one that left part of it by its amount", async () => {
    const whole = {
      ...samEntry(),
      id: "whole",
      beforeAmount: "12.00",
      afterAmount: "0.00",
      reduction: "12.00",
      nominalValue: "12.00",
    };
    const rest = {
      ...samEntry(),
      id: "rest",
      beforeAmount: "6.00",
      afterAmount: "0.00",
      reduction: "6.00",
      nominalValue: "12.00",
    };
    const some = {
      ...samEntry(),
      id: "some",
      beforeAmount: "12.00",
      afterAmount: "6.00",
      reduction: "6.00",
      nominalValue: "12.00",
    };
    const el = await mount(
      fakeApi({ listEntries: vi.fn().mockResolvedValue(onePage([whole, rest, some])) }),
    );
    part(el, "show-all")!.click();
    await settle(el);
    expect(row(part(el, "entries")!, "whole").Action).toBe("Discount 100%");
    expect(row(part(el, "entries")!, "rest").Action).toBe("Discount 100%");
    expect(row(part(el, "entries")!, "some").Action).toBe("Discount €6.00");
  });

  it("calls a 100% percentage comp Discount 100%", async () => {
    const entry = { ...samEntry(), action: "discount_percent" as const, percentBp: 10000 };
    const el = await mount(fakeApi({ listEntries: vi.fn().mockResolvedValue(onePage([entry])) }));
    part(el, "show-all")!.click();
    await settle(el);
    expect(row(part(el, "entries")!, "e4").Action).toBe("Discount 100%");
  });

  it("writes each entry's words in Spanish", async () => {
    setLocale("es-ES");
    const percent = new Intl.NumberFormat("es", { style: "percent", maximumFractionDigits: 2 });
    // The cells are read through `text`, which turns the formatters' non-breaking spaces into spaces.
    const comp = (amount: string) =>
      tf("adjustment_report.entries.comp", { amount }, "es").replace(/\s+/g, " ");
    const percentage = {
      ...samEntry(),
      id: "e5",
      action: "discount_percent" as const,
      percentBp: 2000,
    };
    const el = await mount(
      fakeApi({
        listEntries: vi.fn().mockResolvedValue(onePage([...alexEntries(), samEntry(), percentage])),
      }),
    );
    part(el, "show-all")!.click();
    await settle(el);
    const action = (key: string) => Object.values(row(part(el, "entries")!, key))[1];
    expect(action("e3")).toBe(ADJUSTMENTS_STRINGS.es["adjustment_report.entries.void"]);
    expect(action("e1")).toBe(comp(percent.format(1)));
    expect(action("e4")).toBe(comp(formatMoney("3.00", "es")));
    expect(action("e5")).toBe(comp(percent.format(0.2)));
  });

  it("lists the guests' adjustments, and says so in words when there are none", async () => {
    const api = fakeApi({ listEntries: vi.fn().mockResolvedValue(onePage([])) });
    const el = await mount(api);
    await open(el, "guests");
    expect(api.listEntries).toHaveBeenCalledWith("2026-09-29", "2026-09-29", "guests");
    expect(text(part(el, "entries-heading"))).toBe("Adjustments by guests");
    const table = part(el, "entries") as HTMLElement & { emptyMessage: string };
    expect(table.emptyMessage).toBe("No adjustments on these days.");
    expect(text(table.shadowRoot!.querySelector(".message"))).toBe("No adjustments on these days.");
  });

  it("names a guest as the requester of a guest's adjustment", async () => {
    const entry = { ...samEntry(), byGuest: true };
    const el = await mount(fakeApi({ listEntries: vi.fn().mockResolvedValue(onePage([entry])) }));
    await open(el, "guests");
    expect(row(part(el, "entries")!, "e4")["Requested by"]).toBe("Guest");
  });

  it("asks again only when a different list is chosen", async () => {
    const api = fakeApi();
    const el = await mount(api);
    await open(el, ALEX);
    await open(el, ALEX);
    expect(api.listEntries).toHaveBeenCalledTimes(1);
    await open(el, SAM);
    part(el, "show-all")!.click();
    await settle(el);
    await open(el, "guests");
    await open(el, "guests");
    expect(api.listEntries.mock.calls.map((call) => call[2])).toEqual([
      { personId: ALEX },
      { personId: SAM },
      "everyone",
      "guests",
    ]);
    expect(text(part(el, "entries-heading"))).toBe("Adjustments by guests");
  });

  it("keeps the person's name over a range where they have no row", async () => {
    const getReport = vi
      .fn()
      .mockImplementationOnce((range?: Range) => Promise.resolve(answer(fixtureReport, range)))
      .mockImplementation((range?: Range) => Promise.resolve(answer(emptyReport, range)));
    const el = await mount(fakeApi({ getReport }));
    await open(el, ALEX);
    await pick(el, "from", "2026-09-01");
    expect(text(part(el, "entries-heading"))).toBe("Adjustments by Alex");
  });

  it("reads the open list again over a new range", async () => {
    const api = fakeApi();
    const el = await mount(api);
    await open(el, ALEX);
    await pick(el, "to", "2026-09-30");
    expect(api.listEntries).toHaveBeenLastCalledWith("2026-09-29", "2026-09-30", {
      personId: ALEX,
    });
    expect(part(el, "entries")).not.toBeNull();
  });

  it.each(["in place", "after reconnecting"])(
    "names a refused list and retries it alone %s",
    async (when) => {
      const api = fakeApi();
      api.listEntries.mockRejectedValueOnce({ code: "authorization.not_permitted" });
      const el = await mount(api);
      await open(el, ALEX);
      expect(el.shadowRoot!.activeElement).toBe(
        el.shadowRoot!.querySelector("[data-first-read-retry]"),
      );
      if (when === "after reconnecting") {
        const host = el.parentElement!;
        el.remove();
        host.appendChild(el);
        await settle(el);
      }
      const root = el.shadowRoot!;
      expect(text(root.querySelector("[role=alert][data-first-read-status]"))).toBe(
        "The list of adjustments could not be loaded.",
      );
      expect(part(el, "entries")).toBeNull();
      api.getReport.mockClear();
      root.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
      await settle(el);
      expect(rows(part(el, "entries")!)).toHaveLength(3);
      expect(api.getReport).not.toHaveBeenCalled();
      expect(api.listEntries).toHaveBeenLastCalledWith("2026-09-29", "2026-09-29", {
        personId: ALEX,
      });
    },
  );

  it("names each row's opener after its person", async () => {
    const el = await mount(fakeApi());
    const activator = (key: string) =>
      part(el, "people")!.shadowRoot!.querySelector(`tr[data-row-key="${key}"] .row-activate`)!;
    expect(activator(ALEX).getAttribute("aria-label")).toBe("List Alex's adjustments");
    expect(activator("guests").getAttribute("aria-label")).toBe("List the guests' adjustments");
  });
});

describe("entry addresses", () => {
  let originalUrl: string;
  beforeEach(() => {
    originalUrl = location.href;
    history.replaceState(null, "", "/adjustment-report");
  });
  afterEach(() => history.replaceState(null, "", originalUrl));

  it("gives each person and Guests one named link", async () => {
    const el = await mount(fakeApi());
    const names = [
      [ALEX, "List Alex's adjustments"],
      ["guests", "List the guests' adjustments"],
    ];
    for (const [key, name] of names) {
      const reportRow = part(el, "people")!.shadowRoot!.querySelector(`tr[data-row-key="${key}"]`)!;
      expect(reportRow.querySelectorAll('a:not([tabindex="-1"])')).toHaveLength(1);
      const link = reportRow.querySelector("a.row-activate");
      expect(link?.getAttribute("href")).toBe(`/adjustment-report/entries/${key}`);
      expect(link?.getAttribute("aria-label")).toBe(name);
      const marker = reportRow.querySelector('td:last-child wt-icon[name="chevron-right"]');
      expect(marker).not.toBeNull();
      expect(marker?.closest("td")?.querySelector("a")?.getAttribute("href")).toBe(
        `/adjustment-report/entries/${key}`,
      );
    }
  });

  it("opens a copied entry on its past dates and keeps them when closed", async () => {
    history.replaceState(
      null,
      "",
      `/adjustment-report/entries/${ALEX}/from/2026-09-10/to/2026-09-12`,
    );
    const api = fakeApi();
    const el = await mount(api);
    expect(api.getReport.mock.calls).toEqual([[{ from: "2026-09-10", to: "2026-09-12" }]]);
    expect(api.listEntries).toHaveBeenCalledWith("2026-09-10", "2026-09-12", { personId: ALEX });
    expect(text(part(el, "entries-heading"))).toBe("Adjustments by Alex");
    expect(dateRange(el).chosen).toBe("custom");
    expect(dateRange(el).from?.value).toBe("2026-09-10");
    expect(dateRange(el).to?.value).toBe("2026-09-12");
    part(el, "close-entries")!.click();
    await expect.poll(() => location.pathname).toBe("/adjustment-report");
    await expect.poll(() => part(el, "entries")).toBeNull();
    expect(dateRange(el).from?.value).toBe("2026-09-10");
    expect(
      part(el, "people")!
        .shadowRoot!.querySelector(`tr[data-row-key="${ALEX}"] a`)
        ?.getAttribute("href"),
    ).toBe(`/adjustment-report/entries/${ALEX}/from/2026-09-10/to/2026-09-12`);
  });

  it("closes on browser Back and reopens on Forward", async () => {
    const el = await mount(fakeApi());
    await open(el, ALEX);
    expect(location.pathname).toBe(`/adjustment-report/entries/${ALEX}`);
    history.back();
    await expect.poll(() => part(el, "entries")).toBeNull();
    expect(location.pathname).toBe("/adjustment-report");
    const table = part(el, "people")!.shadowRoot!;
    expect(table.activeElement).toBe(table.querySelector(`tr[data-row-key="${ALEX}"] a`));
    history.forward();
    await expect.poll(() => text(part(el, "entries-heading"))).toBe("Adjustments by Alex");
    expect(location.pathname).toBe(`/adjustment-report/entries/${ALEX}`);
  });

  it("closes the entries when switching people and keeps the new dates", async () => {
    const el = await mount(fakeApi());
    await open(el, ALEX);
    await open(el, SAM);
    await pick(el, "to", "2026-09-30");
    expect(location.pathname).toBe(
      `/adjustment-report/entries/${SAM}/from/2026-09-29/to/2026-09-30`,
    );
    part(el, "close-entries")!.click();
    await expect.poll(() => location.pathname).toBe("/adjustment-report");
    await expect.poll(() => part(el, "entries")).toBeNull();
    expect(dateRange(el).to?.value).toBe("2026-09-30");
    history.forward();
    await expect.poll(() => text(part(el, "entries-heading"))).toBe("Adjustments by Sam");
    expect(dateRange(el).to?.value).toBe("2026-09-30");
  });

  it.each(["clicked", "pasted"])(
    "closes Show all after switching from a %s person link",
    async (source) => {
      if (source === "pasted") history.replaceState(null, "", `/adjustment-report/entries/${ALEX}`);
      const el = await mount(fakeApi());
      if (source === "clicked") await open(el, ALEX);
      expect(text(part(el, "entries-heading"))).toBe("Adjustments by Alex");
      part(el, "show-all")!.click();
      await expect.poll(() => location.pathname).toBe("/adjustment-report/entries/everyone");
      part(el, "close-entries")!.click();
      await expect.poll(() => location.pathname).toBe("/adjustment-report");
      await expect.poll(() => part(el, "entries")).toBeNull();
    },
  );

  it.each(["chosen dates", "current business day"])(
    "clears a refused person link after switching to %s",
    async (choice) => {
      history.replaceState(
        null,
        "",
        `/adjustment-report/entries/${ALEX}/from/2026-08-03/to/2026-08-04`,
      );
      const api = fakeApi({
        getReport: vi.fn((range?: Range) =>
          Promise.resolve(answer(range?.to === "2026-08-04" ? emptyReport : fixtureReport, range)),
        ),
      });
      const el = await mount(api);
      expect(part(el, "people")).not.toBeNull();
      expect(part(el, "entries")).toBeNull();
      expect(api.listEntries).not.toHaveBeenCalled();
      expect(text(part(el, "entry-address-notice"))).toBe(
        "These dates have no entries for this person.",
      );
      expect(location.pathname).toBe("/adjustment-report");
      expect(dateRange(el).from?.value).toBe("2026-08-03");
      if (choice === "chosen dates") await pick(el, "to", "2026-08-05");
      else {
        dateRange(el).dispatchEvent(
          new CustomEvent("wt-date-preset", { detail: { key: "business-day" } }),
        );
        await settle(el);
        expect(dateRange(el).from?.value).toBe("2026-09-29");
      }
      expect(row(part(el, "people")!, ALEX).Name).toBe("Alex");
      expect(part(el, "entry-address-notice")).toBeNull();
    },
  );

  it("refuses invalid dates in an entry link before reading the current business day", async () => {
    history.replaceState(
      null,
      "",
      `/adjustment-report/entries/${ALEX}/from/2026-09-31/to/2026-10-01`,
    );
    const api = fakeApi();
    const el = await mount(api);
    expect(api.getReport.mock.calls).toEqual([[undefined]]);
    expect(api.listEntries).not.toHaveBeenCalled();
    expect(part(el, "entries")).toBeNull();
    expect(text(part(el, "entry-address-notice"))).toBe(
      "The link’s dates aren’t valid, so the report shows the current business day.",
    );
    expect(location.pathname).toBe("/adjustment-report");
    expect(dateRange(el).from?.value).toBe("2026-09-29");
  });
});

describe("more of a long list", () => {
  /** The first page is Alex's three rows and names a cursor; the second is Sam's row, and the last. */
  function twoPages(second: () => Promise<unknown> = () => Promise.resolve(onePage([samEntry()]))) {
    return vi.fn((_from: string, _to: string, _of: unknown, page?: { after?: string }) =>
      page?.after === "c1" ? second() : Promise.resolve({ entries: alexEntries(), next: "c1" }),
    );
  }

  async function showAll(el: AdjustmentReportScreen): Promise<void> {
    part(el, "show-all")!.click();
    await settle(el);
  }

  async function showMore(el: AdjustmentReportScreen): Promise<void> {
    part(el, "show-more")!.click();
    await settle(el);
  }

  const keys = (el: AdjustmentReportScreen) => rows(part(el, "entries")!).map((each) => each.key);

  it("adds the next page below the rows already shown, then offers no more after the last", async () => {
    const api = fakeApi({ listEntries: twoPages() });
    const el = await mount(api);
    await showAll(el);
    expect(keys(el)).toEqual(["e3", "e2", "e1"]);
    expect(text(part(el, "show-more"))).toBe("Show more");
    part(el, "show-more")!.focus();
    await showMore(el);
    expect(api.listEntries).toHaveBeenLastCalledWith("2026-09-29", "2026-09-29", "everyone", {
      after: "c1",
    });
    expect(keys(el)).toEqual(["e3", "e2", "e1", "e4"]);
    expect(part(el, "show-more")).toBeNull();
    expect(el.shadowRoot!.activeElement).toBe(part(el, "entries-heading"));
  });

  it("offers no more when the first page is the last", async () => {
    const el = await mount(fakeApi());
    await open(el, ALEX);
    expect(keys(el)).toEqual(["e3", "e2", "e1"]);
    expect(part(el, "show-more")).toBeNull();
  });

  it("keeps focus on Show more while there is still more", async () => {
    const listEntries = vi.fn((_f: string, _t: string, _o: unknown, page?: { after?: string }) =>
      Promise.resolve(
        page?.after === undefined
          ? { entries: alexEntries(), next: "c1" }
          : { entries: [samEntry()], next: "c2" },
      ),
    );
    const el = await mount(fakeApi({ listEntries }));
    await showAll(el);
    part(el, "show-more")!.focus();
    await showMore(el);
    expect(keys(el)).toEqual(["e3", "e2", "e1", "e4"]);
    expect(el.shadowRoot!.activeElement).toBe(part(el, "show-more"));
  });

  it("marks Show more busy while the next page loads", async () => {
    let resolve!: (page: unknown) => void;
    const el = await mount(
      fakeApi({ listEntries: twoPages(() => new Promise((done) => (resolve = done))) }),
    );
    await showAll(el);
    await showMore(el);
    expect(part(el, "show-more")!.hasAttribute("loading")).toBe(true);
    resolve(onePage([samEntry()]));
    await settle(el);
    expect(part(el, "show-more")).toBeNull();
  });

  it("says why a further page could not be loaded, and keeps the rows already shown", async () => {
    const api = fakeApi({ listEntries: twoPages() });
    const el = await mount(api);
    await showAll(el);
    api.listEntries.mockRejectedValueOnce({ code: "x" });
    await showMore(el);
    const root = el.shadowRoot!;
    const panel = root.querySelector("[data-first-read-failed]")!;
    expect(panel.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      part(el, "entries-heading")!.getBoundingClientRect().bottom,
    );
    expect(text(root.querySelector("[role=alert][data-first-read-status]"))).toBe(
      "More adjustments could not be loaded.",
    );
    expect(keys(el)).toEqual(["e3", "e2", "e1"]);
    expect(part(el, "show-more")!.hasAttribute("loading")).toBe(false);
    root.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await settle(el);
    expect(api.listEntries.mock.calls).toEqual([
      [...EVERYONE],
      [...EVERYONE, { after: "c1" }],
      [...EVERYONE, { after: "c1" }],
    ]);
    expect(keys(el)).toEqual(["e3", "e2", "e1", "e4"]);
    expect(root.querySelector("[data-first-read-failed]")).toBeNull();
  });

  it("discards a failed page when the date range becomes invalid", async () => {
    const api = fakeApi({ listEntries: twoPages(() => Promise.reject({ code: "x" })) });
    const el = await mount(api);
    await showAll(el);
    await showMore(el);
    const panel = () => el.shadowRoot!.querySelector("[data-first-read-failed]");
    expect(panel()).not.toBeNull();
    await pick(el, "from", "2026-09-30");
    expect(panel()).toBeNull();
    expect(el).not.toMatchObject({ moreError: expect.anything() });
    api.getReport.mockRejectedValueOnce({ code: "report.failed" });
    await pick(el, "from", "2026-09-28");
    await expect.poll(() => panel()?.textContent).toContain(t("adjustment_report.load_error"));
  });

  /** A fake that answers the next page after each cursor it is given, and none without one. */
  function pagesAfter(pages: Record<string, { entries: unknown[]; next: string | null }>) {
    return vi.fn((_f: string, _t: string, _o: unknown, page?: { after?: string }) => {
      const answer = pages[page?.after ?? ""];
      return answer === undefined ? new Promise(() => {}) : Promise.resolve(answer);
    });
  }

  /** Watches the list with live data, the refreshes answered by `background`. */
  async function watchedList(
    listEntries: ReturnType<typeof vi.fn>,
    background: ReturnType<typeof vi.fn>,
  ): Promise<{ el: AdjustmentReportScreen; liveData: LiveData; api: Fake; refresh: Fake }> {
    const liveData = new LiveData();
    const refresh = fakeApi({ listEntries: background });
    const api = fakeApi({ liveData, listEntries });
    api.background = refresh;
    const el = await mount(api);
    await showAll(el);
    return { el, liveData, api, refresh };
  }

  /** Live data reads the list again, and the screen takes what it read. */
  async function refreshed(
    el: AdjustmentReportScreen,
    liveData: LiveData,
    refresh: Fake,
    requests: number,
  ): Promise<void> {
    liveData.invalidate([{ type: "adjustments" }]);
    await vi.waitFor(() => expect(refresh.listEntries).toHaveBeenCalledTimes(requests));
    await settle(el);
  }

  const EVERYONE = ["2026-09-29", "2026-09-29", "everyone"] as const;

  it("keeps a failed refresh above the summary when Show more fails too", async () => {
    const { el, liveData, refresh } = await watchedList(
      twoPages(() => Promise.reject({ code: "x" })),
      vi.fn().mockRejectedValue({ code: "connection.failed" }),
    );
    try {
      await showMore(el);
      refresh.getReport.mockRejectedValueOnce({ status: 500 });
      await refreshed(el, liveData, refresh, 1);
      const panels = el.shadowRoot!.querySelectorAll("[data-first-read-failed]");
      expect(panels).toHaveLength(1);
      expect(panels[0]!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        part(el, "summary")!.getBoundingClientRect().top,
      );
    } finally {
      liveData.clear();
    }
  });

  it("keeps the cursor and paged rows when both refreshes fail and retries only outstanding reads", async () => {
    const { el, liveData, api, refresh } = await watchedList(
      twoPages(),
      vi.fn().mockRejectedValue({ code: "connection.failed" }),
    );
    try {
      refresh.getReport.mockRejectedValueOnce({ status: 500 });
      await refreshed(el, liveData, refresh, 1);
      expect(part(el, "summary")).not.toBeNull();
      expect(keys(el)).toEqual(["e3", "e2", "e1"]);
      const root = el.shadowRoot!;
      const retry = () => root.querySelector<HTMLElement>("[data-first-read-retry]")!;
      expect(root.querySelectorAll("[data-first-read-failed].inline")).toHaveLength(1);
      expect(root.textContent).toContain("Can't reach the box.");
      await showMore(el);
      expect(keys(el)).toEqual(["e3", "e2", "e1", "e4"]);
      api.getReport.mockRejectedValueOnce({ status: 500 });
      retry().focus();
      await userEvent.keyboard("{Enter}");
      await expect
        .poll(() => root.textContent)
        .toContain("The adjustment report could not be loaded.");
      await expect.poll(() => root.activeElement).toBe(retry());
      expect(keys(el)).toEqual(["e3", "e2", "e1", "e4"]);
      await userEvent.keyboard("{Enter}");
      await expect.poll(() => root.activeElement).toBe(part(el, "heading"));
      expect(retry()).toBeNull();
      expect(api.getReport.mock.calls).toEqual([[undefined], [undefined], [undefined]]);
      expect(api.listEntries.mock.calls).toEqual([
        [...EVERYONE],
        [...EVERYONE, { after: "c1" }],
        [...EVERYONE],
      ]);
    } finally {
      liveData.clear();
    }
  });

  const newer = (id: string) => ({ ...samEntry(), id, createdAt: "2026-09-29T21:30:00.000Z" });
  const many = (from: number, count: number) =>
    Array.from({ length: count }, (_, i) => newer(`m${from + i}`));

  it("reads only the first page again when it holds a row already shown", async () => {
    const { el, liveData, refresh } = await watchedList(twoPages(), twoPages());
    await showMore(el);
    expect(keys(el)).toEqual(["e3", "e2", "e1", "e4"]);
    await refreshed(el, liveData, refresh, 1);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(refresh.listEntries.mock.calls).toEqual([[...EVERYONE]]);
    expect(keys(el)).toEqual(["e3", "e2", "e1", "e4"]);
    expect(part(el, "show-more")).toBeNull();
    liveData.clear();
  });

  it("puts a new adjustment on top, and keeps the rows loaded below it and where the list goes on", async () => {
    const { el, liveData, api, refresh } = await watchedList(
      pagesAfter({
        "": { entries: alexEntries(), next: "c1" },
        c1: { entries: [samEntry()], next: "c4" },
      }),
      pagesAfter({ "": { entries: [newer("e5"), ...alexEntries().slice(0, 2)], next: "c2" } }),
    );
    await showMore(el);
    await refreshed(el, liveData, refresh, 1);
    expect(keys(el)).toEqual(["e5", "e3", "e2", "e1", "e4"]);
    part(el, "show-more")!.click();
    expect(api.listEntries).toHaveBeenLastCalledWith(...EVERYONE, { after: "c4" });
    liveData.clear();
  });

  it("reads further pages only until it meets a row already shown", async () => {
    const { el, liveData, refresh } = await watchedList(
      twoPages(),
      pagesAfter({
        "": { entries: [newer("e6"), newer("e5")], next: "cx" },
        cx: { entries: alexEntries(), next: "c1" },
      }),
    );
    await showMore(el);
    await refreshed(el, liveData, refresh, 2);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(refresh.listEntries.mock.calls).toEqual([
      [...EVERYONE],
      [...EVERYONE, { after: "cx", limit: 498 }],
    ]);
    expect(keys(el)).toEqual(["e6", "e5", "e3", "e2", "e1", "e4"]);
    expect(part(el, "show-more")).toBeNull();
    liveData.clear();
  });

  it("shows the rows it read again as they now read", async () => {
    const renamed = alexEntries().map((entry) => ({
      ...entry,
      requestedBy: { ...entry.requestedBy, name: "Alexandra" },
    }));
    const { el, liveData, refresh } = await watchedList(
      twoPages(),
      pagesAfter({ "": { entries: renamed, next: "c1" } }),
    );
    await refreshed(el, liveData, refresh, 1);
    expect(row(part(el, "entries")!, "e3")["Requested by"]).toBe("Alexandra");
    liveData.clear();
  });

  it("starts again from what it read once the new rows fill the largest page, dropping a page on its way", async () => {
    let resolve!: (page: unknown) => void;
    const { el, liveData, api, refresh } = await watchedList(
      twoPages(() => new Promise((done) => (resolve = done))),
      pagesAfter({
        "": { entries: many(0, 200), next: "p1" },
        p1: { entries: many(200, 300), next: "p2" },
        p2: { entries: alexEntries(), next: "c1" },
      }),
    );
    await showMore(el);
    await refreshed(el, liveData, refresh, 2);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(refresh.listEntries.mock.calls).toEqual([
      [...EVERYONE],
      [...EVERYONE, { after: "p1", limit: 300 }],
    ]);
    expect(keys(el)).toEqual(many(0, 500).map((entry) => entry.id));
    resolve(onePage([samEntry()]));
    await settle(el);
    expect(keys(el)).toHaveLength(500);
    expect(part(el, "show-more")!.hasAttribute("loading")).toBe(false);
    part(el, "show-more")!.click();
    expect(api.listEntries).toHaveBeenLastCalledWith(...EVERYONE, { after: "p2" });
    liveData.clear();
  });

  it("starts again from what it read when none of the rows shown come back", async () => {
    const { el, liveData, refresh } = await watchedList(
      twoPages(),
      pagesAfter({ "": { entries: [newer("e5")], next: null } }),
    );
    await refreshed(el, liveData, refresh, 1);
    expect(keys(el)).toEqual(["e5"]);
    expect(part(el, "show-more")).toBeNull();
    liveData.clear();
  });

  it("stops reading once a new range starts the list again", async () => {
    let first!: (page: unknown) => void;
    const background = vi.fn((_f: string, _t: string, _o: unknown, page?: { after?: string }) =>
      page?.after === undefined
        ? new Promise((done) => (first = done))
        : Promise.resolve(onePage([])),
    );
    const { el, liveData } = await watchedList(twoPages(), background);
    liveData.invalidate([{ type: "adjustments" }]);
    await vi.waitFor(() => expect(background).toHaveBeenCalledOnce());
    await pick(el, "to", "2026-09-30");
    first({ entries: [newer("e5")], next: "cx" });
    await settle(el);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(background).toHaveBeenCalledOnce();
    expect(keys(el)).toEqual(["e3", "e2", "e1"]);
    liveData.clear();
  });

  it("adds, once, a page that arrives after live data read the list again", async () => {
    let resolve!: (page: unknown) => void;
    const { el, liveData, refresh } = await watchedList(
      twoPages(() => new Promise((done) => (resolve = done))),
      pagesAfter({ "": { entries: [newer("e5"), ...alexEntries().slice(0, 2)], next: "c2" } }),
    );
    await showMore(el);
    await refreshed(el, liveData, refresh, 1);
    expect(keys(el)).toEqual(["e5", "e3", "e2", "e1"]);
    expect(part(el, "show-more")!.hasAttribute("loading")).toBe(true);
    resolve(onePage([samEntry()]));
    await settle(el);
    expect(keys(el)).toEqual(["e5", "e3", "e2", "e1", "e4"]);
    expect(part(el, "show-more")).toBeNull();
    liveData.clear();
  });

  it("keeps a page added while live data was reading the list again", async () => {
    let answer!: (page: unknown) => void;
    const background = vi.fn(() => new Promise((done) => (answer = done)));
    const { el, liveData } = await watchedList(twoPages(), background);
    liveData.invalidate([{ type: "adjustments" }]);
    await vi.waitFor(() => expect(background).toHaveBeenCalledOnce());
    await showMore(el);
    expect(keys(el)).toEqual(["e3", "e2", "e1", "e4"]);
    answer({ entries: [newer("e5"), ...alexEntries().slice(0, 2)], next: "c2" });
    await settle(el);
    expect(keys(el)).toEqual(["e5", "e3", "e2", "e1", "e4"]);
    expect(part(el, "show-more")).toBeNull();
    liveData.clear();
  });

  it("leaves rows it read past the last one shown to Show more, which adds them once", async () => {
    let resolve!: (page: unknown) => void;
    const { el, liveData, refresh } = await watchedList(
      twoPages(() => new Promise((done) => (resolve = done))),
      pagesAfter({ "": { entries: [...alexEntries(), samEntry()], next: "c9" } }),
    );
    await showMore(el);
    await refreshed(el, liveData, refresh, 1);
    expect(keys(el)).toEqual(["e3", "e2", "e1"]);
    resolve(onePage([samEntry()]));
    await settle(el);
    expect(keys(el)).toEqual(["e3", "e2", "e1", "e4"]);
    expect(part(el, "show-more")).toBeNull();
    liveData.clear();
  });

  it("shows a row read below the whole list, and goes on where the read says", async () => {
    const { el, liveData, api, refresh } = await watchedList(
      pagesAfter({ "": { entries: alexEntries(), next: null } }),
      pagesAfter({ "": { entries: [...alexEntries(), samEntry()], next: "c9" } }),
    );
    expect(part(el, "show-more")).toBeNull();
    await refreshed(el, liveData, refresh, 1);
    expect(keys(el)).toEqual(["e3", "e2", "e1", "e4"]);
    part(el, "show-more")!.click();
    expect(api.listEntries).toHaveBeenLastCalledWith(...EVERYONE, { after: "c9" });
    liveData.clear();
  });

  it("offers no more once a further page comes back empty and the last", async () => {
    const el = await mount(
      fakeApi({ listEntries: twoPages(() => Promise.resolve({ entries: [], next: null })) }),
    );
    await showAll(el);
    await showMore(el);
    expect(keys(el)).toEqual(["e3", "e2", "e1"]);
    expect(part(el, "show-more")).toBeNull();
  });

  it("keeps focus on Show more when live data reads the list again", async () => {
    const { el, liveData, refresh } = await watchedList(
      twoPages(),
      pagesAfter({ "": { entries: [newer("e5"), ...alexEntries().slice(0, 2)], next: "c2" } }),
    );
    part(el, "show-more")!.focus();
    await refreshed(el, liveData, refresh, 1);
    expect(keys(el)).toEqual(["e5", "e3", "e2", "e1"]);
    expect(el.shadowRoot!.activeElement).toBe(part(el, "show-more"));
    liveData.clear();
  });

  it("drops a page, or its refusal, that arrives after another list was opened", async () => {
    let refuse!: (error: unknown) => void;
    const listEntries = vi.fn((_f: string, _t: string, of: unknown, page?: { after?: string }) =>
      of === "everyone" && page?.after === "c1"
        ? new Promise((_done, fail) => (refuse = fail))
        : Promise.resolve(
            of === "everyone" ? { entries: alexEntries(), next: "c1" } : onePage([samEntry()]),
          ),
    );
    const el = await mount(fakeApi({ listEntries }));
    await showAll(el);
    await showMore(el);
    await open(el, SAM);
    refuse({ code: "x" });
    await settle(el);
    expect(keys(el)).toEqual(["e4"]);
    expect(el.shadowRoot!.querySelector("[role=alert][data-first-read-status]")).toBeNull();
    expect(part(el, "show-more")).toBeNull();
  });

  it("drops a page that arrives after a new range started the list again", async () => {
    let resolve!: (page: unknown) => void;
    const el = await mount(
      fakeApi({ listEntries: twoPages(() => new Promise((done) => (resolve = done))) }),
    );
    await showAll(el);
    await showMore(el);
    await pick(el, "to", "2026-09-30");
    resolve(onePage([samEntry()]));
    await settle(el);
    expect(keys(el)).toEqual(["e3", "e2", "e1"]);
    expect(part(el, "show-more")!.hasAttribute("loading")).toBe(false);
  });

  it("asks for the next page again over a new range, from its first page", async () => {
    const api = fakeApi({ listEntries: twoPages() });
    const el = await mount(api);
    await showAll(el);
    await showMore(el);
    await pick(el, "to", "2026-09-30");
    expect(api.listEntries).toHaveBeenLastCalledWith("2026-09-29", "2026-09-30", "everyone");
    expect(keys(el)).toEqual(["e3", "e2", "e1"]);
    await showMore(el);
    expect(api.listEntries).toHaveBeenLastCalledWith("2026-09-29", "2026-09-30", "everyone", {
      after: "c1",
    });
  });

  it("offers no more once the list is closed", async () => {
    const el = await mount(fakeApi({ listEntries: twoPages() }));
    await showAll(el);
    part(el, "close-entries")!.click();
    await settle(el);
    expect(part(el, "show-more")).toBeNull();
  });

  it("offers more in Spanish", async () => {
    setLocale("es-ES");
    const el = await mount(fakeApi({ listEntries: twoPages(() => Promise.reject({ code: "x" })) }));
    await showAll(el);
    expect(text(part(el, "show-more"))).toBe(
      ADJUSTMENTS_STRINGS.es["adjustment_report.entries.show_more"],
    );
    await showMore(el);
    expect(text(el.shadowRoot!.querySelector("[role=alert][data-first-read-status]"))).toBe(
      ADJUSTMENTS_STRINGS.es["adjustment_report.entries.more_error"],
    );
  });
});

describe("a cancel's charge, preparation and refunds", () => {
  /** The lines of one row's cell under a heading, each `div` apart. */
  function lines(table: HTMLElement, key: string, heading: string): string[] {
    const root = table.shadowRoot!;
    const index = [...root.querySelectorAll("thead th")].findIndex((th) => text(th) === heading);
    expect(index, heading).toBeGreaterThanOrEqual(0);
    const cell = root.querySelectorAll(`tr[data-row-key="${key}"] td`)[index]!;
    const divs = [...cell.querySelectorAll("div")];
    return divs.length === 0 ? [text(cell)] : divs.map((div) => text(div));
  }

  async function listed(entries: AdjustmentEntry[]): Promise<HTMLElement> {
    const el = await mount(fakeApi({ listEntries: vi.fn().mockResolvedValue(onePage(entries)) }));
    part(el, "show-all")!.click();
    await settle(el);
    return part(el, "entries")!;
  }

  function cancels(): AdjustmentEntry[] {
    const [steak, burger] = alexEntries();
    return [
      { ...steak!, chargeKept: true, preparationStarted: true },
      { ...burger!, chargeKept: false, preparationStarted: false },
      { ...steak!, id: "e9", chargeKept: true, preparationStarted: null },
    ];
  }

  it("indicates whether a cancelled item was charged", async () => {
    const table = await listed(cancels());
    expect(row(table, "e3").Action).toBe("Cancelled, charged");
    expect(row(table, "e2").Action).toBe("Cancelled");
  });

  it("words a charge-kept cancel in Spanish", async () => {
    setLocale("es-ES");
    const table = await listed(cancels());
    const action = (key: string) => Object.values(row(table, key))[1];
    expect(action("e3")).toBe(ADJUSTMENTS_STRINGS.es["adjustment_report.entries.void_charged"]);
    expect(action("e2")).toBe(ADJUSTMENTS_STRINGS.es["adjustment_report.entries.void"]);
  });

  it("shows whether preparation had started", async () => {
    const table = await listed(cancels());
    expect(row(table, "e3")["Preparation started"]).toBe("Yes");
    expect(row(table, "e2")["Preparation started"]).toBe("No");
    expect(row(table, "e9")["Preparation started"]).toBe("—");
  });

  it("shows whether preparation had started in Spanish", async () => {
    setLocale("es-ES");
    const es = ADJUSTMENTS_STRINGS.es;
    const table = await listed(cancels());
    expect(row(table, "e3")[es["adjustment_report.entries.preparation"]]).toBe(
      es["adjustment_report.entries.yes"],
    );
    expect(row(table, "e2")[es["adjustment_report.entries.preparation"]]).toBe(
      es["adjustment_report.entries.no"],
    );
  });

  it("shows what was refunded for a cancel, completed and pending in one cell, oldest first", async () => {
    const [charged, , none] = cancels();
    const table = await listed([
      {
        ...charged!,
        refunded: [
          { amount: "5.50", state: "completed" },
          { amount: "2.00", state: "pending" },
        ],
      },
      // A failed refund reaches the screen as no refund at all.
      { ...none!, refunded: [] },
    ]);
    expect(lines(table, "e3", "Refunded")).toEqual(["Refunded €5.50", "Refund pending €2.00"]);
    expect(lines(table, "e9", "Refunded")).toEqual(["—"]);
  });

  it("shows what was refunded in Spanish", async () => {
    setLocale("es-ES");
    const es = ADJUSTMENTS_STRINGS.es;
    const [charged] = cancels();
    const table = await listed([
      {
        ...charged!,
        refunded: [
          { amount: "5.50", state: "completed" },
          { amount: "2.00", state: "pending" },
        ],
      },
    ]);
    const words = (key: StringKey, amount: string) =>
      tf(key, { amount: formatMoney(amount, "es") }, "es").replace(/\s+/g, " ");
    expect(lines(table, "e3", es["adjustment_report.entries.refunded"])).toEqual([
      words("adjustment_report.entries.refunded_amount", "5.50"),
      words("adjustment_report.entries.refund_pending", "2.00"),
    ]);
  });

  it("offers Preparation started and Refunded in the chooser, shown at first", async () => {
    const table = (await listed(cancels())) as HTMLElement & {
      columns: { key: string; choosable?: string }[];
    };
    const choosable = Object.fromEntries(table.columns.map((c) => [c.key, c.choosable]));
    expect(choosable.preparation).toBe("shown");
    expect(choosable.refunded).toBe("shown");
  });
});

describe("sorting and columns", () => {
  const keys = (table: HTMLElement) => rows(table).map((each) => each.key);
  async function sortBy(el: AdjustmentReportScreen, test: string, key: string): Promise<void> {
    part(el, test)!
      .shadowRoot!.querySelector<HTMLButtonElement>(`button[data-sort="${key}"]`)!
      .click();
    await settle(el);
  }

  it("sorts the reason breakdown by amount and keeps the selected totals below it", async () => {
    const el = await mount(fakeApi());
    const table = part(el, "by-reason")!;
    const amounts = () => breakdown(el, "by-reason").map((line) => line[2]);
    const footer = (partName: string) =>
      [
        ...(part(el, partName)!.shadowRoot ?? part(el, partName)!).querySelectorAll(
          "tfoot th, tfoot td",
        ),
      ]
        .slice(0, 4)
        .map(text);
    expect(amounts()).toEqual(["€25.00", "€12.00", "€3.00"]);
    const expected = ["Total", "4", "€40.00", "€37.00"];
    for (const name of ["by-action", "by-stage", "by-reason"])
      expect(footer(name)).toEqual(expected);
    await sortBy(el, "by-reason", "reduction");
    expect(amounts()).toEqual(["€3.00", "€12.00", "€25.00"]);
    expect(footer("by-reason")).toEqual(expected);

    await open(el, ALEX);
    expect(table.shadowRoot!.querySelector("table")!.ariaLabel).toBe(
      "Alex's adjustments by reason",
    );
    for (const name of ["by-action", "by-stage", "by-reason"])
      expect(footer(name)).toEqual(["Total", "3", "€37.00", "€37.00"]);
  });

  it("remembers a column choice for only the selected breakdown", async () => {
    const first = await mount(fakeApi());
    const reason = part(first, "by-reason")!.shadowRoot!;
    reason.querySelector<HTMLButtonElement>('[aria-label="Customise columns"]')!.click();
    await settle(first);
    reason.querySelector<HTMLInputElement>('input[data-column="cancelled"]')!.click();
    await settle(first);
    first.remove();

    const el = await mount(fakeApi());
    const headers = (test: string) =>
      [...part(el, test)!.shadowRoot!.querySelectorAll("thead th")].map(text);
    expect(headers("by-reason")).not.toContain("List value cancelled");
    expect(headers("by-action")).toContain("List value cancelled");
    expect(headers("by-stage")).toContain("List value cancelled");
  });

  it("aligns figures in the people and entries tables with even-width digits", async () => {
    const el = await mount(fakeApi());
    await open(el, ALEX);
    for (const name of ["people", "entries"]) {
      const table = part(el, name)!;
      const root = table.shadowRoot!;
      const heading = root.querySelector('button[data-sort="reduction"]')!.closest("th")!;
      const cell = root.querySelector<HTMLTableRowElement>("tbody tr")!.cells[heading.cellIndex]!;
      expect(getComputedStyle(cell).fontVariantNumeric).toBe("tabular-nums");
      expect(["end", "right"]).toContain(getComputedStyle(cell).textAlign);
    }
  });

  it("sorts the people by each column, a figure that does not apply last", async () => {
    localStorage.setItem(
      "waitron.adjustments.report.people:columns",
      JSON.stringify({ approvalsGiven: true }),
    );
    const el = await mount(fakeApi());
    const mia = rows(part(el, "people")!)[1]!.key;
    const orders: [string, string[]][] = [
      ["name", [ALEX, "guests", mia, SAM]],
      ["count", [mia, "guests", SAM, ALEX]],
      ["reduction", [mia, "guests", SAM, ALEX]],
      ["sales", [mia, SAM, ALEX, "guests"]],
      ["rate", [SAM, ALEX, mia, "guests"]],
      ["cancelled", [mia, SAM, "guests", ALEX]],
      ["afterFiring", [mia, SAM, "guests", ALEX]],
      ["approvalsGiven", [ALEX, SAM, mia, "guests"]],
    ];
    for (const [key, order] of orders) {
      await sortBy(el, "people", key);
      expect(keys(part(el, "people")!), key).toEqual(order);
    }
  });

  it("shows the approvals each person gave once that column is chosen", async () => {
    localStorage.setItem(
      "waitron.adjustments.report.people:columns",
      JSON.stringify({ approvalsGiven: true }),
    );
    const el = await mount(fakeApi());
    const table = part(el, "people")!;
    const mia = rows(table).find((each) => each.cells.Name === "Mia")!.cells;
    expect(mia["Approvals given"]).toBe("1");
    expect(row(table, ALEX)["Approvals given"]).toBe("0");
    expect(row(table, "guests")["Approvals given"]).toBe("—");
  });

  it("sorts the listed adjustments by each column", async () => {
    const [steak, burger, comp] = alexEntries();
    const entries: AdjustmentEntry[] = [
      {
        ...steak!,
        chargeKept: true,
        preparationStarted: true,
        refunded: [
          { amount: "1.00", state: "completed" },
          { amount: "6.00", state: "pending" },
        ],
      },
      {
        ...burger!,
        chargeKept: true,
        preparationStarted: false,
        refunded: [{ amount: "5.50", state: "completed" }],
      },
      comp!,
      samEntry(),
    ];
    const el = await mount(fakeApi({ listEntries: vi.fn().mockResolvedValue(onePage(entries)) }));
    part(el, "show-all")!.click();
    await settle(el);
    const orders: [string, string[]][] = [
      ["time", ["e1", "e2", "e3", "e4"]],
      ["action", ["e3", "e2", "e4", "e1"]],
      ["reason", ["e1", "e3", "e2", "e4"]],
      ["reduction", ["e2", "e4", "e1", "e3"]],
      ["listValue", ["e2", "e1", "e4", "e3"]],
      ["order", ["e2", "e1", "e3", "e4"]],
      ["preparation", ["e2", "e3", "e1", "e4"]],
      ["refunded", ["e2", "e3", "e1", "e4"]],
    ];
    for (const [key, order] of orders) {
      await sortBy(el, "entries", key);
      expect(keys(part(el, "entries")!), key).toEqual(order);
    }
  });

  it("sorts the listed adjustments by the words in the Action column", async () => {
    const [cancel, , comp] = alexEntries();
    const el = await mount(
      fakeApi({ listEntries: vi.fn().mockResolvedValue(onePage([cancel!, comp!])) }),
    );
    part(el, "show-all")!.click();
    await settle(el);
    await sortBy(el, "entries", "action");
    expect(keys(part(el, "entries")!)).toEqual(["e3", "e1"]);
  });

  it("shows whom each adjustment's item was credited to once that column is chosen", async () => {
    localStorage.setItem(
      "waitron.adjustments.report.entries:columns",
      JSON.stringify({ creditedTo: true }),
    );
    const el = await mount(
      fakeApi({ listEntries: vi.fn().mockResolvedValue(onePage([...alexEntries(), samEntry()])) }),
    );
    part(el, "show-all")!.click();
    await settle(el);
    const table = part(el, "entries")!;
    expect(row(table, "e1")["Credited to"]).toBe("Alex");
    expect(row(table, "e4")["Credited to"]).toBe("—");
  });
});

describe("live data", () => {
  async function watched(): Promise<{ liveData: LiveData; background: Fake }> {
    const liveData = new LiveData();
    const background = fakeApi();
    const api = fakeApi({ liveData });
    api.background = background;
    const el = await mount(api);
    await open(el, ALEX);
    return { liveData, background };
  }

  it.each([
    "adjustments",
    "working_orders",
    "working_order_lines",
    "persons",
    "settings.business_day",
  ])("reads the report again, passively, when %s changes", async (type) => {
    const { liveData, background } = await watched();
    liveData.invalidate([{ type }]);
    await vi.waitFor(() => expect(background.getReport).toHaveBeenCalledOnce());
    liveData.clear();
  });

  it.each(["adjustments", "working_orders", "persons", "settings.business_day"])(
    "reads the open list again, passively, when %s changes",
    async (type) => {
      const { liveData, background } = await watched();
      liveData.invalidate([{ type }]);
      await vi.waitFor(() => expect(background.listEntries).toHaveBeenCalledOnce());
      liveData.clear();
    },
  );

  it("does not read the open list again when only a credited line changes", async () => {
    const { liveData, background } = await watched();
    liveData.invalidate([{ type: "working_order_lines" }]);
    await vi.waitFor(() => expect(background.getReport).toHaveBeenCalledOnce());
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(background.listEntries).not.toHaveBeenCalled();
    liveData.clear();
  });

  it("reads nothing again when an adjustment reason changes", async () => {
    const { liveData, background } = await watched();
    liveData.invalidate([{ type: "adjustment_reasons" }]);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(background.getReport).not.toHaveBeenCalled();
    expect(background.listEntries).not.toHaveBeenCalled();
    liveData.clear();
  });

  it("leaves nothing observed when the screen closes before its first answer", async () => {
    const liveData = new LiveData();
    let first!: (report: ReturnType<typeof fixtureReport>) => void;
    const pending = new Promise((resolve) => (first = resolve));
    const getReport = vi.fn(() => pending);
    const host = document.createElement("div");
    document.body.appendChild(host);
    hosts.push(host);
    const el = document.createElement(
      "dashboard-adjustment-report-screen",
    ) as AdjustmentReportScreen;
    el.api = fakeApi({ liveData, getReport }) as unknown as AdjustmentsApi;
    host.appendChild(el);
    el.remove();
    first(fixtureReport("2026-09-29"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect(liveData.interests).toEqual([]);
    const reads = getReport.mock.calls.length;
    liveData.invalidate([{ type: "adjustments" }]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(getReport).toHaveBeenCalledTimes(reads);
  });

  it("reads the report and the open list again, passively, when an adjustment changes", async () => {
    const liveData = new LiveData();
    const background = fakeApi();
    const api = fakeApi({ liveData });
    api.background = background;
    const el = await mount(api);
    await open(el, ALEX);
    expect(api.getReport).toHaveBeenCalledTimes(1);
    expect(api.listEntries).toHaveBeenCalledTimes(1);
    liveData.invalidate([{ type: "adjustments" }]);
    await vi.waitFor(() => {
      expect(background.getReport).toHaveBeenCalledWith(undefined);
      expect(background.listEntries).toHaveBeenCalledWith("2026-09-29", "2026-09-29", {
        personId: ALEX,
      });
    });
    expect(api.getReport).toHaveBeenCalledTimes(1);
    expect(api.listEntries).toHaveBeenCalledTimes(1);
    liveData.clear();
  });
});

describe("the reason filter", () => {
  type ReasonField = HTMLElement & {
    value: string;
    label: string;
    options: { value: string; label: string }[];
  };
  const DAY = ["2026-09-29", "2026-09-29"] as const;
  const staffMeal = () => ({
    ...samEntry(),
    approvedBy: { personId: MIA, name: "Mia" },
  });

  function reasonField(el: AdjustmentReportScreen): ReasonField {
    return el.shadowRoot!.querySelector<ReasonField>('wt-combobox[name="reason"]')!;
  }

  async function chooseReason(el: AdjustmentReportScreen, value: string): Promise<void> {
    await chooseOption(reasonField(el), value);
    await settle(el);
  }

  async function showAll(el: AdjustmentReportScreen): Promise<void> {
    part(el, "show-all")!.click();
    await settle(el);
  }

  const entriesTable = (el: AdjustmentReportScreen) =>
    part(el, "entries") as HTMLElement & { emptyMessage: string };

  it("offers every reason the report counted, by name, after All reasons", async () => {
    const el = await mount(fakeApi());
    await showAll(el);
    const field = reasonField(el);
    expect(field).not.toBeNull();
    expect(field.label).toBe("Reason");
    expect(field.value).toBe("all");
    expect(field.options.map((option) => option.label)).toEqual([
      "All reasons",
      "Cold food",
      "Entry error",
      "Staff meal",
    ]);
  });

  it("Staff meal lists every staff meal with who gave it and who approved it", async () => {
    const api = fakeApi();
    const el = await mount(api);
    await showAll(el);
    api.listEntries.mockResolvedValue(onePage([staffMeal()]));
    await chooseReason(el, "r-staff");
    expect(api.listEntries).toHaveBeenLastCalledWith(...DAY, "everyone", { reasonId: "r-staff" });
    const list = rows(part(el, "entries")!);
    expect(list.map((each) => each.key)).toEqual(["e4"]);
    expect(list[0]!.cells.Reason).toBe("Staff meal");
    expect(list[0]!.cells["Requested by"]).toBe("Sam");
    expect(list[0]!.cells["Approved by"]).toBe("Mia");
  });

  it("asks every further page, and every live read, for the chosen reason", async () => {
    const liveData = new LiveData();
    const refresh = fakeApi({
      listEntries: vi.fn((_f: string, _t: string, _o: unknown, page?: { after?: string }) =>
        Promise.resolve(
          page?.after === "cx"
            ? { entries: [staffMeal()], next: null }
            : {
                entries: [{ ...staffMeal(), id: "e6", createdAt: "2026-09-29T21:30:00.000Z" }],
                next: "cx",
              },
        ),
      ),
    });
    const api = fakeApi({
      liveData,
      listEntries: vi.fn((_f: string, _t: string, _o: unknown, page?: { after?: string }) =>
        Promise.resolve(
          page?.after === "c1" ? onePage([staffMeal()]) : { entries: alexEntries(), next: "c1" },
        ),
      ),
    });
    api.background = refresh;
    const el = await mount(api);
    await showAll(el);
    await chooseReason(el, "r-staff");
    part(el, "show-more")!.click();
    await settle(el);
    expect(api.listEntries).toHaveBeenLastCalledWith(...DAY, "everyone", {
      after: "c1",
      reasonId: "r-staff",
    });
    liveData.invalidate([{ type: "adjustments" }]);
    await vi.waitFor(() => expect(refresh.listEntries).toHaveBeenCalledTimes(2));
    await settle(el);
    expect(refresh.listEntries.mock.calls).toEqual([
      [...DAY, "everyone", { reasonId: "r-staff" }],
      [...DAY, "everyone", { after: "cx", limit: 499, reasonId: "r-staff" }],
    ]);
    liveData.clear();
  });

  it("asks for every reason again, with no options, once All reasons is chosen", async () => {
    const api = fakeApi();
    const el = await mount(api);
    await showAll(el);
    await chooseReason(el, "r-staff");
    await chooseReason(el, "all");
    expect(api.listEntries.mock.lastCall).toEqual([...DAY, "everyone"]);
    expect(reasonField(el).value).toBe("all");
  });

  it("keeps the choice for another person's list, and starts at All reasons once the list is closed", async () => {
    const api = fakeApi();
    const el = await mount(api);
    await showAll(el);
    await chooseReason(el, "r-staff");
    await open(el, SAM);
    expect(api.listEntries).toHaveBeenLastCalledWith(
      ...DAY,
      { personId: SAM },
      { reasonId: "r-staff" },
    );
    expect(reasonField(el).value).toBe("r-staff");
    part(el, "close-entries")!.click();
    await settle(el);
    await showAll(el);
    expect(reasonField(el).value).toBe("all");
    expect(api.listEntries.mock.lastCall).toEqual([...DAY, "everyone"]);
  });

  it("keeps a reason the new range does not hold, and says no row matches it", async () => {
    const getReport = vi
      .fn()
      .mockImplementationOnce((range?: Range) => Promise.resolve(answer(fixtureReport, range)))
      .mockImplementation((range?: Range) => Promise.resolve(answer(emptyReport, range)));
    const api = fakeApi({ getReport });
    const el = await mount(api);
    await showAll(el);
    await chooseReason(el, "r-staff");
    api.listEntries.mockResolvedValue(onePage([]));
    await pick(el, "from", "2026-09-01");
    expect(api.listEntries).toHaveBeenLastCalledWith("2026-09-01", "2026-09-29", "everyone", {
      reasonId: "r-staff",
    });
    expect(reasonField(el).value).toBe("r-staff");
    expect(reasonField(el).options).toEqual([
      { value: "all", fixed: true, label: "All reasons" },
      { value: "r-staff", label: "Staff meal" },
    ]);
    expect(entriesTable(el).emptyMessage).toBe(tableNoMatches());
    await chooseReason(el, "all");
    expect(entriesTable(el).emptyMessage).toBe("No adjustments on these days.");
  });

  it("keeps the choice's change inside the screen", async () => {
    const el = await mount(fakeApi());
    await showAll(el);
    const heard = vi.fn();
    document.addEventListener("wt-change", heard);
    try {
      await chooseReason(el, "r-staff");
    } finally {
      document.removeEventListener("wt-change", heard);
    }
    expect(heard).not.toHaveBeenCalled();
  });

  it("names the field and All reasons in Spanish", async () => {
    setLocale("es");
    const el = await mount(fakeApi());
    await showAll(el);
    expect(reasonField(el).label).toBe(ADJUSTMENTS_STRINGS.es["adjustment_report.column.reason"]);
    expect(reasonField(el).options[0]!.label).toBe(
      ADJUSTMENTS_STRINGS.es["adjustment_report.entries.all_reasons"],
    );
  });

  it("words the search box of a long reason list, and its no-match line, in Spanish", async () => {
    setLocale("es");
    const manyReasons = (from?: string, to?: string) => {
      const report = fixtureReport(from, to);
      const model = report.overall.byReason[0]!;
      for (const n of [1, 2, 3, 4, 5]) {
        report.overall.byReason.push({ ...model, reasonId: `r-${n}`, reasonName: `Reason ${n}` });
      }
      return report;
    };
    const el = await mount(
      fakeApi({ getReport: vi.fn((range?: Range) => Promise.resolve(answer(manyReasons, range))) }),
    );
    await showAll(el);
    const field = reasonField(el) as ReasonField & { updateComplete: Promise<unknown> };
    expect(field.options.length).toBeGreaterThan(7);
    await userEvent.click(field);
    await field.updateComplete;
    const search = field.shadowRoot!.querySelector<HTMLInputElement>("input.search")!;
    expect(search.placeholder).toBe(t("adjustments.search", "es"));
    await userEvent.fill(search, "zzz");
    await field.updateComplete;
    expect(text(field.shadowRoot!.querySelector(".empty"))).toBe(t("adjustments.no_results", "es"));
  });
});

describe("cancels given no reason", () => {
  const noReasonGroup = {
    reasonId: null,
    reasonName: null,
    count: 1,
    reduction: "0.00",
    cancelledNominalValue: "9.00",
    requesters: [{ personId: SAM, name: "Sam", count: 1 }],
    guestRequests: 0,
    approvers: [],
  };
  function withNoReason(from = "2026-09-29", to = from) {
    const report = fixtureReport(from, to);
    report.overall.byReason.push(noReasonGroup);
    return report;
  }
  const noReasonEntry = (): AdjustmentEntry => ({
    ...samEntry(),
    id: "e5",
    action: "cancel",
    stage: "fired",
    stageGroup: "afterFiring",
    reasonId: null,
    reasonName: null,
    lineName: "Steak",
    chargeKept: true,
  });
  const api = () =>
    fakeApi({
      getReport: vi.fn((range?: Range) => Promise.resolve(answer(withNoReason, range))),
      listEntries: vi.fn().mockResolvedValue(onePage([noReasonEntry()])),
    });

  it("reads No reason in By reason's last row and in the list's reason cell", async () => {
    const el = await mount(api());
    expect(breakdown(el, "by-reason").at(-1)).toEqual([
      "No reason",
      "1",
      "€0.00",
      "€9.00",
      "Sam (1)",
      "—",
    ]);
    part(el, "show-all")!.click();
    await settle(el);
    expect(row(part(el, "entries")!, "e5").Reason).toBe("No reason");
  });

  it("reads Sin motivo in Spanish", async () => {
    setLocale("es");
    const el = await mount(api());
    expect(breakdown(el, "by-reason").at(-1)![0]).toBe("Sin motivo");
    part(el, "show-all")!.click();
    await settle(el);
    const reasonHeading = ADJUSTMENTS_STRINGS.es["adjustment_report.column.reason"];
    expect(row(part(el, "entries")!, "e5")[reasonHeading]).toBe("Sin motivo");
  });

  it("leaves the no-reason group out of the reason filter", async () => {
    const el = await mount(api());
    part(el, "show-all")!.click();
    await settle(el);
    const field = el.shadowRoot!.querySelector<HTMLElement & { options: { label: string }[] }>(
      'wt-combobox[name="reason"]',
    )!;
    expect(field.options.map((option) => option.label)).toEqual([
      "All reasons",
      "Cold food",
      "Entry error",
      "Staff meal",
    ]);
  });
});
