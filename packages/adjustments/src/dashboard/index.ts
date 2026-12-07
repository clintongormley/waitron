import { html } from "lit";
import { createRef, ref } from "lit/directives/ref.js";
import { DialogEntryHistory } from "@waitron/ui";
import type { DashboardContribution, DashboardFurtherScreen } from "@waitron/dashboard-kit";
import { AdjustmentsApi } from "./client.js";
import { ADJUSTMENTS_STRINGS } from "./strings.js";
import "./reasons-screen.js";
import type { AdjustmentReasonsScreen } from "./reasons-screen.js";
import "./adjustment-report-screen.js";

export const ADJUSTMENTS_DASHBOARD: DashboardContribution & DashboardFurtherScreen = {
  module: "adjustments",
  screen: {
    id: "adjustment-report",
    navLabelKey: "nav.adjustment_report",
    group: "reports",
    order: 40,
    requiresPermission: "report.view",
  },
  strings: ADJUSTMENTS_STRINGS,
  create(ctx) {
    const api = new AdjustmentsApi(ctx.request, ctx.liveData);
    return {
      render: () =>
        html`<dashboard-adjustment-report-screen .api=${api}></dashboard-adjustment-report-screen>`,
    };
  },
  moreScreens: [
    {
      screen: {
        id: "adjustment-reasons",
        navLabelKey: "nav.adjustment_reasons",
        group: "operations",
        order: 80,
        requiresPermission: "adjustment.manage",
      },
      create(ctx) {
        const api = new AdjustmentsApi(ctx.request, ctx.liveData);
        const screen = createRef<AdjustmentReasonsScreen>();
        const history = new DialogEntryHistory(() => screen.value!.reasonUrl, "reason");
        return {
          navigationScopes: (destination) => screen.value?.navigationScopes(destination),
          render: () =>
            html`<dashboard-adjustment-reasons-screen
              ${ref(screen)}
              .api=${api}
              .editHistory=${history}
            ></dashboard-adjustment-reasons-screen>`,
        };
      },
    },
  ],
};
