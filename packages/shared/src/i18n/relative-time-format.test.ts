import { afterEach, expect, it, vi } from "vitest";
import { formatRelativeTime } from "./relative-time-format.js";

afterEach(() => vi.unstubAllGlobals());

it("keeps Galician relative day and zero-unit forms when the runtime lacks data", () => {
  const RelativeTimeFormat = class extends Intl.RelativeTimeFormat {
    constructor(locale: string, options: Intl.RelativeTimeFormatOptions) {
      super(locale === "gl-ES" ? "en-GB" : locale, options);
    }

    static override supportedLocalesOf(): string[] {
      return [];
    }
  };
  vi.stubGlobal("Intl", Object.create(Intl, { RelativeTimeFormat: { value: RelativeTimeFormat } }));

  expect.soft(formatRelativeTime(-2, "day", "gl-ES", "auto")).toBe("antonte");
  expect.soft(formatRelativeTime(-1, "day", "gl-ES", "auto")).toBe("onte");
  expect.soft(formatRelativeTime(0, "day", "gl-ES", "auto")).toBe("hoxe");
  expect.soft(formatRelativeTime(1, "day", "gl-ES", "auto")).toBe("mañá");
  expect.soft(formatRelativeTime(2, "day", "gl-ES", "auto")).toBe("pasadomañá");
  expect.soft(formatRelativeTime(0, "hour", "gl-ES", "auto")).toBe("esta hora");
  expect.soft(formatRelativeTime(0, "minute", "gl-ES", "auto")).toBe("este minuto");
  expect.soft(formatRelativeTime(0, "second", "gl-ES", "auto")).toBe("agora");
  expect.soft(formatRelativeTime(-0, "day", "gl-ES")).toBe("hai 0 días");
  expect(formatRelativeTime(1, "minute", "gl-ES", "auto")).toBe("en 1 minuto");
});

it("says hui for today in Valencian and leaves Catalan and other units to the runtime", () => {
  expect.soft(formatRelativeTime(0, "day", "ca-ES-valencia", "auto")).toBe("hui");
  expect.soft(formatRelativeTime(-0, "day", "CA-es-Valencia", "auto")).toBe("hui");
  expect.soft(formatRelativeTime(0, "day", "ca-ES", "auto")).toBe("avui");
  expect
    .soft(formatRelativeTime(0, "day", "ca-ES-valencia"))
    .toBe(new Intl.RelativeTimeFormat("ca-ES-valencia").format(0, "day"));
  expect
    .soft(formatRelativeTime(0, "second", "ca-ES-valencia", "auto"))
    .toBe(new Intl.RelativeTimeFormat("ca-ES-valencia", { numeric: "auto" }).format(0, "second"));
  expect(formatRelativeTime(-1, "day", "ca-ES-valencia", "auto")).toBe("ahir");
});
