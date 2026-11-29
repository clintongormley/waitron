import { html } from "lit";
import type { DashboardContribution, DashboardFurtherScreen } from "@waitron/dashboard-kit";
import { OpeningHoursApi } from "@waitron/venue-service/dashboard/opening-hours-client";
import { StaffingApi } from "./client.js";
import { rewriteCalendarRotaPath, rotaPath } from "./rota-path.js";
import { STAFFING_STRINGS } from "./strings.js";
import "./staff-roles-screen.js";
import "./rota-screen.js";

export const STAFFING_DASHBOARD: DashboardContribution & DashboardFurtherScreen = {
  module: "staffing",
  screen: {
    id: "staff-roles",
    navLabelKey: "nav.staff_roles",
    group: "team",
    order: 70,
    requiresPermission: "schedule.manage",
    readPermission: "venue.view",
  },
  strings: STAFFING_STRINGS,
  rewritePath: rewriteCalendarRotaPath,
  calendarPainter: {
    labelKey: "staffing.view.tab",
    readPermission: "venue.view",
    path: ({ kind, id, month, departmentId }) =>
      rotaPath("month", {
        month,
        ...(departmentId ? { area: `department:${departmentId}` } : {}),
        painter: kind,
        [kind]: id,
      }),
  },
  searchDestinations: [
    {
      id: "staffing:month",
      screen: "rota",
      labelKey: "staffing.view.tab",
      path: rotaPath("month"),
      requiresPermission: "venue.view",
    },
    {
      id: "staffing:everyone",
      screen: "rota",
      labelKey: "staffing.rota.everyone_search",
      path: rotaPath("week", { area: "everyone" }),
      requiresPermission: "schedule.manage",
    },
  ],
  moreScreens: [
    {
      screen: {
        id: "rota",
        navLabelKey: "staffing.rota.tab",
        group: "team",
        order: 20,
        requiresPermission: "schedule.manage",
        readPermission: "venue.view",
        viewQueryKeys: ["back"],
      },
      create(ctx) {
        const api = new StaffingApi(ctx.request, ctx.liveData);
        const hours = new OpeningHoursApi(ctx.request, ctx.liveData);
        return {
          render: () =>
            html`<dashboard-rota-screen
              .api=${api}
              .hours=${hours}
              .permissions=${ctx.permissionContinuation?.snapshot().permissions ?? []}
            ></dashboard-rota-screen>`,
        };
      },
    },
  ],
  create(ctx) {
    const api = new StaffingApi(ctx.request, ctx.liveData);
    return {
      render: (readOnly = false) =>
        html`<dashboard-staff-roles-screen
          .api=${api}
          .readOnly=${readOnly}
          .canOpenAccessRoles=${ctx.permissionContinuation?.snapshot().permissions.includes("person.admin") ?? false}
        ></dashboard-staff-roles-screen>`,
    };
  },
};
