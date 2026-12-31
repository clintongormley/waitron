import { LocaleChangeController } from "../state/locale-controller.js";
import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles, formMessage, formMessageStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-banner.js";
import type { SuggestionRunView } from "../api/client.js";
import { codeMessage } from "../i18n/codes.js";
import { numberFormat } from "@waitron/shared";
import { currentLocale, fill, t } from "../i18n/t.js";

const formatCount = (value: number) =>
  numberFormat(currentLocale(), { useGrouping: true }).format(value);

export type SuggestionService = "on" | "off" | "not_connected";

export function runActive(run: SuggestionRunView | null): boolean {
  return run?.state === "sending" || run?.state === "running";
}

@customElement("dashboard-content-suggestions-bar")
export class ContentSuggestionsBar extends LitElement {
  constructor() {
    super();
    new LocaleChangeController(this);
  }
  static override styles = [
    baseStyles,
    formMessageStyles,
    css`
      :host {
        display: block;
      }
      .bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-3);
        margin-block: var(--wt-space-3);
      }
      :host([page]) .bar {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
      }
      wt-banner {
        grid-column: 1 / -1;
      }
      :host([page]) .lines {
        grid-column: 1 / -1;
        grid-row: 3;
      }
      :host([page]) .fixes {
        justify-self: start;
      }
      :host([page]) .start {
        grid-column: 2;
        grid-row: 1;
      }
      slot {
        display: contents;
      }
      ::slotted([slot="heading"]) {
        grid-column: 1;
        grid-row: 1;
        margin: 0;
      }
      ::slotted([slot="intro"]) {
        grid-column: 1 / -1;
        grid-row: 2;
        margin: 0;
      }
      .lines {
        display: grid;
        flex: 1;
        gap: var(--wt-space-1);
        min-width: min(100%, 24ch);
      }
      p {
        margin: 0;
        overflow-wrap: anywhere;
      }
      a {
        display: inline-flex;
        align-items: center;
        min-height: var(--wt-tap-min);
        color: var(--wt-color-primary-text);
      }
    `,
  ];

  /** Null until the first suggestion read answers. */
  @property({ attribute: false }) service: SuggestionService | null = null;
  @property({ attribute: false }) run: SuggestionRunView | null = null;
  @property({ attribute: false }) busy = false;
  @property({ attribute: false }) error = "";
  /** The last press was answered with no run: nothing was left to send. */
  @property({ attribute: false }) nothing = false;
  @property({ attribute: false }) cloudOrigin: string | null = null;
  @property({ type: Number }) waitingFixes = 0;
  @property({ type: Boolean }) loadingNames = false;
  @property({ type: Boolean }) reviewDisabled = false;
  @property({ type: Boolean }) reviewOnly = false;
  @property({ type: Boolean, reflect: true }) page = false;

