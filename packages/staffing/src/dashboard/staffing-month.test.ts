// Month shows daily staffing and opens the selected day's week or editor.
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LiveData, setLocale } from "@waitron/dashboard-kit";
import { applyTokens } from "@waitron/ui";
import type { StaffingMonth } from "../staffing-types.js";
import type { StaffingApi } from "./client.js";
import type { StaffingMonthView } from "./staffing-month.js";
import "./staffing-month.js";
import { fakeApi, staffingMonth } from "../testing/staffing-month-fixture.js";

const frames: HTMLElement[] = [];
beforeEach(() => setLocale("en"));
afterEach(() => {
  for (const frame of frames.splice(0)) frame.remove();
  setLocale("en");
});

interface Options {
  month?: string;
  params?: Record<string, string>;
  api?: StaffingApi;
  width?: string;
  canWrite?: boolean;
  canOpenRota?: boolean;
}

async function mount(options: Options = {}) {
  const frame = document.createElement("div");
  if (options.width) frame.style.width = options.width;
  document.body.append(frame);
  applyTokens(frame);
  frames.push(frame);
  const el = document.createElement("staffing-month") as StaffingMonthView;
  const open = vi.fn();
  el.api = options.api ?? fakeApi().api;
  el.month = options.month ?? "2026-12";
  el.params = options.params ?? { month: el.month };
  el.open = open;
  el.canWrite = options.canWrite ?? false;
  el.canOpenRota = options.canOpenRota ?? false;
  frame.append(el);
  await settled(el);
  return { el, open };
}
async function settled(el: StaffingMonthView) {
  for (let i = 0; i < 3; i++) {
    await el.updateComplete;
    await new Promise((resolve) => setTimeout(resolve));
  }
}
const root = (el: StaffingMonthView) => el.shadowRoot!;
const cell = (el: StaffingMonthView, date: string) =>
  root(el).querySelector<HTMLElement>(`td[data-date="${date}"]`)!;
const lines = (el: StaffingMonthView, date: string) =>
  [...cell(el, date).querySelectorAll<HTMLElement>("[data-test=area-line]")].map((line) =>
    line.textContent!.replace(/\s+/g, " ").trim(),
  );
const barWidth = (el: StaffingMonthView, date: string, index: number) =>
  cell(el, date)
    .querySelectorAll<HTMLElement>("[data-test=bar]")
    [index]!.style.getPropertyValue("--share");
const picker = (el: StaffingMonthView) =>
  root(el).querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox[name=area]")!;
const press = (el: StaffingMonthView, test: string) =>
  root(el).querySelector<HTMLElement>(`[data-step=${test}]`)!.click();
const dayButton = (el: StaffingMonthView, date: string) =>
  cell(el, date).querySelector<HTMLButtonElement>("button.day");
/** A day button's name, which comes from what it draws plus its visually hidden words. */
const named = (button: HTMLElement) => expect.element(page.elementLocator(button));
/** A whole name, word for word; a comma after a drawn block may read with a space before it. */
const spoken = (words: string) =>
  new RegExp(`^${words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replaceAll(", ", " ?, ")}$`);
const dayBox = (el: StaffingMonthView) => root(el).querySelector("calendar-day-box");
const boxButtons = (el: StaffingMonthView) =>
  [...(dayBox(el)?.querySelectorAll<HTMLElement>("wt-button") ?? [])].map((button) =>
    button.textContent!.trim(),
  );
async function openBox(el: StaffingMonthView, date: string) {
  await userEvent.click(dayButton(el, date)!);
  await settled(el);
  const box = dayBox(el)!;
  await vi.waitFor(() => expect(box.shown).toBe(true));
  return box;
}
const boxClosed = (box: Element) =>
  new Promise<Event>((resolve) =>
    box.addEventListener("calendar-day-box-close", resolve, { once: true }),
  );
async function pressBoxButton(el: StaffingMonthView, label: string) {
  const button = [...dayBox(el)!.querySelectorAll<HTMLElement>("wt-button")].find(
    (candidate) => candidate.textContent!.trim() === label,
  )!;
  expect(button).toBeDefined();
  const closed = boxClosed(dayBox(el)!);
  (button.shadowRoot?.querySelector("a") ?? button).click();
  await closed;
  await settled(el);
}
function visibleRowText(box: HTMLElementTagNameMap["calendar-day-box"]) {
  return [...box.shadowRoot!.querySelectorAll('dd > [aria-hidden="true"]')].map((detail) =>
    detail
      .textContent!.replace(/\u2060/g, "")
      .replace(/\s+/g, " ")
      .trim(),
  );
}

function textRects(element: Element, text: string) {
  const nodes = document.createNodeIterator(element, NodeFilter.SHOW_TEXT);
  for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
    const start = node.textContent!.indexOf(text);
    if (start < 0) continue;
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, start + text.length);
    return [...range.getClientRects()];
  }
  throw new Error(`Visible text missing: ${text}`);
}

async function useViewport(width: number, height: number) {
  const before = [innerWidth, innerHeight] as const;
  await page.viewport(width, height);
  await vi.waitFor(() => expect(innerWidth).toBe(width));
  onTestFinished(() => page.viewport(...before));
}

