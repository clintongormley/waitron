import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { setLocale, t } from "./i18n/t.js";
import { reader } from "./testing/reader-settings-fixture.js";
import { selectProfileTab } from "./testing/profile-table.js";
import { cleanupWidgets } from "./widgets/test-helpers.js";
import {
  deviceProfile,
  mountProfileApp,
  profileScreen,
} from "./testing/device-settings-fixture.js";
import {
  cancelSettingSearch,
  chooseSettingRow,
  searchResult,
  searchSettings,
  settingChooser,
} from "./testing/setting-search-fixture.js";
const viewport: [number, number] = [innerWidth, innerHeight];
beforeEach(async () => {
  await page.viewport(1280, 800);
});
afterEach(async () => {
  cleanupWidgets();
  setLocale("en-GB");
  vi.restoreAllMocks();
  await page.viewport(...viewport);
});
it("settings land on their tab without writes", async () => {
  const { app, fetchImpl } = await mountProfileApp({
    respond: (path) =>
      path === "/management-api/payments/readers"
        ? Promise.resolve(Response.json([reader]))
        : undefined,
  });
  const start = fetchImpl.mock.calls.length;
  await searchSettings(app, t("device_profiles.inactivity_timeout_label"));
  const result = searchResult(app, "dashboard:device-profile:inactivityTimeout:general");
  expect(result).toBeTruthy();
  await userEvent.click(result!);
  await expect
    .poll(() => profileScreen(app).shadowRoot!.querySelector("[name=inactivityTimeout]"))
    .toBeTruthy();
  expect(location.pathname).toBe("/device-profiles/profile/dp1/view/general");
  await expect
    .poll(() => profileScreen(app).shadowRoot!.querySelector("[name=defaultReaderId]"))
    .toBeTruthy();
  await expect
    .poll(() => fetchImpl.mock.calls.some(([path]) => path.endsWith("/dp1/readers")))
    .toBe(true);
  await expect
    .poll(() =>
      profileScreen(app)
        .shadowRoot!.querySelector("[data-test=profile-save]")
        ?.hasAttribute("disabled"),
    )
    .toBe(true);
  expect(fetchImpl.mock.calls.slice(start).filter(([, init]) => init.method !== "GET")).toEqual([]);
});
it("keeps a linked phone section and its first setting above the Save row", async () => {
  await page.viewport(390, 660);
  const { app } = await mountProfileApp({
    path: "/device-profiles/profile/dp1/view/equipment",
    respond: (path) =>
      path === "/management-api/printers"
        ? Promise.resolve(Response.json([{ id: "p1", name: "Counter", active: true }]))
        : undefined,
  });
  const root = profileScreen(app).shadowRoot!;
  const heading = () =>
    root
      .querySelector('wt-disclosure[data-profile-section="equipment"]')
      ?.shadowRoot?.querySelector("button");
  const printerTable = () => root.querySelector('[data-test="printer-assignments"]');
  await expect.poll(() => heading()?.getAttribute("aria-expanded")).toBe("true");
  await expect.poll(printerTable).not.toBeNull();
  const footer = root.querySelector("wt-form-actions")!;
  const main = app.shadowRoot!.querySelector(".main")!;
  await expect
    .poll(() => {
      const header = heading()!.getBoundingClientRect();
      const table = printerTable()!.getBoundingClientRect();
      return (
        header.top >= main.getBoundingClientRect().top &&
        table.top >= header.bottom &&
        table.top < footer.getBoundingClientRect().top
      );
    })
    .toBe(true);
});

it("keeps a tapped phone heading in place as the section opens", async () => {
  await page.viewport(390, 844);
  const { app } = await mountProfileApp({ path: "/device-profiles/profile/dp1" });
  const root = profileScreen(app).shadowRoot!;
  const findSection = () =>
    root.querySelector<HTMLElementTagNameMap["wt-disclosure"]>(
      'wt-disclosure[data-profile-section="where"]',
    );
  await expect.poll(findSection).not.toBeNull();
  const section = findSection()!;
  await section.updateComplete;
  const heading = section.shadowRoot!.querySelector("button")!;
  const top = heading.getBoundingClientRect().top;
  await userEvent.click(heading);
  await section.whenSettled();
  expect(section.open).toBe(true);
  expect(heading.getBoundingClientRect().top).toBeCloseTo(top, 0);
});

