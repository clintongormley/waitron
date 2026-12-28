import { render } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { applyTokens } from "@waitron/ui";
import { localTime, setLocale } from "../i18n/t.js";
import { oldBoxProblem, oldBoxQuestion, oldBoxSentence, oldBoxStyles } from "./old-box-question.js";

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
const label = (host: HTMLElement) => text(host.querySelector("label .name")!).replace(/\*$/, "");

/** The red line's sentence as drawn: its exact text, and the `<time>` inside it, if any. */
function drawn(opts: Parameters<typeof oldBoxSentence>[0]): {
  text: string | null;
  time: HTMLTimeElement | null;
} {
  const sentence = oldBoxSentence(opts);
  if (sentence === null) return { text: null, time: null };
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

it("reads the heading once: no group title repeats it", () => {
  const host = mount();
  const heading = text(host.querySelector("[data-test=old-box-heading]")!);
  expect(heading).toBe("The old box may still be working");
  const legends = [...host.querySelectorAll("legend")].map(text);
  expect(legends).not.toContain(heading);
  expect(legends).not.toContain(label(host));
});

it("asks about the old server in English by default", () => {
  const host = mount();
  expect(text(host.querySelector("[data-test=old-box-heading]")!)).toBe(
    "The old box may still be working",
  );
  expect(label(host)).toBe("The old box is switched off for good.");
  expect(text(host.querySelector("#old-box-gone-error")!)).toBe(oldBoxProblem());
  expect(oldBoxProblem()).toBe("Confirm that the old box is switched off for good.");
  const box = host.querySelector<HTMLInputElement>("[data-test=old-box-gone]")!;
  expect(box.name).toBe("old-server-gone");
  expect(box.required).toBe(true);
  expect(host.querySelector(".required")!.getAttribute("aria-hidden")).toBe("true");
});

it("draws nothing when the box asked nothing", () => {
  const host = mount({ liveUnknown: false });
  expect(host.textContent!.trim()).toBe("");
  expect(oldBoxSentence({ liveSince: undefined, liveUnknown: false })).toBeNull();
});

it.each([
  [
    { liveSince: "2026-12-12T19:14:00.000Z", liveUnknown: false },
    `The box that made this backup was still running on ${localTime("2026-12-12T19:14:00.000Z", "absolute")}.`,
  ],
  [
    { liveSince: undefined, liveUnknown: true },
    "The box could not check whether the old box still writes to its backup location.",
  ],
])("reads heading, then what the box found, then the tick (%o)", (opts, sentence) => {
  const host = mount({ ...opts, invalid: false });
  const block = host.querySelector(".old-box-question")!;
  const parts = [...block.children].map((child) =>
    child.matches("h2")
      ? "heading"
      : child.matches("p[data-test=old-box-reason]")
        ? "reason"
        : child.matches(".tick-list")
          ? "tick"
          : child.localName,
  );
  expect(parts).toEqual(["heading", "reason", "tick"]);
  expect(text(block.querySelector("[data-test=old-box-reason]")!)).toBe(sentence);
  const time = block.querySelector("[data-test=old-box-reason] time");
  expect(time?.getAttribute("datetime") ?? null).toBe(opts.liveSince ?? null);
});

it.each([
  [
    { liveSince: "2026-12-12T19:14:00.000Z", liveUnknown: false },
    `The box that made this backup was still running on ${localTime("2026-12-12T19:14:00.000Z", "absolute")}.`,
  ],
  [
    { liveSince: undefined, liveUnknown: true },
    "The box could not check whether the old box still writes to its backup location.",
  ],
])("the heading is described by what the box found (%o)", async (opts, sentence) => {
  mount({ ...opts, invalid: false });
  await expect
    .element(page.getByRole("heading", { name: "The old box may still be working" }))
    .toHaveAccessibleDescription(sentence);
});

for (const theme of ["light", "dark"] as const) {
  it(`draws what the box found as the red line with the warning triangle (${theme})`, () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    hosts.push(host);
    applyTokens(host);
    host.setAttribute("data-theme", theme);
    const root = host.attachShadow({ mode: "open" });
    root.adoptedStyleSheets = [oldBoxStyles.styleSheet!];
    render(
      oldBoxQuestion({
        liveSince: undefined,
        liveUnknown: true,
        checked: false,
        invalid: false,
        onChange: () => {},
      }),
      root,
    );
    const danger = document.createElement("span");
    danger.style.color = "var(--wt-color-danger)";
    danger.style.fontWeight = "var(--wt-font-weight-bold)";
    root.append(danger);

    const reason = root.querySelector<HTMLElement>("[data-test=old-box-reason]")!;
    const [icon, words] = [...reason.children] as HTMLElement[];
    expect(reason.children).toHaveLength(2);
    expect(
      icon.matches("svg[data-danger-icon]") || icon.querySelector("svg[data-danger-icon]"),
    ).toBeTruthy();
    const svg = icon.matches("svg") ? icon : icon.querySelector("svg")!;
    expect(svg.getAttribute("aria-hidden")).toBe("true");
    const box = svg.getBoundingClientRect();
    expect([box.width, box.height]).toEqual([20, 20]);
    expect(text(words)).toBe(
      "The box could not check whether the old box still writes to its backup location.",
    );
    expect(words.getBoundingClientRect().left - box.right).toBe(8);

    const look = getComputedStyle(words);
    expect(look.color).toBe(getComputedStyle(danger).color);
    expect(getComputedStyle(svg).color).toBe(getComputedStyle(danger).color);
    expect(look.fontWeight).toBe(getComputedStyle(danger).fontWeight);
    expect(Number(look.fontWeight)).toBeGreaterThanOrEqual(600);
    expect(look.fontSize).toBe("16px");
    expect(look.lineHeight).toBe("22px");
    expect(look.textWrap).toContain("pretty");
  });
}

