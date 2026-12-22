import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { subscribeLocalDay } from "@waitron/shared";
import { codeOf, isUnreachableReadError, readFailureText } from "@waitron/dashboard-kit";
import {
  ListRefusalActions,
  baseStyles,
  ChangeObserver,
  type WtCountBadgeTone,
  type WtRowActions,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-count-badge.js";
import { currentLocale, t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { codeMessage } from "../i18n/codes.js";
import type { AlertView } from "../api/servers-api.js";
import { openFilingCaseIds } from "./alert-format.js";
import { AlertRow } from "./alert-row.js";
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
    ListRefusalActions.styles,
    emptyReadMessageStyles,
    firstReadNoticeStyles,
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
      /* With no rows, a refusal taller than the panel floats past its end where the window has room.
         A shorter window scrolls the panel instead, so Close can always be reached. */
      @media (min-height: 24rem) {
        wt-row-actions[data-empty]::part(popup) {
          overflow: visible;
        }
      }
      [data-keep-open] + .refusal-slot {
        --wt-floating-refusal-offset: var(--wt-space-1);
      }
      .refusal-slot {
        /* Cancel the popup's gap so the floating message moves nothing under it. */
        margin-block-end: calc(-1 * var(--wt-space-1));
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
      h2:has(+ .empty-read-message, + .refusal-slot + .empty-read-message) {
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
    const found = this.#menu()?.querySelectorAll<HTMLElement>(
      "wt-button:not([disabled]), dashboard-alert-row",
    );
    [...(found ?? [])]
      .map((element) => (element instanceof AlertRow ? element.firstButton() : element))
      .find((button) => button !== null)
      ?.focus();
  }

  protected override async getUpdateComplete(): Promise<boolean> {
    const done = await super.getUpdateComplete();
    await Promise.all(
      [...this.renderRoot.querySelectorAll("dashboard-alert-row")].map((row) => row.updateComplete),
    );
    return done;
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

  #onGoTo = (): void => {
    this.#menu()?.hide();
  };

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

  readonly #refusals = new ListRefusalActions(
    this,
    "wt-row-actions",
    () => {
      this.dispatchEvent(new CustomEvent("dismiss-alert-error"));
    },
    (event) => event.type === "wt-row-actions-toggle",
  );

  override render(): TemplateResult {
    const count = this.alerts.length;
    const openIds = openFilingCaseIds(this.alerts);
    const readError = this.readError;
    const label = count === 0 ? t("alerts.bell") : countOf("alerts.bell_count", count);
    return html`<wt-row-actions
      panel
      icon="bell"
      .iconSize=${"lg"}
      label=${label}
      data-test="alerts-menu"
      ?data-empty=${count === 0}
      @wt-row-actions-toggle=${(event: CustomEvent<{ open: boolean }>) => {
        if (!event.detail.open && this.error !== null) this.#refusals.clear();
      }}
    >
      <wt-count-badge
        slot="badge"
        data-test="alerts-count"
        .count=${count}
        tone=${badgeTone(this.alerts)}
      ></wt-count-badge>
      <h2>${t("alerts.title")}</h2>
      ${readError !== null ? this.#readFailure(readError) : nothing}
      ${
        this.error === null
          ? nothing
          : html`<div class="refusal-slot">
              ${this.#refusals.render(codeMessage(this.error), t("action.close"))}
            </div>`
      }
      ${
        count > 0
          ? html`<ul @wt-alert-go-to=${this.#onGoTo}>
              ${this.alerts.slice(0, PANEL_LIMIT).map(
                (alert) =>
                  html`<li>
                    <dashboard-alert-row
                      .alert=${alert}
                      .openIds=${openIds}
                      .canOpen=${this.canOpen}
                      ?busy=${this.busyKey === alert.key}
                    ></dashboard-alert-row>
                  </li>`,
              )}
            </ul>`
          : readError === null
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
