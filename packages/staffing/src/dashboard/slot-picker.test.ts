import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { applyTokens } from "@waitron/ui";
import { setLocale } from "@waitron/dashboard-kit";
import type { LitElement } from "lit";
import { validateRoster } from "@waitron/workforce/roster-validation";
import type { WorkRulesData } from "@waitron/workforce/work-rules";
import { clockChangeWeek, rotaWeek, workRules } from "../testing/rota-fixture.js";
import type { RotaWeek } from "../staffing-types.js";
import type { Slot } from "../slots.js";
import { STAFFING_STRINGS, tf } from "./strings.js";
import { STAFFING_DASHBOARD } from "./index.js";
vi.mock("@waitron/workforce/roster-validation", { spy: true });
void STAFFING_DASHBOARD;
const frames: HTMLElement[] = [];
beforeEach(() => setLocale("en"));
afterEach(() => {
  frames.splice(0).forEach((f) => f.remove());
  setLocale("en");
});
type Picker = LitElement & {
  week: RotaWeek;
  pickedSlot: Slot;
  today?: string;
  around: RotaWeek["shifts"];
  rules: WorkRulesData | null;
  busy: boolean;
  error: string;
};
async function mount() {
  const f = document.createElement("div");
  document.body.append(f);
  applyTokens(f);
  frames.push(f);
  const el = document.createElement("slot-picker") as Picker;
  el.week = rotaWeek();
  el.pickedSlot = el.week.days[4]!.areas[0]!.match.slots[0]!.slot;
  f.append(el);
  await vi.waitFor(() => expect(el.shadowRoot?.querySelector("[data-person=marc]")).toBeTruthy());
  return el;
}
describe("the slot picker", () => {
  it("uses the venue day when showing how much notice a person would get", async () => {
    const el = await mount();
    el.rules = workRules({ noticeDays: 5 });
    el.today = "2026-12-01";
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-person=marc]")!.textContent).toContain(
      "3 days before, if published today",
    );
  });
  it("lists staff-role holders first with leave, overlapping work and week hours, then shows everyone else", async () => {
    const el = await mount();
    const r = el.shadowRoot!;
    expect(
      [...r.querySelectorAll("[data-person]")].map((p) => (p as HTMLElement).dataset.person),
    ).toEqual(["marc", "laia", "joan"]);
    expect(r.querySelector("[data-person=marc]")!.textContent).toContain("free");
    expect(r.querySelector("[data-person=laia]")!.textContent).toContain("on leave");
    expect(r.querySelector("[data-person=joan]")!.textContent).toContain("41 h / 40 h");
    expect(r.querySelector("[data-test=show-everyone]")!.getAttribute("variant")).toBe("link");
    r.querySelector<HTMLElement>("[data-test=show-everyone]")!.click();
    await el.updateComplete;
    expect(
      [...r.querySelectorAll("[data-person]")].map((p) => (p as HTMLElement).dataset.person),
    ).toEqual(["marc", "laia", "joan", "ana", "ibra"]);
  });
  it("shows each listed person only the warnings filling the slot would add, with Everyone too", async () => {
    const el = await mount();
    const late = {
      ...el.week.shifts[0]!,
      shiftId: "late",
      personId: "marc",
      businessDay: "2026-12-03",
      startsAt: "2026-12-03T17:00:00Z",
      endsAt: "2026-12-03T23:00:00Z",
    };
    const early = {
      ...late,
      shiftId: "early",
      startsAt: "2026-12-03T09:00:00Z",
      endsAt: "2026-12-03T12:00:00Z",
    };
    el.week = { ...el.week, shifts: [early, late] };
    const split = {
      allowed: false,
      minPartMinutes: null,
      maxPartMinutes: null,
      minGapMinutes: null,
      maxGapMinutes: null,
    };
    el.rules = workRules({ minRestMinutes: 720, split });
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=show-everyone]")!.click();
    await el.updateComplete;
    const person = (id: string) =>
      el.shadowRoot!.querySelector(`[data-person=${id}]`)!.textContent!;
    expect(person("marc")).toContain("9 h rest before Fri 09:00. Bar: at least 12 h.");
    expect(person("marc")).not.toContain("Split shift.");
    for (const id of ["laia", "joan", "ana", "ibra"]) {
      expect(person(id)).not.toContain("rest before");
      expect(person(id)).not.toContain("Split shift.");
    }
  });
  it("dates the next week’s rest warning when offering a Sunday shift", async () => {
    const el = await mount();
    el.pickedSlot = { ...el.pickedSlot, businessDay: "2026-12-06" };
    el.around = [
      {
        ...el.week.shifts[0]!,
        personId: "marc",
        shiftId: "next",
        businessDay: "2026-12-07",
        startsAt: "2026-12-07T08:00:00Z",
        endsAt: "2026-12-07T16:00:00Z",
      },
    ];
    el.rules = workRules({ minRestMinutes: 1020 });
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-person=marc]")!.textContent).toContain(
      "16 h rest before Mon 7 Dec 09:00.",
    );
  });
  it("warns of one more shift than a contract asks for, and says nothing without a contract", async () => {
    const el = await mount();
    const tuesday = el.week.shifts[0]!;
    el.week = {
      ...el.week,
      shifts: ["marc", "joan"].map((personId) => ({ ...tuesday, shiftId: personId, personId })),
    };
    el.rules = workRules(null, { marc: 480 });
    await el.updateComplete;
    const person = (id: string) =>
      el.shadowRoot!.querySelector(`[data-person=${id}]`)!.textContent!;
    expect(person("marc")).toContain("8 h over. Contract: 8 h.");
    expect(person("joan")).not.toContain("Contract:");
    const warning = el.shadowRoot!.querySelector("[data-person=marc] small:last-child")!;
    const probe = document.createElement("span");
    probe.style.color = "var(--wt-color-danger)";
    frames[0]!.append(probe);
    expect(getComputedStyle(warning).color).toBe(getComputedStyle(probe).color);
  });
  it("warns once above the weekly limit and only about the day within allowed extra hours", async () => {
    const el = await mount();
    el.week = {
      ...el.week,
      shifts: [{ ...el.week.shifts[0]!, personId: "marc" }],
      people: el.week.people.map((p) =>
        p.personId === "marc" ? { ...p, plannedMinutes: 480, contractedMinutes: 480 } : p,
      ),
    };
    const marc = () => el.shadowRoot!.querySelector("[data-person=marc]")!;
    await el.updateComplete;
    expect(marc().querySelector(".over")).toBeNull();
    el.rules = workRules(null, { marc: 480 });
    await el.updateComplete;
    expect(marc().textContent).toContain("8 h over. Contract: 8 h.");
    expect(marc().querySelectorAll(".over")).toHaveLength(1);
    el.rules = workRules({ maxDayMinutes: 420, maxExtraWeekMinutes: 480 }, { marc: 480 });
    await el.updateComplete;
    expect(marc().textContent).toContain("8 h planned on Fri. Bar: at most 7 h.");
    expect(marc().textContent).not.toContain("Contract:");
    expect(marc().querySelectorAll(".over")).toHaveLength(1);
  });
  it("reports actual overlapping shifts, including another area's overnight shift", async () => {
    const el = await mount();
    el.week = {
      ...el.week,
      shifts: [
        ...el.week.shifts,
        {
          ...el.week.shifts[0]!,
          shiftId: "overlap",
          personId: "marc",
          businessDay: "2026-12-03",
          start: 1080,
          end: 1740,
          startsAt: "2026-12-03T23:00:00Z",
          endsAt: "2026-12-04T10:00:00Z",
        },
      ],
    };
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-person=marc]")!.textContent).toContain(
      "working 00:00 (+1)–11:00 (+1)",
    );
  });
  it("dispatches a person choice with detail and keeps a refusal available for retry", async () => {
    const el = await mount();
    const choose = vi.fn();
    el.addEventListener("choose", choose);
    el.shadowRoot!.querySelector<HTMLElement>("[data-person=marc]")!.click();
    expect(choose.mock.calls[0]![0].detail).toEqual({ personId: "marc" });
    el.error = "Could not save";
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(".form-message + .foot")).toBeTruthy();
    expect(el.shadowRoot!.querySelector("[role=alert]")!.textContent).toContain("Could not save");
    expect(el.shadowRoot!.querySelector<HTMLButtonElement>("[data-person=marc]")!.disabled).toBe(
      false,
    );
    el.busy = true;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector<HTMLButtonElement>("[data-person=marc]")!.disabled).toBe(
      true,
    );
  });
  it("only warns for 8 h 15 on top of 8 h when the break counts as work", async () => {
    const el = await mount();
    el.pickedSlot = { ...el.pickedSlot, endsAt: "17:15", end: 675 };
    Object.assign(
      el.week.people.find((p) => p.personId === "marc")!,
      { plannedMinutes: 480, contractedMinutes: 960 },
    );
    for (const counts of [false, true]) {
      el.rules = {
        ...workRules(null, { marc: 960 }),
        breakRule: { minutes: 15, overMinutes: 480, counts },
      };
      await el.updateComplete;
      const marc = el.shadowRoot!.querySelector("[data-person=marc]")!;
      expect(marc.querySelector(".over")?.textContent?.trim()).toBe(
        counts ? "15 min over. Contract: 16 h." : undefined,
      );
    }
  });
  it("offers a shift without a contract-hours warning for casual staff", async () => {
    const el = await mount();
    el.week.people.find((p) => p.personId === "marc")!.contractedMinutes = 0;
    el.rules = workRules(null, { marc: 0 });
    await el.updateComplete;
    const person = el.shadowRoot!.querySelector("[data-person=marc]")!;
    expect(person.querySelector(".over")).toBeNull();
  });
  it("says when the slot would take someone over their contract", async () => {
    const el = await mount();
    el.week = {
      ...el.week,
      people: el.week.people.map((p) =>
        p.personId === "laia" ? { ...p, plannedMinutes: 480, contractedMinutes: 780 } : p,
      ),
    };
    await el.updateComplete;
    el.rules = workRules(null, { laia: 780, marc: 2400 });
    await el.updateComplete;
    const r = el.shadowRoot!;
    const over = r.querySelector("[data-person=laia] .over")!;
    expect(over.textContent!.trim()).toBe("3 h over. Contract: 13 h.");
    const painted = getComputedStyle(over).color;
    const probe = document.createElement("span");
    probe.style.color = "var(--wt-color-danger)";
    frames[0]!.append(probe);
    expect(painted).toBe(getComputedStyle(probe).color);
    el.pickedSlot = { ...el.pickedSlot, end: el.pickedSlot.start + 60, endsAt: "10:00" };
    await el.updateComplete;
    expect(r.querySelector("[data-person=marc]")!.textContent).toContain("39 h / 40 h");
    expect(r.querySelector("[data-person=marc] .over")).toBeNull();
    expect(r.querySelector("[data-person=laia] .over")).toBeNull();
    setLocale("es");
    el.pickedSlot = { ...el.pickedSlot, end: el.pickedSlot.start + 480, endsAt: "17:00" };
    await el.updateComplete;
    expect(r.querySelector("[data-person=laia] .over")!.textContent!.trim()).toBe(
      tf("staffing.breach.contract", { over: "3 h", contract: "13 h" }, "es"),
    );
  });
  it("counts a night slot across the autumn clock change as the nine hours it lasts", async () => {
    const el = await mount();
    const { week, slot } = clockChangeWeek("autumn");
    el.rules = workRules(null, { laia: 960 });
    el.week = week;
    el.pickedSlot = slot;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-person=laia] .over")!.textContent!.trim()).toBe(
      "1 h over. Contract: 16 h.",
    );
  });
  it("counts a night slot across the spring clock change as the seven hours it lasts", async () => {
    const el = await mount();
    const { week, slot } = clockChangeWeek("spring");
    el.rules = workRules(null, { laia: 900 });
    Object.assign(
      week.people.find((p) => p.personId === "laia")!,
      { plannedMinutes: 480, contractedMinutes: 900 },
    );
    el.week = week;
    el.pickedSlot = slot;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-person=laia]")!.textContent).toContain("8 h / 15 h");
    expect(el.shadowRoot!.querySelector("[data-person=laia] .over")).toBeNull();
  });
  it("names just the area and shows hours and minutes", async () => {
    const el = await mount();
    expect(el.shadowRoot!.querySelector("[data-test=picker-sub]")!.textContent!.trim()).toBe(
      "Kitchen",
    );
    setLocale("es");
    el.requestUpdate();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-test=picker-sub]")!.textContent!.trim()).toBe(
      "Kitchen",
    );
  });
  it("shows a part hour in minutes", async () => {
    const el = await mount();
    el.week.people.find((p) => p.personId === "marc")!.plannedMinutes = 990;
    setLocale("es");
    el.requestUpdate();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-person=marc]")!.textContent).toContain(
      "16 h 30 min / 40 h",
    );
    const marc = el.week.people.find((p) => p.personId === "marc")!;
    marc.contractedMinutes = null;
    el.requestUpdate();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-person=marc] small")!.textContent!.trim()).toMatch(
      /16 h 30 min$/,
    );
    marc.contractedMinutes = 1200 + 15;
    el.rules = workRules(null, { marc: 1215 });
    el.week.shifts.push({
      ...el.week.shifts[0]!,
      personId: "marc",
      endsAt: "2026-12-01T16:30:00Z",
    });
    el.requestUpdate();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-person=marc]")!.textContent).toContain(
      "16 h 30 min / 20 h 15 min",
    );
    expect(el.shadowRoot!.querySelector("[data-person=marc] .over")!.textContent).toContain(
      "20 h 15 min",
    );
  });
  it("shows the Cancel button only when requested", async () => {
    const el = (await mount()) as Picker & { showCancel: boolean };
    const buttons = () =>
      [...el.shadowRoot!.querySelectorAll("wt-button")].map((b) => b.textContent!.trim());
    expect(buttons()).toEqual(["Everyone"]);
    expect(el.shadowRoot!.textContent).not.toContain("Close");
    const close = vi.fn();
    el.addEventListener("close-picker", close);
    el.showCancel = true;
    await el.updateComplete;
    expect(buttons()).toEqual(["Everyone", "Cancel"]);
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=cancel]")!.click();
    expect(close).toHaveBeenCalledTimes(1);
  });
  it("in Spanish, an empty role names the team only on the Everyone button", async () => {
    setLocale("es");
    const f = document.createElement("div");
    document.body.append(f);
    applyTokens(f);
    frames.push(f);
    const el = document.createElement("slot-picker") as Picker;
    el.week = rotaWeek();
    el.pickedSlot = el.week.days[4]!.areas[0]!.match.slots[0]!.slot;
    const role = el.week.staffRoles.find((r) => r.id === el.pickedSlot!.staffRoleId)!;
    role.holderIds = [];
    for (const p of el.week.people) p.staffRoleIds = p.staffRoleIds.filter((id) => id !== role.id);
    f.append(el);
    const nobody = () =>
      [...(el.shadowRoot?.querySelectorAll("p") ?? [])].find((p) =>
        p.textContent!.includes("Nadie tiene este rol de personal."),
      );
    await vi.waitFor(() => expect(nobody()).toBeTruthy());
    expect(getComputedStyle(nobody()!).textAlign).toBe("center");
    expect(nobody()!.textContent!.trim()).toBe("Nadie tiene este rol de personal.");
    expect(el.shadowRoot!.querySelector("[data-test=show-everyone]")?.textContent).toContain(
      "todo el equipo",
    );
    expect(el.shadowRoot!.textContent).not.toContain("todo el mundo");
  });
  it("shows the same chooser in Spanish", async () => {
    setLocale("es");
    const el = await mount();
    expect(el.shadowRoot!.textContent).toContain("Mostrar a todo el equipo");
    expect(el.shadowRoot!.textContent).toContain(STAFFING_STRINGS.es["staffing.rota.leave"]);
  });
  it("checks the unchanged week once per redraw, then once for each person listed", async () => {
    const el = await mount();
    el.rules = workRules();
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=show-everyone]")!.click();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelectorAll("[data-person]")).toHaveLength(5);
    vi.mocked(validateRoster).mockClear();
    el.requestUpdate();
    await el.updateComplete;
    expect(
      vi.mocked(validateRoster).mock.calls.map(([shifts]) => shifts === el.week.shifts),
    ).toEqual([true, false, false, false, false, false]);
    for (const [shifts] of vi.mocked(validateRoster).mock.calls.slice(1))
      expect(new Set(shifts.map((shift) => shift.personId)).size).toBe(1);
  });
});

