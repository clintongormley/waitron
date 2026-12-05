import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, mount } from "../test-helpers.js";
import type { WtRelativeTime } from "./wt-relative-time.js";
import "./wt-relative-time.js";

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

// Monday 5 October 2026, 11:49 UTC: 12 h 11 min before midnight in UTC.
const AT = "2026-10-05T11:49:00.000Z";
const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

async function dayOnly(
  elapsed: number,
  { locale = "en-GB", timeZone = "UTC", datetime = AT } = {},
): Promise<WtRelativeTime> {
  const el = (await mount(
    `<wt-relative-time datetime="${datetime}" locale="${locale}" time-zone="${timeZone}" day-only></wt-relative-time>`,
  )) as WtRelativeTime;
  el.now = () => new Date(Date.parse(datetime) + elapsed);
  await el.updateComplete;
  return el;
}

const words = (el: WtRelativeTime) => el.shadowRoot!.querySelector("time")!.textContent!.trim();

describe("day-only", () => {
  test.each([
    ["at once", 0, "Now", "Ahora", "Ara"],
    ["a second short of a minute", MINUTE - SECOND, "Now", "Ahora", "Ara"],
    ["a minute ahead", -MINUTE, "Now", "Ahora", "Ara"],
    ["a minute", MINUTE, "1 min ago", "hace 1 min", "fa 1 min"],
    ["25 minutes", 25 * MINUTE, "25 min ago", "hace 25 min", "fa 25 min"],
    ["a second short of an hour", HOUR - SECOND, "59 min ago", "hace 59 min", "fa 59 min"],
    ["an hour", HOUR, "1 h ago", "hace 1 h", "fa 1 h"],
    ["3 h 12 min, in whole hours", 3 * HOUR + 12 * MINUTE, "3 h ago", "hace 3 h", "fa 3 h"],
    ["the last minute of the day", 12 * HOUR + 10 * MINUTE, "12 h ago", "hace 12 h", "fa 12 h"],
    ["the next day", 12 * HOUR + 11 * MINUTE, "Yesterday", "Ayer", "Ahir"],
    ["six days", 6 * DAY, "5 Oct", "5 oct", "5 d’oct."],
  ])(
    "%s on reads in English, Spanish and Catalan",
    async (_, elapsed, english, spanish, catalan) => {
      expect(words(await dayOnly(elapsed))).toBe(english);
      expect(words(await dayOnly(elapsed, { locale: "es-ES" }))).toBe(spanish);
      expect(words(await dayOnly(elapsed, { locale: "ca-ES" }))).toBe(catalan);
    },
  );

  test("names yesterday at 23:59 as Yesterday, not as minutes ago", async () => {
    const el = await dayOnly(2 * MINUTE, { datetime: "2026-10-05T23:59:00.000Z" });
    expect(words(el)).toBe("Yesterday");
  });

  test("finds the day in the zone it is given", async () => {
    // Thirteen hours on is 00:49 on 6 October in UTC; in Auckland AT is already 6 October.
    expect(words(await dayOnly(13 * HOUR, { timeZone: "Pacific/Auckland" }))).toBe("13 h ago");
    expect(words(await dayOnly(13 * HOUR, { timeZone: "UTC" }))).toBe("Yesterday");
  });

  test("keeps the exact time behind the words", async () => {
    const el = await dayOnly(6 * DAY);
    expect(el.shadowRoot!.querySelector("[popover]")!.textContent!.trim()).toBe("5 Oct 2026 11:49");
  });

  test("re-reads the words at the next minute and the next hour", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.setSystemTime(Date.parse(AT) + 30 * SECOND);
    const el = (await mount(
      `<wt-relative-time datetime="${AT}" locale="en-GB" time-zone="UTC" day-only></wt-relative-time>`,
    )) as WtRelativeTime;
    expect(words(el)).toBe("Now");
    await vi.advanceTimersByTimeAsync(30 * SECOND - 1);
    await el.updateComplete;
    expect(words(el)).toBe("Now");
    await vi.advanceTimersByTimeAsync(1);
    await el.updateComplete;
    expect(words(el)).toBe("1 min ago");
    await vi.advanceTimersByTimeAsync(58 * MINUTE + 30 * SECOND);
    await el.updateComplete;
    expect(words(el)).toBe("59 min ago");
    await vi.advanceTimersByTimeAsync(30 * SECOND - 1);
    await el.updateComplete;
    expect(words(el)).toBe("59 min ago");
    await vi.advanceTimersByTimeAsync(1);
    await el.updateComplete;
    expect(words(el)).toBe("1 h ago");
    await vi.advanceTimersByTimeAsync(HOUR - 1);
    await el.updateComplete;
    expect(words(el)).toBe("1 h ago");
    await vi.advanceTimersByTimeAsync(1);
    await el.updateComplete;
    expect(words(el)).toBe("2 h ago");
  });

  test("re-reads the words when the clock crosses midnight, before the next minute", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const instant = "2026-10-05T23:30:30.000Z";
    vi.setSystemTime(Date.parse("2026-10-05T23:59:50.000Z"));
    const el = (await mount(
      `<wt-relative-time datetime="${instant}" locale="en-GB" time-zone="UTC" day-only></wt-relative-time>`,
    )) as WtRelativeTime;
    expect(words(el)).toBe("29 min ago");
    await vi.advanceTimersByTimeAsync(10 * SECOND - 1);
    await el.updateComplete;
    expect(words(el)).toBe("29 min ago");
    await vi.advanceTimersByTimeAsync(1);
    await el.updateComplete;
    expect(words(el)).toBe("Yesterday");
    await vi.advanceTimersByTimeAsync(DAY - 1);
    await el.updateComplete;
    expect(words(el)).toBe("Yesterday");
    await vi.advanceTimersByTimeAsync(1);
    await el.updateComplete;
    expect(words(el)).toBe("5 Oct");
  });

  test("re-reads hours at midnight too", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    // Two hours after 21:30 is 23:30; the next hour would be 00:30, after midnight.
    vi.setSystemTime(Date.parse("2026-10-05T23:30:00.000Z"));
    const el = (await mount(
      `<wt-relative-time datetime="2026-10-05T21:30:00.000Z" locale="en-GB" time-zone="UTC" day-only></wt-relative-time>`,
    )) as WtRelativeTime;
    expect(words(el)).toBe("2 h ago");
    await vi.advanceTimersByTimeAsync(30 * MINUTE - 1);
    await el.updateComplete;
    expect(words(el)).toBe("2 h ago");
    await vi.advanceTimersByTimeAsync(1);
    await el.updateComplete;
    expect(words(el)).toBe("Yesterday");
  });
});
