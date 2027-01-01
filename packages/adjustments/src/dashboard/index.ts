import { html } from "lit";
import { createRef, ref, type Ref } from "lit/directives/ref.js";
import { DialogEntryHistory } from "@waitron/ui";
import type { DashboardContribution, DashboardFurtherScreen } from "@waitron/dashboard-kit";
import { AdjustmentsApi } from "./client.js";
import { ADJUSTMENTS_STRINGS } from "./strings.js";
import "./reasons-screen.js";
import type { AdjustmentReasonsScreen } from "./reasons-screen.js";
import { AdjustmentReportAddress } from "./adjustment-report-address.js";
import "./adjustment-report-screen.js";
import type { AdjustmentReportScreen } from "./adjustment-report-screen.js";

const reasonsMounts = new WeakMap<
  object,
  { screen: Ref<AdjustmentReasonsScreen>; history: DialogEntryHistory }
>();

const reportMounts = new WeakMap<
  object,
  { screen: Ref<AdjustmentReportScreen>; address: AdjustmentReportAddress }
>();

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
    const owner = ctx.permissionContinuation ?? ctx;
    let mount = reportMounts.get(owner);
    if (!mount) {
      const screen = createRef<AdjustmentReportScreen>();
      mount = { screen, address: new AdjustmentReportAddress(() => screen.value!.reportUrl) };
      reportMounts.set(owner, mount);
    }
    const { screen, address } = mount;
    return {
      render: () =>
        html`<dashboard-adjustment-report-screen
          ${ref(screen)}
          .api=${api}
          .entryAddress=${address}
        ></dashboard-adjustment-report-screen>`,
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
        const owner = ctx.permissionContinuation ?? ctx;
        let mount = reasonsMounts.get(owner);
        if (!mount) {
          const screen = createRef<AdjustmentReasonsScreen>();
          mount = {
            screen,
            history: new DialogEntryHistory(() => screen.value!.reasonUrl, "reason"),
          };
          reasonsMounts.set(owner, mount);
        }
        const { screen, history } = mount;
        return {
          navigationScopes: (destination) => screen.value?.navigationScopes(destination),
          render: () =>
            html`<dashboard-adjustment-reasons-screen
              ${ref(screen)}
              .api=${api}
              .nameTranslations=${ctx.nameTranslations}
              .editHistory=${history}
            ></dashboard-adjustment-reasons-screen>`,
        };
      },
    },
  ],
};
export { reasonHref } from "./reasons-address.js";
