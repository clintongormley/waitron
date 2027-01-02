import { LitElement, css, html } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles, pageTitleStyles } from "@waitron/ui";
import "../widgets/copied-bills-list.js";
import { t } from "../i18n/t.js";
import { guideHref } from "../help-guide.js";
import type { DashboardApi } from "../api/client.js";

@customElement("dashboard-handover-intervals-screen")
export class HandoverIntervalsScreen extends LitElement {
  static override styles = [
    baseStyles,
    pageTitleStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      h1 {
        margin: 0 0 var(--wt-space-4);
      }
      a {
        color: var(--wt-color-primary-text);
      }
      dashboard-copied-bills-list {
        margin-top: var(--wt-space-5);
      }
    `,
  ];
  @property({ attribute: false }) api!: DashboardApi;
  @property({ type: Boolean }) canExport = false;

  override render() {
    return html`<h1>${t("handover_intervals.title")}</h1>
      <a href=${guideHref("servers.reconciliation")} target="_blank" rel="noopener"
        >${t("handover_intervals.guide")}</a
      >
      <dashboard-copied-bills-list
        .api=${this.api}
        .canExport=${this.canExport}
      ></dashboard-copied-bills-list>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-handover-intervals-screen": HandoverIntervalsScreen;
  }
}
