import { isUnreachableReadError } from "@waitron/dashboard-kit";
import { html, nothing } from "lit";
import type { DashboardApi } from "../api/client.js";
import type { PrintJobRow } from "../api/printing-api.js";
import { DialogEntryHistory, encodePathSegment, type UrlStateController } from "@waitron/ui";
import { itemEditLink } from "@waitron/ui/src/item-edit-link.js";
import { fill, t } from "../i18n/t.js";
import { codeOf, codeMessage } from "../i18n/codes.js";
import "../widgets/print-job-preview.js";

export const canViewPrintout = (job: PrintJobRow): boolean =>
  job.kind !== "drawer" && (job.kind !== "a4" || job.pageDocument === "invoice");

type PreviewStep = -1 | 1;
type Paper = Awaited<ReturnType<DashboardApi["getPrintJobPreview"]>>;

export class PrintQueuePreview {
  #order: readonly string[] = [];
  #read = 0;
  job: PrintJobRow | null = null;
  paper: Paper | null = null;
  loading = false;
  failure: { error: unknown } | null = null;
  reprintError: HTMLElementTagNameMap["dashboard-print-job-preview"]["reprintError"] = null;

  #history: DialogEntryHistory;
  #target: string | null = null;
  #page = 0;
  refusal: string | null = null;
  constructor(
    private readonly url: UrlStateController,
    private readonly changed: () => void,
    private readonly shown: () => string[],
  ) {
    this.#history = new DialogEntryHistory(url, "printout");
  }

  get pending() {
    return this.#target !== null && this.job === null && !this.loading;
  }
  get page() {
    return this.#page;
  }

