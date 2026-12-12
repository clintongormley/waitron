import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { html } from "lit";
import { setLocale } from "@waitron/dashboard-kit";
import { cleanup, host } from "@waitron/ui/src/test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "@waitron/ui/src/a11y-helpers.js";
import type { PrepStation } from "./routing-client.js";
import "./station-table.js";
afterEach(async () => {
  cleanup();
  await page.viewport(viewport.width, viewport.height);
  setLocale("en");
});

const stations = [
  { id: "bar", name: "Bar", colour: "blue", active: true, isDefault: true, waitsForPass: false },
  {
    id: "grill",
    name: "Grill",
    colour: "green",
    active: true,
    isDefault: false,
    waitsForPass: true,
  },
  {
    id: "old",
    name: "Old kitchen",
    colour: "red",
    active: false,
    isDefault: false,
    waitsForPass: false,
  },
] as PrepStation[];

let viewport: { width: number; height: number };
beforeEach(() => {
  viewport = { width: window.innerWidth, height: window.innerHeight };
});

describe.each(["light", "dark"] as const)("station table (%s)", (theme) => {
  it.each([
    ["manager", 1280],
    ["manager", 390],
    ["empty", 1280],
  ] as const)("checks %s at %i px", async (state, width) => {
    await page.viewport(width, 844);
    setLocale("en");
    await mountThemed("<div></div>", theme);
    const el = document.createElement("prep-station-table");
    el.stations = state === "empty" ? [] : stations;
    el.statusNotes = { old: "Switched off" };
    el.actions =
      state === "manager"
        ? Object.fromEntries(
            stations.map((station) => [
              station.id,
              html`<button type="button" aria-label=${`${station.name} actions`}>⋮</button>`,
            ]),
          )
        : {};
    if (state === "manager")
      el.outputs = {
        bar: {
          printedOn: "Epson",
          shownOn: html`<a href="/devices/device/bar">Bar display</a>`,
        },
        grill: { printedOn: "No printer", shownOn: "None" },
        old: { printedOn: "No printer", shownOn: "None" },
      };
    host.append(el);
    await el.updateComplete;
    await new Promise((resolve) => setTimeout(resolve, 0));
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await expect.poll(() => table.hasAttribute("phone-rows")).toBe(width === 390);
    const rows = el
      .shadowRoot!.querySelector("wt-data-table")!
      .shadowRoot!.querySelectorAll("tbody tr");
    expect(rows).toHaveLength(state === "empty" ? 0 : 2);
    const rowText = [...rows].map((row) => row.textContent ?? "");
    expect(rowText.join(" ")).not.toContain("Old kitchen");
    expect(rowText.join(" ")).not.toContain("Switched off");
    if (state !== "empty") {
      expect(rowText[0]).toContain("Bar");
      expect(rowText[1]).toContain("Grill");
      expect(
        rows[1]!.querySelector('[data-test="waits-for-pass-grill"]')?.textContent?.trim(),
      ).toBe("Yes");
    }
    if (state === "manager")
      expect(rows[0]!.querySelector('[data-test="printed-on-bar"]')?.textContent).toBe("Epson");
    await expectNoA11yViolations(host);
  });
});