  #ready(): boolean {
    return this.service === "on" && !this.busy && !runActive(this.run);
  }

  #press(event: MouseEvent): void {
    event.stopPropagation();
    if (!this.#ready()) return;
    this.dispatchEvent(new CustomEvent("translate-all", { bubbles: true, composed: true }));
  }

  #waiting(run: SuggestionRunView): TemplateResult {
    const one = run.waiting === 1;
    const [before, after] = t(one ? "suggestions.waiting_one" : "suggestions.waiting").split(
      "{items}",
    );
    const items = fill(one ? "suggestions.waiting_one_items" : "suggestions.waiting_items", {
      count: formatCount(run.waiting),
    });
    return html`<p>
      ${before}${this.page ? html`<strong>${items}</strong>` : items}${this.page ? after?.replace(/\.$/, "") : after}
    </p>`;
  }

  #refusal(run: SuggestionRunView, code: string) {
    const fits =
      code === "content.suggestion_limit_reached" && run.fits !== null && run.fits > 0
        ? ` ${fill("suggestions.fits", { fits: String(run.fits) })}`
        : "";
    const consent =
      code === "content.suggestion_consent_required" && this.cloudOrigin !== null
        ? html` <a
            data-test="suggestions-consent"
            href=${new URL("/account", this.cloudOrigin).href}
            target="_blank"
            rel="noopener noreferrer"
            >${t("suggestions.open_cloud")}</a
          >`
        : nothing;
    return formMessage(html`${codeMessage(code)}${fits}${consent}`);
  }

  #lines() {
    const run = this.run;
    if (this.reviewOnly) return run && run.waiting > 0 ? [this.#waiting(run)] : [];
    if (this.service === null) return [];
    if (this.service === "not_connected")
      return [
        html`<p>
          ${t("suggestions.about")}
          <a data-test="suggestions-connect" href="/cloud">${t("suggestions.connect")}</a>
        </p>`,
      ];
    if (this.service === "off") return [html`<p>${t("suggestions.off")}</p>`];
    const leave = this.page ? t("suggestions.leave") : nothing;
    if (run?.state === "sending")
      return [html`<p role="status">${t("suggestions.sending")} ${leave}</p>`];
    if (run?.state === "running")
      return [
        html`<p role="status">
          ${fill("suggestions.progress", { progress: String(run.progress), total: String(run.total) })}
          ${leave}
        </p>`,
      ];
    if (this.nothing) return [html`<p role="status">${t("suggestions.nothing")}</p>`];
    if (run === null) return this.page ? [] : [html`<p>${t("suggestions.about")}</p>`];
    if (run.state === "done") return this.page ? [] : [this.#waiting(run)];
    if (run.state === "partly_done")
      return [
        ...(this.page ? [] : [this.#waiting(run)]),
        html`<p>
          ${
            run.code === "content.suggestion_limit_reached"
              ? codeMessage(run.code)
              : fill("suggestions.partly", { failed: formatCount(run.failed) })
          }
        </p>`,
      ];
    return run.code === null ? [] : [this.#refusal(run, run.code)];
  }

  override render(): TemplateResult {
    const ready = this.#ready();
    const lines = this.#lines();
    return html`<div class="bar">
      <slot name="heading"></slot>
      <slot name="intro"></slot>
      ${lines.length || this.error ? html`<div class="lines">${lines} ${formMessage(this.error)}</div>` : nothing}
      ${
        this.waitingFixes > 0
          ? html`<wt-button
              class="fixes"
              data-test="review-fixes"
              variant=${this.page || this.reviewDisabled ? "secondary" : "primary"}
              ?disabled=${this.reviewDisabled}
              @click=${(event: MouseEvent) => {
                event.stopPropagation();
                if (!this.reviewDisabled)
                  this.dispatchEvent(
                    new CustomEvent("review-fixes", { bubbles: true, composed: true }),
                  );
              }}
              >${fill("suggestions.waiting_fixes", { count: String(this.waitingFixes) })}</wt-button
            >`
          : nothing
      }
      ${
        this.reviewOnly
          ? nothing
          : html`<wt-button
              class="start"
              data-test="translate-all"
              variant=${!this.page && (ready || this.busy) ? "primary" : "secondary"}
              ?disabled=${!ready}
              ?loading=${this.busy}
              @click=${this.#press}
              >${t("suggestions.translate_all")}</wt-button
            >`
      }
      ${
        this.page && this.run && this.run.waiting > 0
          ? html`<wt-banner tone="suggestion">
              <span slot="message">${this.#waiting(this.run)}</span>
              <wt-button
                slot="secondary"
                data-test="accept-all"
                variant="secondary"
                ?loading=${this.loadingNames}
                ?disabled=${this.reviewDisabled && !this.loadingNames}
                @click=${(event: Event) => this.dispatchEvent(new CustomEvent("accept-all", { detail: event.currentTarget, bubbles: true, composed: true }))}
                >${t("suggestions.accept_all")}</wt-button
              >
              <wt-button
                slot="secondary"
                data-test="review-suggestions"
                variant=${this.reviewDisabled ? "secondary" : "primary"}
                ?disabled=${this.reviewDisabled}
                @click=${() => this.dispatchEvent(new CustomEvent("review-suggestions", { bubbles: true, composed: true }))}
                >${t("suggestions.review_suggestions")}</wt-button
              >
            </wt-banner>`
          : nothing
      }
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-content-suggestions-bar": ContentSuggestionsBar;
  }
}