it("reopens a folded phone section from settings search and keeps the draft", async () => {
  await page.viewport(390, 844);
  const { app } = await mountProfileApp({ path: "/device-profiles/profile/dp1/view/capabilities" });
  const root = profileScreen(app).shadowRoot!;
  const section = () =>
    root.querySelector<HTMLElementTagNameMap["wt-disclosure"]>(
      'wt-disclosure[data-profile-section="capabilities"]',
    );
  await expect.poll(() => section()?.open).toBe(true);
  const name = root.querySelector<HTMLElementTagNameMap["wt-input"]>("[name=name]")!;
  await userEvent.fill(name.shadowRoot!.querySelector("input")!, "Draft counter");
  await userEvent.click(section()!.shadowRoot!.querySelector("button")!);
  expect(section()!.open).toBe(false);
  expect(location.pathname).toBe("/device-profiles/profile/dp1/view/capabilities");

  await searchSettings(app, t("device_profiles.capability.take-cash"));
  await userEvent.click(
    searchResult(app, "dashboard:device-profile:capability.take-cash:capabilities")!,
  );
  await expect.poll(() => section()?.open).toBe(true);
  expect(name.value).toBe("Draft counter");
  expect(app.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
});

it("chooser selects a profile and Cancel stays put", async () => {
  const { app } = await mountProfileApp({
    profiles: [deviceProfile, { ...deviceProfile, id: "p2", name: "Bar" }],
  });
  await searchSettings(app, t("device_profiles.name"));
  await userEvent.click(searchResult(app, "dashboard:device-profile:name:general")!);
  await expect
    .poll(() => settingChooser(app)?.querySelector("wt-combobox")?.options)
    .toEqual([
      { value: "dp1", label: "Counter" },
      { value: "p2", label: "Bar" },
    ]);
  const push = vi.spyOn(history, "pushState");
  await cancelSettingSearch(app);
  expect(push).not.toHaveBeenCalled();
  await userEvent.click(searchResult(app, "dashboard:device-profile:name:general")!);
  await chooseSettingRow(app, "p2");
  await userEvent.click(
    settingChooser(app)!.querySelector<HTMLElement>("[data-test=setting-open]")!,
  );
  await expect
    .poll(() => profileScreen(app).shadowRoot!.querySelector("[name=name]"))
    .toHaveProperty("value", "Bar");
});
it.each([
  ["venue.view"],
  ["venue.view", "venue.configure"],
  ["venue.view", "hardware.manage"],
  ["venue.view", "venue.configure", "hardware.manage"],
])("profile and equipment gates match their reads: %j", async (...permissions: string[]) => {
  const { app } = await mountProfileApp({ permissions, path: "/overview" });
  await searchSettings(app, t("device_profiles.name"));
  expect(!!searchResult(app, "dashboard:device-profile:name:general")).toBe(
    permissions.includes("venue.configure"),
  );
  await searchSettings(app, t("device_profiles.reader_default"));
  expect(!!searchResult(app, "dashboard:device-profile:defaultReaderId:equipment")).toBe(
    permissions.includes("venue.configure") && permissions.includes("hardware.manage"),
  );
  await searchSettings(app, t("device_profiles.receipt_default"));
  expect(!!searchResult(app, "dashboard:device-profile:receiptPrinterDefaultId:equipment")).toBe(
    permissions.includes("venue.configure") && permissions.includes("hardware.manage"),
  );
});

it("same-profile search asks Keep/Discard and retains the editor without reloading", async () => {
  const { app, fetchImpl } = await mountProfileApp({ path: "/device-profiles/profile/dp1" });
  const screen = profileScreen(app);
  await expect.poll(() => screen.shadowRoot!.querySelector("[name=name]")).toBeTruthy();
  screen
    .shadowRoot!.querySelector("[name=name]")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "Draft" } }));
  await selectProfileTab(screen, "who");
  expect(app.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  expect(location.pathname).toBe("/device-profiles/profile/dp1/view/who");
  expect(screen.shadowRoot!.querySelector("[name=name]")).toHaveProperty("value", "Draft");
  await selectProfileTab(screen, "general");
  const open = async () => {
    await searchSettings(app, t("device_profiles.capability.take-cash"));
    await userEvent.click(
      searchResult(app, "dashboard:device-profile:capability.take-cash:capabilities")!,
    );
    await expect.poll(() => app.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(true);
  };
  const choose = async (decision: string) => {
    const question = app.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await userEvent.click(
      question.shadowRoot!.querySelector<HTMLElement>(`[data-choice=${decision}]`)!,
    );
    await expect.poll(() => question.open).toBe(false);
  };
  await open();
  await choose("keep");
  expect(screen.shadowRoot!.querySelector("[name=name]")).toHaveProperty("value", "Draft");
  expect(screen.shadowRoot!.querySelector("wt-tabs")).toHaveProperty("value", "general");
  await open();
  await choose("discard");
  await expect
    .poll(() => screen.shadowRoot!.querySelector("wt-tabs"))
    .toHaveProperty("value", "capabilities");
  expect(screen.shadowRoot!.querySelector("[name=name]")).toHaveProperty("value", "Counter");
  expect(
    fetchImpl.mock.calls.filter(([path]) => path === "/management-api/device-profiles/dp1"),
  ).toHaveLength(1);
});
