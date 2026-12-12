import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { subscribeLocalDay } from "@waitron/shared";
import { codeOf, isUnreachableReadError, readFailureText } from "@waitron/dashboard-kit";
import {
  baseStyles,
  ChangeObserver,
  navigationGuardFor,
  type WtCountBadgeTone,
  type WtRowActions,
} from "@waitron/ui";
import { itemEditLink } from "@waitron/ui/src/item-edit-link.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-count-badge.js";
import { currentLocale, t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { codeMessage } from "../i18n/codes.js";
import { hasAlertMessage } from "../i18n/alerts.js";
import type { AlertView } from "../api/servers-api.js";
import {
  areaLabel,
  filingCaseLink,
  formatAlertTime,
  goToLabel,
  incidentIdOf,
  openFilingCaseIds,
  renderAlertMessage,
  screenTargetOf,
  alertDestination,
  type AlertDestination,
  severityLabel,
  streamAlertSuggestsDiagnostics,
  wholeTimesStyles,
} from "./alert-format.js";
import { countOf } from "./count-text.js";

export const PANEL_LIMIT = 5;

function badgeTone(alerts: readonly AlertView[]): WtCountBadgeTone {
  if (alerts.some((alert) => alert.severity === "error")) return "error";
  if (alerts.some((alert) => alert.severity === "warning")) return "warning";
  return "notice";
}

@customElement("dashboard-alerts-bell")
export class AlertsBell extends LitElement {
  constructor() {
    super();
    new LocaleChangeController(this);
    new ChangeObserver(this, subscribeLocalDay);
  }

  static override styles = [
    baseStyles,
    emptyReadMessageStyles,
    firstReadNoticeStyles,
    wholeTimesStyles,
    css`
      :host {
        display: inline-flex;
      }
      wt-row-actions::part(trigger) {
        display: grid;
        place-items: center;
      }
      wt-count-badge {
        margin-block-start: calc(-1 * var(--wt-space-1));
      }
      wt-count-badge::part(badge) {
        min-inline-size: var(--wt-space-4);
        line-height: var(--wt-space-3);
      }
      wt-row-actions::part(popup) {
        width: 44ch;
        max-width: calc(100vw - 2 * var(--wt-space-2));
        max-height: 70vh;
        overflow-y: auto;
        scroll-padding-block-end: calc(var(--wt-tap-min) + var(--wt-space-3));
      }
      .see-all {
        position: sticky;
        inset-block-end: 0;
        background: var(--wt-color-surface);
      }
      /* The shell's drawer breakpoint (DRAWER_BREAKPOINT in sidebar-fold.ts): a media query cannot read a token. */
      @media (max-width: 48rem) {
        wt-row-actions::part(popup) {
          width: calc(100vw - 2 * var(--wt-space-2));
        }
      }
      h2 {
        margin: 0;
        padding: var(--wt-space-1) var(--wt-space-2);
        font-size: var(--wt-font-size-md);
      }
      h2:has(+ .empty-read-message) {
        padding-block-end: 0;
      }
      ul {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-2);
        margin: 0;
        padding: 0;
        list-style: none;
      }
      li {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: var(--wt-space-1);
        padding: var(--wt-space-2);
        border-inline-start: var(--wt-space-1) solid var(--wt-color-border);
      }
      li[data-severity="error"] {
        border-inline-start-color: var(--wt-color-danger);
      }
      li[data-severity="warning"] {
        border-inline-start-color: var(--wt-color-warning);
      }
      li[data-severity="notice"] {
        border-inline-start-color: var(--wt-color-primary);
      }
      li a {
        color: var(--wt-color-primary-text);
      }
      .meta {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      .error {
        margin: 0;
        padding: var(--wt-space-2);
      }
    `,
  ];

  @property({ attribute: false }) alerts: AlertView[] = [];
  @property({ attribute: false }) canOpen: (screen: string) => boolean = () => false;
  @property({ attribute: false }) error: string | null = null;
  @property({ attribute: false }) readError: unknown = null;
  @property({ attribute: false }) retryRead: () => Promise<void> = () => Promise.resolve();
  @property({ attribute: false }) busyKey: string | null = null;
  @state() private retrying = false;

  #menu(): WtRowActions | null {
    return this.renderRoot.querySelector<WtRowActions>("wt-row-actions");
  }

  open(): void {
    this.#menu()?.show();
  }

  /** See all is always rendered, so there is always a button to focus. */
  focusPanel(): void {
    this.#menu()?.querySelector<HTMLElement>("wt-button:not([disabled])")?.focus();
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (
      changed.has("readError") &&
      this.readError === null &&
      this.shadowRoot?.activeElement?.hasAttribute("data-first-read-retry")
    )
      this.renderRoot.querySelector<HTMLElement>("[data-test=alerts-see-all]")?.focus();
  }

  #emit(name: string, detail: object): void {
    this.dispatchEvent(new CustomEvent(name, { bubbles: true, composed: true, detail }));
  }

  #onHandle(event: MouseEvent, alert: AlertView, incidentId: string): void {
    event.stopPropagation();
    this.#emit("wt-alert-handle", { incidentId, key: alert.key });
  }

  #onGoTo(event: MouseEvent, destination: AlertDestination): void {
    event.stopPropagation();
    this.#menu()?.hide();
    this.#emit("wt-alert-go-to", destination);
  }

  #onSeeAll(event: MouseEvent): void {
    event.stopPropagation();
    this.#menu()?.hide();
    this.#emit("wt-alerts-see-all", {});
  }

  #retry = async (): Promise<void> => {
    this.retrying = true;
    try {
      await this.retryRead();
    } finally {
      this.retrying = false;
    }
  };

  #readFailure(error: unknown): TemplateResult {
    return html`<div data-keep-open>
      ${firstReadNotice(
        isUnreachableReadError(error)
          ? "unreachable"
          : { failed: readFailureText(codeOf(error), t("alerts.load_error"), "") },
        readStateCopy(currentLocale()),
        this.#retry,
        true,
        this.retrying,
      )}
    </div>`;
  }

  #item(alert: AlertView, openIds: ReadonlySet<unknown>): TemplateResult {
    const incidentId = incidentIdOf(alert);
    const screen = screenTargetOf(alert, this.canOpen);
    const when = formatAlertTime(alert.since);
    return html`<li data-severity=${alert.severity} data-test="alert-item">
      <span
        >${renderAlertMessage(alert, filingCaseLink(alert, openIds, this.canOpen), (href, label) =>
          itemEditLink({
            test: "alert-filing-case",
            href,
            disabled: false,
            content: html`${label}`,
            open: () => void navigationGuardFor(window)?.write(href),
          }),
        )}</span
      >
      ${hasAlertMessage(alert.code) ? nothing : html`<span class="meta">${alert.code}</span>`}
      <span class="meta"
        >${severityLabel(alert.severity)} ·
        ${areaLabel(alert.area)}${when ? ` · ${when}` : ""}</span
      >
      ${
        incidentId === null
          ? nothing
          : html`<wt-button
              size="sm"
              variant="secondary"
              data-test="alert-handle"
              data-keep-open
              ?loading=${this.busyKey === alert.key}
              @click=${(e: MouseEvent) => this.#onHandle(e, alert, incidentId)}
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
        this.canOpen("diagnostics") && streamAlertSuggestsDiagnostics(alert)
          ? html`<wt-button
              size="sm"
              variant="secondary"
              data-test="alert-go-to-diagnostics"
              @click=${(e: MouseEvent) => this.#onGoTo(e, { screen: "diagnostics" })}
              >${goToLabel("diagnostics")}</wt-button
            >`
          : nothing
      }
    </li>`;
  }

  override render(): TemplateResult {
    const count = this.alerts.length;
    const openIds = openFilingCaseIds(this.alerts);
    const readError = this.readError;
    const label = count === 0 ? t("alerts.bell") : countOf("alerts.bell_count", count);
    return html`<wt-row-actions
      panel
      icon="bell"
      align="end"
      .iconSize=${"lg"}
      label=${label}
      data-test="alerts-menu"
    >
      <wt-count-badge
        slot="badge"
        data-test="alerts-count"
        .count=${count}
        tone=${badgeTone(this.alerts)}
      ></wt-count-badge>
      <h2>${t("alerts.title")}</h2>
      ${
        readError !== null
          ? this.#readFailure(readError)
          : this.error === null
            ? nothing
            : html`<p class="error" role="alert">${codeMessage(this.error)}</p>`
      }
      ${
        count > 0
          ? html`<ul>
              ${this.alerts.slice(0, PANEL_LIMIT).map((alert) => this.#item(alert, openIds))}
            </ul>`
          : this.error === null && readError === null
            ? emptyReadMessage(t("alerts.none"))
            : nothing
      }
      <wt-button class="see-all" data-test="alerts-see-all" @click=${this.#onSeeAll}
        >${t("alerts.see_all")}</wt-button
      >
    </wt-row-actions>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-alerts-bell": AlertsBell;
  }
}