it("names the time in the page's date format, without the ISO time", () => {
  const liveSince = new Date(2026, 11, 12, 20, 14).toISOString();
  const { text: sentence, time } = drawn({ liveSince, liveUnknown: false });
  expect(sentence).toBe(
    `The box that made this backup was still running on ${localTime(liveSince, "absolute")}.`,
  );
  expect(sentence).not.toMatch(/T\d/);
  expect(sentence).toContain("12 Dec 2026 20:14");
  expect(time!.dateTime).toBe(liveSince);
  expect(time!.textContent).toBe("12 Dec 2026 20:14");
});

it("keeps a time it cannot read as the box sent it", () => {
  const { text: sentence, time } = drawn({ liveSince: "not a time", liveUnknown: false });
  expect(sentence).toBe("The box that made this backup was still running on not a time.");
  expect(time).toBeNull();
});

it("says the box could not check", () => {
  expect(drawn({ liveSince: undefined, liveUnknown: true }).text).toBe(
    "The box could not check whether the old box still writes to its backup location.",
  );
});

it("gives the tick its reason and no instruction", async () => {
  const host = mount({ invalid: false, liveSince: "2026-12-12T19:14:00.000Z", liveUnknown: false });
  expect(text(host.querySelector("#old-box-gone-description")!)).toBe(
    "If two boxes sell, it cannot be undone.",
  );
  const row = host.querySelector(".tick-list")!;
  expect(host.textContent).not.toContain("Switch it off for good");
  expect(row.textContent).not.toContain("backup location");
  await expect
    .element(page.getByRole("checkbox", { name: "The old box is switched off for good." }))
    .toHaveAccessibleDescription("If two boxes sell, it cannot be undone.");
  expect(host.querySelector("[data-test=old-box-gone]")!.hasAttribute("aria-invalid")).toBe(false);
});

it("an unanswered question marks the tick invalid with its own line", () => {
  const host = mount({ invalid: true });
  const box = host.querySelector("[data-test=old-box-gone]")!;
  expect(text(host.querySelector("#old-box-gone-error")!)).toBe(
    "Confirm that the old box is switched off for good.",
  );
  expect(box.getAttribute("aria-invalid")).toBe("true");
  expect(box.getAttribute("aria-describedby")).toBe("old-box-gone-description old-box-gone-error");
});

it("reports a tick and an untick", () => {
  const onChange = vi.fn();
  const host = mount({ onChange });
  const box = host.querySelector<HTMLInputElement>("[data-test=old-box-gone]")!;
  box.click();
  expect(onChange).toHaveBeenLastCalledWith(true);
  hosts.splice(0).forEach((h) => h.remove());
  const ticked = mount({ onChange, checked: true });
  const tickedBox = ticked.querySelector<HTMLInputElement>("[data-test=old-box-gone]")!;
  expect(tickedBox.checked).toBe(true);
  tickedBox.click();
  expect(onChange).toHaveBeenLastCalledWith(false);
});

it("asks about the old server in Spanish", () => {
  setLocale("es-ES");
  const liveSince = "2026-09-29T10:15:00.000Z";
  const host = mount({ liveSince, liveUnknown: false });
  expect(text(host.querySelector("[data-test=old-box-heading]")!)).toBe(
    "Puede que el servidor anterior siga funcionando",
  );
  expect(drawn({ liveSince, liveUnknown: false }).text).toBe(
    `El servidor que hizo esta copia seguía en marcha el ${localTime(liveSince, "absolute")}.`,
  );
  expect(drawn({ liveSince: undefined, liveUnknown: true }).text).toBe(
    "El servidor no ha podido comprobar si el anterior sigue escribiendo en su ubicación de la copia de seguridad.",
  );
  expect(label(host)).toBe("El servidor anterior está apagado para siempre.");
  expect(text(host.querySelector("#old-box-gone-description")!)).toBe(
    "Si venden dos servidores, no se puede deshacer.",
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
  expect(drawn({ liveSince: iso, liveUnknown: false }).text).toContain("29 sep 2026 10:15.");
});

it.each([
  ["ca-ES", "seva", "aquesta", "Pot ser que el servidor anterior encara funcioni"],
  ["ca-ES-valencia", "seua", "esta", "Pot ser que el servidor anterior encara funcione"],
])("introduces the date with a complete sentence in %s", (locale, its, thisCopy, heading) => {
  const iso = "2026-12-01T10:00:00.000Z";
  setLocale(locale);
  const host = mount({ liveSince: iso, liveUnknown: false });
  expect(text(host.querySelector("[data-test=old-box-heading]")!)).toBe(heading);
  const { text: sentence, time } = drawn({ liveSince: iso, liveUnknown: false });
  expect(sentence).toBe(
    `El servidor que va fer ${thisCopy} còpia encara funcionava el ${localTime(iso, "absolute")}.`,
  );
  expect(time!.dateTime).toBe(iso);
  expect(time!.textContent).toBe(localTime(iso, "absolute"));
  expect(drawn({ liveSince: undefined, liveUnknown: true }).text).toBe(
    `El servidor no ha pogut comprovar si l’anterior continua escrivint a la ${its} ubicació de la còpia de seguretat.`,
  );
  expect(text(host.querySelector("#old-box-gone-description")!)).toBe(
    "Si venen dos servidors, no es pot desfer.",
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
  expect(box.getAttribute("aria-describedby")).toBe("old-box-gone-description old-box-gone-error");
});

it("says the question is unanswered rather than repeating the server's refusal", () => {
  const host = mount({ invalid: true, refusal: "Your answer about the old box was not accepted." });
  expect(text(host.querySelector("#old-box-gone-error")!)).toBe(oldBoxProblem());
});
