import { afterEach, expect, it, vi } from "vitest";
import { currentLocale, format, localTime, setLocale, subscribeLocale, t } from "./t.js";

vi.mock(import("./strings.js"), async (importOriginal) => {
  const strings = await importOriginal();
  return {
    ...strings,
    catalogues: {
      ...strings.catalogues,
      "ca-ES": {
        "shell.document_title": "Catalan setup title",
        "file_input.choose": "Catalan file label",
      },
      "ca-ES-valencia": { "shell.document_title": "Valencian setup title" },
    },
  };
});

it("uses the Valencian setup wording, then Catalan, then English for each key", () => {
  expect(t("shell.document_title", "ca-ES-valencia")).toBe("Valencian setup title");
  expect(t("shell.document_title", "ca-ES")).toBe("Catalan setup title");
  expect(t("file_input.choose", "ca-ES-valencia")).toBe("Catalan file label");
  expect(t("file_input.replace", "ca-ES-valencia")).toBe("Choose another file");
});

afterEach(() => {
  // The locale is module-level, so a setLocale in one test would leak into the next.
  setLocale("en-GB");
});

it("uses the active locale when none is passed, and setLocale switches it", () => {
  expect(t("shell.document_title")).toBe("Waitron — set up your box");
  setLocale("es-ES");
  expect(currentLocale()).toBe("es-ES");
  expect(t("shell.document_title")).toBe("Waitron — configura tu servidor");
});

it("translates into the locale it is passed, whatever the active one", () => {
  expect(t("shell.document_title", "es-ES")).toBe("Waitron — configura tu servidor");
});

it("falls back to English for a locale it has no catalogue for", () => {
  expect(t("shell.document_title", "fr-FR")).toBe("Waitron — set up your box");
});

it("notifies subscribers on setLocale and stops after unsubscribe", () => {
  let calls = 0;
  const off = subscribeLocale(() => {
    calls += 1;
  });
  setLocale("es-ES");
  expect(calls).toBe(1);
  off();
  setLocale("en-GB");
  expect(calls).toBe(1);
});

it("fills each named placeholder, in the active locale", () => {
  expect(format("connect.waiting.time_left", { minutes: 30 })).toBe("Time left: 30 min");
  setLocale("es-ES");
  expect(format("connect.waiting.time_left", { minutes: 30 })).toBe("Tiempo restante: 30 min");
});

it("inserts a value holding a replacement pattern as written", () => {
  expect(format("shell.bucket.refused_code", { code: "$&x" })).toBe(
    "The copy could not be restored. ($&x) If an earlier restore choice is still saved, it will run when the box starts. Choose another restore to replace it.",
  );
});

it("leaves a placeholder it was given no value for as written", () => {
  expect(format("shell.bucket.refused_code", {})).toBe(
    "The copy could not be restored. ({code}) If an earlier restore choice is still saved, it will run when the box starts. Choose another restore to replace it.",
  );
});

it.each([
  ["en-GB", "Today 13:09"],
  ["es-ES", "Hoy 13:09"],
])("shows a recent Setup timestamp in %s", (locale, label) => {
  setLocale(locale);
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(new Date(2026, 11, 2, 20));
    expect(localTime(new Date(2026, 11, 2, 13, 9).toISOString())).toBe(label);
    expect(localTime("invalid")).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});
