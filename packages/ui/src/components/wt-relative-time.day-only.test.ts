import { afterEach, describe, expect, test, vi } from "vitest";
import { commands } from "vitest/browser";
import { cleanup, mount } from "../test-helpers.js";
import { isDayOnlyTime, type WtRelativeTime } from "./wt-relative-time.js";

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
  { locale = "en-GB", timeZone = "UTC", datetime = AT, more = "" } = {},
): Promise<WtRelativeTime> {
  const el = (await mount(
    `<wt-relative-time datetime="${datetime}" locale="${locale}" time-zone="${timeZone}" day-only ${more}></wt-relative-time>`,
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

  test.each([
    ["at once", 0, "en-GB", "now"],
    ["the next day", 12 * HOUR + 11 * MINUTE, "en-GB", "yesterday"],
    ["the next day", 12 * HOUR + 11 * MINUTE, "es-ES", "ayer"],
    ["the next day", 12 * HOUR + 11 * MINUTE, "ca-ES", "ahir"],
    ["at once", 0, "es-ES", "ahora"],
    ["25 minutes", 25 * MINUTE, "en-GB", "25 min ago"],
    ["six days", 6 * DAY, "en-GB", "5 Oct"],
    ["six days", 6 * DAY, "en-US", "5 Oct"],
  ])("mid-sentence, %s on (%i ms) in %s reads %s", async (_, elapsed, locale, expected) => {
    expect(words(await dayOnly(elapsed, { locale, more: "mid-sentence" }))).toBe(expected);
  });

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

  test("names a moment seconds before midnight in its zone as Yesterday, not Now", async () => {
    // Midnight on 6 October in Madrid (UTC+2) is 22:00 UTC; the runner's own zone plays no part.
    const el = await dayOnly(20 * SECOND, {
      datetime: "2026-10-05T21:59:50.000Z",
      timeZone: "Europe/Madrid",
    });
    expect(words(el)).toBe("Yesterday");
  });

  test("re-reads Now at midnight in its zone, before the minute is up", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.setSystemTime(Date.parse("2026-10-05T21:59:50.000Z"));
    const el = (await mount(
      `<wt-relative-time datetime="2026-10-05T21:59:30.000Z" locale="en-GB" time-zone="Europe/Madrid" day-only></wt-relative-time>`,
    )) as WtRelativeTime;
    expect(words(el)).toBe("Now");
    await vi.advanceTimersByTimeAsync(10 * SECOND - 1);
    await el.updateComplete;
    expect(words(el)).toBe("Now");
    await vi.advanceTimersByTimeAsync(1);
    await el.updateComplete;
    expect(words(el)).toBe("Yesterday");
  });

  test("reads a moment just after midnight, and a little ahead of the clock, as Now", async () => {
    // Ten seconds ahead, on the next date in Madrid.
    const el = await dayOnly(-10 * SECOND, {
      datetime: "2026-10-05T22:00:05.000Z",
      timeZone: "Europe/Madrid",
    });
    expect(words(el)).toBe("Now");
  });

  test.each([
    ["English", "en-GB", "24 h ago"],
    ["Spanish", "es-ES", "hace 24 h"],
    ["Catalan", "ca-ES", "fa 24 h"],
  ])(
    "counts the 25th hour of the day the clocks go back in hours, in %s",
    async (_, locale, expected) => {
      // 25 October 2026 in Madrid runs from 22:00 UTC on the 24th to 23:00 UTC on the 25th.
      const el = await dayOnly(24 * HOUR + 30 * MINUTE, {
        datetime: "2026-10-24T22:10:00.000Z",
        timeZone: "Europe/Madrid",
        locale,
      });
      expect(words(el)).toBe(expected);
    },
  );

  test("re-reads at midnight at the end of the day the clocks go back", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.setSystemTime(Date.parse("2026-10-25T22:40:00.000Z"));
    const el = (await mount(
      `<wt-relative-time datetime="2026-10-24T22:10:00.000Z" locale="en-GB" time-zone="Europe/Madrid" day-only></wt-relative-time>`,
    )) as WtRelativeTime;
    expect(words(el)).toBe("24 h ago");
    await vi.advanceTimersByTimeAsync(20 * MINUTE - 1);
    await el.updateComplete;
    expect(words(el)).toBe("24 h ago");
    await vi.advanceTimersByTimeAsync(1);
    await el.updateComplete;
    expect(words(el)).toBe("Yesterday");
  });

  test("re-reads at midnight at the end of the day the clocks go forward", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    // 29 March 2026 in Madrid runs from 23:00 UTC on the 28th to 22:00 UTC on the 29th.
    vi.setSystemTime(Date.parse("2026-03-29T21:50:00.000Z"));
    const el = (await mount(
      `<wt-relative-time datetime="2026-03-28T23:10:00.000Z" locale="en-GB" time-zone="Europe/Madrid" day-only></wt-relative-time>`,
    )) as WtRelativeTime;
    expect(words(el)).toBe("22 h ago");
    await vi.advanceTimersByTimeAsync(10 * MINUTE - 1);
    await el.updateComplete;
    expect(words(el)).toBe("22 h ago");
    await vi.advanceTimersByTimeAsync(1);
    await el.updateComplete;
    expect(words(el)).toBe("Yesterday");
  });

  test("adds the year once the new year starts in its zone", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    // The new year in Madrid (UTC+1) starts at 23:00 UTC on 31 December.
    vi.setSystemTime(Date.parse("2026-12-31T22:59:59.000Z"));
    const el = (await mount(
      `<wt-relative-time datetime="2026-12-20T12:00:00.000Z" locale="en-GB" time-zone="Europe/Madrid" day-only></wt-relative-time>`,
    )) as WtRelativeTime;
    expect(words(el)).toBe("20 Dec");
    await vi.advanceTimersByTimeAsync(SECOND - 1);
    await el.updateComplete;
    expect(words(el)).toBe("20 Dec");
    await vi.advanceTimersByTimeAsync(1);
    await el.updateComplete;
    expect(words(el)).toBe("20 Dec 2026");
  });

  test("finds the next midnight once a day, not at every re-read", async () => {
    // A pointer left over the clock can open its tooltip and add a second render to the count.
    await commands.parkPointer();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.setSystemTime(Date.parse(AT) + 30 * MINUTE);
    const el = (await mount(
      `<wt-relative-time datetime="${AT}" locale="en-GB" time-zone="UTC" day-only></wt-relative-time>`,
    )) as WtRelativeTime;
    expect(words(el)).toBe("30 min ago");
    const reads = vi.spyOn(Intl.DateTimeFormat.prototype, "formatToParts");
    await vi.advanceTimersByTimeAsync(MINUTE);
    await el.updateComplete;
    expect(words(el)).toBe("31 min ago");
    // A search for midnight reads instants later than now; here, in UTC with AT in the past, a re-read reads none.
    const now = Date.now();
    expect(reads.mock.calls.length).toBeGreaterThan(0);
    expect(reads.mock.calls.filter(([date]) => Number(date) > now)).toEqual([]);
    reads.mockRestore();
  });
});

