import { subscribeLocalDay, formatRecentMinute } from "@waitron/shared";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { ChangeObserver, baseStyles, pageTitleStyles, TickingClock } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-card.js";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { keptRead } from "@waitron/ui/src/first-read-notice.js";
import type { DashboardApi } from "../api/client.js";
import type { DemoPrinterJob } from "../api/printing-api.js";
import { currentLocale, t } from "../i18n/t.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { FirstListRead } from "../widgets/first-list-read.js";
import { PrintPaper, paperStyles } from "../widgets/print-paper.js";

@customElement("dashboard-demo-printer-screen")
export class DemoPrinterScreen extends LitElement {
  static override styles = [
    baseStyles,
    pageTitleStyles,
    paperStyles,
    FirstListRead.styles,
    dashboardReadNoticeStyles,
    emptyReadMessageStyles,
    css`
      :host {
        display: block;
      }
      h1 {
        margin-top: 0;
      }
      .printed {
        margin-block-start: var(--wt-space-4);
      }
      .jobs {
        display: grid;
        justify-items: start;
        gap: var(--wt-space-4);
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .job {
        box-sizing: border-box;
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface);
        padding: var(--wt-space-4);
      }
      .paper-viewport {
        overflow: auto;
        max-width: 100%;
      }
      time {
        color: var(--wt-color-text-muted);
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  @state() private jobs: DemoPrinterJob[] | null = null;
  @state() private readFailure: { error: unknown } | null = null;
  readonly #firstRead = new FirstListRead(
    this,
    () => this.jobs === null && this.readFailure === null,
  );
  readonly #papers = new Map<string, PrintPaper>();
  #reading: Promise<void> | null = null;

  constructor() {
    super();
    new ChangeObserver(this, subscribeLocalDay);
    new TickingClock(this, 2_000, undefined, { onTick: () => void this.#load() });
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.#load();
  }

  #load(): Promise<void> {
    this.#reading ??= this.#read().finally(() => {
      this.#reading = null;
    });
    return this.#reading;
  }

  async #read(): Promise<void> {
    try {
      const jobs = await (this.api.background ?? this.api).listDemoPrinterJobs();
      if (!this.isConnected) return;
      const currentIds = new Set(jobs.map((job) => job.id));
      for (const id of this.#papers.keys()) {
        if (!currentIds.has(id)) this.#papers.delete(id);
      }
      for (const job of jobs) {
        if (!this.#papers.has(job.id)) this.#papers.set(job.id, new PrintPaper());
      }
      this.jobs = jobs;
      this.readFailure = null;
    } catch (error) {
      if (this.isConnected) this.readFailure = { error };
    }
  }

  override render() {
    return html`
      <h1>${t("demo_printer.title")}</h1>
      <p>${t("demo_printer.explanation")}</p>
      <wt-button variant="secondary" @click=${() => void this.#load()}
        >${t("demo_printer.refresh")}</wt-button
      >
      <div class="printed">${this.#printed()}</div>
    `;
  }

  #printed() {
    const jobs = this.jobs;
    if (jobs !== null && jobs.length > 0)
      return keptRead(this.#readNotice(false), this.#jobList(jobs));
    if (this.readFailure !== null) return this.#readNotice(true);
    if (jobs !== null) return html`<wt-card>${emptyReadMessage(t("demo_printer.empty"))}</wt-card>`;
    return this.#firstRead.view === "quiet"
      ? nothing
      : this.#firstRead.render("demo-printer-loading");
  }

  #readNotice(inline: boolean) {
    return this.readFailure === null
      ? nothing
      : dashboardReadNotice(
          this.readFailure.error,
          () => this.#load(),
          t("demo_printer.load_failed"),
          false,
          inline,
        );
  }

  #jobList(jobs: DemoPrinterJob[]) {
    return html`<ol class="jobs">
      ${jobs.map((job) => {
        const paper = this.#papers.get(job.id)!;
        return html`<li class="job" data-test="printed-job">
          <time datetime=${job.createdAt}
            >${formatRecentMinute(job.createdAt, currentLocale())}</time
          >
          ${
            job.kind === "drawer"
              ? html`<p>${t("demo_printer.drawer_opened")}</p>`
              : job.preview === null
                ? nothing
                : html`<div
                    class="paper-viewport"
                    role="region"
                    aria-label=${t("printers.preview_paper")}
                  >
                    ${paper.render(job.preview)}
                  </div>`
          }
        </li>`;
      })}
    </ol>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-demo-printer-screen": DemoPrinterScreen;
  }
}
