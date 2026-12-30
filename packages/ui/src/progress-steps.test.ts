import { html, render } from "lit";
import { afterEach, expect, it } from "vitest";
import { expectNoA11yViolations, mountThemed } from "./a11y-helpers.js";
import { baseStyles } from "./base-styles.js";
import { progressSteps, progressStepsStyles } from "./progress-steps.js";
import { cleanup, host } from "./test-helpers.js";

afterEach(cleanup);

const steps = [
  { name: "check", label: "Copy checked", state: "done" },
  { name: "switch", label: "Switching", state: "working" },
  { name: "start", label: "Starting", state: "waiting" },
] as const;

async function drawn(theme?: "light" | "dark", locale = "en-GB") {
  const el = await mountThemed("<div></div>", theme);
  const root = el.attachShadow({ mode: "open" });
  root.adoptedStyleSheets = [baseStyles.styleSheet!, progressStepsStyles.styleSheet!];
  render(html`${progressSteps(steps, locale)}`, root);
  return { el, row: (name: string) => root.querySelector(`[data-test=step-${name}]`)! };
}

it.each([
  ["en-GB", "Done:", "In progress:", "Not started:"],
  ["es-ES", "Hecho:", "En curso:", "Pendiente:"],
  ["ca-ES", "Fet:", "En curs:", "Pendent:"],
  ["ca-ES-valencia", "Fet:", "En curs:", "Pendent:"],
  ["gl-ES", "Feito:", "En curso:", "Pendente:"],
  ["eu-ES", "Eginda:", "Abian:", "Hasi gabe:"],
])(
  "says each step's state in %s, unseen, and marks it for the eye alone",
  async (locale, ...words) => {
    const { row } = await drawn("light", locale);
    const said = (name: string) =>
      row(name).querySelector(".mark + span")!.textContent!.replace(/\s+/g, " ").trim();
    const labels = steps.map(({ label }, at) => `${words[at]} ${label}`);
    expect(["check", "switch", "start"].map(said)).toEqual(labels);
    const unseen = row("check").querySelector(".visually-hidden")!.getBoundingClientRect();
    expect([unseen.width, unseen.height]).toEqual([1, 1]);
    const mark = (name: string) => row(name).querySelector(".mark[aria-hidden=true]")!;
    expect(mark("check").textContent!.trim()).toBe("✓");
    expect(mark("switch").querySelector("wt-spinner")).not.toBeNull();
    expect(mark("start").textContent!.trim()).toBe("–");
  },
);

it("paints from the tokens, and centres the spinner on its label's first line", async () => {
  const { el, row } = await drawn();
  el.style.setProperty("--wt-color-success", "rgb(0, 120, 80)");
  el.style.setProperty("--wt-color-text-muted", "rgb(90, 91, 92)");
  expect(getComputedStyle(row("check").querySelector(".mark")!).color).toBe("rgb(0, 120, 80)");
  expect(getComputedStyle(row("start")).color).toBe("rgb(90, 91, 92)");
  const middle = (selector: string) => {
    const { top, height } = row("switch").querySelector(selector)!.getBoundingClientRect();
    return top + height / 2;
  };
  expect(Math.abs(middle("wt-spinner") - middle(".label"))).toBeLessThanOrEqual(1);
});

it.each(["light", "dark"] as const)("has no accessibility violations in %s", async (theme) => {
  await drawn(theme);
  await expectNoA11yViolations(host);
});