  navigate(): boolean {
    const id =
      this.url.read("view") === "queue" && !this.url.read("printer")
        ? this.url.read("printout")
        : null;
    if (id === this.#target) return false;
    this.reset();
    if (!id) return false;
    this.#target = id;
    const raw = this.url.read("page") ?? "0";
    this.#page = Number(raw);
    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(this.#page * 100))
      this.#refuse(t("printers.printout_missing"));
    return this.pending;
  }

  restore(rows: PrintJobRow[], page: number, api: DashboardApi) {
    if (!this.pending || page !== this.#page) return;
    const job = rows.find((row) => row.id === this.#target);
    if (!job) return this.#refuse(t("printers.printout_missing"));
    if (!canViewPrintout(job)) return this.#refuse(t("printers.no_printout"));
    void this.#open(job, api, true);
  }

  denied() {
    if (this.pending) this.close();
  }

  #refuse(message: string) {
    this.close();
    this.refusal = message;
  }

  actions(
    j: PrintJobRow,
    current: number,
    api: DashboardApi,
    canManage: boolean,
    sending: ReadonlySet<string>,
    reprint: (job: PrintJobRow) => void,
  ) {
    const page = j.status === "done" ? current : 0;
    return !canViewPrintout(j)
      ? nothing
      : html`<dashboard-row-actions
          data-test=${`print-job-actions-${j.id}`}
          .label=${fill("printers.row_actions", { name: j.printerName })}
        >
          ${itemEditLink({
            test: `view-job-${j.id}`,
            icon: "menu-open",
            disabled: false,
            content: t("printers.view_job"),
            href: `/printers/view/queue/printout/${encodePathSegment(j.id)}${page ? "/page/" + page : ""}`,
            open: () => {
              this.#page = current;
              void this.#open(j, api);
            },
          })}${
            j.canResend && (!j.stuck || !canManage)
              ? html`<wt-button
                  icon="menu-print"
                  data-test=${`resend-job-${j.id}`}
                  ?loading=${sending.has(j.id)}
                  @click=${() => reprint(j)}
                  >${t("printers.resend_job")}</wt-button
                >`
              : nothing
          }
        </dashboard-row-actions>`;
  }

  async #open(job: PrintJobRow, api: DashboardApi, restore = false) {
    this.refusal = null;
    const order = this.shown();
    if (!restore) await this.#write(job, true);
    if (this.#target === job.id)
      await this.show(job, api, order.includes(job.id) ? order : [job.id]);
  }

  async #write(job: PrintJobRow, start: boolean) {
    this.#target = job.id;
    await this.#history.writeStep(
      job.id,
      {
        dashboard: "printers",
        view: "queue",
        page: job.status === "done" && this.#page ? String(this.#page) : null,
      },
      { start, replace: !start },
    );
  }

  refresh(rows: PrintJobRow[]): void {
    if (this.job) this.job = rows.find((row) => row.id === this.job?.id) ?? this.job;
  }

  close(): void {
    if (this.#target) void this.#history.close(this.#target, ["page"]);
    this.reset();
  }

  reset() {
    this.#target = null;
    this.refusal = null;
    ++this.#read;
    this.job = this.paper = this.failure = this.reprintError = null;
    this.loading = false;
    this.changed();
  }

  #neighbour(step: PreviewStep, rows: PrintJobRow[]): PrintJobRow | undefined {
    if (!this.job) return undefined;
    const current = this.#order.indexOf(this.job.id);
    for (let index = current + step; index >= 0 && index < this.#order.length; index += step) {
      const row = rows.find(({ id }) => id === this.#order[index]);
      if (row && canViewPrintout(row)) return row;
    }
    return undefined;
  }

  async show(job: PrintJobRow, api: DashboardApi, openingOrder?: string[]): Promise<void> {
    const read = ++this.#read;
    this.loading = true;
    if (openingOrder === undefined) {
      this.job = job;
      this.paper = this.failure = this.reprintError = null;
      this.changed();
    }
    try {
      const paper = await api.getPrintJobPreview(job.id);
      if (read !== this.#read) return;
      if (openingOrder !== undefined) {
        this.#order = openingOrder;
        this.job = job;
      }
      this.paper = paper;
    } catch (error) {
      if (read !== this.#read) return;
      if (!isUnreachableReadError(error) && codeOf(error) !== "server.internal")
        return this.#refuse(codeMessage(codeOf(error)));
      if (openingOrder !== undefined) {
        this.#order = openingOrder;
        this.job = job;
      }
      this.failure = { error };
    } finally {
      if (read === this.#read) {
        this.loading = false;
        this.changed();
      }
    }
  }

  render(
    rows: PrintJobRow[],
    api: DashboardApi,
    printerName: string,
    reprint: (job: PrintJobRow) => void,
    sending: ReadonlySet<string>,
    listCode: string | null,
    retry: () => Promise<void>,
    confirmation: ReturnType<typeof html> | typeof nothing,
  ) {
    const job = this.job;
    const previous = this.#neighbour(-1, rows);
    const next = this.#neighbour(1, rows);
    return html`<dashboard-print-job-preview
      .open=${job !== null}
      .preview=${this.paper}
      .job=${job}
      .printerName=${printerName}
      .loading=${this.loading}
      .failure=${this.failure}
      .listCode=${job ? listCode : null}
      .retry=${retry}
      .reprintError=${this.reprintError}
      .previous=${previous !== undefined}
      .next=${next !== undefined}
      .canReprint=${job !== null && canViewPrintout(job) && job.canResend}
      .sending=${job !== null && sending.has(job.id)}
      @preview-close=${() => this.close()}
      @preview-step=${({ detail }: CustomEvent<PreviewStep>) => {
        const target = detail === -1 ? previous : next;
        if (target)
          void this.#write(target, false).then(() => {
            if (this.#target === target.id) void this.show(target, api);
          });
      }}
      @preview-reprint=${() => {
        if (job) reprint(job);
      }}
      >${confirmation}</dashboard-print-job-preview
    >`;
  }
}

export function reprintNotice(printer: string | null, duration: number, gone: () => void) {
  if (printer === null) return nothing;
  return html`<wt-notice
    class="sent"
    data-test="reprint-sent"
    .duration=${duration}
    @wt-notice-gone=${gone}
    >${fill("printers.reprint_sent", { printer })}</wt-notice
  >`;
}
