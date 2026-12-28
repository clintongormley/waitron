import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { leaveCoordinatorFor, type WtInput } from "@waitron/ui";
import { setLocale, t } from "@waitron/dashboard-kit";
import { cleanupWidgets } from "./widgets/test-helpers.js";
import { deep, mountReceiptApp } from "./testing/department-receipt-app-fixture.js";
import {
  chooseSettingRow,
  searchBox,
  searchResult,
  searchSettings,
  settingChooser,
} from "./testing/setting-search-fixture.js";
const originalViewport: [number, number] = [window.innerWidth, window.innerHeight];
beforeEach(async () => {
  await page.viewport(1280, 800);
});
afterEach(async () => {
  cleanupWidgets();
  setLocale("en-GB");
  vi.restoreAllMocks();
  await page.viewport(...originalViewport);
});
const zones = [
  {
    id: "z1",
    name: "Terrace",
    departmentId: "bar",
    departmentName: "Bar",
    serviceMode: "prepay" as const,
  },
  {
    id: "z2",
    name: "Terrace",
    departmentId: "restaurant",
    departmentName: "Restaurant",
    serviceMode: "prepay" as const,
  },
];
const zoneEditor = (app: Parameters<typeof deep>[0]) =>
  deep(app, "department-zone-rows") as HTMLElementTagNameMap["department-zone-rows"] | null;
it.each(["venue.counter_paid_when", "venue.print_collection_ticket"] as const)(
  "offers a single Counter service result for %s",
  async (key) => {
    const { app } = await mountReceiptApp({ path: "/venue-operations", zones: zones.slice(0, 1) });
    await searchSettings(app, t(key));
    const results = [...app.shadowRoot!.querySelectorAll("[data-search-destination]")].filter(
      (row) => row.textContent?.includes(t(key)),
    );
    expect(results).toHaveLength(1);
    expect(results[0]!.textContent).toContain(t("venue.department_tab.service"));
  },
);
it.each(["en-GB", "es-ES"])("%s Zone name opens its editor", async (locale) => {
  const { app } = await mountReceiptApp({
    locale,
    path: "/venue-operations",
    zones: zones.slice(0, 1),
  });
  await searchSettings(app, t("venue.zone_service"));
  expect(searchResult(app, "venue-service:department:orderStart")?.textContent).toContain(
    t("venue.department_tab.details"),
  );
  await searchSettings(app, t("venue.zone_name"));
  expect(searchResult(app, "venue-service:department:zoneName")).toBeTruthy();
  await userEvent.click(searchResult(app, "venue-service:department:zoneName")!);
  await expect.poll(() => zoneEditor(app.shadowRoot!)?.departmentId).toBe("bar");
  await expect
    .poll(() => zoneEditor(app.shadowRoot!)?.shadowRoot?.querySelector("[name=zoneName]"))
    .toBeTruthy();
  expect(location.pathname).toBe("/venue-operations/department/bar");
  expect(searchBox(app).value).toBe("");
});
it("same-department zone search preserves its edited draft", async () => {
  const { app } = await mountReceiptApp({
    path: "/venue-operations/department/bar",
    zones,
    departments: [
      { id: "bar", name: "Bar" },
      { id: "restaurant", name: "Restaurant" },
    ],
  });
  await expect
    .poll(() => zoneEditor(app.shadowRoot!)?.shadowRoot?.querySelector("[name=zoneName]"))
    .toBeTruthy();
  const name = () =>
    zoneEditor(app.shadowRoot!)!.shadowRoot!.querySelector<WtInput>("[name=zoneName]")!;
  name().dispatchEvent(
    new CustomEvent("wt-change", {
      detail: { value: "Edited terrace" },
      bubbles: true,
      composed: true,
    }),
  );
  await expect.poll(() => leaveCoordinatorFor(app)!.isDirty()).toBe(true);
  await searchSettings(app, "Zone name");
  expect(searchResult(app, "venue-service:department:zoneName")).toBeTruthy();
  searchResult(app, "venue-service:department:zoneName")!.click();
  await expect.poll(() => settingChooser(app)?.querySelector("wt-combobox")).toBeTruthy();
  await chooseSettingRow(app, "bar");
  await userEvent.click(
    settingChooser(app)!.querySelector<HTMLElement>("[data-test=setting-open]")!,
  );
  await expect.poll(() => settingChooser(app)).toBeNull();
  expect(zoneEditor(app.shadowRoot!)?.departmentId).toBe("bar");
  expect(name().value).toBe("Edited terrace");
  expect(leaveCoordinatorFor(app)!.isDirty()).toBe(true);
  expect(app.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  expect(searchBox(app).value).toBe("");
});
