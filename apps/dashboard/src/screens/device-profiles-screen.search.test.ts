import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { page } from "vitest/browser";
import { setLocale, t } from "../i18n/t.js";
import { cleanupWidgets } from "../widgets/test-helpers.js";
import {
  deviceProfile,
  mountProfileApp,
  profileScreen,
} from "../testing/device-settings-fixture.js";
import { profilePrinterTable } from "../testing/profile-table.js";
import * as editor from "./device-profiles-screen.js";
afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
  vi.restoreAllMocks();
});
it.each(["en-GB", "es-ES"])(
  "declarations equal mounted controls, labels and tabs in %s",
  async (locale) => {
    const { innerWidth, innerHeight } = window;
    onTestFinished(() => page.viewport(innerWidth, innerHeight));
    await page.viewport(1280, 900);
    expect(editor).toHaveProperty("profileSettingFields");
    const union = new Set<string>();
    for (const [formFactor, equipment] of [
      ["pos", "full"],
      ["pos", "empty"],
      ["pos", "a4"],
      ["kds", "full"],
    ] as const) {
      const profile = {
        ...deviceProfile,
        formFactor,
        departmentId: "bar",
        allowedZoneIds: ["z1"],
        capabilities: ["show-station", "show-expo"],
      };
      for (const kind of ["station", "pass", "pass_monitor"] as const) {
        const screens = { [kind]: { stationIds: [], zoneIds: kind === "station" ? null : [] } };
        const { app } = await mountProfileApp({
          locale,
          profiles: [profile],
          kitchen: [{ profileId: "dp1", screens }],
          path: "/device-profiles/profile/dp1",
          respond(path) {
            const answer =
              path === "/management-api/printers" && equipment === "full"
                ? [{ id: "pr1", name: "Counter", active: true, hasCashDrawer: true }]
                : path === "/management-api/page-printers" && equipment === "a4"
                  ? [{ id: "a4", name: "Office", active: true }]
                  : path === "/management-api/payments/readers" && equipment === "full"
                    ? [{ id: "r1", name: "Counter", active: true }]
                    : undefined;
            return answer ? Promise.resolve(new Response(JSON.stringify(answer))) : undefined;
          },
        });
        const screen = profileScreen(app);
        await expect.poll(() => screen.shadowRoot!.querySelector("[name=name]")).toBeTruthy();
        await expect
          .poll(() => screen.shadowRoot!.querySelector("[data-test=printers-loading]"))
          .toBeNull();
        if (formFactor !== "kds" && equipment !== "empty")
          await expect.poll(() => profilePrinterTable(screen)).toBeTruthy();
        if (formFactor !== "kds" && equipment === "full")
          await expect
            .poll(() => screen.shadowRoot!.querySelector("[name=defaultReaderId]"))
            .toBeTruthy();
        const actual = new Set<string>();
        const form = screen.shadowRoot!.querySelector("[data-test=editor-form]")!;
        const kindLabel = form.querySelector("[data-test=profile-form-factor] dt");
        const kindTab = kindLabel?.closest("section[slot]")?.getAttribute("slot");
        actual.add(JSON.stringify(["formFactor", kindLabel?.textContent?.trim(), kindTab]));
        for (const field of form.querySelectorAll<HTMLElement & { label?: string }>("[name]")) {
          const tab = field.closest("section[slot]")?.getAttribute("slot");
          const name = field.getAttribute("name")!;
          const group = field.closest("[role=group]");
          const fieldset = field.closest("fieldset");
          const heading =
            name === "kitchenScreens"
              ? fieldset?.getAttribute("aria-labelledby")
              : group?.getAttribute("aria-labelledby");
          const label =
            heading && name !== "capabilities" && name !== "showNonPassStations"
              ? form.querySelector(`[id="${heading}"]`)?.textContent?.trim()
              : field.matches('input[type="radio"]')
                ? fieldset?.querySelector("legend")?.textContent?.trim()
                : field.label;
          actual.add(JSON.stringify([name, label, tab]));
          if (field.getAttribute("data-test")?.includes("-every-"))
            actual.add(JSON.stringify([name, field.label, tab]));
        }
        const printers = profilePrinterTable(screen);
        await printers?.updateComplete;
        for (const heading of printers?.shadowRoot?.querySelectorAll('th[scope="col"]') ?? []) {
          const name = heading.getAttribute("part")?.replace("column-", "");
          if (name?.endsWith("PrinterIds"))
            actual.add(JSON.stringify([name, heading.textContent?.trim(), "equipment"]));
        }
        const declared = editor.profileSettingFields
          .filter(
            (f) =>
              !f.name.endsWith("PrinterDefaultId") &&
              f.offered(profile, screens, equipment !== "empty", equipment === "full"),
          )
          .map((f) => JSON.stringify([f.name, t(f.labelKey), f.tab]));
        expect(new Set(declared), formFactor).toEqual(actual);
        expect(declared).toHaveLength(new Set(declared).size);
        declared.forEach((value) => union.add(value));
        cleanupWidgets();
      }
    }
    expect(union).toEqual(
      new Set(
        editor.profileSettingFields
          .filter((f) => !f.name.endsWith("PrinterDefaultId"))
          .map((f) => JSON.stringify([f.name, t(f.labelKey), f.tab])),
      ),
    );
  },
);
