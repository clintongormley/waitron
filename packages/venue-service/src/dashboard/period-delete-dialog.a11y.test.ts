import { afterEach, describe, expect, test } from "vitest";
import { page } from "vitest/browser";
import { setLocale } from "@waitron/dashboard-kit";
import { cleanup, host } from "@waitron/ui/src/test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "@waitron/ui/src/a11y-helpers.js";
import type { PeriodDeleteImpact } from "./opening-hours-client.js";
import type { PeriodDeleteDialog } from "./period-delete-dialog.js";
import "./period-delete-dialog.js";

afterEach(() => {
  cleanup();
  setLocale("en");
});

const impactOf = (overrides: Partial<PeriodDeleteImpact> = {}): PeriodDeleteImpact => ({
  seasons: [],
  specialDays: 0,
  routing: { stations: [], noPreparation: false },
  replacements: [
    { id: "p2", name: "Lunch" },
    { id: "p3", name: "Brunch" },
  ],
  clockRevision: 0,
  ...overrides,
});
const painted = impactOf({
  seasons: ["Spring", "Summer", "Autumn", "Winter"],
  specialDays: 2,
  routing: { stations: ["Kitchen"], noPreparation: true },
});
const sharedRoot = (el: PeriodDeleteDialog) =>
  el.shadowRoot!.querySelector("wt-delete-dialog")!.shadowRoot!;
const confirm = (el: PeriodDeleteDialog) =>
  sharedRoot(el).querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=delete-confirm]")!;

async function mount(theme: "light" | "dark") {
  const el = (await mountThemed(
    "<period-delete-dialog></period-delete-dialog>",
    theme,
  )) as PeriodDeleteDialog;
  el.period = { id: "p1", name: "Dinner" };
  el.schedule = { department: "Restaurant", season: "Winter", seasonCount: 4, hours: [] };
  el.open = true;
  return el;
}

describe.each(["light", "dark"] as const)("Period delete dialog (%s)", (theme) => {
  test.each([
    "loading",
    "read-failed",
    "painted",
    "closed",
    "routing",
    "replaced",
    "refused",
    "only-period",
    "nowhere",
  ])("%s", async (state) => {
    const el = await mount(theme);
    if (state === "read-failed") el.readError = "The deletion impact could not be loaded.";
    if (["painted", "closed", "replaced", "refused"].includes(state)) el.impact = painted;
    if (state === "only-period") el.impact = { ...painted, replacements: [] };
    if (state === "routing") el.impact = impactOf({ routing: painted.routing });
    if (state === "nowhere") el.impact = impactOf();
    await el.updateComplete;
    const picker = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>(
      "[name=replacementPeriodId]",
    );
    if (state === "replaced" || state === "refused") {
      picker!.dispatchEvent(
        new CustomEvent("wt-change", { detail: { value: "p2" }, bubbles: true, composed: true }),
      );
      await el.updateComplete;
    }
    if (state === "closed") {
      el.shadowRoot!.querySelector<HTMLInputElement>("#close-hours")!.click();
      await el.updateComplete;
      expect(confirm(el).disabled).toBe(false);
    }
    if (state === "refused") {
      el.refusal = { code: "menu_period.invalid", params: { field: "replacementPeriodId" } };
      await el.updateComplete;
      expect(picker!.error).toBe("The selected period cannot be used.");
    }
    if (state === "loading")
      expect(sharedRoot(el).querySelector("[role=status] wt-spinner")).not.toBeNull();
    if (state === "read-failed")
      expect(sharedRoot(el).querySelector("[data-test=delete-retry]")).not.toBeNull();
    if (state === "painted") {
      expect(picker).not.toBeNull();
      const radios = Array.from(el.shadowRoot!.querySelectorAll("input[type=radio]"));
      expect(radios.map((radio) => radio.getBoundingClientRect().width)).toEqual([20, 20]);
    }
    if (state === "routing" || state === "nowhere" || state === "only-period")
      expect(picker).toBeNull();
    await expectNoA11yViolations(host);
  });
});

describe.each(["en", "es"] as const)("At phone width (%s)", (locale) => {
  test("the Confirm button stays on screen", async () => {
    setLocale(locale);
    await page.viewport(390, 900);
    try {
      const el = await mount("light");
      el.period = { id: "p1", name: "Christmas set menu" };
      el.impact = painted;
      await el.updateComplete;
      await confirm(el).updateComplete;
      const right = confirm(el).getBoundingClientRect().right;
      expect(right).toBeGreaterThan(0);
      expect(right).toBeLessThanOrEqual(document.documentElement.clientWidth);
    } finally {
      await page.viewport(1280, 768);
    }
  });
});
