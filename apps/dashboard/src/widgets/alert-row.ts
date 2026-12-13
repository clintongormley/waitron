import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { subscribeLocalDay } from "@waitron/shared";
import { baseStyles, ChangeObserver, navigationGuardFor } from "@waitron/ui";
import { itemEditLink } from "@waitron/ui/src/item-edit-link.js";
import "@waitron/ui/src/components/wt-button.js";
import { t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { hasAlertMessage } from "../i18n/alerts.js";
import type { AlertView } from "../api/servers-api.js";
import {
  alertDestination,
  areaLabel,
  type AlertDestination,
  filingCaseLink,
  formatAlertTime,
  goToLabel,
  incidentIdOf,
  renderAlertMessage,
  screenTargetOf,
  severityLabel,
  sourceLabel,
  streamAlertSuggestsDiagnostics,
  wholeTimesStyles,
} from "./alert-format.js";

/** A no-break space before it: a line never starts with a dot. */
const DOT = "\u00a0· ";

/** One alert as the bell and the Alerts page draw it: an edge in its severity's colour, its words,
 * one grey line, then its buttons one under another. It carries its own styles, so it keeps its look
 * inside a `wt-data-table` cell. Mark handled sends `wt-alert-handle` and keeps a menu open; Go to
 * sends `wt-alert-go-to`. */
@customElement("dashboard-alert-row")
export class AlertRow extends LitElement {
  constructor() {
    super();
    new LocaleChangeController(this);
    new ChangeObserver(this, subscribeLocalDay);
  }

  static override styles = [
    baseStyles,
    wholeTimesStyles,
    css`
      :host {
        display: block;
        font-weight: var(--wt-font-weight-normal);
      }
      .row {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: var(--wt-space-1);
        padding: var(--wt-space-2);
        border-inline-start: var(--wt-space-1) solid var(--wt-color-border);
      }
      .row[data-severity="error"] {
        border-inline-start-color: var(--wt-color-danger);
      }
      .row[data-severity="warning"] {
        border-inline-start-color: var(--wt-color-warning);
      }
      .row[data-severity="notice"] {
        border-inline-start-color: var(--wt-color-primary);
      }
      a {
        color: var(--wt-color-primary-text);
      }
      .meta {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
    `,
  ];

  @property({ attribute: false }) alert!: AlertView;
  /** The filing cases still open, from `openFilingCaseIds` over the whole list. */
  @property({ attribute: false }) openIds: ReadonlySet<unknown> = new Set();
  @property({ attribute: false }) canOpen: (screen: string) => boolean = () => false;
  @property({ type: Boolean }) busy = false;
  /** False for a list of alerts already handled. */
  @property({ attribute: false }) offersButtons = true;
  /** A line under the grey one, such as who handled the alert. */
  @property({ attribute: false }) handled: TemplateResult | null = null;

  #emit(name: string, detail: object): void {
    this.dispatchEvent(new CustomEvent(name, { bubbles: true, composed: true, detail }));
  }

  #onHandle(event: MouseEvent, incidentId: string): void {
    event.stopPropagation();
    this.#emit("wt-alert-handle", { incidentId, key: this.alert.key });
  }

  #onGoTo(event: MouseEvent, destination: AlertDestination): void {
    event.stopPropagation();
    this.#emit("wt-alert-go-to", destination);
  }

  #details(): TemplateResult {
    const alert = this.alert;
    const area = areaLabel(alert.area);
    const from = sourceLabel(alert);
    const when = formatAlertTime(alert.since);
    const shown = [severityLabel(alert.severity), area, from === area ? "" : from];
    return html`<span class="meta" data-test="alert-details"
      >${shown.filter((item) => item !== "").join(DOT)}${
        when ? html`${DOT}<span class="time">${when}</span>` : nothing
      }</span
    >`;
  }

  override render(): TemplateResult {
    const alert = this.alert;
    const buttons = this.offersButtons;
    const incidentId = buttons ? incidentIdOf(alert) : null;
    const screen = buttons ? screenTargetOf(alert, this.canOpen) : null;
    return html`<div class="row" data-severity=${alert.severity} data-test="alert-item">
      <span data-test="alert-words"
        >${renderAlertMessage(
          alert,
          filingCaseLink(alert, this.openIds, this.canOpen),
          (href, label) =>
            itemEditLink({
              test: "alert-filing-case",
              href,
              disabled: false,
              content: html`${label}`,
              open: () => void navigationGuardFor(window)?.write(href),
            }),
        )}</span
      >
      ${hasAlertMessage(alert.code) ? nothing : html`<span class="meta" data-test="alert-code">${alert.code}</span>`}
      ${this.#details()}
      ${this.handled === null ? nothing : html`<span class="meta" data-test="alert-handled">${this.handled}</span>`}
      ${
        incidentId === null
          ? nothing
          : html`<wt-button
              size="sm"
              variant="secondary"
              data-test="alert-handle"
              data-keep-open
              ?loading=${this.busy}
              @click=${(e: MouseEvent) => this.#onHandle(e, incidentId)}
              >${t("alerts.mark_handled")}</wt-button
            >`
      }
      ${
        screen === null
          ? nothing
          : html`<wt-button
              size="sm"
              variant="secondary"
              data-test="alert-go-to"
              @click=${(e: MouseEvent) => this.#onGoTo(e, alertDestination(alert, screen))}
              >${goToLabel(screen)}</wt-button
            >`
      }
      ${
        buttons && this.canOpen("diagnostics") && streamAlertSuggestsDiagnostics(alert)
          ? html`<wt-button
              size="sm"
              variant="secondary"
              data-test="alert-go-to-diagnostics"
              @click=${(e: MouseEvent) => this.#onGoTo(e, { screen: "diagnostics" })}
              >${goToLabel("diagnostics")}</wt-button
            >`
          : nothing
      }
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-alert-row": AlertRow;
  }
}