describe("the Staffing view's month", () => {
  it("lists each painted area on each day by name and number, its bar as wide as its share of the month's largest", async () => {
    const { el } = await mount();
    expect(lines(el, "2026-12-01")).toEqual(["Restaurant 6", "Bar 2", "Kitchen 4"]);
    expect(lines(el, "2026-12-04")).toEqual(["Restaurant 8", "Bar 2", "Kitchen 5"]);
    expect(barWidth(el, "2026-12-04", 0)).toBe("1");
    expect(barWidth(el, "2026-12-01", 0)).toBe("0.75");
    expect(barWidth(el, "2026-12-01", 1)).toBe("0.25");
  });

  it("titles the month and names the weekdays Monday first", async () => {
    const { el } = await mount();
    expect(root(el).querySelector("[data-test=month]")!.textContent!.trim()).toBe("December 2026");
    expect(
      [...root(el).querySelectorAll("th")].map((th) => th.textContent!.trim()).slice(0, 2),
    ).toEqual(["Mon", "Tue"]);
    expect(root(el).querySelectorAll("tbody tr")).toHaveLength(5);
  });

  it("keeps ‹ and › in place whatever month and year it shows, in every language", async () => {
    const months = [
      ...Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, "0")}`),
      "2011-05",
      "2088-05",
    ];
    const lefts: [string, number][] = [];
    for (const locale of ["en", "es"] as const) {
      setLocale(locale);
      const { el } = await mount();
      for (const month of months) {
        el.month = month;
        await settled(el);
        lefts.push([
          `${locale} ${month}`,
          root(el).querySelector("[data-step=next]")!.getBoundingClientRect().left,
        ]);
      }
    }
    expect(lefts).toEqual(lefts.map(([shown]) => [shown, lefts[0]![1]]));
  });

  it("dims the days outside the month and marks today", async () => {
    const { el } = await mount();
    expect(cell(el, "2026-11-30").hasAttribute("data-outside")).toBe(true);
    expect(cell(el, "2027-01-03").hasAttribute("data-outside")).toBe(true);
    expect(cell(el, "2026-12-01").hasAttribute("data-outside")).toBe(false);
    expect(cell(el, "2026-12-02").querySelector("[aria-current=date]")).not.toBeNull();
    expect(cell(el, "2026-12-02").textContent).toContain("Today");
    expect(cell(el, "2026-12-03").querySelector("[aria-current]")).toBeNull();
  });

  it("marks the same business day as Week before the changeover", async () => {
    const { el } = await mount();
    Object.assign(el, { today: "2026-12-01" });
    await el.updateComplete;
    expect(cell(el, "2026-12-01").textContent).toContain("Today");
    expect(cell(el, "2026-12-02").textContent).not.toContain("Today");
  });
  it("omits painted staffing counts when closed all day", async () => {
    const model = staffingMonth("2026-12");
    model.days.find((d) => d.date === "2026-12-01")!.closedAllDay = true;
    const { el } = await mount({ api: fakeApi(async () => model).api });
    expect(lines(el, "2026-12-01")).toEqual([]);
  });
  it("says a day closed all day is closed, and draws no lines on a day with no paint", async () => {
    const { el } = await mount();
    expect(cell(el, "2026-12-07").querySelector("[data-test=closed]")!.textContent).toBe("Closed");
    expect(lines(el, "2026-12-07")).toEqual([]);
    expect(cell(el, "2026-12-08").querySelector("[data-test=closed]")).toBeNull();
  });

  it("names a special day on its date", async () => {
    const { el } = await mount();
    expect(cell(el, "2026-12-24").querySelector("[data-test=special]")!.textContent).toBe(
      "Christmas Eve",
    );
    expect(cell(el, "2026-12-23").querySelector("[data-test=special]")).toBeNull();
  });

  it("draws no seasons row and no legend", async () => {
    const { el } = await mount();
    expect(root(el).querySelector("[data-test=seasons]")).toBeNull();
    expect(root(el).querySelector(".legend")).toBeNull();
    expect(cell(el, "2026-11-30").dataset.tint).toBe("orange");
    expect(cell(el, "2026-12-01").dataset.tint).toBe("blue");
  });

  it("filters the days to one area, kept in the address, and back to every area", async () => {
    const { el, open } = await mount({ params: { month: "2026-12", week: "2026-11-30" } });
    expect(picker(el).value).toBe("all");
    expect(picker(el).options.map((option) => option.label)).toEqual([
      "All areas",
      "Restaurant",
      "Bar",
      "Kitchen",
    ]);
    picker(el).dispatchEvent(
      new CustomEvent("wt-change", {
        detail: { value: "station:st-kitchen" },
        bubbles: true,
        composed: true,
      }),
    );
    expect(open).toHaveBeenCalledWith("staffing", {
      month: "2026-12",
      week: "2026-11-30",
      area: "station:st-kitchen",
    });

    el.params = { month: "2026-12", area: "station:st-kitchen" };
    await settled(el);
    expect(picker(el).value).toBe("station:st-kitchen");
    expect(lines(el, "2026-12-01")).toEqual(["Kitchen 4"]);
    expect(barWidth(el, "2026-12-01", 0)).toBe("0.5");

    picker(el).dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "all" }, bubbles: true, composed: true }),
    );
    expect(open).toHaveBeenLastCalledWith("staffing", { month: "2026-12" });
  });

  it("does not ask again for the area already shown", async () => {
    const { el, open } = await mount();
    picker(el).dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "all" }, bubbles: true, composed: true }),
    );
    expect(open).not.toHaveBeenCalled();
  });

  it("shows every area for an area the venue no longer has", async () => {
    const { el } = await mount({ params: { month: "2026-12", area: "station:gone" } });
    expect(picker(el).value).toBe("all");
    expect(lines(el, "2026-12-01")).toHaveLength(3);
  });

  it("steps to the previous and next month, keeping the address's other words", async () => {
    const { el, open } = await mount({
      params: { month: "2026-12", area: "department:dep-bar" },
    });
    press(el, "next");
    expect(open).toHaveBeenLastCalledWith("staffing", {
      month: "2027-01",
      area: "department:dep-bar",
    });
    press(el, "previous");
    expect(open).toHaveBeenLastCalledWith("staffing", {
      month: "2026-11",
      area: "department:dep-bar",
    });
  });

  it("goes no further than the months the read serves", async () => {
    const { el: first, open } = await mount({ month: "0100-02" });
    expect(
      root(first).querySelector<HTMLElementTagNameMap["wt-button"]>("[data-step=previous]")!
        .disabled,
    ).toBe(true);
    press(first, "previous");
    expect(open).not.toHaveBeenCalled();
    const { el: last } = await mount({ month: "9998-12" });
    expect(
      root(last).querySelector<HTMLElementTagNameMap["wt-button"]>("[data-step=next]")!.disabled,
    ).toBe(true);
  });

  it("reads the host's new month when it changes, titling it before the read answers", async () => {
    let answer: (month: StaffingMonth) => void = () => undefined;
    const { api, request } = fakeApi(async (month) =>
      month === "2026-12"
        ? staffingMonth(month)
        : new Promise<StaffingMonth>((resolve) => {
            answer = resolve;
          }),
    );
    const { el } = await mount({ api });
    el.month = "2027-01";
    await settled(el);
    expect(request).toHaveBeenCalledWith(
      "/management-api/staffing/month?month=2027-01",
      "GET",
      undefined,
      { passive: true },
    );
    expect(root(el).querySelector("[data-test=month]")!.textContent!.trim()).toBe("January 2027");
    expect(root(el).querySelector("table")).toBeNull();
    expect(root(el).querySelector("[data-test=loading] wt-placeholder")).toBeNull();
    await expect
      .poll(() => root(el).querySelector("[data-test=loading] wt-placeholder"))
      .not.toBeNull();
    answer(staffingMonth("2027-01"));
    await settled(el);
    expect(cell(el, "2027-01-05")).not.toBeNull();
  });

  it("draws nothing and reads nothing until the host names a month", async () => {
    const { api, request } = fakeApi();
    const { el } = await mount({ api, month: "" });
    expect(root(el).children).toHaveLength(0);
    expect(request).not.toHaveBeenCalled();
  });

  it("reads the month again after being taken off the page and put back", async () => {
    const { api, request } = fakeApi();
    const { el } = await mount({ api });
    const frame = el.parentElement!;
    el.remove();
    frame.append(el);
    await settled(el);
    expect(request.mock.calls.filter(([path]) => path.includes("/month?"))).toHaveLength(2);
  });

  it("asks for the month alone on each read, the areas' names coming with it", async () => {
    const liveData = new LiveData();
    const { api, request } = fakeApi(undefined, liveData);
    const { el } = await mount({ api });
    const asked = [
      "/management-api/staffing/month?month=2026-12",
      "GET",
      undefined,
      { passive: true },
    ];
    expect(request.mock.calls).toEqual([asked]);
    liveData.invalidate([{ type: "staffing_blocks" }]);
    await vi.waitFor(() => expect(request.mock.calls).toEqual([asked, asked]));
    expect(lines(el, "2026-12-01")).toEqual(["Restaurant 6", "Bar 2", "Kitchen 4"]);
    liveData.clear();
  });

  it("offers an area the month does not paint", async () => {
    const terrace = { area: { kind: "department", id: "dep-terrace" } as const, name: "Terrace" };
    const { api } = fakeApi(async (month) => {
      const read = staffingMonth(month);
      return { ...read, areas: [...read.areas, terrace] };
    });
    const { el } = await mount({ api });
    expect(picker(el).options.map((option) => option.label)).toEqual([
      "All areas",
      "Restaurant",
      "Bar",
      "Terrace",
      "Kitchen",
    ]);
    expect(picker(el).options.map((option) => option.group)).toEqual([
      undefined,
      "Departments",
      "Departments",
      "Departments",
      "Prep stations",
    ]);
  });

  it("leaves a day no season holds untinted, and an area the month does not name unnamed", async () => {
    const { api } = fakeApi(async (month) => {
      const read = staffingMonth(month);
      read.days[1] = { ...read.days[1]!, seasonId: null };
      read.days[2] = {
        ...read.days[2]!,
        areas: [
          {
            area: { kind: "station", id: "st-new" },
            needed: 3,
            unfilled: null,
            blocks: [{ staffRoleName: "Waiter", headcount: 3, startsAt: "12:00", endsAt: "16:00" }],
          },
        ],
      };
      return read;
    });
    const { el } = await mount({ api });
    expect(cell(el, "2026-12-01").hasAttribute("data-tint")).toBe(false);
    expect(lines(el, "2026-12-02")).toEqual(["3"]);
  });

  it("draws an empty grid for a read with no days", async () => {
    const { api } = fakeApi(async (month) => ({
      ...staffingMonth(month),
      days: [],
      areas: [],
      seasons: [],
    }));
    const { el } = await mount({ api });
    expect(root(el).querySelector("table")).not.toBeNull();
    expect(root(el).querySelectorAll("td")).toHaveLength(0);
    expect(root(el).querySelector("[data-test=loading]")).toBeNull();
    expect(root(el).querySelector("[data-test=load-error]")).toBeNull();
  });

  it("shows why the month could not be read", async () => {
    let fail = true;
    const { api } = fakeApi(async (month) => {
      if (fail) throw { code: "server.internal" };
      return staffingMonth(month);
    });
    const { el } = await mount({ api });
    const alert = root(el).querySelector("[data-test=load-error]")!;
    expect(alert.querySelector("[role=alert]")).toBeTruthy();
    expect(alert.textContent).toContain("The staffing could not be loaded.");
    fail = false;
    const heading = document.createElement("h1");
    heading.textContent = "Rota";
    el.before(heading);
    alert.querySelector<HTMLElement>("[data-first-read-retry]")!.focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => document.activeElement === heading).toBe(true);
    await expect.poll(() => cell(el, "2026-12-01")).toBeTruthy();
    expect(root(el).querySelector("[data-test=loading]")).toBeNull();
  });

  it("keeps the month shown above a later read's failure, and clears it once a read succeeds", async () => {
    let fail = false;
    const liveData = new LiveData();
    const { api } = fakeApi(async (month) => {
      if (fail) throw { code: "connection.failed" };
      return staffingMonth(month);
    }, liveData);
    const { el } = await mount({ api });
    fail = true;
    liveData.invalidate([{ type: "staffing_blocks" }]);
    await vi.waitFor(() => expect(root(el).querySelector("[data-test=load-error]")).not.toBeNull());
    expect(cell(el, "2026-12-01")).not.toBeNull();
    fail = false;
    liveData.invalidate([{ type: "staff_roles" }]);
    await vi.waitFor(() => expect(root(el).querySelector("[data-test=load-error]")).toBeNull());
    liveData.clear();
  });

  it("reads the same whether or not the person may write, every day a button for both", async () => {
    const { el } = await mount();
    const markup = (node: Element, part: "outerHTML" | "innerHTML") =>
      node[part].replace(/<!--[^]*?-->/g, "");
    const drawn = () => {
      const table = root(el).querySelector("table")!;
      return {
        head: markup(table.querySelector("thead")!, "outerHTML"),
        cells: [...table.querySelectorAll("tbody td")].map((td) => {
          const day = td.querySelector<HTMLElement>(".day")!;
          return {
            attributes: [...td.attributes].map(({ name, value }) => `${name}=${value}`),
            current: day.getAttribute("aria-current"),
            body: markup(day, "innerHTML"),
            bars: [...day.querySelectorAll<HTMLElement>("[data-test=bar]")].map((bar) => [
              bar.style.getPropertyValue("--share"),
              bar.hasAttribute("data-none"),
            ]),
          };
        }),
      };
    };
    const days = () => [...root(el).querySelectorAll<HTMLElement>("tbody .day")];
    const heard = (node: Node): string =>
      node instanceof Element
        ? node.getAttribute("aria-hidden") === "true"
          ? ""
          : [...node.childNodes].map(heard).join("")
        : node instanceof Text
          ? node.data
          : "";
    const before = drawn();
    const names = days().map((day) => heard(day).replace(/\s+/g, " ").trim());
    for (const [index, day] of days().entries())
      await named(day).toHaveAccessibleName(spoken(names[index]!));
    expect(before.cells.some(({ current }) => current === "date")).toBe(true);
    expect(cell(el, "2026-12-02").querySelector("button.day")).not.toBeNull();
    el.canWrite = true;
    await settled(el);
    expect(cell(el, "2026-12-02").querySelector("button.day")).not.toBeNull();
    expect(drawn()).toEqual(before);
    expect(days()).toHaveLength(names.length);
    for (const [index, day] of days().entries())
      await named(day).toHaveAccessibleName(spoken(names[index]!));
  });

  it("speaks Spanish", async () => {
    setLocale("es");
    const { el } = await mount();
    expect(root(el).querySelector("[data-test=month]")!.textContent!.trim()).toBe(
      "Diciembre de 2026",
    );
    expect(cell(el, "2026-12-07").querySelector("[data-test=closed]")!.textContent).toBe("Cerrado");
    expect(picker(el).options[0]!.label).toBe("Todas las áreas");
  });

  it("fits a phone's width without scrolling sideways", async () => {
    const { el } = await mount({ width: "390px" });
    expect(el.scrollWidth).toBeLessThanOrEqual(390);
    for (const part of root(el).querySelectorAll<HTMLElement>("table, .head, .day"))
      expect(part.getBoundingClientRect().right).toBeLessThanOrEqual(
        el.parentElement!.getBoundingClientRect().right + 0.5,
      );
  });

  it("the box wraps a long unbroken season name inside a phone's width", async () => {
    await useViewport(390, 800);
    const name = "W".repeat(80);
    const { api } = fakeApi(async (month) => {
      const read = staffingMonth(month);
      read.seasons = [...read.seasons.slice(0, 1), { ...read.seasons[1]!, name }];
      const kitchen = read.days.find(({ date }) => date === "2026-12-03")!.areas[2]!;
      kitchen.blocks[1]!.staffRoleName = "Night sous chef";
      return read;
    });
    const { el } = await mount({ api, width: "390px", canWrite: true });
    const box = await openBox(el, "2026-12-03");
    expect(box.line).toBe(`${name} standard staffing`);
    const popup = box.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
    const placed = popup.getBoundingClientRect();
    expect(placed.left).toBeGreaterThanOrEqual(0);
    expect(placed.right).toBeLessThanOrEqual(390);
    expect(popup.scrollWidth).toBeLessThanOrEqual(popup.clientWidth);
    const line = box.shadowRoot!.querySelector<HTMLElement>("[data-test=line]")!;
    expect(line.textContent).toContain(name);
    expect(line.getBoundingClientRect().right).toBeLessThanOrEqual(placed.right);
    for (const button of box.querySelectorAll<HTMLElement>("wt-button"))
      expect(button.getBoundingClientRect().right).toBeLessThanOrEqual(placed.right);

    const visible = box.shadowRoot!.querySelectorAll("dd")[2]!.querySelector("[aria-hidden]")!;
    const tops = [
      "Head chef ×1\u00a016:00–\u206001:30",
      "Night sous chef ×3\u00a017:00–\u206023:00",
    ].map((block) => {
      const rects = textRects(visible, block);
      expect(rects, block).toHaveLength(1);
      return rects[0]!.top;
    });
    expect(tops[1]).toBeGreaterThan(tops[0]!);
  });

  it("keeps the count and full time on one line when a long role name wraps", async () => {
    await useViewport(390, 800);
    const roleName = "Encargado de sala de fin de semana";
    const { api } = fakeApi(async (month) => {
      const read = staffingMonth(month);
      read.areas = read.areas.map((entry, index) =>
        index === 0 ? { ...entry, name: "Restaurant and the dining room" } : entry,
      );
      const kitchen = read.days.find(({ date }) => date === "2026-12-03")!.areas[2]!;
      kitchen.blocks[1]!.staffRoleName = roleName;
      return read;
    });
    const { el } = await mount({ api, width: "390px" });
    const box = await openBox(el, "2026-12-03");
    const kitchen = box.shadowRoot!.querySelectorAll("dd")[2]!;
    const visible = kitchen.querySelector('[aria-hidden="true"]')!;
    expect(textRects(visible, roleName).length).toBeGreaterThan(1);
    for (const word of roleName.split(" ")) expect(textRects(visible, word), word).toHaveLength(1);
    expect(textRects(visible, "×3\u00a017:00–\u206023:00")).toHaveLength(1);
  });

  it("draws no bar for an area that needs nobody, beside its 0", async () => {
    const { api } = fakeApi(async (month) => {
      const read = staffingMonth(month);
      const day = read.days.findIndex(({ date }) => date === "2026-12-01");
      read.days[day] = {
        ...read.days[day]!,
        areas: read.days[day]!.areas.map((line, index) =>
          index === 0 ? { ...line, needed: 0, blocks: [] } : line,
        ),
      };
      return read;
    });
    for (const width of ["1280px", "390px"]) {
      const { el } = await mount({ api, width });
      expect(lines(el, "2026-12-01")[0]).toBe("Restaurant 0");
      const bars = cell(el, "2026-12-01").querySelectorAll<HTMLElement>("[data-test=bar]");
      expect(bars[0]!.getBoundingClientRect().width).toBe(0);
      expect(bars[1]!.getBoundingClientRect().width).toBeGreaterThan(0);
    }
  });

  it("puts each bar above its label on a phone, and beside it on a wide screen", async () => {
    const { el: wide } = await mount({ width: "1280px" });
    const wideLine = cell(wide, "2026-12-01").querySelector<HTMLElement>("[data-test=area-line]")!;
    const wideBar = wideLine.querySelector("[data-test=bar]")!.getBoundingClientRect();
    const wideLabel = wideLine.querySelector(".label")!.getBoundingClientRect();
    expect(wideBar.right).toBeLessThanOrEqual(wideLabel.left);
    expect(wideBar.bottom).toBeGreaterThan(wideLabel.top);

    const { el: phone } = await mount({ width: "390px" });
    const line = cell(phone, "2026-12-01").querySelector<HTMLElement>("[data-test=area-line]")!;
    const bar = line.querySelector("[data-test=bar]")!.getBoundingClientRect();
    const label = line.querySelector(".label")!.getBoundingClientRect();
    expect(getComputedStyle(line).flexDirection).toBe("column");
    expect(bar.bottom).toBeLessThanOrEqual(label.top);
  });

  it("keeps an area's and a special day's name on one line on a phone, the number always shown", async () => {
    const { el } = await mount({ width: "390px" });
    const day = cell(el, "2026-12-24");
    const dayBox = day.querySelector(".day")!.getBoundingClientRect();
    const lineHeight = day.querySelector<HTMLElement>(".date")!.getBoundingClientRect().height;
    for (const line of day.querySelectorAll<HTMLElement>("[data-test=area-line]")) {
      const name = line.querySelector<HTMLElement>("[data-test=area-name]")!;
      const count = line.querySelector<HTMLElement>("[data-test=area-count]")!;
      expect(name.title).toBe(name.textContent);
      expect(name.getBoundingClientRect().height).toBeLessThanOrEqual(lineHeight + 0.5);
      expect(count.getBoundingClientRect().width).toBeGreaterThan(0);
      expect(count.getBoundingClientRect().right).toBeLessThanOrEqual(dayBox.right + 0.5);
    }
    const special = day.querySelector<HTMLElement>("[data-test=special]")!;
    expect(special.title).toBe("Christmas Eve");
    expect(special.getBoundingClientRect().height).toBeLessThanOrEqual(lineHeight + 0.5);
  });

  it("keeps the area picker in place while the next month is read", async () => {
    let answer: (month: StaffingMonth) => void = () => undefined;
    const { api } = fakeApi(async (month) =>
      month === "2026-12"
        ? staffingMonth(month)
        : new Promise<StaffingMonth>((resolve) => {
            answer = resolve;
          }),
    );
    const { el } = await mount({ api });
    el.month = "2027-01";
    await settled(el);
    expect(root(el).querySelector("[data-test=loading]")).not.toBeNull();
    expect(picker(el).options.map((option) => option.label)).toEqual([
      "All areas",
      "Restaurant",
      "Bar",
      "Kitchen",
    ]);
    answer(staffingMonth("2027-01"));
    await settled(el);
    expect(picker(el)).not.toBeNull();
    expect(cell(el, "2027-01-05")).not.toBeNull();
  });

  describe("opening the season painter", () => {
    it("makes each season day a button for a person who may write, opening its season", async () => {
      const { el, open } = await mount({
        canWrite: true,
        params: { month: "2026-12", area: "department:dep-bar", week: "2026-11-30" },
      });
      const day = dayButton(el, "2026-12-04")!;
      await named(day).toHaveAccessibleName(spoken("Friday 4 December, Bar 2"));
      expect(lines(el, "2026-12-04")).toEqual(["Bar 2"]);
      await openBox(el, "2026-12-04");
      await pressBoxButton(el, "Edit Winter's standard week");
      expect(open).toHaveBeenCalledWith("staffing", {
        month: "2026-12",
        area: "department:dep-bar",
        painter: "season",
        season: "winter",
      });
      await openBox(el, "2026-11-30");
      await pressBoxButton(el, "Edit Autumn's standard week");
      expect(open).toHaveBeenLastCalledWith("staffing", {
        month: "2026-12",
        area: "department:dep-bar",
        painter: "season",
        season: "autumn",
      });
    });

    it("makes a day no season holds a button too, its box offering no week", async () => {
      const { api } = fakeApi(async (month) => {
        const read = staffingMonth(month);
        read.days[1] = { ...read.days[1]!, seasonId: null };
        return read;
      });
      const { el } = await mount({ api, canWrite: true });
      expect(dayButton(el, "2026-12-24")).not.toBeNull();
      expect(root(el).querySelector(".day[role=group]")).toBeNull();
      expect(dayButton(el, "2026-12-01")).not.toBeNull();
      expect(dayButton(el, "2026-12-02")).not.toBeNull();
      const box = await openBox(el, "2026-12-01");
      expect(box.line).toBe("");
      expect(boxButtons(el)).toEqual([]);
    });

    it("makes a special day a button for a person who may write, opening its special day, whatever season holds it", async () => {
      const { api } = fakeApi(async (month) => {
        const read = staffingMonth(month);
        const eve = read.days.findIndex(({ date }) => date === "2026-12-24");
        read.days[eve] = { ...read.days[eve]!, seasonId: null };
        return read;
      });
      const { el, open } = await mount({
        api,
        canWrite: true,
        params: { month: "2026-12", area: "department:dep-bar" },
      });
      const day = dayButton(el, "2026-12-24")!;
      await named(day).toHaveAccessibleName(spoken("Thursday 24 December, Christmas Eve, Bar 2"));
      expect(day.querySelector("[data-test=special]")!.textContent).toBe("Christmas Eve");
      await openBox(el, "2026-12-24");
      await pressBoxButton(el, "Edit Christmas Eve staffing");
      expect(open).toHaveBeenCalledWith("staffing", {
        month: "2026-12",
        area: "department:dep-bar",
        painter: "special-day",
        "special-day": "sd-eve",
        date: "2026-12-24",
      });
    });

    it("names a day button by its date, special day, closing, Today and each shown area's number", async () => {
      const { el } = await mount({
        canWrite: true,
        params: { month: "2026-12", area: "department:dep-bar" },
      });
      await named(dayButton(el, "2026-12-24")!).toHaveAccessibleName(
        spoken("Thursday 24 December, Christmas Eve, Bar 2"),
      );
      await named(dayButton(el, "2026-12-02")!).toHaveAccessibleName(
        spoken("Wednesday 2 December, Today, Bar 2"),
      );
      await named(dayButton(el, "2026-12-07")!).toHaveAccessibleName(
        spoken("Monday 7 December, Closed"),
      );
      const { el: every } = await mount({ canWrite: true });
      await named(dayButton(every, "2026-12-24")!).toHaveAccessibleName(
        spoken("Thursday 24 December, Christmas Eve, Restaurant 6, Bar 2, Kitchen 4"),
      );
    });

    it("names a day button in Spanish", async () => {
      setLocale("es");
      const { el } = await mount({
        canWrite: true,
        params: { month: "2026-12", area: "station:st-kitchen" },
      });
      await named(dayButton(el, "2026-12-02")!).toHaveAccessibleName(
        spoken("miércoles, 2 de diciembre, Hoy, Kitchen 4"),
      );
      await named(dayButton(el, "2026-12-07")!).toHaveAccessibleName(
        spoken("lunes, 7 de diciembre, Cerrado"),
      );
    });

    it("names today's special day with Today before its name, and an area's unfilled count after its number", async () => {
      const { api } = fakeApi(async (month) => {
        const read = staffingMonth(month);
        read.today = "2026-12-24";
        read.days.find((day) => day.date === "2026-12-24")!.areas[1]!.unfilled = 1;
        return read;
      });
      for (const [locale, name] of [
        ["en", "Thursday 24 December, Today, Christmas Eve, Bar 2, 1 unfilled"],
        ["es", "jueves, 24 de diciembre, Hoy, Christmas Eve, Bar 2, 1 sin cubrir"],
      ] as const) {
        setLocale(locale);
        const { el } = await mount({
          api,
          params: { month: "2026-12", area: "department:dep-bar" },
        });
        await named(dayButton(el, "2026-12-24")!).toHaveAccessibleName(spoken(name));
      }
    });

    it("keeps a day's hidden words off the screen, at a phone's width and a desktop's", async () => {
      for (const width of ["360px", "1000px"]) {
        const { el } = await mount({ width });
        const hidden = [...root(el).querySelectorAll<HTMLElement>("button.day .visually-hidden")];
        expect(hidden.length).toBeGreaterThan(0);
        for (const span of hidden)
          expect(span.getBoundingClientRect().width, width).toBeLessThanOrEqual(1);
      }
    });

    it("opens a special day without an area when the month shows every area", async () => {
      const { el, open } = await mount({ canWrite: true });
      await openBox(el, "2026-12-24");
      await pressBoxButton(el, "Edit Christmas Eve staffing");
      expect(open).toHaveBeenCalledWith("staffing", {
        month: "2026-12",
        painter: "special-day",
        "special-day": "sd-eve",
        date: "2026-12-24",
      });
    });

    it("draws every day as a button for a person who may only look", async () => {
      const { el } = await mount();
      expect(root(el).querySelectorAll("td button.day")).toHaveLength(35);
      expect(root(el).querySelector(".day[role=group]")).toBeNull();
    });

    it("opens a special day's staffing from its date for a person who may only look", async () => {
      const { el, open } = await mount({
        params: { month: "2026-12", area: "department:dep-bar" },
      });
      const day = dayButton(el, "2026-12-24")!;
      await named(day).toHaveAccessibleName(spoken("Thursday 24 December, Christmas Eve, Bar 2"));
      expect(day.tabIndex).toBe(-1);
      await openBox(el, "2026-12-24");
      await pressBoxButton(el, "Show Christmas Eve staffing");
      expect(open).toHaveBeenCalledWith("staffing", {
        month: "2026-12",
        area: "department:dep-bar",
        painter: "special-day",
        "special-day": "sd-eve",
        date: "2026-12-24",
      });
    });

    it("opens a season from a day's box, keeping the month and area", async () => {
      const { el, open } = await mount({
        canWrite: true,
        params: { month: "2026-12", area: "station:st-kitchen" },
      });
      await openBox(el, "2026-11-30");
      await pressBoxButton(el, "Edit Autumn's standard week");
      expect(open).toHaveBeenCalledWith("staffing", {
        month: "2026-12",
        area: "station:st-kitchen",
        painter: "season",
        season: "autumn",
      });
    });

    it("opens a season without an area when the month shows every area", async () => {
      const { el, open } = await mount({ canWrite: true });
      await openBox(el, "2026-11-30");
      await pressBoxButton(el, "Edit Autumn's standard week");
      expect(open).toHaveBeenCalledWith("staffing", {
        month: "2026-12",
        painter: "season",
        season: "autumn",
      });
    });

    it("gives the days one Tab stop, today, and moves it with the arrow keys one day at a time", async () => {
      const { api } = fakeApi(async (month) => {
        const read = staffingMonth(month);
        const day = read.days.findIndex(({ date }) => date === "2026-12-25");
        read.days[day] = { ...read.days[day]!, seasonId: null };
        return read;
      });
      const { el } = await mount({ api, canWrite: true });
      const stops = [...root(el).querySelectorAll<HTMLButtonElement>("button.day")].filter(
        (button) => button.tabIndex === 0,
      );
      expect(stops.map((button) => button.closest("td")!.dataset.date)).toEqual(["2026-12-02"]);
      const press = async (date: string, key: string) => {
        dayButton(el, date)!.focus();
        dayButton(el, date)!.dispatchEvent(
          new KeyboardEvent("keydown", { key, bubbles: true, composed: true }),
        );
        await settled(el);
        return el.shadowRoot!.activeElement?.closest("td")?.dataset.date;
      };
      expect(await press("2026-12-02", "ArrowRight")).toBe("2026-12-03");
      expect(dayButton(el, "2026-12-03")!.tabIndex).toBe(0);
      expect(dayButton(el, "2026-12-02")!.tabIndex).toBe(-1);
      expect(await press("2026-12-03", "ArrowLeft")).toBe("2026-12-02");
      expect(await press("2026-12-02", "ArrowDown")).toBe("2026-12-09");
      expect(await press("2026-12-09", "ArrowUp")).toBe("2026-12-02");
      expect(await press("2026-12-23", "ArrowRight")).toBe("2026-12-24");
      expect(await press("2026-12-24", "ArrowRight")).toBe("2026-12-25");
      expect(await press("2026-12-17", "ArrowDown")).toBe("2026-12-24");
      expect(await press("2026-12-18", "ArrowDown")).toBe("2026-12-25");
      expect(await press("2027-01-03", "ArrowRight")).toBe("2027-01-03");
      expect(await press("2026-11-30", "ArrowUp")).toBe("2026-11-30");
      expect(await press("2026-12-02", "Enter")).toBe("2026-12-02");
    });

    it("puts the Tab stop on the month's first day when today is not shown", async () => {
      const { api } = fakeApi(async (month) => ({ ...staffingMonth(month), today: null }));
      const { el } = await mount({ api, canWrite: true });
      expect(
        root(el).querySelector<HTMLButtonElement>("button.day[tabindex='0']")!.closest("td")!
          .dataset.date,
      ).toBe("2026-12-01");
    });

    it("puts a person who may only look's Tab stop on today, or the month's first day without one", async () => {
      const stops = (el: StaffingMonthView) =>
        [...root(el).querySelectorAll<HTMLButtonElement>("button.day")]
          .filter((button) => button.tabIndex === 0)
          .map((button) => button.closest("td")!.dataset.date);
      const { el } = await mount();
      expect(stops(el)).toEqual(["2026-12-02"]);
      const { api } = fakeApi(async (month) => ({ ...staffingMonth(month), today: null }));
      const { el: noToday } = await mount({ api });
      expect(stops(noToday)).toEqual(["2026-12-01"]);
    });

    it("leaves the painter's words behind when the month or area changes", async () => {
      const { el, open } = await mount({
        canWrite: true,
        params: {
          month: "2026-12",
          area: "department:dep-bar",
          painter: "season",
          season: "winter",
          "special-day": "sd-eve",
        },
      });
      press(el, "next");
      expect(open).toHaveBeenLastCalledWith("staffing", {
        month: "2027-01",
        area: "department:dep-bar",
      });
      picker(el).dispatchEvent(
        new CustomEvent("wt-change", { detail: { value: "all" }, bubbles: true, composed: true }),
      );
      expect(open).toHaveBeenLastCalledWith("staffing", { month: "2026-12" });
    });

    it("fits a phone's width with its day buttons", async () => {
      const { el } = await mount({ width: "390px", canWrite: true });
      expect(el.scrollWidth).toBeLessThanOrEqual(390);
      for (const part of root(el).querySelectorAll<HTMLElement>("table, .head, .day"))
        expect(part.getBoundingClientRect().right).toBeLessThanOrEqual(
          el.parentElement!.getBoundingClientRect().right + 0.5,
        );
      const button = dayButton(el, "2026-12-02")!.getBoundingClientRect();
      const td = cell(el, "2026-12-02").getBoundingClientRect();
      expect(button.width).toBeCloseTo(td.width, 0);
    });
  });
});

describe("the day box", () => {
  it("a writer's season day opens its box with Edit Winter's standard week, which opens the season painter keeping month and area", async () => {
    const { el, open } = await mount({
      canWrite: true,
      params: { month: "2026-12", area: "department:dep-bar", week: "2026-11-30" },
    });
    const box = await openBox(el, "2026-12-04");
    expect(box.heading).toBe("Fri 4 Dec");
    const host = box.querySelector("wt-button")!;
    expect(host.hasAttribute("data-own-click")).toBe(true);
    const link = host.shadowRoot!.querySelector("a")!;
    expect(link.pathname).toBe(
      "/rota/view/month/month/2026-12/area/department%3Adep-bar/painter/season/season/winter",
    );
    const modified = new MouseEvent("click", {
      bubbles: true,
      composed: true,
      cancelable: true,
      ctrlKey: true,
    });
    host.addEventListener(
      "click",
      (event) => {
        expect(event.defaultPrevented).toBe(false);
        event.preventDefault();
      },
      { once: true },
    );
    link.dispatchEvent(modified);
    expect(box.shown).toBe(true);
    expect(boxButtons(el)).toEqual(["Edit Winter's standard week"]);
    expect(open).not.toHaveBeenCalled();
    await pressBoxButton(el, "Edit Winter's standard week");
    expect(open).toHaveBeenCalledWith("staffing", {
      month: "2026-12",
      area: "department:dep-bar",
      painter: "season",
      season: "winter",
    });
    expect(open).toHaveBeenCalledTimes(1);
    expect(box.shown).toBe(false);
  });

  it("a writer's special day offers Edit Christmas Eve staffing", async () => {
    const { api } = fakeApi(async (month) => {
      const read = staffingMonth(month);
      const eve = read.days.findIndex(({ date }) => date === "2026-12-24");
      read.days[eve] = { ...read.days[eve]!, seasonId: null };
      return read;
    });
    const { el, open } = await mount({
      api,
      canWrite: true,
      params: { month: "2026-12", area: "department:dep-bar" },
    });
    const box = await openBox(el, "2026-12-24");
    expect(box.name).toBe("Christmas Eve");
    expect(box.nameKind).toBe("special");
    expect(boxButtons(el)).toEqual(["Edit Christmas Eve staffing"]);
    await pressBoxButton(el, "Edit Christmas Eve staffing");
    expect(open).toHaveBeenCalledWith("staffing", {
      month: "2026-12",
      area: "department:dep-bar",
      painter: "special-day",
      "special-day": "sd-eve",
      date: "2026-12-24",
    });
  });

  it("a writer's special day a season holds offers no Edit Winter's standard week", async () => {
    const { el } = await mount({ canWrite: true });
    const box = await openBox(el, "2026-12-24");
    expect(box.line).toBe("Special day — replaces Winter's standard staffing");
    expect(boxButtons(el)).toEqual(["Edit Christmas Eve staffing"]);
  });

  it("a viewer's box offers Show Christmas Eve staffing and Show Winter's standard week", async () => {
    const { el, open } = await mount({ params: { month: "2026-12", area: "department:dep-bar" } });
    await openBox(el, "2026-12-24");
    expect(dayBox(el)!.querySelector("wt-button")!.shadowRoot!.querySelector("a")?.pathname).toBe(
      "/rota/view/month/month/2026-12/area/department%3Adep-bar/painter/special-day/special-day/sd-eve/date/2026-12-24",
    );
    expect(boxButtons(el)).toEqual(["Show Christmas Eve staffing", "Show Winter's standard week"]);
    await pressBoxButton(el, "Show Christmas Eve staffing");
    expect(open).toHaveBeenLastCalledWith("staffing", {
      month: "2026-12",
      area: "department:dep-bar",
      painter: "special-day",
      "special-day": "sd-eve",
      date: "2026-12-24",
    });
    await openBox(el, "2026-12-24");
    await pressBoxButton(el, "Show Winter's standard week");
    expect(open).toHaveBeenLastCalledWith("staffing", {
      month: "2026-12",
      area: "department:dep-bar",
      painter: "season",
      season: "winter",
    });
    await openBox(el, "2026-12-03");
    expect(boxButtons(el)).toEqual(["Show Winter's standard week"]);
  });

  it("every day of the grid is a button, and the arrows move one day at a time", async () => {
    const { el } = await mount();
    const days = [...root(el).querySelectorAll("tbody td")];
    expect(days).toHaveLength(35);
    for (const day of days) expect(day.querySelector("button.day")).not.toBeNull();
    dayButton(el, "2026-12-02")!.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(root(el).activeElement?.closest("td")?.dataset.date).toBe("2026-12-03");
    await userEvent.keyboard("{ArrowDown}");
    expect(root(el).activeElement?.closest("td")?.dataset.date).toBe("2026-12-10");
    await userEvent.keyboard("{ArrowLeft}");
    expect(root(el).activeElement?.closest("td")?.dataset.date).toBe("2026-12-09");
  });

  it("the box names the season it follows and each shown area's number", async () => {
    const { el } = await mount({ params: { month: "2026-12", area: "department:dep-bar" } });
    const box = await openBox(el, "2026-12-03");
    expect(box.line).toBe("Winter standard staffing");
    expect(box.name).toBe("");
    expect(box.rows.map(({ name }) => name)).toEqual(["Bar"]);
    expect(visibleRowText(box)).toEqual(["2 · Bartender ×2 16:00–01:30"]);
    expect(box.rows[0]!.spokenText).toBe("2, Bartender, 2 people, 16:00–01:30");
    await openBox(el, "2026-12-24");
    expect(box.line).toBe("Special day — replaces Winter's standard staffing");
    await openBox(el, "2026-12-07");
    expect(box.rows).toEqual([]);
    expect(box.message).toBe("Closed");
    const { el: every } = await mount();
    const all = await openBox(every, "2026-12-03");
    expect(all.rows.map(({ name }) => name)).toEqual(["Restaurant", "Bar", "Kitchen"]);
    expect(visibleRowText(all)).toEqual([
      "6 · Waiter ×6 12:00–23:00",
      "2 · Bartender ×2 16:00–01:30",
      "4 · Head chef ×1 16:00–01:30 · Sous chef ×3 17:00–23:00",
    ]);
  });

  it("the box rows carry each area's unfilled count", async () => {
    const { api } = fakeApi(async (month) => {
      const read = staffingMonth(month);
      read.days.find((day) => day.date === "2026-12-01")!.areas[1]!.unfilled = 1;
      return read;
    });
    const { el } = await mount({ api });
    const box = await openBox(el, "2026-12-01");
    expect(box.rows.map(({ name, text }) => [name, text])).toEqual([
      ["Restaurant", "6"],
      ["Bar", "2, 1 unfilled"],
      ["Kitchen", "4"],
    ]);
  });

  it("offers Rota for this week on any day, opening its row's Monday, last after the painter buttons", async () => {
    const { el, open } = await mount({
      canWrite: true,
      canOpenRota: true,
      params: { month: "2026-12", area: "department:dep-restaurant" },
    });
    await openBox(el, "2026-12-03");
    expect(boxButtons(el)).toEqual(["Edit Winter's standard week", "Rota for this week"]);
    await pressBoxButton(el, "Rota for this week");
    expect(open).toHaveBeenCalledWith("rota", {
      week: "2026-11-30",
      area: "department:dep-restaurant",
    });
    const { el: every, open: openEvery } = await mount({ canOpenRota: true });
    await openBox(every, "2026-12-13");
    await pressBoxButton(every, "Rota for this week");
    expect(openEvery).toHaveBeenCalledWith("rota", { week: "2026-12-07" });
  });

  describe("kept inside the window once its buttons and rows have drawn", () => {
    const manyAreas = () =>
      fakeApi(async (month) => {
        const read = staffingMonth(month);
        const extra = Array.from({ length: 6 }, (_, index) => ({
          area: { kind: "department" as const, id: `dep-extra-${index}` },
          name: `Terrace and private dining room ${index + 1}`,
        }));
        read.areas = [...read.areas, ...extra];
        for (const day of read.days)
          if (!day.closedAllDay)
            day.areas = [
              ...day.areas,
              ...extra.map(({ area }) => ({
                area,
                needed: 3,
                unfilled: null,
                blocks: [
                  { staffRoleName: "Waiter", headcount: 3, startsAt: "12:00", endsAt: "16:00" },
                ],
              })),
            ];
        return read;
      }).api;
    // Where the box sits, read against the window and against the day it opened from.
    const placement = (box: HTMLElementTagNameMap["calendar-day-box"], day: HTMLElement) => {
      const placed = box.shadowRoot!.querySelector("[popover]")!.getBoundingClientRect();
      const date = day.getBoundingClientRect();
      return {
        left: placed.left >= -0.5,
        right: placed.right <= innerWidth + 0.5,
        top: placed.top >= -0.5,
        bottom: placed.bottom <= innerHeight + 0.5,
        clearOfTheDay: placed.bottom <= date.top + 0.5 || placed.top >= date.bottom - 0.5,
      };
    };
    const kept = { left: true, right: true, top: true, bottom: true, clearOfTheDay: true };
    // The resize observer schedules placement for the frame after it measures the box.
    const afterLayout = () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );

    it("on a Sunday at the right edge of a wide window", async () => {
      await useViewport(1280, 800);
      const { el } = await mount({ api: manyAreas(), canWrite: true, canOpenRota: true });
      const box = await openBox(el, "2026-12-06");
      expect(boxButtons(el)).toEqual(["Edit Winter's standard week", "Rota for this week"]);
      await afterLayout();
      await expect.poll(() => placement(box, dayButton(el, "2026-12-06")!)).toEqual(kept);
    });

    it("above a day in the bottom row of a phone, when below it does not fit", async () => {
      // Keep room above the trigger for nine wrapped area rows and the phase line.
      await useViewport(390, 1000);
      const { el } = await mount({
        api: manyAreas(),
        width: "390px",
        canWrite: true,
        canOpenRota: true,
      });
      const day = dayButton(el, "2026-12-30")!;
      el.parentElement!.style.paddingTop = `${innerHeight - 40 - day.getBoundingClientRect().bottom}px`;
      const box = await openBox(el, "2026-12-30");
      expect(boxButtons(el)).toEqual(["Edit Winter's standard week", "Rota for this week"]);
      await afterLayout();
      await expect.poll(() => placement(box, day)).toEqual(kept);
    });

    it("when a new read makes it bigger while it is open", async () => {
      await useViewport(390, 800);
      let special = false;
      const liveData = new LiveData();
      onTestFinished(() => liveData.clear());
      const name = "Private dinner for the restaurant's twentieth anniversary with the whole team";
      const { api } = fakeApi(async (month) => {
        const read = staffingMonth(month);
        const day = read.days.find(({ date }) => date === "2026-12-30")!;
        if (special) day.specialDay = { id: "sd-party", name };
        return read;
      }, liveData);
      const { el } = await mount({ api, width: "390px", canWrite: true, canOpenRota: true });
      const day = dayButton(el, "2026-12-30")!;
      el.parentElement!.style.paddingTop = `${innerHeight - 40 - day.getBoundingClientRect().bottom}px`;
      const box = await openBox(el, "2026-12-30");
      await afterLayout();
      await expect.poll(() => placement(box, day)).toEqual(kept);
      const before = box.shadowRoot!.querySelector("[popover]")!.getBoundingClientRect().height;
      special = true;
      liveData.invalidate([{ type: "staffing_blocks" }]);
      await vi.waitFor(() => expect(box.name).toBe(name));
      await settled(el);
      expect(
        box.shadowRoot!.querySelector("[popover]")!.getBoundingClientRect().height,
      ).toBeGreaterThan(before);
      expect(box.shown).toBe(true);
      await afterLayout();
      await expect.poll(() => placement(box, day)).toEqual(kept);
    });
  });

  it("hides the weekly phase and action from a person who may not open the rota", async () => {
    const { el } = await mount({ canWrite: true });
    const box = await openBox(el, "2026-12-03");
    expect(boxButtons(el)).toEqual(["Edit Winter's standard week"]);
    expect(box.detailLine).toBe("");
  });

  it("closes the box when the month changes, and leaves it closed on the month's return", async () => {
    const { el } = await mount();
    await openBox(el, "2026-12-03");
    el.month = "2027-01";
    await settled(el);
    expect(dayBox(el)).toBeNull();
    el.month = "2026-12";
    await settled(el);
    expect(dayBox(el)).toBeNull();
    const box = await openBox(el, "2026-12-03");
    expect(box.line).toBe("Winter standard staffing");
  });

  it("a box button closes the box, focus back on its day, before it acts", async () => {
    const { el, open } = await mount({ canWrite: true });
    const seen: { focused: Element | null; shown: boolean }[] = [];
    open.mockImplementation(() => {
      seen.push({ focused: root(el).activeElement, shown: dayBox(el)!.shown });
    });
    await openBox(el, "2026-12-03");
    await pressBoxButton(el, "Edit Winter's standard week");
    await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    expect(seen).toEqual([{ focused: dayButton(el, "2026-12-03"), shown: false }]);
  });

  it("acts once and stays closed when a new read arrives as a box button closes it", async () => {
    const { el, open } = await mount({ canWrite: true });
    await openBox(el, "2026-12-03");
    const closed = boxClosed(dayBox(el)!);
    dayBox(el)!.querySelector<HTMLElement>("wt-button")!.click();
    const view = el as unknown as { read: StaffingMonth };
    view.read = { ...view.read };
    await closed;
    await settled(el);
    expect(open).toHaveBeenCalledTimes(1);
    expect(dayBox(el)).toBeNull();
  });

  it("acts on no close a button did not ask for, nor on one pressed before the box was shown", async () => {
    const { el, open } = await mount({ canWrite: true });
    await openBox(el, "2026-12-03");
    let closed = boxClosed(dayBox(el)!);
    await userEvent.keyboard("{Escape}");
    await closed;
    await settled(el);
    expect(dayBox(el)).toBeNull();
    dayButton(el, "2026-12-04")!.click();
    await el.updateComplete;
    const box = dayBox(el)!;
    expect(box.shown).toBe(false);
    box.querySelector<HTMLElement>("wt-button")!.click();
    await settled(el);
    await vi.waitFor(() => expect(box.shown).toBe(true));
    closed = boxClosed(box);
    await userEvent.keyboard("{Escape}");
    await closed;
    await settled(el);
    expect(dayBox(el)).toBeNull();
    expect(open).not.toHaveBeenCalled();
  });

  it("does not act on a box button pressed as the month changes", async () => {
    const { el, open } = await mount({ canWrite: true });
    await openBox(el, "2026-12-03");
    dayBox(el)!.querySelector<HTMLElement>("wt-button")!.click();
    el.month = "2027-01";
    await settled(el);
    expect(dayBox(el)).toBeNull();
    expect(open).not.toHaveBeenCalled();
  });

  it("does not act on a box button pressed as the month is taken off the page", async () => {
    const { el, open } = await mount({ canWrite: true });
    await openBox(el, "2026-12-03");
    dayBox(el)!.querySelector<HTMLElement>("wt-button")!.click();
    el.remove();
    await settled(el);
    expect(open).not.toHaveBeenCalled();
  });

  it("keeps its close to itself", async () => {
    const { el } = await mount();
    const heard = vi.fn();
    el.parentElement!.addEventListener("calendar-day-box-close", heard);
    await openBox(el, "2026-12-03");
    const closed = boxClosed(dayBox(el)!);
    await userEvent.keyboard("{Escape}");
    await closed;
    await settled(el);
    expect(dayBox(el)).toBeNull();
    expect(heard).not.toHaveBeenCalled();
  });

  it("names a special day no season holds", async () => {
    const { api } = fakeApi(async (month) => {
      const read = staffingMonth(month);
      const eve = read.days.findIndex(({ date }) => date === "2026-12-24");
      read.days[eve] = { ...read.days[eve]!, seasonId: null };
      return read;
    });
    const { el } = await mount({ api });
    expect((await openBox(el, "2026-12-24")).line).toBe("Special day");
    const closed = boxClosed(dayBox(el)!);
    await userEvent.keyboard("{Escape}");
    await closed;
    await settled(el);
    setLocale("es");
    el.requestUpdate();
    await settled(el);
    expect((await openBox(el, "2026-12-24")).line).toBe("Día especial");
  });

  it("moves focus into the box as it opens, and back to its day when it closes", async () => {
    const { el } = await mount({ canWrite: true });
    const box = await openBox(el, "2026-12-03");
    expect(box.shadowRoot!.activeElement?.id).toBe("heading");
    const closed = boxClosed(box);
    await userEvent.keyboard("{Escape}");
    await closed;
    await settled(el);
    expect(dayBox(el)).toBeNull();
    expect(root(el).activeElement).toBe(dayButton(el, "2026-12-03"));
  });

  it("opens no box for a day clicked as the month is taken off the page", async () => {
    const { el } = await mount();
    dayButton(el, "2026-12-03")!.click();
    await el.updateComplete;
    el.remove();
    await settled(el);
    expect(dayBox(el)!.shown).toBe(false);
  });

  it("opens no box for a day clicked as the month changes", async () => {
    const { el } = await mount();
    dayButton(el, "2026-12-03")!.click();
    await el.updateComplete;
    el.month = "2027-01";
    await settled(el);
    expect(dayBox(el)).toBeNull();
  });

  it("names the season in Spanish", async () => {
    setLocale("es");
    const { el } = await mount();
    const box = await openBox(el, "2026-12-03");
    expect(box.line).toBe("Personal habitual de Winter");
    await openBox(el, "2026-12-24");
    expect(box.line).toBe("Día especial: sustituye el personal habitual de Winter");
  });
});

it("shows weekly rota status for the selected day, including closed days", async () => {
  const { api } = fakeApi(async (month) => ({
    ...staffingMonth(month),
    weekStatus: { "2026-11-30": "published" },
  }));
  const { el } = await mount({ api, canOpenRota: true });

  let box = await openBox(el, "2026-12-01");
  await expect
    .element(page.elementLocator(box).getByText("This week’s rota: published"))
    .toBeVisible();
  const closed = boxClosed(box);
  await userEvent.keyboard("{Escape}");
  await closed;
  box = await openBox(el, "2026-12-07");
  await expect
    .element(page.elementLocator(box).getByText("This week’s rota: not published yet"))
    .toBeVisible();
});

it.each(["390px", "1280px"])("keeps Monday and Tuesday day heights equal at %s", async (width) => {
  const { api } = fakeApi(async (month) => {
    const read = staffingMonth(month);
    read.days.find((day) => day.date === "2026-12-01")!.areas[0]!.unfilled = 2;
    return read;
  });
  const { el } = await mount({ api, width, canOpenRota: true });
  const monday = dayButton(el, "2026-11-30")!.getBoundingClientRect();
  const tuesday = dayButton(el, "2026-12-01")!.getBoundingClientRect();
  expect(monday.height).toBeGreaterThan(0);
  expect(monday.height).toBeCloseTo(tuesday.height, 0);
  expect(cell(el, "2026-12-01").textContent).toContain("2 unfilled");
  expect(el.scrollWidth).toBeLessThanOrEqual(parseInt(width));
});

it("A710 uses the theme focus ring outside the day, independently of today's inset frame", async () => {
  const { el } = await mount({ canWrite: true });
  el.style.setProperty("--wt-focus-ring", "4px dashed rgb(90, 80, 70)");
  const today = cell(el, "2026-12-02").querySelector<HTMLButtonElement>("button.day")!;
  today.focus();
  await userEvent.keyboard("{ArrowRight}{ArrowLeft}");
  const style = getComputedStyle(today);
  expect(today.matches(":focus-visible")).toBe(true);
  expect(style.outlineStyle).toBe("dashed");
  expect(style.outlineWidth).toBe("4px");
  expect(style.outlineColor).toBe("rgb(90, 80, 70)");
  expect(parseFloat(style.outlineOffset)).toBeGreaterThan(0);
  expect(style.boxShadow).toBe("none");
  expect(today.querySelector(".today")?.textContent).toBe("Today");
});

for (const theme of ["light", "dark"] as const)
  it(`keeps today's badge distinct from the default keyboard-focus frame in ${theme}`, async () => {
    const { el } = await mount({ canWrite: true });
    el.parentElement!.setAttribute("data-theme", theme);
    const today = cell(el, "2026-12-02").querySelector<HTMLButtonElement>("button.day")!;
    today.focus();
    await userEvent.keyboard("{ArrowRight}");
    const focused = cell(el, "2026-12-03").querySelector<HTMLButtonElement>("button.day")!;
    expect(focused.matches(":focus-visible")).toBe(true);
    expect(getComputedStyle(focused).outlineStyle).toBe("solid");
    expect(getComputedStyle(focused).outlineWidth).toBe("2px");
    expect(getComputedStyle(today).boxShadow).toBe("none");
    expect(today.getAttribute("aria-current")).toBe("date");
    expect(getComputedStyle(today.querySelector(".today")!).backgroundColor).not.toBe(
      "rgba(0, 0, 0, 0)",
    );
    expect(focused.hasAttribute("aria-current")).toBe(false);
  });

describe("a special day's run", () => {
  function withSpecialDays(marks: Record<string, { id: string; name: string }>, purple = false) {
    const { api } = fakeApi(async (month) => {
      const read = staffingMonth(month);
      if (purple)
        read.seasons.forEach((season) => {
          season.colour = "purple";
        });
      return {
        ...read,
        days: read.days.map((day) => ({ ...day, specialDay: marks[day.date] ?? null })),
      };
    });
    return api;
  }
  const fair = { id: "sd-fair", name: "Fair" };
  const fairDays = withSpecialDays({
    "2026-12-15": fair,
    "2026-12-16": fair,
    "2026-12-17": fair,
  });
  const runs = (el: StaffingMonthView, date: string) => [
    ...cell(el, date).querySelectorAll<HTMLElement>("[data-test=special-run]"),
  ];
  const run = (el: StaffingMonthView, date: string) => {
    const found = runs(el, date);
    expect(found).toHaveLength(1);
    return found[0]!.getBoundingClientRect();
  };
  const day = (el: StaffingMonthView, date: string) =>
    cell(el, date).querySelector<HTMLElement>(".day")!;
  const probe = (el: StaffingMonthView, colour: string) => {
    const span = document.createElement("span");
    span.style.backgroundColor = colour;
    el.parentElement!.append(span);
    return getComputedStyle(span).backgroundColor;
  };

  async function expectOneRun(el: StaffingMonthView) {
    const purple = probe(el, "var(--wt-color-palette-purple)");
    for (const date of ["2026-12-15", "2026-12-16", "2026-12-17"]) {
      const [mark] = runs(el, date);
      expect(runs(el, date)).toHaveLength(1);
      expect(getComputedStyle(mark!).borderTopColor).toBe(purple);
      expect(getComputedStyle(mark!).borderTopStyle).toBe("solid");
      expect(getComputedStyle(mark!).backgroundColor).toBe(probe(el, "var(--wt-color-surface)"));
      expect(getComputedStyle(mark!).borderTopColor).not.toBe(
        getComputedStyle(mark!).backgroundColor,
      );
      const box = day(el, date);
      expect(run(el, date).top).toBeCloseTo(box.getBoundingClientRect().top, 1);
      expect(run(el, date).height).toBeGreaterThanOrEqual(
        parseFloat(getComputedStyle(box).borderTopWidth),
      );
    }
    expect(Math.abs(run(el, "2026-12-15").right - run(el, "2026-12-16").left)).toBeLessThanOrEqual(
      0.5,
    );
    expect(Math.abs(run(el, "2026-12-16").right - run(el, "2026-12-17").left)).toBeLessThanOrEqual(
      0.5,
    );
    expect(run(el, "2026-12-17").right).toBeLessThanOrEqual(
      day(el, "2026-12-17").getBoundingClientRect().right + 0.5,
    );
    expect(run(el, "2026-12-15").left).toBeGreaterThanOrEqual(
      day(el, "2026-12-15").getBoundingClientRect().left - 0.5,
    );
    expect(runs(el, "2026-12-14")).toHaveLength(0);
    expect(runs(el, "2026-12-18")).toHaveLength(0);
  }

  it.each(["light", "dark"])(
    "marks a purple season's special-day dates as one solid run in %s",
    async (theme) => {
      const { el } = await mount({
        api: withSpecialDays({ "2026-12-15": fair, "2026-12-16": fair, "2026-12-17": fair }, true),
      });
      el.parentElement!.dataset.theme = theme;
      await expectOneRun(el);
    },
  );

  it("a run breaks at a week's end", async () => {
    const { el } = await mount({
      api: withSpecialDays({
        "2026-12-19": fair,
        "2026-12-20": fair,
        "2026-12-21": fair,
        "2026-12-22": fair,
      }),
    });
    expect(run(el, "2026-12-20").right).toBeLessThanOrEqual(
      day(el, "2026-12-20").getBoundingClientRect().right + 0.5,
    );
    expect(run(el, "2026-12-21").left).toBeGreaterThanOrEqual(
      day(el, "2026-12-21").getBoundingClientRect().left - 0.5,
    );
  });

  it("two special days on neighbouring dates are two runs", async () => {
    const { el } = await mount({
      api: withSpecialDays({
        "2026-12-24": { id: "sd-eve", name: "Christmas Eve" },
        "2026-12-25": { id: "sd-xmas", name: "Christmas Day" },
      }),
    });
    expect(run(el, "2026-12-25").left - run(el, "2026-12-24").right).toBeGreaterThanOrEqual(1);
  });

  it("at a phone's width the run still joins its dates", async () => {
    await useViewport(390, 844);
    const { el } = await mount({ api: fairDays });
    expect(window.innerWidth).toBe(390);
    await expectOneRun(el);
    const { el: wide } = await mount({ api: fairDays, width: "1280px" });
    const gap = (view: StaffingMonthView) =>
      cell(view, "2026-12-16").getBoundingClientRect().left -
      cell(view, "2026-12-15").getBoundingClientRect().right;
    expect(gap(el)).toBeCloseTo(gap(wide) / 2, 1);
  });

  it("a day of no special day keeps its season's line", async () => {
    const { el } = await mount({ api: fairDays });
    const blue = probe(el, "var(--wt-color-station-blue-dot)");
    expect(getComputedStyle(day(el, "2026-12-23")).borderTopColor).toBe(blue);
    expect(runs(el, "2026-12-23")).toHaveLength(0);
  });
});

function weeksWithRotas() {
  return fakeApi(async (month) => {
    const read = staffingMonth(month);
    read.weekStatus = { "2026-11-30": "published", "2026-12-07": "draft", "2026-12-14": "draft" };
    read.weeksChangedSincePublished = ["2026-12-14"];
    read.days.find((day) => day.date === "2026-12-01")!.areas[0]!.unfilled = 0;
    return read;
  }).api;
}

it("labels only weeks with rotas and explains the draft over a published week in both views", async () => {
  const { el } = await mount({ api: weeksWithRotas(), canOpenRota: true, width: "390px" });
  const badges = [...root(el).querySelectorAll("tbody wt-lozenge")];
  expect(
    badges.map((b) => [
      b.textContent?.trim(),
      b.getAttribute("tone"),
      b.closest("tr")!.nextElementSibling!.firstElementChild!.getAttribute("data-date"),
    ]),
  ).toEqual([
    ["Published", "success", "2026-11-30"],
    ["Draft", "neutral", "2026-12-07"],
    ["Draft", "neutral", "2026-12-14"],
  ]);
  expect(badges[1]!.closest("tr")!.textContent).not.toContain("Staff still see");
  expect(badges[2]!.closest("tr")!.textContent).toContain("Staff still see the published week");
  expect(el.scrollWidth).toBeLessThanOrEqual(390);
  expect((await openBox(el, "2026-12-15")).detailLine).toBe("Staff still see the published week");
});

it("keeps week status out of the calendar and day box without Rota access", async () => {
  const { el } = await mount({ api: weeksWithRotas() });
  expect(root(el).querySelector("tbody wt-lozenge")).toBeNull();
  expect((await openBox(el, "2026-12-15")).detailLine).toBe("");
});

it("omits zero unfilled in the day and its box", async () => {
  const { el } = await mount({ api: weeksWithRotas(), canOpenRota: true });
  expect(cell(el, "2026-12-01").textContent).not.toContain("0 unfilled");
  expect((await openBox(el, "2026-12-01")).rows[0]!.text).toBe("6");
});
