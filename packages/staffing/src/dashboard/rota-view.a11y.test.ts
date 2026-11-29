import type { RosterBreach, WorkTimeRuleset } from "@waitron/workforce/roster-validation";
import { afterEach, describe, expect, onTestFinished, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { setLocale } from "@waitron/dashboard-kit";
import { cleanup, host } from "@waitron/ui/src/test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "@waitron/ui/src/a11y-helpers.js";
import { rotaApi, rotaWeek } from "../testing/rota-fixture.js";
import { RotaView } from "./rota-view.js";

const breach: RosterBreach = {
  kind: "rest_too_short",
  personId: "ana",
  previousShiftId: "previous",
  shiftId: "filled",
  restMinutes: 540,
  requiredMinutes: 720,
};
const ruleset: WorkTimeRuleset = {
  workingDaysPerWeek: 5,
  overtimeModel: "daily-accrual",
  referencePeriodDays: null,
  compensationWindowDays: null,
  dailyTargetMinutes: null,
  maxWeeklyMinutes: 2400,
  minInterShiftRestMinutes: 720,
  maxOrdinaryDailyMinutes: 540,
  breakThresholdMinutes: 360,
  minBreakMinutes: 15,
  weeklyRestMinutes: 2160,
  annualOvertimeCapHours: 80,
  nightWindowStartMinute: 1320,
  nightWindowEndMinute: 360,
  nightPremiumPct: null,
  splitShiftPremium: null,
  breaksCountAsWorked: false,
};
afterEach(() => {
  cleanup();
  setLocale("en");
});
async function useViewport(width: number, height: number) {
  const before = [innerWidth, innerHeight] as const;
  await page.viewport(width, height);
  await vi.waitFor(() => expect(innerWidth).toBe(width));
  onTestFinished(() => page.viewport(...before));
}
type Phone =
  | "phone area"
  | "phone everyone"
  | "phone closed day"
  | "phone picker sheet"
  | "phone open-slots sheet";
describe.each(["light", "dark"] as const)("Rota accessibility (%s)", (theme) => {
  test.each([
    "draft",
    "published",
    "empty",
    "everyone",
    "loading",
    "error",
    "picker",
    "setup roles",
    "setup holders",
    "setup paint",
    "changing",
    "all-filled",
    "published-all-filled",
    "no-rules",
    "labour-count",
    "cell-add focused",
    "open-slots",
    "unpainted",
    "everyone-empty",
    "phone area",
    "phone everyone",
    "phone closed day",
    "phone picker sheet",
    "phone open-slots sheet",
  ])("%s", async (state) => {
    setLocale("en");
    const phone = state.startsWith("phone");
    if (phone) await useViewport(390, 844);
    await mountThemed("<div></div>", theme);
    if (!phone) host.style.width = "1280px";
    const client = rotaApi(async (week) => {
      if (state === "loading") return new Promise(() => undefined);
      if (state === "error") throw { code: "connection.failed" };
      const read = rotaWeek(week);
      if (state === "empty") read.areas = [];
      if (state === "published" || state === "published-all-filled")
        read.version = { id: "published", status: "published", changedSincePublished: false };
      if (state === "changing")
        read.version = changing
          ? { id: "draft", status: "draft", changedSincePublished: true }
          : { id: "published", status: "published", changedSincePublished: false };
      if (state === "unpainted" || state === "everyone-empty") {
        read.shifts = [];
        for (const day of read.days) {
          day.notInSlot = [];
          for (const a of day.areas) a.match = { slots: [], over: [] };
        }
      }
      if (state.startsWith("setup ")) {
        read.version = null;
        read.shifts = [];
        if (state === "setup roles") read.staffRoles = [];
        if (state === "setup holders")
          read.people.forEach((person) => {
            person.staffRoleIds = [];
          });
        for (const day of read.days) {
          day.notInSlot = [];
          for (const a of day.areas) a.match = { slots: [], over: [] };
        }
      }
      if (state === "all-filled" || state === "published-all-filled")
        for (const day of read.days)
          for (const a of day.areas) {
            a.match.over = [];
            for (const s of a.match.slots)
              s.status = { kind: "filled", shiftId: "filled", outsideRole: false };
          }
      return read;
    });
    let changing = false;
    const original = client.request.getMockImplementation()!;
    client.request.mockImplementation((async (path: string, method: string, body: unknown) => {
      if (path.includes("/roster/breaches?") && state === "labour-count")
        return { breaches: [breach], ruleset };
      if (path.endsWith("/change-week"))
        return { versionId: "draft", openSwaps: [{ swapId: "s1", fromShiftId: "filled" }] };
      return original(path, method, body);
    }) as unknown as typeof original);
    const el = new RotaView();
    el.api = client.api;
    el.week = "2026-11-30";
    el.canWrite = true;
    el.open = () => undefined;
    if (
      state === "everyone" ||
      state === "open-slots" ||
      state === "everyone-empty" ||
      state === "phone everyone" ||
      state === "phone open-slots sheet"
    )
      el.params = { area: "everyone" };
    if (state === "draft" || state === "unpainted") el.canOpenStaffing = true;
    if (state === "unpainted") el.canWriteStaffing = true;
    if (state.startsWith("setup ")) {
      el.canWriteStaffing = true;
      el.canOpenUsers = true;
      el.openSetupPage = () => undefined;
    }
    host.append(el);
    if (phone) {
      await vi.waitFor(() => expect(el.shadowRoot?.querySelector("rota-day")).toBeTruthy());
      const shown = {
        "phone area": 4,
        "phone everyone": 1,
        "phone closed day": 0,
        "phone picker sheet": 4,
        "phone open-slots sheet": 4,
      }[state as Phone];
      await userEvent.click(
        el.shadowRoot!.querySelectorAll<HTMLElement>("[data-test=strip] button")[shown]!,
      );
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("[data-test=publish-week]")).toBeTruthy(),
      );
      const day = el.shadowRoot!.querySelector<import("lit").LitElement>("rota-day")!;
      await day.updateComplete;
      if (state === "phone area")
        expect(day.shadowRoot!.querySelector("[data-slot=empty]")).toBeTruthy();
      if (state === "phone everyone")
        expect(day.shadowRoot!.querySelector("[data-test=person]")).toBeTruthy();
      if (state === "phone closed day")
        expect(day.shadowRoot!.querySelector("[data-day-head]")!.textContent).toContain("Closed");
      if (state === "phone picker sheet" || state === "phone open-slots sheet") {
        await userEvent.click(
          day.shadowRoot!.querySelector<HTMLElement>(
            state === "phone picker sheet"
              ? "[data-slot=empty]"
              : "[data-person=marc] [data-test=person]",
          )!,
        );
        const popup = el.shadowRoot!.querySelector("rota-popup")!;
        await vi.waitFor(() => {
          expect(
            el.shadowRoot!.querySelector(
              state === "phone picker sheet" ? "slot-picker" : "rota-open-slots",
            ),
          ).toBeTruthy();
          expect(popup.sheet).toBe(true);
          expect(popup.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(true);
        });
      }
    } else if (state === "loading")
      await vi.waitFor(() => expect(el.shadowRoot?.textContent).toContain("Loading rota"));
    else if (state === "error")
      await vi.waitFor(() => expect(el.shadowRoot?.querySelector("[role=alert]")).toBeTruthy());
    else if (state === "empty")
      await vi.waitFor(() => {
        expect(el.shadowRoot?.textContent).toContain("No active areas");
        expect(el.shadowRoot?.querySelector("rota-by-person")).toBeTruthy();
      });
    else if (state === "everyone" || state === "open-slots")
      await vi.waitFor(() => expect(el.shadowRoot?.querySelector("rota-by-person")).toBeTruthy());
    else if (state === "everyone-empty")
      await vi.waitFor(() => {
        expect(el.shadowRoot?.querySelector("rota-by-person")).toBeTruthy();
        expect(el.shadowRoot?.querySelector("[data-test=no-shifts-hint]")).toBeTruthy();
      });
    else if (state === "unpainted")
      await vi.waitFor(() =>
        expect(
          el.shadowRoot?.querySelector("[data-test=unpainted] [data-test=paint]"),
        ).toBeTruthy(),
      );
    else if (state.startsWith("setup "))
      await vi.waitFor(() =>
        expect(
          el.shadowRoot?.querySelector("[data-test=rota-setup-steps] [aria-current=step]"),
        ).toBeTruthy(),
      );
    else await vi.waitFor(() => expect(el.shadowRoot?.querySelector("rota-by-area")).toBeTruthy());
    if (state === "draft")
      expect(el.shadowRoot!.querySelectorAll("[data-test=week] button")).toHaveLength(0);
    if (state === "picker") {
      const area = el.shadowRoot!.querySelector("rota-by-area")!;
      await (area as import("lit").LitElement).updateComplete;
      await userEvent.click(area.shadowRoot!.querySelector<HTMLElement>("[data-slot=empty]")!);
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("slot-picker")).toBeTruthy();
      await vi.waitFor(() =>
        expect(
          el
            .shadowRoot!.querySelector("rota-popup")!
            .shadowRoot!.querySelector("[popover]")!
            .matches(":popover-open"),
        ).toBe(true),
      );
    }
    if (state === "open-slots") {
      const people = el.shadowRoot!.querySelector("rota-by-person")!;
      await (people as import("lit").LitElement).updateComplete;
      await userEvent.click(
        people.shadowRoot!.querySelector<HTMLElement>(
          '[data-person=marc] [data-day="2026-12-04"] [data-test=day-add]',
        )!,
      );
      await vi.waitFor(() => {
        expect(el.shadowRoot!.querySelector("rota-open-slots")).toBeTruthy();
        expect(
          el
            .shadowRoot!.querySelector("rota-popup")!
            .shadowRoot!.querySelector("[popover]")!
            .matches(":popover-open"),
        ).toBe(true);
      });
    }
    if (state === "cell-add focused") {
      const area = el.shadowRoot!.querySelector("rota-by-area")!;
      await (area as import("lit").LitElement).updateComplete;
      area.shadowRoot!.querySelector<HTMLElement>("[data-slot=empty]")!.focus();
      await userEvent.tab();
      expect(area.shadowRoot!.activeElement?.getAttribute("data-test")).toBe("cell-add");
    }
    if (state === "no-rules")
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("[data-test=no-rules]")).toBeTruthy(),
      );
    if (state === "labour-count")
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("[data-test=labour-count]")).toBeTruthy(),
      );
    if (state === "all-filled" || state === "published-all-filled")
      expect(el.shadowRoot!.querySelector("[data-test=summary]")!.textContent).toContain(
        "All slots filled",
      );
    if (state === "changing") {
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("[data-test=change-week]")).toBeTruthy(),
      );
      changing = true;
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=change-week]")!.click();
      await vi.waitFor(() => {
        expect(el.shadowRoot!.querySelector("[data-test=swap-notice]")).toBeTruthy();
        expect(el.shadowRoot!.querySelector("[data-test=still-published]")).toBeTruthy();
      });
    }
    await expectNoA11yViolations(host);
  });
});