describe.each(["light", "dark"] as const)("the slot picker's busy people (%s)", (theme) => {
  it("draws a person working at that time or on leave muted on a sunken fill, still choosable; a free person is not", async () => {
    const el = await mount();
    frames[0]!.setAttribute("data-theme", theme);
    el.week = {
      ...el.week,
      shifts: [
        ...el.week.shifts,
        {
          ...el.week.shifts[0]!,
          shiftId: "joan-friday",
          personId: "joan",
          businessDay: "2026-12-04",
          startsAt: "2026-12-04T08:00:00Z",
          endsAt: "2026-12-04T12:00:00Z",
        },
      ],
    };
    await el.updateComplete;
    const token = (name: string, property: "color" | "background-color") => {
      const probe = document.createElement("span");
      probe.style.setProperty(property, `var(${name})`);
      frames[0]!.append(probe);
      return getComputedStyle(probe).getPropertyValue(property);
    };
    const person = (id: string) =>
      el.shadowRoot!.querySelector<HTMLButtonElement>(`[data-person=${id}]`)!;
    const style = (id: string) => getComputedStyle(person(id));
    const nameColour = (id: string) => getComputedStyle(person(id).querySelector("strong")!).color;
    expect(person("joan").textContent).toContain("working");
    expect(person("laia").textContent).toContain("on leave");
    expect(person("marc").textContent).toContain("free");
    const muted = token("--wt-color-text-muted", "color");
    for (const id of ["joan", "laia"]) {
      expect(nameColour(id)).toBe(muted);
      expect(style(id).backgroundColor).toBe(token("--wt-color-bg", "background-color"));
      expect(person(id).disabled).toBe(false);
    }
    expect(nameColour("marc")).toBe(token("--wt-color-text", "color"));
    expect(style("marc").backgroundColor).toBe(token("--wt-color-surface", "background-color"));
    expect(style("marc").backgroundColor).not.toBe(style("joan").backgroundColor);
    const choose = vi.fn();
    el.addEventListener("choose", choose);
    person("joan").click();
    expect(choose.mock.calls[0]![0].detail).toEqual({ personId: "joan" });
  });
});

