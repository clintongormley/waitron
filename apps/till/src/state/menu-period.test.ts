import { afterEach, describe, expect, it } from "vitest";
import type { MenuState } from "../api/client.js";
import { en, es } from "../i18n/strings.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { menuPeriod } from "./menu-period.js";

type Service = MenuState["service"];

function running(
  name: string,
  endsAt: string,
  nextPeriod: Service["nextPeriod"],
  extra: Partial<Service> = {},
): Service {
  return {
    open: true,
    zoneOpen: true,
    periodName: name,
    periodOccurrenceKey: `${name}-2026-11-30`,
    nextPeriod,
    closedZoneName: null,
    keepOpen: { periodId: name.toLowerCase(), periodName: name, endsAt, running: true },
    ...extra,
  };
}

function between(nextPeriod: Service["nextPeriod"]): Service {
  return {
    open: false,
    zoneOpen: true,
    periodName: null,
    periodOccurrenceKey: null,
    nextPeriod,
    closedZoneName: null,
    keepOpen: null,
  };
}

const previous = currentLocale();
afterEach(() => setLocale(previous));

describe("menuPeriod in English", () => {
  it("names Bar until 13:00 and Lunch straight after it", () => {
    setLocale("en-GB");
    expect(
      menuPeriod(running("Bar", "13:00", { name: "Lunch", startsAt: "13:00", endsAt: "16:30" })),
    ).toEqual({
      now: { label: "Now", name: "Bar", detail: "until 13:00" },
      next: { label: "Next", name: "Lunch", detail: "13:00 to 16:30" },
    });
  });

  it("names Dinner after a gap following Lunch", () => {
    setLocale("en-GB");
    expect(
      menuPeriod(running("Lunch", "16:30", { name: "Dinner", startsAt: "20:00", endsAt: "23:30" })),
    ).toEqual({
      now: { label: "Now", name: "Lunch", detail: "until 16:30" },
      next: { label: "Next", name: "Dinner", detail: "20:00 to 23:30" },
    });
  });

  it("has no Next during the day's last period", () => {
    setLocale("en-GB");
    expect(menuPeriod(running("Dinner", "23:30", null))).toEqual({
      now: { label: "Now", name: "Dinner", detail: "until 23:30" },
      next: null,
    });
  });

  it("says Closed between periods and names the next one", () => {
    setLocale("en-GB");
    expect(menuPeriod(between({ name: "Dinner", startsAt: "20:00", endsAt: "23:30" }))).toEqual({
      now: { label: "Now", name: "Closed", detail: "no period on" },
      next: { label: "Next", name: "Dinner", detail: "20:00 to 23:30" },
    });
  });

  it("says Closed with no Next after the last period", () => {
    setLocale("en-GB");
    expect(menuPeriod(between(null))).toEqual({
      now: { label: "Now", name: "Closed", detail: "no period on" },
      next: null,
    });
  });

  it("says Open with no time and no Next when the box cannot read its clock", () => {
    setLocale("en-GB");
    expect(
      menuPeriod({
        open: true,
        zoneOpen: true,
        periodName: null,
        periodOccurrenceKey: null,
        closedZoneName: null,
        keepOpen: null,
      }),
    ).toEqual({ now: { label: "Now", name: "Open", detail: null }, next: null });
  });

  it("treats a missing next period as none", () => {
    setLocale("en-GB");
    const service = running("Dinner", "23:30", null);
    delete (service as { nextPeriod?: unknown }).nextPeriod;
    expect(menuPeriod(service)!.next).toBeNull();
  });

  it("still names the period when the zone closed during it", () => {
    setLocale("en-GB");
    expect(
      menuPeriod(
        running(
          "Lunch",
          "16:30",
          { name: "Dinner", startsAt: "20:00", endsAt: "23:30" },
          { zoneOpen: false, closedZoneName: "Terrace" },
        ),
      ),
    ).toEqual({
      now: { label: "Now", name: "Lunch", detail: "until 16:30" },
      next: { label: "Next", name: "Dinner", detail: "20:00 to 23:30" },
    });
  });

  it("gives no end while the period's run is not marked running", () => {
    setLocale("en-GB");
    const service = running("Lunch", "16:30", null);
    expect(menuPeriod({ ...service, keepOpen: { ...service.keepOpen!, running: false } })).toEqual({
      now: { label: "Now", name: "Lunch", detail: null },
      next: null,
    });
  });

  it("has nothing to say while the zone's read is still out", () => {
    expect(menuPeriod(null)).toBeNull();
  });
});

describe("menuPeriod in Spanish", () => {
  it("uses the Spanish catalogue's words, which differ from the English", () => {
    setLocale("es-ES");
    const until = es["menu.period_until"].replace("{time}", "13:00");
    const span = es["menu.period_span"].replace("{start}", "13:00").replace("{end}", "16:30");
    expect(
      menuPeriod(running("Bar", "13:00", { name: "Lunch", startsAt: "13:00", endsAt: "16:30" })),
    ).toEqual({
      now: { label: es["menu.period_now"], name: "Bar", detail: until },
      next: { label: es["menu.period_next"], name: "Lunch", detail: span },
    });
    expect(until).not.toBe("until 13:00");
    expect(span).not.toBe("13:00 to 16:30");
    expect(menuPeriod(between(null))!.now).toEqual({
      label: es["menu.period_now"],
      name: es["menu.period_closed"],
      detail: es["menu.period_none"],
    });
    expect(
      menuPeriod({ ...between(null), open: true, periodName: null, nextPeriod: undefined })!.now,
    ).toEqual({ label: es["menu.period_now"], name: es["service.open"], detail: null });
    for (const key of [
      "menu.period_now",
      "menu.period_next",
      "menu.period_closed",
      "menu.period_none",
      "service.open",
    ] as const)
      expect(es[key], key).not.toBe(en[key]);
  });
});
