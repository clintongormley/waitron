import { html, render } from "lit";
import { afterEach, describe, expect, it } from "vitest";
import { expectNoA11yViolations, mountThemed } from "./a11y-helpers.js";
import { baseStyles } from "./base-styles.js";
import { progressSteps, progressStepsStyles } from "./progress-steps.js";
import { cleanup, host } from "./test-helpers.js";

afterEach(cleanup);

const words = { done: "Done:", working: "In progress:", waiting: "Not started:" };
const steps = [
  { name: "check", label: "Copy checked", state: "done" },
  { name: "switch", label: "Switching", state: "working" },
  { name: "start", label: "Starting", state: "waiting" },
] as const;

async function drawn(theme?: "light" | "dark") {
  const el = await mountThemed("<div></div>", theme);
  const root = el.attachShadow({ mode: "open" });
  root.adoptedStyleSheets = [baseStyles.styleSheet!, progressStepsStyles.styleSheet!];
  render(html`${progressSteps(steps, words)}`, root);
  return { el, row: (name: string) => root.querySelector(`[data-test=step-${name}]`)! };
}

it("says each step's state in the caller's words, unseen, and marks it for the eye alone", async () => {
  const { row } = await drawn();
  const said = (name: string) =>
    row(name).querySelector(".mark + span")!.textContent!.replace(/\s+/g, " ").trim();
  expect(["check", "switch", "start"].map(said)).toEqual([
    "Done: Copy checked",
    "In progress: Switching",
    "Not started: Starting",
  ]);
  const unseen = row("check").querySelector(".visually-hidden")!.getBoundingClientRect();
  expect([unseen.width, unseen.height]).toEqual([1, 1]);
  const mark = (name: string) => row(name).querySelector(".mark[aria-hidden=true]")!;
  expect(mark("check").textContent!.trim()).toBe("✓");
  expect(mark("switch").querySelector("wt-spinner")).not.toBeNull();
  expect(mark("start").textContent!.trim()).toBe("–");
});

it("paints the tick and a step not started from the tokens", async () => {
  const { el, row } = await drawn();
  el.style.setProperty("--wt-color-success", "rgb(0, 120, 80)");
  el.style.setProperty("--wt-color-text-muted", "rgb(90, 91, 92)");
  expect(getComputedStyle(row("check").querySelector(".mark")!).color).toBe("rgb(0, 120, 80)");
  expect(getComputedStyle(row("start")).color).toBe("rgb(90, 91, 92)");
});

it("centres the spinner on its label's first line", async () => {
  const { row } = await drawn();
  const middle = (selector: string) => {
    const { top, height } = row("switch").querySelector(selector)!.getBoundingClientRect();
    return top + height / 2;
  };
  expect(Math.abs(middle("wt-spinner") - middle(".label"))).toBeLessThanOrEqual(1);
});

describe.each(["light", "dark"] as const)("in %s", (theme) => {
  it("has no accessibility violations", async () => {
    await drawn(theme);
    await expectNoA11yViolations(host);
  });
});
