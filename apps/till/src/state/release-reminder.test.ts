import { describe, expect, it } from "vitest";
import {
  fireWarningWords,
  minutesToFire,
  nextCountdownChange,
  reminderDueAt,
} from "./release-reminder.js";
import { es } from "../i18n/strings.js";
import { currentLocale, setLocale } from "../i18n/t.js";

describe("fireWarningWords", () => {
  it.each([
    ["en", "Mains", "Fire the mains"],
    ["en", "BBQ", "Fire the BBQ"],
    ["es", "Platos principales", es["floor.fire_named"].replace("{course}", "platos principales")],
    ["en", undefined, "Time to fire"],
    ["es", undefined, es["floor.fire_due"]],
  ])("uses the configured course and the words for %s", (locale, courseName, expected) => {
    const before = currentLocale();
    try {
      setLocale(locale);
      expect(fireWarningWords({ groupId: "g-1", dueAt: null, courseName })).toBe(expected);
    } finally {
      setLocale(before);
    }
  });
});

describe("reminderDueAt", () => {
  it("reads a reminder whose time cannot be read as never due", () => {
    expect(reminderDueAt({ groupId: "g-1", dueAt: "not a time" })).toBe(Number.POSITIVE_INFINITY);
  });

  it("reads a readable time as the moment it names", () => {
    expect(reminderDueAt({ groupId: "g-1", dueAt: "2026-10-03T12:00:00.000Z" })).toBe(
      Date.UTC(2026, 9, 3, 12),
    );
  });
});

const D = Date.UTC(2026, 9, 20, 20);

describe("minutesToFire", () => {
  it("rounds the time left up to whole minutes", () => {
    expect(minutesToFire(D, D - 240_000)).toBe(4);
    expect(minutesToFire(D, D - 240_001)).toBe(5);
    expect(minutesToFire(D, D - 241_000)).toBe(5);
    expect(minutesToFire(D, D - 239_999)).toBe(4);
  });

  it("reads the last minute as one minute", () => {
    expect(minutesToFire(D, D - 60_000)).toBe(1);
    expect(minutesToFire(D, D - 1)).toBe(1);
  });
});

describe("nextCountdownChange", () => {
  it("is the moment the shown minutes next drop", () => {
    expect(nextCountdownChange(D, D - 240_001)).toBe(D - 240_000);
    expect(nextCountdownChange(D, D - 240_000)).toBe(D - 180_000);
  });

  it("is the due time itself in the last minute", () => {
    expect(nextCountdownChange(D, D - 30_000)).toBe(D);
  });
});
