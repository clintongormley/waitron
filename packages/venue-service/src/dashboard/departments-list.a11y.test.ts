import { afterEach, describe, expect, it, onTestFinished } from "vitest";
import { page } from "vitest/browser";
import { setLocale } from "@waitron/dashboard-kit";
import { cleanup, host } from "@waitron/ui/src/test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "@waitron/ui/src/a11y-helpers.js";
import type { VenueServiceView } from "./client.js";

import "./departments-list.js";

afterEach(() => {
  cleanup();
  setLocale("en");
  sessionStorage.clear();
});
describe.each([
  ["light", 390],
  ["dark", 390],
  ["light", 1280],
  ["dark", 1280],
] as const)("departments list (%s, %i px)", (theme, width) => {
  it.each(["empty", "ready", "issues", "setup", "menu", "deleted-row", "zone-row"])(
    "%s",
    async (state) => {
      const previous = [window.innerWidth, window.innerHeight] as const;
      await page.viewport(width, 900);
      onTestFinished(() => page.viewport(...previous));
      setLocale("en");
      const el = (await mountThemed(
        "<departments-list></departments-list>",
        theme,
      )) as HTMLElement & { model: VenueServiceView; updateComplete: Promise<unknown> };
      el.model = {
        departments:
          state === "empty"
            ? []
            : [
                {
                  id: "d1",
                  name: "Restaurant",
                  tradingName: "Casa Delgado",
                  active: state !== "issues" && state !== "deleted-row",
                },
              ],
        zones:
          state === "zone-row"
            ? [
                {
                  id: "z1",
                  name: "Patio",
                  departmentId: "d1",
                  departmentName: "Restaurant",
                  serviceMode: "table_tab",
                  active: true,
                },
              ]
            : [],
        floorZones: [{ id: "z1", name: "Patio" }],
        readiness:
          state === "issues" || state === "setup"
            ? [
                { code: "venue.default_station_missing" },
                { code: "department.no_periods", departmentId: "d1", departmentName: "Restaurant" },
                {
                  code: "department.operation_description_required",
                  departmentId: "d1",
                  departmentName: "Restaurant",
                },
                ...(state === "issues" ? [{ code: "venue.department_missing" as const }] : []),
                { code: "zone.department_missing", zoneId: "z1", zoneName: "Patio" },
              ]
            : [],
        salePolicies: {
          departments: [],
          zones: [
            {
              zoneId: "z1",
              orderStart: "counter",
              paidWhen: "ticket_then_pay",
              collectionNumber: null,
              effective: {
                orderStart: "counter",
                paidWhen: "ticket_then_pay",
                collectionNumber: "none",
                printTradingName: false,
              },
            },
          ],
        },

        needsClearingDepartmentIds: [],
        lateSendManagerDepartmentIds: [],
        warningMinutesByDepartment: {},
        estimatedMarginByDepartment: {},
      };
      await el.updateComplete;
      await new Promise((resolve) => setTimeout(resolve, 0));
      const table = el.shadowRoot?.querySelector("wt-data-table");
      expect(table, "the list is rendered for accessibility scanning").toBeTruthy();
      expect(table!.hasAttribute("phone-rows")).toBe(width === 390);
      if (state === "menu") {
        const menu = table!.shadowRoot!.querySelector("wt-row-actions")!;
        menu.shadowRoot!.querySelector<HTMLButtonElement>("button")!.click();
        await menu.updateComplete;
        expect(menu.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(true);
      }
      if (state === "deleted-row")
        expect(table!.shadowRoot!.querySelector("wt-row-actions")).toBeNull();
      await expectNoA11yViolations(host);
    },
  );
});
