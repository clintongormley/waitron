import { roundedShortfall } from "./i18n/disk-space.js";
import { describe, expect, it } from "vitest";
import { formatBytes } from "./bytes-format.js";

describe("formatBytes", () => {
  it("writes gigabytes to one decimal place in the reader's language", () => {
    expect(formatBytes(1_800_000_000, "es")).toBe("1,8 GB");
    expect(formatBytes(1_800_000_000, "en")).toBe("1.8 GB");
    expect(formatBytes(1_800_000_000, "es-ES")).toBe("1,8 GB");
    expect(formatBytes(1_800_000_000, "eu-ES")).toBe("1,8 GB");
  });

  it("writes megabytes as a whole number", () => {
    expect(formatBytes(950_000_000, "en")).toBe("950 MB");
    expect(formatBytes(1_499_999, "en")).toBe("1 MB");
    expect(formatBytes(0, "en")).toBe("0 MB");
  });

  it("writes a size under half a megabyte in whole kilobytes, at least one", () => {
    expect(formatBytes(4_321, "en")).toBe("4 kB");
    expect(formatBytes(400, "en")).toBe("1 kB");
    expect(formatBytes(1, "es")).toBe("1 kB");
    expect(formatBytes(499_999, "en")).toBe("500 kB");
    expect(formatBytes(500_000, "en")).toBe("1 MB");
    expect(formatBytes(12_345, "es")).toBe("12 kB");
  });

  it("switches to gigabytes once the megabytes round to 1000", () => {
    expect(formatBytes(999_499_999, "en")).toBe("999 MB");
    expect(formatBytes(999_500_000, "en")).toBe("1 GB");
  });

  it("writes Catalan and Valencian in their own number style", () => {
    expect(formatBytes(1_234_567_890, "ca-ES")).toBe("1,2 GB");
    expect(formatBytes(1_234_567_890, "ca-ES-valencia")).toBe("1,2 GB");
    expect(formatBytes(1_234_567_890, "ca")).toBe("1,2 GB");
    expect(formatBytes(4_321, "ca-ES-valencia")).toBe("4 kB");
    expect(formatBytes(950_000_000, "ca-ES")).toBe("950 MB");
  });

  it("writes gigabytes with a Galician decimal comma", () => {
    expect(formatBytes(1_800_000_000, "gl-ES")).toBe("1,8 GB");
  });

  it("writes a language it has no words for as English", () => {
    expect(formatBytes(1_800_000_000, "fr")).toBe("1.8 GB");
  });

  it("writes a dash for anything that is not a byte count", () => {
    for (const value of [null, undefined, -1, NaN, Infinity, "1800000000", {}]) {
      expect(formatBytes(value, "en")).toBe("—");
    }
  });
});

it("reports only a real shortfall hidden by rounding", () => {
  const reason = (free: unknown, needed: unknown) => roundedShortfall("backup", needed, free, "en");
  expect(reason(1_960_000_000, 2e9)).toContain("backup needs (about 2 GB)");
  expect(roundedShortfall("file", 2e9, 1_960_000_000, "es")).toContain("archivo");
  expect(reason(1e9, 2e9)).toBeUndefined();
  expect(reason(2e9, 2e9)).toBeUndefined();
  expect(reason(2e9, 1_960_000_000)).toBeUndefined();
  expect(reason(undefined, 2e9)).toBeUndefined();
  expect(reason(1e9, undefined)).toBeUndefined();
});
