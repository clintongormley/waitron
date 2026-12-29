import { html } from "lit";
import { createRef, ref, type Ref } from "lit/directives/ref.js";
import { DialogEntryHistory } from "@waitron/ui";
import type { DashboardContribution } from "@waitron/dashboard-kit";
import { AEAT_CERTIFICATE_STRINGS } from "./strings.js";
import { AeatCertificateClient } from "./client.js";
import { FiscalFilingClient } from "./fiscal-filing-client.js";
import "./certificate-card.js";
import "./conflict-recovery.js";
import "./go-live-certificate.js";
import { certificateNeeded } from "./go-live-certificate-row.js";
import { goLiveCause } from "./go-live-cause.js";
import { filingScreenId } from "./filing-case-address.js";
import "./fiscal-filing-screen.js";
import type { FiscalFilingScreen } from "./fiscal-filing-screen.js";

const caseMounts = new WeakMap<
  object,
  { screen: Ref<FiscalFilingScreen>; history: DialogEntryHistory }
>();

export const VERIFACTU_DASHBOARD: DashboardContribution = {
  module: "fiscal-verifactu",
  strings: AEAT_CERTIFICATE_STRINGS,
  goLiveCause,
  moreScreens: [
    {
      screen: {
        id: filingScreenId,
        navLabelKey: "nav.fiscal_filing",
        group: "reports",
        order: 70,
        requiresPermission: "report.export",
      },
      create(ctx) {
        const client = new FiscalFilingClient(ctx.request);
        const owner = ctx.permissionContinuation ?? ctx;
        let mount = caseMounts.get(owner);
        if (!mount) {
          const screen = createRef<FiscalFilingScreen>();
          mount = { screen, history: new DialogEntryHistory(() => screen.value!.caseUrl, "case") };
          caseMounts.set(owner, mount);
        }
        const { screen, history } = mount;
        return {
          blocksNavigation: () => screen.value?.blocksNavigation() ?? false,
          render: () =>
            html`<vf-fiscal-filing-screen
              ${ref(screen)}
              .client=${client}
              .caseHistory=${history}
              .permissionContinuation=${ctx.permissionContinuation}
            ></vf-fiscal-filing-screen>`,
        };
      },
    },
  ],
  publicPages: [
    {
      path: "/recovery/fiscal-conflict",
      create: ({ request, locale }) => ({
        render: () =>
          html`<vf-conflict-recovery .request=${request} .locale=${locale}></vf-conflict-recovery>`,
      }),
    },
  ],
  goLiveCertificate: {
    create: (ctx) => {
      const client = new AeatCertificateClient(ctx.request);
      return {
        needed: certificateNeeded,
        render: (state, part) =>
          html`<vf-go-live-certificate-row
            ${ref(part)}
            .view=${state}
            .client=${client}
            .taxWindow=${ctx.taxWindow}
            .permissionContinuation=${ctx.permissionContinuation}
          ></vf-go-live-certificate-row>`,
      };
    },
    render: (state, between, part) =>
      html`<vf-go-live-certificate ${ref(part)} .view=${state}>${between}</vf-go-live-certificate>`,
  },
  settingsPanels: [
    {
      id: "aeat-certificate",
      tab: "business",
      order: 1,
      requiresPermission: "system.manage",
      readPermission: "fiscal.view",
      create: (ctx) => {
        const client = new AeatCertificateClient(ctx.request);
        const card = createRef<HTMLElementTagNameMap["dashboard-aeat-certificate-card"]>();
        return {
          changeTaxDetails: () => void card.value?.openWindow(true),
          render: (readOnly = false, onConnectionFailure) =>
            html`<dashboard-aeat-certificate-card
              ${ref(card)}
              .taxWindow=${ctx.taxWindow}
              .client=${client}
              .readOnly=${readOnly}
              .onConnectionFailure=${onConnectionFailure}
              .permissionContinuation=${ctx.permissionContinuation}
            ></dashboard-aeat-certificate-card>`,
        };
      },
    },
  ],
};
