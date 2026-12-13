import { html } from "lit";
import { createRef, ref } from "lit/directives/ref.js";
import type { DashboardContribution, DashboardFurtherScreen } from "@waitron/dashboard-kit";
import { WORKFORCE_STRINGS } from "./strings.js";

export { QUERY_DEPENDENCIES as ATTENDANCE_QUERY_DEPENDENCIES } from "./live-queries.js";
export { effectiveClockEntries, originalEntry } from "../effective-entries.js";
export { projectWorkSessions } from "../projection.js";

export const WORKFORCE_DASHBOARD: DashboardContribution & DashboardFurtherScreen = {
  module: "workforce",
  screen: {
    id: "time-corrections",
    navLabelKey: "nav.time_corrections",
    group: "team",
    order: 40,
    requiresPermission: "workforce.correct",
  },
  moreScreens: [
    {
      screen: {
        id: "hours",
        navLabelKey: "nav.hours",
        group: "team",
        order: 30,
        requiresPermission: "workforce.correct",
      },
      create(ctx) {
        const screen = createRef<
          HTMLElement & {
            navigationScopes(destination: URL): readonly object[];
          }
        >();
        return {
          navigationScopes: (destination) => screen.value?.navigationScopes(destination),
          render: () =>
            html`<dashboard-attendance-corrections-screen
              ${ref(screen)}
              .request=${ctx.request}
              .liveData=${ctx.liveData}
            ></dashboard-attendance-corrections-screen>`,
        };
      },
    },
  ],
  strings: WORKFORCE_STRINGS,
  create(ctx) {
    return {
      render: () =>
        html`<dashboard-hours-approval-screen
          .request=${ctx.request}
          .liveData=${ctx.liveData}
        ></dashboard-hours-approval-screen>`,
    };
  },
};