describe("the slot picker before and during a fill", () => {
  it("draws nothing until it has a week and a slot", async () => {
    const el = document.createElement("slot-picker") as Picker;
    document.body.append(el);
    frames.push(el);
    await el.updateComplete;
    expect(el.shadowRoot!.children).toHaveLength(0);
    el.week = rotaWeek();
    await el.updateComplete;
    expect(el.shadowRoot!.children).toHaveLength(0);
  });
  it("sends no choice for a press while a fill is in flight", async () => {
    const el = await mount();
    const choose = vi.fn();
    el.addEventListener("choose", choose);
    el.busy = true;
    await el.updateComplete;
    const marc = el.shadowRoot!.querySelector<HTMLButtonElement>("[data-person=marc]")!;
    marc.disabled = false;
    marc.click();
    expect(choose).not.toHaveBeenCalled();
  });
});

it("names both weeks when Sunday costs both weeks their 36 hours", async () => {
  const picker = await mount();
  const week = rotaWeek();
  const slot = {
    ...picker.pickedSlot,
    staffRoleId: "head",
    businessDay: "2026-12-06",
    startsAt: "20:00",
    endsAt: "04:00",
    start: 840,
    end: 1320,
  };
  const dates = [
    "2026-11-29",
    "2026-11-30",
    ...Array.from({ length: 14 }, (_, i) => "2026-12-" + String(i + 1).padStart(2, "0")),
  ];
  const shifts = dates
    .filter((day) => day !== "2026-12-06" && day !== "2026-12-07")
    .map((day) => ({
      ...rotaWeek().shifts[0]!,
      personId: "ana",
      businessDay: day,
      shiftId: day,
      startsAt: day + (day === "2026-12-08" ? "T14:00:00Z" : "T09:00:00Z"),
      endsAt: day + (day === "2026-12-05" ? "T14:00:00Z" : "T17:00:00Z"),
    }));
  week.shifts = shifts.slice(1, 7);
  const around = [shifts[0]!, ...shifts.slice(7)];

  Object.assign(picker, {
    week,
    pickedSlot: slot,
    around,
    rules: workRules({ daysOff: "day_and_half" }),
  });
  await picker.updateComplete;
  const lines = () =>
    [...picker.shadowRoot!.querySelectorAll("[data-person=ana] small")]
      .map((el) => el.textContent?.replaceAll("\u00a0", " "))
      .filter((line) => line?.includes("days off"));
  expect(lines()).toEqual([
    "30 Nov – 6 Dec 2026 · No 1½ days off together. Bar.",
    "7 – 13 Dec 2026 · No 1½ days off together. Bar.",
  ]);

  picker.week = { ...week, shifts: week.shifts.filter((s) => s.businessDay !== "2026-12-02") };
  await picker.updateComplete;
  expect(lines()).toEqual(["7 – 13 Dec 2026 · No 1½ days off together. Bar."]);
  picker.week = week;
  Object.assign(picker, { around: around.filter((s) => s.businessDay !== "2026-12-10") });
  await picker.updateComplete;
  expect(lines()).toEqual(["No 1½ days off together. Bar."]);
});