describe("day-only times it cannot read", () => {
  const drawn = (el: WtRelativeTime) => el.shadowRoot!.querySelector("button, time, [popover]");

  test("reads a moment up to a minute ahead of the clock as Now", async () => {
    const el = await dayOnly(-MINUTE);
    expect(words(el)).toBe("Now");
    expect(isDayOnlyTime(AT, new Date(Date.parse(AT) - MINUTE))).toBe(true);
  });

  test.each([
    ["a millisecond more than a minute ahead", -MINUTE - 1],
    ["29 days ahead", -29 * DAY],
  ])("draws nothing for a moment %s, and says it cannot read it", async (_, elapsed) => {
    const el = await dayOnly(elapsed);
    expect(drawn(el)).toBeNull();
    expect(isDayOnlyTime(AT, new Date(Date.parse(AT) + elapsed))).toBe(false);
  });

  test("draws nothing for a time that does not parse, and says it cannot read it", async () => {
    const el = await dayOnly(0, { datetime: "not a time" });
    expect(drawn(el)).toBeNull();
    expect(isDayOnlyTime("not a time", new Date(Date.parse(AT)))).toBe(false);
  });

  test("reads past moments of every age, and defaults to the current clock", () => {
    expect(isDayOnlyTime(AT, new Date(Date.parse(AT) + 400 * DAY))).toBe(true);
    expect(isDayOnlyTime(new Date(Date.now() + 2 * MINUTE).toISOString())).toBe(false);
    expect(isDayOnlyTime(new Date(Date.now() - 2 * MINUTE).toISOString())).toBe(true);
  });

  test("shows a moment once the clock comes within a minute of it", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.setSystemTime(Date.parse(AT) - 2 * MINUTE);
    const el = (await mount(
      `<wt-relative-time datetime="${AT}" locale="en-GB" time-zone="UTC" day-only></wt-relative-time>`,
    )) as WtRelativeTime;
    expect(drawn(el)).toBeNull();
    await vi.advanceTimersByTimeAsync(MINUTE - 1);
    await el.updateComplete;
    expect(drawn(el)).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    await el.updateComplete;
    expect(words(el)).toBe("Now");
  });
});

describe("day-only re-reads part-way through a minute", () => {
  test("re-reads a count read part-way through a minute as soon as that minute ends", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.setSystemTime(Date.parse(AT) + 5 * MINUTE + 30 * SECOND);
    const el = (await mount(
      `<wt-relative-time datetime="${AT}" locale="en-GB" time-zone="UTC" day-only></wt-relative-time>`,
    )) as WtRelativeTime;
    expect(words(el)).toBe("5 min ago");
    await vi.advanceTimersByTimeAsync(30 * SECOND);
    await el.updateComplete;
    expect(words(el)).toBe("6 min ago");
  });

  test("a count read again in a day's last minute still turns to Yesterday at midnight", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const instant = "2026-10-05T23:57:30.000Z";
    vi.setSystemTime(Date.parse("2026-10-05T23:58:45.000Z"));
    const el = (await mount(
      `<wt-relative-time datetime="${instant}" locale="en-GB" time-zone="UTC" day-only></wt-relative-time>`,
    )) as WtRelativeTime;
    expect(words(el)).toBe("1 min ago");
    await vi.advanceTimersByTimeAsync(45 * SECOND);
    await el.updateComplete;
    expect(words(el)).toBe("2 min ago");
    await vi.advanceTimersByTimeAsync(30 * SECOND);
    await el.updateComplete;
    expect(words(el)).toBe("Yesterday");
  });
});
