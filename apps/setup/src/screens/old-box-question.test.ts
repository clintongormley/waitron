import { render } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { localTime, setLocale } from "../i18n/t.js";
import { oldBoxQuestion, oldBoxSentence } from "./old-box-question.js";

const hosts: HTMLElement[] = [];

function drawn(opts: Parameters<typeof oldBoxSentence>[0]): {
  text: string | null;
  time: HTMLTimeElement | null;
} {
  const sentence = oldBoxSentence(opts);
  const host = document.createElement("div");
  document.body.appendChild(host);
  hosts.push(host);
  render(sentence, host);
  return { text: host.textContent, time: host.querySelector("time") };
}

afterEach(() => {
  for (const host of hosts.splice(0)) host.remove();
  setLocale("en-GB");
  vi.useRealTimers();
});

it("names the time in the page's date format, without the ISO time", () => {
  const liveSince = new Date(2026, 11, 12, 20, 14).toISOString();
  const { text: sentence, time } = drawn(liveSince);
  expect(sentence).toBe(
    `A box of this restaurant was still running on ${localTime(liveSince, "absolute")}.`,
  );
  expect(sentence).not.toMatch(/T\d/);
  expect(sentence).toContain("12 Dec 2026 20:14");
  expect(time!.dateTime).toBe(liveSince);
  expect(time!.textContent).toBe("12 Dec 2026 20:14");
});

it("keeps a time it cannot read as the box sent it", () => {
  const { text: sentence, time } = drawn("not a time");
  expect(sentence).toBe("A box of this restaurant was still running on not a time.");
  expect(time).toBeNull();
});

it("names a box of the restaurant in Spanish", () => {
  setLocale("es-ES");
  const liveSince = "2026-09-29T10:15:00.000Z";
  expect(drawn(liveSince).text).toBe(
    `Un servidor de este restaurante seguía en marcha el ${localTime(liveSince, "absolute")}.`,
  );
});

it("writes the time the old server wrote in the wizard's language", () => {
  const iso = new Date(2026, 8, 29, 10, 15).toISOString();
  vi.setSystemTime(new Date(iso));
  setLocale("es-ES");
  expect(drawn(iso).text).toContain("29 sep 2026 10:15.");
});

it.each([
  ["ca-ES", "aquest"],
  ["ca-ES-valencia", "este"],
])("introduces the date with a complete sentence in %s", (locale, restaurant) => {
  const iso = "2026-12-01T10:00:00.000Z";
  setLocale(locale);
  const { text: sentence, time } = drawn(iso);
  expect(sentence).toBe(
    `Un servidor d’${restaurant} restaurant encara funcionava el ${localTime(iso, "absolute")}.`,
  );
  expect(time!.dateTime).toBe(iso);
  expect(time!.textContent).toBe(localTime(iso, "absolute"));
});

it("marks an unanswered replacement tick without a sentence", () => {
  const host = document.createElement("div");
  render(
    oldBoxQuestion({ successorNodeId: null, checked: false, invalid: true, onChange: vi.fn() }),
    host,
  );
  expect(host.querySelector("input")?.getAttribute("aria-invalid")).toBe("true");
  expect(host.querySelector(".error")).toBeNull();
});
