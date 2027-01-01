import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanupWidgets, mountWidget, pageAt, resetPage } from "../widgets/test-helpers.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import type { MyShift } from "../api/attendance-api.js";
import type { TillClockInScreen } from "./till-clock-in-screen.js";
import "./till-clock-in-screen.js";

afterEach(() => {
  cleanupWidgets();
  vi.useRealTimers();
});

const mount = (props: Partial<TillClockInScreen> = {}) =>
  mountWidget<TillClockInScreen>("till-clock-in-screen", props);
const shift = (id: string, start: Date, end: Date, description: string): MyShift => ({
  id,
  startsAt: start.toISOString(),
  startsOffsetMinutes: -start.getTimezoneOffset() + 30,
  endsAt: end.toISOString(),
  endsOffsetMinutes: -end.getTimezoneOffset(),
  description,
  rosterVersionId: "published",
  plannedMinutes: (end.getTime() - start.getTime()) / 60_000,
});
const at = (day: number, hour: number, minute = 0) => new Date(2026, 10, day, hour, minute);
describe("first-sign-in clock page", () => {
  it("puts the timed primary action and I'm not working in the foot bar and emits one intent each", async () => {
    const locale = currentLocale();
    setLocale("en-GB");
    try {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(at(27, 17, 2));
      const { el } = await mount({ displayName: "Javier Torres" });
      expect(el.shadowRoot!.querySelector("h1")?.textContent?.trim()).toBe("Hello, Javier");
      expect(el.shadowRoot!.textContent).not.toContain("You are not clocked in.");
      expect(el.shadowRoot!.querySelector("wt-initials")).toBeNull();
      const heading = getComputedStyle(el.shadowRoot!.querySelector("h1")!);
      expect(heading.fontSize).toBe("18px");
      const other = el
        .shadowRoot!.querySelector("[slot=link]")!
        .shadowRoot!.querySelector("button")!;
      expect(getComputedStyle(other).fontSize).toBe("16px");
      expect(getComputedStyle(other).color).toBe(heading.color);
      const buttons = [...el.shadowRoot!.querySelectorAll("wt-foot-button-bar wt-button")];
      expect(buttons.map((b) => b.textContent?.trim())).toEqual([
        "Clock in · 17:02",
        "I'm not working",
      ]);
      expect(buttons[1]!.hasAttribute("data-skip-clock-in")).toBe(true);
      expect(buttons[1]!.hasAttribute("data-cancel")).toBe(false);
      expect(buttons[0]!.shadowRoot!.querySelector("button")!.getBoundingClientRect().height).toBe(
        52,
      );
      expect(getComputedStyle(buttons[0]!.shadowRoot!.querySelector("button")!).fontSize).toBe(
        "16px",
      );
      expect(buttons[0]!.getAttribute("variant")).toBe("primary");
      const seen: Event[] = [];
      for (const type of ["clock-in", "skip-clock-in", "cancel-clock-in"])
        el.addEventListener(type, (e) => seen.push(e));
      for (const button of buttons) await userEvent.click(button);
      expect(seen.map((e) => [e.type, e.bubbles, e.composed, (e as CustomEvent).detail])).toEqual([
        ["clock-in", true, true, null],
        ["skip-clock-in", true, true, null],
      ]);
    } finally {
      setLocale(locale);
    }
  });

  it("at 1024 px draws the foot's top line across the screen and centres its buttons at 400 px", async () => {
    await pageAt(1024, 768);
    try {
      const { el } = await mount();
      const screen = el.getBoundingClientRect();
      const bar = el.shadowRoot!.querySelector("wt-foot-button-bar")!.getBoundingClientRect();
      const clockIn = el.shadowRoot!.querySelector("[data-clock-in]")!.getBoundingClientRect();
      expect([bar.left, bar.width]).toEqual([screen.left, screen.width]);
      expect(clockIn.width).toBe(400);
      expect(clockIn.left - bar.left).toBe(bar.right - clockIn.right);
    } finally {
      await resetPage();
    }
  });

  it.each([
    [at(27, 1, 5), "23:30–02:00 (+1) · Bar"],
    [at(27, 12), "17:30–23:30 · Dining room"],
  ])("shows the current or next published shift at %s", async (now, expected) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(now);
    const listMyShifts = vi
      .fn()
      .mockResolvedValue([
        shift("later", at(27, 18), at(27, 23, 45), "Kitchen"),
        shift("first", at(27, 17), at(27, 23, 30), "Dining room"),
        shift("night", at(26, 23), at(27, 2), "Bar"),
      ]);
    const { el } = await mount({ api: { listMyShifts } });
    await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain(expected));
    expect(getComputedStyle(el.shadowRoot!.querySelector("strong")!).fontSize).toBe("16px");
    expect(listMyShifts).toHaveBeenCalledExactlyOnceWith("2026-11-26", "2026-11-28");
  });

  it("shows the break start with its recorded offset and skips the roster read", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-27T20:55:00Z"));
    const listMyShifts = vi.fn().mockResolvedValue([]);
    const { el } = await mount({
      api: { listMyShifts },
      action: "break-end",
      displayName: "Javier Torres",
      breakStart: { eventAt: "2026-11-27T20:30:00Z", offsetMinutes: 60 },
    });
    expect(el.shadowRoot!.querySelector("h1")?.textContent?.trim()).toBe("Welcome back, Javier");
    expect(el.shadowRoot!.textContent).not.toContain("You are on a break.");
    const other = el.shadowRoot!.querySelector("[slot=link]")!.shadowRoot!.querySelector("button")!;
    expect(getComputedStyle(other).fontSize).toBe("16px");
    expect(getComputedStyle(other).color).toBe(
      getComputedStyle(el.shadowRoot!.querySelector("h1")!).color,
    );
    expect(el.shadowRoot!.querySelector("time")?.textContent?.trim()).toBe("21:30");
    expect(el.shadowRoot!.querySelector("strong")?.textContent?.replace(/\s+/gu, " ").trim()).toBe(
      "21:30 · 25 min ago",
    );
    expect(listMyShifts).not.toHaveBeenCalled();
  });

  it("uses the Spanish hour article for a break that began at one", async () => {
    const locale = currentLocale();
    setLocale("es-ES");
    try {
      const { el } = await mount({
        action: "break-end",
        breakStart: { eventAt: "2026-11-27T00:05:00Z", offsetMinutes: 60 },
      });
      expect(el.shadowRoot!.querySelector(".details p")?.textContent).toMatch(/\bla$/u);
    } finally {
      setLocale(locale);
    }
  });

  it("read failure has Retry and usable Not now, while an unknown state cannot submit", async () => {
    const { el } = await mountWidget<TillClockInScreen>("till-clock-in-screen", {
      error: "Cannot read clock",
      readFailure: true,
      canAct: false,
    });
    const button = el.shadowRoot!.querySelector("wt-button[data-clock-in]")!;
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(button.getAttribute("variant")).toBe("secondary");
    expect(
      el.shadowRoot!.querySelector(".first-read-notice [role=alert]")?.textContent?.trim(),
    ).toBe("Cannot read clock");
    expect(el.shadowRoot!.querySelectorAll("[role=alert]")).toHaveLength(1);
    const seen: string[] = [];
    el.addEventListener("retry-clock-read", () => seen.push("retry"));
    el.addEventListener("cancel-clock-in", () => seen.push("cancel"));
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!);
    const notNow = el.shadowRoot!.querySelector<HTMLElement>("[data-cancel]")!;
    expect(notNow.textContent?.trim()).toBe("Not now");
    expect(el.shadowRoot!.querySelector("[data-skip-clock-in]")).toBeNull();
    await userEvent.click(notNow);
    expect(seen).toEqual(["retry", "cancel"]);
  });

  it.each<[string, Partial<TillClockInScreen>]>([
    ["while the clock state is first being read", { reading: true, canAct: false }],
    ["on End break", { action: "break-end", canAct: true }],
    ["for a sign-in the login already recorded", { canAct: true, canSkip: false }],
    [
      "once a read of a known clocked-out state has failed",
      { canAct: true, error: "The clock-in record could not be loaded.", readFailure: true },
    ],
  ])("offers Not now, not I'm not working, %s", async (_, props) => {
    const { el } = await mount(props);
    const link = el.shadowRoot!.querySelector<HTMLElement>("[slot=link]")!;
    expect([link.textContent?.trim(), link.hasAttribute("data-cancel")]).toEqual(["Not now", true]);
    expect(el.shadowRoot!.querySelector("[data-skip-clock-in]")).toBeNull();
    const seen: string[] = [];
    for (const type of ["cancel-clock-in", "skip-clock-in"])
      el.addEventListener(type, () => seen.push(type));
    await userEvent.click(link);
    expect(seen).toEqual(["cancel-clock-in"]);
  });

  it("keeps I'm not working while a known clocked-out state is read again", async () => {
    const { el } = await mount({ reading: true, canAct: true });
    const link = el.shadowRoot!.querySelector<HTMLElement>("[slot=link]")!;
    expect([link.textContent?.trim(), link.hasAttribute("data-skip-clock-in")]).toEqual([
      "I'm not working",
      true,
    ]);
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-clock-in]")!.disabled,
    ).toBe(true);
  });

  it("says I'm not working in Spanish", async () => {
    const locale = currentLocale();
    setLocale("es-ES");
    try {
      const { el } = await mount();
      expect(el.shadowRoot!.querySelector("[data-skip-clock-in]")?.textContent?.trim()).toBe(
        "No estoy trabajando",
      );
    } finally {
      setLocale(locale);
    }
  });

  it("leaves space between the greeting and a failed clock read", async () => {
    const { el } = await mount({
      displayName: "Ana",
      error: "Cannot read clock",
      readFailure: true,
    });
    const greeting = el.shadowRoot!.querySelector("h1")!.getBoundingClientRect();
    const panel = el.shadowRoot!.querySelector("[data-first-read-failed]")!.getBoundingClientRect();
    expect(panel.top - greeting.bottom).toBeGreaterThanOrEqual(12);
  });

  it("only a submitted write disables the foot's link button; a write refusal permits another action", async () => {
    const { el } = await mountWidget<TillClockInScreen>("till-clock-in-screen", { reading: true });
    expect(el.shadowRoot!.querySelector("[slot=link]")!.hasAttribute("disabled")).toBe(false);
    el.reading = false;
    el.busy = true;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[slot=link]")!.hasAttribute("disabled")).toBe(true);
    el.busy = false;
    el.error = "Write refused";
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-clock-in]")!.hasAttribute("disabled")).toBe(false);
    expect(el.shadowRoot!.querySelector("[slot=link]")!.hasAttribute("disabled")).toBe(false);
    expect(el.shadowRoot!.querySelector(".first-read-notice")).toBeNull();
  });
});
