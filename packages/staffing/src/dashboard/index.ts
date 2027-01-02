import { html } from "lit";
import { createRef, ref, type Ref } from "lit/directives/ref.js";
import { DialogEntryHistory } from "@waitron/ui";
import type { DashboardContribution, DashboardFurtherScreen } from "@waitron/dashboard-kit";
import { OpeningHoursApi } from "@waitron/venue-service/dashboard/opening-hours-client";
import { StaffingApi } from "./client.js";
import { rotaPath } from "./rota-path.js";
import { STAFFING_STRINGS } from "./strings.js";
import "./staff-roles-screen.js";
import type { StaffRolesScreen } from "./staff-roles-screen.js";
import "./rota-screen.js";
import type { RotaScreen } from "./rota-screen.js";

const rotaMounts = new WeakMap<object, { screen: Ref<RotaScreen>; history: DialogEntryHistory }>();

const staffRolesMounts = new WeakMap<
  object,
  { screen: Ref<StaffRolesScreen>; history: DialogEntryHistory }
>();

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
  calendarPainter: [
    {
      id: "staffing",
      order: 10,
      labelKey: "staffing.view.tab",
      readPermission: "venue.view",
      path: ({ kind, id, month, departmentId, date }) =>
        rotaPath("month", {
          month,
          ...(departmentId ? { area: `department:${departmentId}` } : {}),
          painter: kind,
          [kind]: id,
          ...(date ? { date } : {}),
        }),
    },
  ],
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
        const owner = ctx.permissionContinuation ?? ctx;
        let mount = rotaMounts.get(owner);
        if (!mount) {
          const screen = createRef<RotaScreen>();
          mount = { screen, history: new DialogEntryHistory(() => screen.value!.url, "shift") };
          rotaMounts.set(owner, mount);
        }
        const { screen, history } = mount;
        return {
          blocksNavigation: () => screen.value?.blocksNavigation() ?? false,
          render: () =>
            html`<dashboard-rota-screen
              ${ref(screen)}
              .editHistory=${history}
              .api=${api}
              .hours=${hours}
              .painters=${ctx.calendarPainter ?? []}
              .permissions=${ctx.permissionContinuation?.snapshot().permissions ?? []}
            ></dashboard-rota-screen>`,
        };
      },
    },
  ],
  create(ctx) {
    const api = new StaffingApi(ctx.request, ctx.liveData);
    const owner = ctx.permissionContinuation ?? ctx;
    let mount = staffRolesMounts.get(owner);
    if (!mount) {
      const screen = createRef<StaffRolesScreen>();
      mount = { screen, history: new DialogEntryHistory(() => screen.value!.roleUrl, "role") };
      staffRolesMounts.set(owner, mount);
    }
    const { screen, history } = mount;
    return {
      blocksNavigation: () => screen.value?.blocksNavigation() ?? false,
      render: (readOnly = false) =>
        html`<dashboard-staff-roles-screen
          ${ref(screen)}
          .api=${api}
          .editHistory=${history}
          .readOnly=${readOnly}
        ></dashboard-staff-roles-screen>`,
    };
  },
};

export { staffRoleHref } from "./staff-role-address.js";
