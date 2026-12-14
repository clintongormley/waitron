import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { subscribeLocalDay } from "@waitron/shared";
import { baseStyles, ChangeObserver, navigationGuardFor } from "@waitron/ui";
import { itemEditLink } from "@waitron/ui/src/item-edit-link.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { hasAlertMessage } from "../i18n/alerts.js";
import type { AlertView } from "../api/servers-api.js";
import {
  alertButtons,
  alertButtonTemplates,
  areaLabel,
  filingCaseLink,
  formatAlertTime,
  renderAlertMessage,
  severityLabel,
  sourceBesideArea,
  wholeTimesStyles,
} from "./alert-format.js";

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
      /* Each part after the first carries its dot in the space before its words, and the line
         starts that space's width before its box, which clips it: a part that wraps takes its dot
         to the next line's start, out of sight, so no line starts or ends with a dot. The space is
         about as wide as "· " in the small text, so parts sit as far apart as written ones. */
      .details {
        --alert-row-dot-space: calc(var(--wt-space-2) - var(--wt-space-1) / 4);
        display: block;
        max-inline-size: 100%;
        overflow-x: clip;
      }
      .parts {
        display: block;
        margin-inline-start: calc(-1 * var(--alert-row-dot-space));
      }
      .part {
        display: inline-block;
        position: relative;
        max-inline-size: 100%;
        padding-inline-start: var(--alert-row-dot-space);
        overflow-wrap: break-word;
      }
      .dot {
        position: absolute;
        inset-inline-start: 0;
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
    const parts = [
      severityLabel(alert.severity),
      areaLabel(alert.area),
      sourceBesideArea(alert),
      when ? html`<span class="time">${when}</span>` : "",
    ].filter((part) => part !== "");
    return html`<span class="meta details" data-test="alert-details"
      ><span class="parts"
        >${parts.map((part, index) =>
          index === 0
            ? html`<span class="part">${part}</span>`
            : html` <span class="part"><span class="dot">· </span>${part}</span>`,
        )}</span
      ></span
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
