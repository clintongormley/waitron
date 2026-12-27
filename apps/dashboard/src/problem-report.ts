import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import {
  ProblemReportController,
  reportAvailable,
  staffProblemReportCopy,
} from "@waitron/ui/src/problem-report.js";
import type { ReportDialogCloud } from "@waitron/ui/src/components/wt-report-dialog.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-icon.js";
import { diag, reportBuild } from "./diagnostics.js";
import { currentLocale, t } from "./i18n/t.js";
import { LocaleChangeController } from "./state/locale-controller.js";

export function reportEntry(host: LitElement) {
  const update = () => host.requestUpdate();
  host.addController({
    hostConnected() {
      window.addEventListener("online", update);
      window.addEventListener("offline", update);
    },
    hostDisconnected() {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    },
  });
  return (canSave: boolean) =>
    !document.documentElement.hasAttribute("data-box-guides") || (canSave && navigator.onLine);
}

@customElement("dashboard-problem-report")
export class DashboardProblemReport extends LitElement {
  static override styles = css`
    :host {
      display: inline-flex;
    }
  `;
  @property({ attribute: false }) api?: ReportDialogCloud;
  @property({ attribute: false }) navigationScreens?: ReadonlySet<string>;
  readonly #offerReport = reportEntry(this);
  private readonly report = new ProblemReportController(this, () => ({
    app: "dashboard",
    build: reportBuild,
    locale: currentLocale(),
    trail: diag.snapshot(),
    navigationScreens: this.navigationScreens,
  }));

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  show(opener: HTMLElement): void {
    this.report.show(opener);
  }

  override render() {
    if (!reportAvailable()) return nothing;
    const copy = staffProblemReportCopy(t);
    if (this.api)
      copy.local = {
        scope: t("problem_report.local_scope"),
        readers: t("problem_report.readers"),
        saved: t("problem_report.saved_title"),
        details: t("problem_report.details"),
        close: t("action.close"),
        failed: t("problem_report.review_failed"),
      };
    return html`${
      this.#offerReport(!!this.api)
        ? html`<wt-button
            data-report-problem
            variant="ghost"
            shape="round"
            aria-label=${t("problem_report.title")}
            title=${t("problem_report.title")}
            @click=${(event: Event) => {
              event.stopPropagation();
              this.show(event.currentTarget as HTMLElement);
            }}
            ><wt-icon name="report-problem" size="lg"></wt-icon
          ></wt-button>`
        : nothing
    }
    ${this.report.renderDialog(copy, this.api)}`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-problem-report": DashboardProblemReport;
  }
}