it("shows rules before preferences, with whole-day matches in grey only on the chosen day", async () => {
  const el = await mount();
  for (const person of el.week.people) person.contractedMinutes = null;
  const rules = workRules(null, {});
  const saturday = {
    personId: "marc",
    weekdays: [6],
    startsAt: null,
    endsAt: null,
    fromDate: "2026-12-05",
    untilDate: "2026-12-05",
  };
  rules.limits = [
    {
      ...saturday,
      id: "timed",
      kind: "prefers",
      startsAt: "06:00",
      endsAt: "05:45",
      personId: "joan",
    },
    {
      ...saturday,
      id: "later",
      kind: "prefers",
      fromDate: "2026-12-06",
      untilDate: null,
      personId: "joan",
    },
    { ...saturday, id: "avoid", kind: "prefers_not" },
    { ...saturday, id: "blocked", kind: "cannot" },
    { ...saturday, id: "yes", kind: "prefers", personId: "laia", fromDate: null },
    {
      ...saturday,
      id: "expired",
      kind: "prefers",
      personId: "joan",
      fromDate: null,
      untilDate: "2026-12-04",
    },
  ];
  el.rules = rules;
  await el.updateComplete;
  const root = el.shadowRoot!;
  expect(root.textContent).not.toContain("Prefers to work");
  el.pickedSlot = { ...el.pickedSlot, businessDay: "2026-12-05" };
  await el.updateComplete;
  const probe = el.parentElement!.appendChild(document.createElement("span"));
  const lines = (id: string) => [...root.querySelectorAll(`[data-person=${id}] small`)].slice(1);
  const colour = (name: string) => {
    probe.style.color = `var(--wt-color-${name})`;
    return getComputedStyle(probe).color;
  };
  expect(lines("marc").map((line) => [line.textContent, getComputedStyle(line).color])).toEqual([
    ["Cannot work on Saturdays.", colour("danger")],
    ["Prefers not to work on Saturdays.", colour("warning")],
  ]);
  expect(lines("laia").map((line) => [line.textContent, getComputedStyle(line).color])).toEqual([
    ["Prefers to work on Saturdays.", colour("text-muted")],
  ]);
  expect(lines("joan").map((line) => line.textContent)).not.toContainEqual(
    expect.stringMatching(/^Prefers to work/),
  );
});
