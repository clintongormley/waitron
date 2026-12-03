import { LitElement, css, html } from "lit";
import { customElement, property } from "lit/decorators.js";
import { ProblemReportController } from "@waitron/ui/src/problem-report.js";
import "@waitron/ui/src/components/wt-button.js";
import { makeBrowserUuid } from "@waitron/shared";
import { diag, reportBuild } from "./diagnostics.js";
import { currentLocale, t } from "./i18n/t.js";
import { LocaleChangeController } from "./i18n/locale-controller.js";

@customElement("setup-problem-report")
export class SetupProblemReport extends LitElement {
  static override styles = css`
    :host {
      display: inline-flex;
    }
  `;
  @property({ attribute: false }) navigationScreens?: ReadonlySet<string>;
  private readonly report = new ProblemReportController(this, () => ({
    app: "setup",
    build: reportBuild,
    locale: currentLocale(),
    trail: diag.snapshot(),
    navigationScreens: this.navigationScreens,
    makeId: makeBrowserUuid,
  }));

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  private show(event: Event): void {
    event.stopPropagation();
    this.report.show(event.currentTarget as HTMLElement);
  }

  override render() {
    return html`<wt-button
        data-report-problem
        variant="ghost"
        aria-label=${t("shell.problem_report.title")}
        title=${t("shell.problem_report.title")}
        @click=${this.show}
        >${t("shell.problem_report.title")}</wt-button
      >
      ${this.report.renderDialog({
        validationError: t("shell.problem_report.description_invalid"),
        downloadFailed: t("shell.problem_report.download_failed"),
        heading: t("shell.problem_report.title"),
        scope: t("shell.problem_report.scope"),
        warning: t("shell.problem_report.warning"),
        description: t("shell.problem_report.description"),
        preview: t("shell.problem_report.preview"),
        invalid: t("shell.problem_report.invalid"),
        cancel: t("shell.problem_report.cancel"),
        download: t("shell.problem_report.download"),
      })}`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "setup-problem-report": SetupProblemReport;
  }
}
