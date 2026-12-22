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
import { trackDialog } from "./widgets/track-dialog.js";
import { LocaleChangeController } from "./state/locale-controller.js";

export { reportAvailable };

@customElement("till-problem-report")
export class TillProblemReport extends LitElement {
  static override styles = css`
    :host {
      display: flex;
      flex: none;
      justify-content: flex-end;
    }
  `;
  @property({ type: Boolean }) triggerVisible = true;
  @property({ attribute: false }) api?: ReportDialogCloud;
  private readonly report = new ProblemReportController(this, () => ({
    app: "till",
    build: reportBuild,
    locale: currentLocale(),
    trail: diag.snapshot(),
  }));

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  readonly #connectionChanged = () => this.requestUpdate();

  override connectedCallback() {
    super.connectedCallback();
    window.addEventListener("online", this.#connectionChanged);
    window.addEventListener("offline", this.#connectionChanged);
  }

  override disconnectedCallback() {
    window.removeEventListener("online", this.#connectionChanged);
    window.removeEventListener("offline", this.#connectionChanged);
    super.disconnectedCallback();
  }

  show(opener: HTMLElement): void {
    if (reportAvailable()) this.report.show(opener);
  }

  close(): void {
    this.report.close();
  }

  override render() {
    if (!reportAvailable()) return nothing;
    const copy = staffProblemReportCopy(t);
    const online = navigator.onLine && this.api;
    if (this.api)
      copy.local = {
        scope: t("problem_report.local_scope"),
        readers: t("problem_report.readers"),
        saved: t("problem_report.saved"),
        details: t("problem_report.details"),
        close: t("problem_report.close"),
        failed: t("first_read.failed"),
      };
    return html`${
      this.triggerVisible
        ? html`<wt-button
            data-report-problem
            variant="ghost"
            aria-label=${t("problem_report.title")}
            title=${t("problem_report.title")}
            @click=${(event: Event) => {
              event.stopPropagation();
              this.show(event.currentTarget as HTMLElement);
            }}
            ><wt-icon name="report-problem"></wt-icon
            ><span>${t("problem_report.title")}</span></wt-button
          >`
        : nothing
    }
    ${this.report.renderDialog(copy, online || undefined, trackDialog())}`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "till-problem-report": TillProblemReport;
  }
}
