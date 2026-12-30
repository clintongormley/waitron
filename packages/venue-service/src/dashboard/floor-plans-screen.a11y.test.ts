import { afterEach, describe, expect, test } from "vitest";
import { page } from "vitest/browser";
import { setLocale, type DashboardRequest } from "@waitron/dashboard-kit";
import { cleanup } from "@waitron/ui/src/test-helpers.js";
import { mountThemed, expectNoA11yViolations } from "@waitron/ui/src/a11y-helpers.js";
import { VenueServiceApi } from "./client.js";
import type { FloorPlansScreen } from "./floor-plans-screen.js";
import { casaMarina } from "./floor-plans-fixture.js";
import "./floor-plans-screen.js";

afterEach(() => {
  cleanup();
  setLocale("en");
});

async function mount(state: string, theme: "light" | "dark") {
  await page.viewport(state === "phone" ? 390 : 1200, 900);
  const wrapper = await mountThemed("<div></div>", theme);
  const screen = document.createElement("dashboard-floor-plans-screen") as FloorPlansScreen;
  screen.departmentId = state === "no-table-service" ? "deli" : "restaurant";
  screen.api = new VenueServiceApi((async (path: string) => {
    if (path.endsWith("/table-types"))
      return [{ id: "b", name: "Bench", seats: 4, lostPerSide: 1, tables: 3 }];
    if (state === "loading") return new Promise<never>(() => {});
    if (state === "load-failed") throw new Error("offline");
    if (state === "empty") return { departments: [] };
    const model = casaMarina();
    if (state === "no-table-service") model.departments[2]!.zones = [];
    return model;
  }) as DashboardRequest);
  screen.readOnly = state === "viewer";
  wrapper.append(screen);
  const done =
    {
      "load-failed": "[data-test=read-error]",
      empty: "[data-test=no-departments]",
      loading: "wt-placeholder",
      phone: "wt-data-table[phone-rows]",
      "no-table-service": 'a[href="/venue-operations/department/deli"]',
    }[state] ?? "table";
  await expect.poll(() => screen.shadowRoot!.querySelector(done)).not.toBeNull();
  await screen.updateComplete;
  if (state === "phone") {
    const table = screen.shadowRoot!.querySelector("wt-data-table[phone-rows]")!;
    table.shadowRoot!.querySelector<HTMLElement>('wt-button[aria-description="Dinner"]')!.click();
    await expect.poll(() => table.shadowRoot!.querySelector('tr[aria-level="2"]')).not.toBeNull();
  }
  if (state === "confirmation") {
    screen.shadowRoot!.querySelector<HTMLElement>("[data-test=make-default-set]")!.click();
    await expect
      .element(page.getByRole("dialog", { name: "Make Dinner the default?" }))
      .toBeVisible();
  }
  return wrapper;
}

describe.each(["light", "dark"] as const)("Floor plans (%s)", (theme) => {
  test.each([
    "list",
    "viewer",
    "empty",
    "load-failed",
    "loading",
    "phone",
    "confirmation",
    "no-table-service",
    "spanish",
  ])("%s", async (state) => {
    if (state === "spanish") setLocale("es");
    const host = await mount(state, theme);
    await expectNoA11yViolations(host);
  });
});
