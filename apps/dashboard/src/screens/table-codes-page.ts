import { LitElement, css, html } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles, pageTitleStyles, type UrlStateController } from "@waitron/ui";
import type { DashboardPermissionContinuation, TableCodesProvider } from "@waitron/dashboard-kit";
import { t } from "../i18n/t.js";
import { clearedWay } from "../navigation.js";
import { parentLink, parentLinkStyles } from "../widgets/parent-link.js";
import { titleRowStyles } from "../widgets/title-row.js";

@customElement("dashboard-table-codes-page")
export class TableCodesPage extends LitElement {
  static override styles = [
    baseStyles,
    pageTitleStyles,
    parentLinkStyles,
    titleRowStyles,
    css`
      :host {
        display: block;
      }
    `,
  ];

  @property({ attribute: false }) provider?: TableCodesProvider;
  @property({ attribute: false }) address?: UrlStateController;
  /** The zone the address names. */
  @property({ attribute: false }) zoneId: string | null = null;
  @property({ attribute: false }) permissionContinuation?: DashboardPermissionContinuation;

  override render() {
    return html`${parentLink({
        href: "/ways-to-order",
        label: `${t("nav.ways")} ›`,
        landmark: t("nav.ways"),
        back: () => void this.address?.write(clearedWay),
      })}
      <div class="heading"><h1>${t("table_codes.title")}</h1></div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-table-codes-page": TableCodesPage;
  }
}
