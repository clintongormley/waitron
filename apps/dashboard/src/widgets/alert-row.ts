import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { subscribeLocalDay } from "@waitron/shared";
import { baseStyles, ChangeObserver, navigationGuardFor } from "@waitron/ui";
import { itemEditLink } from "@waitron/ui/src/item-edit-link.js";
import { phoneRowJoined } from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import "@waitron/ui/src/components/wt-button.js";
import { t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { hasAlertMessage } from "../i18n/alerts.js";
import type { AlertView } from "../api/servers-api.js";
import {
  alertButtons,
  type AlertButtons,
  alertDestination,
  areaLabel,
  filingCaseLink,
  formatAlertTime,
  goToLabel,
  renderAlertMessage,
  severityLabel,
  sourceBesideArea,
  wholeTimesStyles,
} from "./alert-format.js";

function emitFrom(event: MouseEvent, name: string, detail: object): void {
  event.stopPropagation();
  (event.currentTarget as HTMLElement).dispatchEvent(
    new CustomEvent(name, { bubbles: true, composed: true, detail }),
  );
}

/** The buttons `alertButtons` gives an alert. Mark handled sends `wt-alert-handle` and keeps a menu
 * open; Go to sends `wt-alert-go-to`. */
export function alertButtonTemplates(
  alert: AlertView,
  { incidentId, screen, diagnostics }: AlertButtons,
  busy: boolean,
): TemplateResult {
  return html`${
    incidentId === null
      ? nothing
      : html`<wt-button
          size="sm"
          variant="secondary"
          data-test="alert-handle"
          data-keep-open
          ?loading=${busy}
          @click=${(e: MouseEvent) => emitFrom(e, "wt-alert-handle", { incidentId, key: alert.key })}
          >${t("alerts.mark_handled")}</wt-button
        >`
  }${
    screen === null
      ? nothing
      : html`<wt-button
          size="sm"
          variant="secondary"
          data-test="alert-go-to"
          @click=${(e: MouseEvent) => emitFrom(e, "wt-alert-go-to", alertDestination(alert, screen))}
          >${goToLabel(screen)}</wt-button
        >`
  }${
    diagnostics
      ? html`<wt-button
          size="sm"
          variant="secondary"
          data-test="alert-go-to-diagnostics"
          @click=${(e: MouseEvent) => emitFrom(e, "wt-alert-go-to", { screen: "diagnostics" })}
          >${goToLabel("diagnostics")}</wt-button
        >`
      : nothing
  }`;
}

/** One alert as the bell and the Alerts page's narrow rows draw it: an edge in its severity's colour,
 * its words, one grey line, then its buttons one under another. It carries its own styles, so it
 * keeps its look inside a `wt-data-table` cell. */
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
  /** For an alert already handled: the line saying who handled it, under the grey one. A handled
   * alert offers no buttons. */
  @property({ attribute: false }) handled: TemplateResult | null = null;

  /** The first button that takes a click, for a menu that focuses its first control. */
  firstButton(): HTMLElement | null {
    return this.renderRoot.querySelector<HTMLElement>("wt-button:not([disabled])");
  }

  #details(): TemplateResult {
    const alert = this.alert;
    const when = formatAlertTime(alert.since);
    return html`<span class="meta" data-test="alert-details"
      >${phoneRowJoined(
        [
          severityLabel(alert.severity),
          areaLabel(alert.area),
          sourceBesideArea(alert),
          when ? html`<span class="time">${when}</span>` : "",
        ],
        " · ",
      )}</span
    >`;
  }

  override render(): TemplateResult {
    const alert = this.alert;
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
      ${
        this.handled === null
          ? alertButtonTemplates(alert, alertButtons(alert, this.canOpen), this.busy)
          : html`<span class="meta" data-test="alert-handled">${this.handled}</span>`
      }
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-alert-row": AlertRow;
  }
}
