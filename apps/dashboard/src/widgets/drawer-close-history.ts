import {
  ChangeObserver,
  ContentLanguageController,
  ListRefusalActions,
  baseStyles,
} from "@waitron/ui";
import { formatMoney, formatRecentMinute, subscribeLocalDay } from "@waitron/shared";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-card.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-disclosure.js";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import type { DashboardApi } from "../api/client.js";
import type { DrawerCloseHistoryDto, ReportPrinter } from "../api/reporting-api.js";
import { DashboardQueries } from "../api/query-controller.js";
import { guideHref } from "../help-guide.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { dashboardReadNotice, dashboardReadNoticeStyles } from "./dashboard-read-notice.js";
import { FirstListRead } from "./first-list-read.js";

export type DrawerReadFailure = { error: unknown; retry: () => Promise<void> };

type Close = DrawerCloseHistoryDto["closes"][number];

@customElement("dashboard-drawer-close-history")
export class DrawerCloseHistory extends LitElement {
  static override styles = [
    baseStyles,
    FirstListRead.styles,
    ListRefusalActions.styles,
    dashboardReadNoticeStyles,
    css`
      :host {
        display: block;
      }
      h2 {
        font-size: var(--wt-font-size-md);
      }
      [data-first-read-failed] {
        margin-block-end: var(--wt-space-3);
      }
      wt-disclosure {
        border-bottom: 1px solid var(--wt-color-border);
      }
      dl,
      p {
        margin: var(--wt-space-2) 0;
      }
      dt {
        font-weight: var(--wt-font-weight-bold);
      }
      dd {
        margin: 0 0 var(--wt-space-2);
        overflow-wrap: anywhere;
      }
      a {
        color: var(--wt-color-primary-text);
      }
      .muted {
        color: var(--wt-color-text-muted);
      }
    `,
    emptyReadMessageStyles,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  @property() from = "";
  @property() to = "";
  @property({ attribute: false }) printer?: ReportPrinter;
  @property({ attribute: false }) showWaitingNotice = true;
  @property({ attribute: false }) onReadFailure?: (failure: DrawerReadFailure | null) => void;
  @property({ attribute: false }) sharedOutage = false;
  @state() private report: DrawerCloseHistoryDto | null = null;
  @state() private drawerId = "";
  @state() private readingError: { error: unknown } | null = null;
  @state() private printing = "";
  @state() private printError = "";
  @state() private sentTo = "";
  #rangeVersion = 0;
  readonly #printRefusal = new ListRefusalActions(this, "section", () => {
    this.printError = "";
  });
  readonly #firstRead = new FirstListRead(this, () => this.#pending());
  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.readingError = { error };
    },
  );

  constructor() {
    super();
    new ChangeObserver(this, subscribeLocalDay);
    new ContentLanguageController(this);
  }

  override willUpdate(changed: PropertyValues): void {
    if (!changed.has("from") && !changed.has("to") && !changed.has("api")) return;
    this.#rangeVersion += 1;
    this.report = null;
    this.readingError = null;
    this.sentTo = "";
    this.printError = "";
    void this.#load();
  }

  override updated(changed: PropertyValues): void {
    if (changed.has("readingError")) {
      this.onReadFailure?.(
        this.readingError && { ...this.readingError, retry: () => this.#load() },
      );
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.onReadFailure?.(null);
  }

  #load(): Promise<void> {
    return this.#queries
      .watch(
        "getDrawerCloses",
        [this.from, this.to],
        (report) => {
          if (
            this.report === null &&
            !report.closes.some(({ drawerId }) => drawerId === this.drawerId)
          ) {
            this.drawerId = "";
          }
          this.report = report;
          this.readingError = null;
        },
        { passive: true },
      )
      .catch(() => {
        // The controller reports the error and retries the read when the source changes.
      });
  }

  async #print(closeId: string) {
    const printer = this.printer;
    if (printer === undefined || this.printing !== "") return;
    const version = this.#rangeVersion;
    this.printing = closeId;
    this.sentTo = "";
    this.printError = "";
    try {
      await this.api.printDrawerClose(closeId, printer.id);
      if (version === this.#rangeVersion) this.sentTo = printer.name;
    } catch (error) {
      if (version === this.#rangeVersion) this.printError = codeOf(error);
    } finally {
      this.printing = "";
    }
  }

  #pending(): boolean {
    return this.report === null && this.readingError === null;
  }

  override render() {
    const message = this.printError ? codeMessage(this.printError) : null;
    const closes = this.report?.closes ?? [];
    const drawers = [...new Map(closes.map(({ drawerId, drawerName }) => [drawerId, drawerName]))];
    const visible =
      this.drawerId === "" ? closes : closes.filter((row) => row.drawerId === this.drawerId);
    const pending = visible.filter((row) => row.finished === null);
    const completed = visible.filter((row) => row.finished !== null);
    const renderRows = (rows: Close[]) =>
      repeat(
        rows,
        (row) => row.id,
        (row) => this.#renderClose(row, this.report!.timeZone),
      );

    return html`
      <section aria-labelledby="drawer-history">
        <h2 id="drawer-history">${t("sales.drawer_history")}</h2>
        ${this.readingError && !this.sharedOutage ? dashboardReadNotice(this.readingError.error, () => this.#load(), t("sales.drawer_load_failed")) : nothing}
        ${
          drawers.length === 0
            ? nothing
            : html` <wt-combobox
                label=${t("sales.drawer_filter")}
                name="drawerId"
                show-empty-option
                search="auto"
                searchPlaceholder=${t("categories.combobox_search")}
                noResultsLabel=${t("categories.combobox_no_results")}
                .options=${[{ value: "", label: t("sales.drawer_all") }, ...drawers.map(([value, label]) => ({ value, label }))]}
                .value=${this.drawerId}
                @wt-change=${(event: CustomEvent<{ value: string }>) => {
                  this.printError = "";
                  this.drawerId = event.detail.value;
                }}
              ></wt-combobox>`
        }
        ${this.#pending() ? this.#firstRead.render("drawer-loading", this.showWaitingNotice) : nothing}
        ${pending.length ? html`<p class="muted">${t("sales.drawer_pending_dates")}</p>` : nothing}
        ${this.#printRefusal.render(this.printError === "printer.not_found" ? `${message}.` : message, t("action.close"))}
        ${renderRows(pending)} ${renderRows(completed)}
        ${this.report !== null && visible.length === 0 ? html`<wt-card>${emptyReadMessage(t("sales.drawer_empty"))}</wt-card>` : nothing}
        <div role="status">
          ${this.sentTo ? fill("sales.drawer_print_sent", { printer: this.sentTo }) : nothing}
        </div>
        <p><a href=${guideHref("sales.drawer-close-history")}>${t("sales.drawer_help")}</a></p>
      </section>
    `;
  }

  #renderClose(
    { first, recount, finished, drawerName, assigned, deleted }: Close,
    timeZone: string,
  ) {
    const locale = currentLocale();
    const date = (at: string) => formatRecentMinute(at, locale, { timeZone });
    const money = (amount: string) => formatMoney(amount, locale);
    const countLine = (count: Close["first"]) => html`
      ${fill("sales.drawer_count_detail", {
        person: count.person,
        date: date(count.at),
        counted: money(count.counted),
        expected: money(count.expected),
        difference: money(count.difference),
      })}
      ${count.cashMoved ? html`<div>${t("sales.drawer_moved")}</div>` : nothing}
    `;
    return html`
      <wt-disclosure>
        <span slot="heading">
          ${drawerName} · ${date(finished?.at ?? first.at)} ·
          ${t(finished === null ? "sales.drawer_pending" : "sales.drawer_finished")}
        </span>
        <dl>
          <dt>${t("sales.drawer_first")}</dt>
          <dd>${countLine(first)}</dd>
          ${
            recount === null
              ? nothing
              : html` <dt>${t("sales.drawer_recount")}</dt>
                  <dd>${countLine(recount)}</dd>`
          }
          ${
            finished === null
              ? nothing
              : html` <dt>${t("sales.drawer_finished")}</dt>
                  <dd>
                    ${fill("sales.drawer_finish_detail", {
                      person: finished.person,
                      bank: money(finished.bankWithdrawal),
                      left: money(finished.amountLeft),
                    })}
                  </dd>`
          }
        </dl>
        ${
          finished !== null && finished.cashAfterCount !== "0.00"
            ? html`<p>
                ${fill("sales.drawer_after_count", {
                  amount:
                    (finished.cashAfterCount.startsWith("-") ? "" : "+") +
                    money(finished.cashAfterCount),
                })}
              </p>`
            : nothing
        }
        ${
          !deleted && (assigned || finished !== null)
            ? nothing
            : html` <p class="muted">
                ${t(deleted ? "sales.drawer_deleted" : "sales.drawer_unassigned")}
              </p>`
        }
        ${
          finished === null
            ? nothing
            : html` <wt-button
                variant="secondary"
                ?disabled=${this.printer === undefined || this.printing !== ""}
                ?loading=${this.printing === finished.id}
                @click=${() => void this.#print(finished.id)}
                >${t("sales.drawer_print")}</wt-button
              >`
        }
      </wt-disclosure>
    `;
  }
}
