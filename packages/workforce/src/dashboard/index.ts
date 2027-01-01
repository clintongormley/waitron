export { LeaveApi } from "./leave-api.js";
import "./change-leave.js";
export { contractQuery, contractTitle, contractUnavailable } from "./contract-query.js";
import "./contracts-screen.js";
import { html } from "lit";
import { createRef, ref } from "lit/directives/ref.js";
import type { DashboardContribution, DashboardFurtherScreen } from "@waitron/dashboard-kit";
import { WORKFORCE_STRINGS } from "./strings.js";

export { QUERY_DEPENDENCIES as ATTENDANCE_QUERY_DEPENDENCIES } from "./live-queries.js";
export { effectiveClockEntries, originalEntry } from "../effective-entries.js";
export { projectWorkSessions } from "../projection.js";

export const WORKFORCE_DASHBOARD: DashboardContribution & DashboardFurtherScreen = {
  module: "workforce",
  strings: WORKFORCE_STRINGS,
  searchDestinations: [
    {
      id: "contracts:profiles",
      screen: "contracts",
      labelKey: "contracts.profiles",
      path: "/contracts/view/profiles",
      requiresPermission: "schedule.manage",
    },
  ],
  moreScreens: [
    {
      screen: {
        id: "contracts",
        navLabelKey: "nav.contracts",
        group: "team",
        order: 65,
        requiresPermission: "schedule.manage",
      },
      create: ({ request, liveData }) => ({
        render: () =>
          html`<dashboard-contracts-screen
            .request=${request}
            .liveData=${liveData}
          ></dashboard-contracts-screen>`,
      }),
    },
  ],
  screen: {
    id: "hours",
    navLabelKey: "nav.hours",
    group: "team",
    order: 30,
    requiresPermission: "workforce.correct",
    readPermission: "schedule.manage",
  },
  create(ctx) {
    const screen = createRef<
      HTMLElement & {
        navigationScopes(destination: URL): readonly object[];
      }
    >();
    return {
      navigationScopes: (destination) => screen.value?.navigationScopes(destination),
      render: (readOnly = false) =>
        html`<dashboard-attendance-corrections-screen
          ${ref(screen)}
          .totalsOnly=${readOnly}
          .request=${ctx.request}
          .liveData=${ctx.liveData}
        ></dashboard-attendance-corrections-screen>`,
    };
  },
};
