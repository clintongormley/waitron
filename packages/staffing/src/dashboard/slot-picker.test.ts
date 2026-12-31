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
    expect(person("marc")).toContain("9 h rest; minimum 12 h");
    expect(person("marc")).not.toContain("Split shift not allowed");
    for (const id of ["laia", "joan", "ana", "ibra"]) {
      expect(person(id)).not.toContain("rest; minimum");
      expect(person(id)).not.toContain("Split shift not allowed");
    }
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
    expect(person("marc")).toContain("16 h planned; weekly maximum 8 h");
    expect(person("joan")).not.toContain("planned;");
  });
  it("says once, in red, that the slot goes over the week, and nothing about extra hours allowed", async () => {
    const el = await mount();
    el.week = {
      ...el.week,
      shifts: [{ ...el.week.shifts[0]!, personId: "marc" }],
      people: el.week.people.map((p) =>
        p.personId === "marc" ? { ...p, plannedMinutes: 480, contractedMinutes: 480 } : p,
      ),
    };
    const marc = () => el.shadowRoot!.querySelector("[data-person=marc]")!;
    const red = () => [...marc().querySelectorAll(".over")].map((s) => s.textContent!.trim());
    await el.updateComplete;
    expect(red()).toEqual(["would go over 8 h contract"]);
    el.rules = workRules({ maxDayMinutes: 420, maxExtraWeekMinutes: 0 }, { marc: 480 });
    await el.updateComplete;
    expect(marc().textContent).toContain("daily maximum 7 h");
    expect(red()).toEqual(["16 h planned; weekly maximum 8 h"]);
    expect(marc().querySelector("[data-test=would-go-over]")).toBeNull();
    const probe = document.createElement("span");
    probe.style.color = "var(--wt-color-danger)";
    frames[0]!.append(probe);
    expect(getComputedStyle(marc().querySelector(".over")!).color).toBe(
      getComputedStyle(probe).color,
    );
    el.rules = workRules({ maxDayMinutes: 420, maxExtraWeekMinutes: 480 }, { marc: 480 });
    await el.updateComplete;
    expect(marc().textContent).toContain("daily maximum 7 h");
    expect(marc().textContent).not.toContain("weekly maximum");
    expect(marc().querySelector("[data-test=would-go-over]")).toBeNull();
    expect(red()).toEqual([]);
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
  it("says when the slot would take someone over their contract", async () => {
    const el = await mount();
    el.week = {
      ...el.week,
      people: el.week.people.map((p) =>
        p.personId === "laia" ? { ...p, plannedMinutes: 2100 } : p,
      ),
    };
    await el.updateComplete;
    const r = el.shadowRoot!;
    const over = r.querySelector("[data-person=laia] [data-test=would-go-over]")!;
    expect(over.textContent!.trim()).toBe("would go over 40 h contract");
    const painted = getComputedStyle(over).color;
    const probe = document.createElement("span");
    probe.style.color = "var(--wt-color-danger)";
    frames[0]!.append(probe);
    expect(painted).toBe(getComputedStyle(probe).color);
    el.pickedSlot = { ...el.pickedSlot, end: el.pickedSlot.start + 60, endsAt: "10:00" };
    await el.updateComplete;
    expect(r.querySelector("[data-person=marc]")!.textContent).toContain("39 h / 40 h");
    expect(r.querySelector("[data-person=marc] [data-test=would-go-over]")).toBeNull();
    expect(r.querySelector("[data-person=laia] [data-test=would-go-over]")).toBeNull();
    setLocale("es");
    el.pickedSlot = { ...el.pickedSlot, end: el.pickedSlot.start + 480, endsAt: "17:00" };
    await el.updateComplete;
    expect(
      r.querySelector("[data-person=laia] [data-test=would-go-over]")!.textContent!.trim(),
    ).toBe(tf("staffing.rota.would_go_over", { contract: "40 h" }, "es"));
  });
  it("counts a night slot across the autumn clock change as the nine hours it lasts", async () => {
    const el = await mount();
    const { week, slot } = clockChangeWeek("autumn");
    week.people.find((p) => p.personId === "laia")!.plannedMinutes = 1920;
    el.week = week;
    el.pickedSlot = slot;
    await el.updateComplete;
    expect(
      el
        .shadowRoot!.querySelector("[data-person=laia] [data-test=would-go-over]")!
        .textContent!.trim(),
    ).toBe("would go over 40 h contract");
  });
  it("counts a night slot across the spring clock change as the seven hours it lasts", async () => {
    const el = await mount();
    const { week, slot } = clockChangeWeek("spring");
    week.people.find((p) => p.personId === "laia")!.plannedMinutes = 1980;
    el.week = week;
    el.pickedSlot = slot;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-person=laia]")!.textContent).toContain(
      "33 h / 40 h",
    );
    expect(el.shadowRoot!.querySelector("[data-person=laia] [data-test=would-go-over]")).toBeNull();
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
    el.requestUpdate();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-person=marc]")!.textContent).toContain(
      "16 h 30 min / 20 h 15 min",
    );
    expect(
      el.shadowRoot!.querySelector("[data-person=marc] [data-test=would-go-over]")!.textContent,
    ).toContain("20 h 15 min");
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
