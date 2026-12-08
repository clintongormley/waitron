import { render } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { setLocale } from "../i18n/t.js";
import { oldBoxProblem, oldBoxQuestion } from "./old-box-question.js";

const hosts: HTMLElement[] = [];

function mount(opts: Partial<Parameters<typeof oldBoxQuestion>[0]> = {}): HTMLElement {
  const host = document.createElement("div");
  document.body.appendChild(host);
  hosts.push(host);
  render(
    oldBoxQuestion({
      liveSince: undefined,
      liveUnknown: true,
      checked: false,
      invalid: true,
      onChange: () => {},
      ...opts,
    }),
    host,
  );
  return host;
}

const text = (node: Element): string => node.textContent!.replace(/\s+/g, " ").trim();

afterEach(() => {
  for (const host of hosts.splice(0)) host.remove();
  setLocale("en-GB");
  vi.useRealTimers();
});

it("asks about the old server in English by default", () => {
  const host = mount();
  expect(text(host.querySelector("[data-test=live-warning]")!)).toBe(
    "Whether the old box is still writing to its backup location could not be checked. If it is still running, two boxes would sell from the same records, and that cannot be undone. Switch it off for good before you go on.",
  );
  expect(text(host.querySelector("label")!)).toBe("The old box is switched off for good.");
  expect(text(host.querySelector("#old-box-gone-error")!)).toBe(oldBoxProblem());
  expect(oldBoxProblem()).toBe("Confirm that the old box is switched off for good.");
});

it("asks about the old server in Spanish", () => {
  setLocale("es-ES");
  const host = mount({ liveSince: "2026-09-29T10:15:00.000Z", liveUnknown: false });
  const warning = text(host.querySelector("[data-test=live-warning]")!);
  expect(
    warning.startsWith(
      "El servidor anterior escribió en su ubicación de la copia de seguridad el ",
    ),
  ).toBe(true);
  expect(warning).toContain("(2026-09-29T10:15:00.000Z).");
  expect(warning).toContain("Apágalo para siempre antes de continuar.");
  expect(text(host.querySelector("label")!)).toBe(
    "El servidor anterior está apagado para siempre.",
  );
  expect(text(host.querySelector("#old-box-gone-error")!)).toBe(
    "Confirma que el servidor anterior está apagado para siempre.",
  );
  expect(oldBoxProblem()).toBe("Confirma que el servidor anterior está apagado para siempre.");
});

it("writes the time the old server wrote in the wizard's language", () => {
  const iso = new Date(2026, 8, 29, 10, 15).toISOString();
  vi.setSystemTime(new Date(iso));
  setLocale("es-ES");
  const host = mount({ liveSince: iso, liveUnknown: false });
  expect(text(host.querySelector("time")!)).toBe("29 sep 2026 10:15");
});

it.each([
  ["ca-ES", "seva"],
  ["ca-ES-valencia", "seua"],
])("introduces the date with a complete label in %s", (locale, its) => {
  const iso = "2026-12-01T10:00:00.000Z";
  setLocale(locale);
  const host = mount({ liveSince: iso, liveUnknown: false });
  const time = host.querySelector("time")!;
  expect(time.dateTime).toBe(iso);
  expect(text(host.querySelector("[data-test=live-warning]")!)).toContain(
    `Data i hora en què el servidor anterior va escriure dades a la ${its} ubicació de la còpia de seguretat: ${text(time)} (${iso}).`,
  );
});

it("shows the server's refusal under the checkbox and points the checkbox at it", () => {
  const host = mount({
    invalid: false,
    refusal: "Your answer about the old box was not accepted.",
  });
  expect(text(host.querySelector("#old-box-gone-error")!)).toBe(
    "Your answer about the old box was not accepted.",
  );
  const box = host.querySelector("[data-test=old-box-gone]")!;
  expect(box.getAttribute("aria-invalid")).toBe("true");
  expect(box.getAttribute("aria-describedby")).toBe("old-box-gone-error");
});

it("says the question is unanswered rather than repeating the server's refusal", () => {
  const host = mount({ invalid: true, refusal: "Your answer about the old box was not accepted." });
  expect(text(host.querySelector("#old-box-gone-error")!)).toBe(oldBoxProblem());
});
