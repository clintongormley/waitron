import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import "@waitron/ui/src/components/wt-notice.js";
import {
  currentLocale,
  readFailure,
  subscribeLocale,
  type DashboardPermissionContinuation,
  type VenueConnectionFailure,
} from "@waitron/dashboard-kit";
import type { AeatCertificateClient, CertificateCardView } from "./client.js";
import { t, type AeatCertificateKey } from "./strings.js";
import { day, time } from "./dates.js";
import { agencyAnswer } from "./agency-test.js";
import "./certificate-dialog.js";
import "./certificate-diagnosis.js";
import { consumeDiagnosisReturn } from "./certificate-diagnosis-state.js";
import { guideHref } from "./help-guide.js";

type Installed = NonNullable<CertificateCardView["installed"]>;

function moment(iso: string, timeZone: string): string {
  return `${day(iso, timeZone)}, ${time(iso, timeZone)}`;
}

export function remaining(c: Installed, timeZone: string): string {
  if (c.stage === "expired")
    return t("aeat_certificate.expired_on", { date: day(c.validUntil, timeZone) });
  if (c.daysLeft === 0)
    return t("aeat_certificate.expires_today", { time: time(c.validUntil, timeZone) });
  if (c.daysLeft === 1) {
    return t("aeat_certificate.expires_tomorrow", { time: time(c.validUntil, timeZone) });
  }
  return t("aeat_certificate.days_left", { days: c.daysLeft });
}

function urgentLine(c: Installed, timeZone: string): string {
  if (c.daysLeft === 0) {
    return t("aeat_certificate.urgent_today", { time: time(c.validUntil, timeZone) });
  }
  if (c.daysLeft === 1) {
    return t("aeat_certificate.urgent_tomorrow", { time: time(c.validUntil, timeZone) });
  }
  return t("aeat_certificate.urgent", { days: c.daysLeft });
}

function statusLine(c: Installed, timeZone: string, practice: boolean): string {
  const date = day(c.validUntil, timeZone);
  if (c.stage === "expired") {
    return t(practice ? "aeat_certificate.refused.expired" : "aeat_certificate.expired", { date });
  }
  if (c.stage === "urgent") {
    const line = urgentLine(c, timeZone);
    return practice ? line : `${line} ${t("aeat_certificate.urgent_waits")}`;
  }
  return t(`aeat_certificate.warning_${c.kind}`, { date });
}

function cardStatus(
  c: Installed,
  { timeZone, practice, goLiveRefusal: refusal }: CertificateCardView,
): { stage: string; text: string } | null {
  const stage = "not-accepted";
  if (c.notAcceptedAt !== undefined) {
    const line = practice ? "practice.not_accepted_on" : "not_accepted_on";
    return {
      stage,
      text: t(`aeat_certificate.${line}`, { date: day(c.notAcceptedAt, timeZone) }),
    };
  }
  if (refusal && agencyAnswer(refusal.rejectionCodes[0] ?? null).words === "certificate") {
    const details = { taxId: refusal.taxId, date: day(refusal.at, timeZone) };
    return { stage, text: t("aeat_certificate.practice.refused_for", details) };
  }
  return c.stage === null
    ? null
    : { stage: c.stage, text: statusLine(c, timeZone, practice === true) };
}

@customElement("dashboard-aeat-certificate-card")
export class AeatCertificateCard extends LitElement {
  static override styles = [
    baseStyles,
    firstReadNoticeStyles,
    FirstListRead.insideCardStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      section {
        display: grid;
        gap: var(--wt-space-4);
        background: var(--wt-color-surface);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-lg);
        padding: var(--wt-space-4);
        margin: 0;
        min-width: 0;
      }
      header {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--wt-space-2) var(--wt-space-3);
      }
      .heading,
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-2);
      }
      .heading {
        align-items: center;
      }
      h2 {
        margin: 0;
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
      }
      p {
        margin: 0;
      }
      .status {
        display: flex;
        align-items: baseline;
        gap: var(--wt-space-2);
        padding: var(--wt-space-3);
        border: 1px solid var(--wt-color-warning);
        border-radius: var(--wt-radius-md);
      }
      .status[data-stage="urgent"],
      .status[data-stage="expired"],
      .status[data-stage="not-accepted"] {
        border-color: var(--wt-color-danger);
      }
      .status[data-stage="installed"] {
        border-color: var(--wt-color-success);
      }
      .dot {
        flex: none;
        width: var(--wt-space-3);
        height: var(--wt-space-3);
        border-radius: var(--wt-radius-full);
        background: var(--wt-color-warning);
      }
      .status[data-stage="urgent"] .dot,
      .status[data-stage="expired"] .dot,
      .status[data-stage="not-accepted"] .dot {
        background: var(--wt-color-danger);
      }
      .status[data-stage="installed"] .dot {
        background: var(--wt-color-success);
      }
      dl {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 2fr);
        gap: var(--wt-space-3) var(--wt-space-4);
        margin: 0;
      }
      dt,
      .muted {
        color: var(--wt-color-text-muted);
      }
      dd {
        margin: 0;
        color: var(--wt-color-text);
        overflow-wrap: anywhere;
      }
      dd[data-stage="warning"] {
        font-weight: var(--wt-font-weight-bold);
      }
      dd[data-stage="urgent"],
      dd[data-stage="expired"] {
        font-weight: var(--wt-font-weight-bold);
        color: var(--wt-color-danger);
      }
      .mismatch {
        color: var(--wt-color-danger);
      }
      /* A media query cannot read a custom property; this repeats the settings cards' breakpoint. */
      @media (max-width: 48rem) {
        dl {
          grid-template-columns: minmax(0, 1fr);
          gap: var(--wt-space-1);
        }
        dd {
          margin: 0 0 var(--wt-space-2);
        }
      }
    `,
  ];

  @property({ attribute: false }) client!: AeatCertificateClient;
  @property({ attribute: false }) readOnly = false;
  @property({ attribute: false }) permissionContinuation?: DashboardPermissionContinuation;
  @property({ attribute: false }) onConnectionFailure?: VenueConnectionFailure;
  @state() private diagnosing = false;
  #diagnosisSource: "installed" | "candidate" = "installed";
  @state() private card?: CertificateCardView;
  @state() private loadError?: ReturnType<typeof readFailure>;
  readonly #firstRead = new FirstListRead(this, () => !this.card && !this.loadError, {
    locale: currentLocale,
  });
  @state() private dialog?: { revision: string | null };
  /** When AEAT answered the check of a certificate this card just installed. */
  @state() private checkedAt?: string;
  /** Set when the open dialog learned the vault changed under it; closing it then reads again. */
  #stale = false;
  #generation = 0;
  #unsubscribeLocale?: () => void;

  readonly #refresh = () => void this.#load();
  override connectedCallback(): void {
    super.connectedCallback();
    document.addEventListener("venue-identity-changed", this.#refresh);
    this.#unsubscribeLocale = subscribeLocale(() => this.requestUpdate());
    if (this.permissionContinuation) {
      const source = consumeDiagnosisReturn(this.permissionContinuation);
      if (source !== undefined) {
        this.#diagnosisSource = source;
        this.diagnosing = true;
      }
    }
    void this.#load();
  }

  override disconnectedCallback(): void {
    this.#generation += 1;
    document.removeEventListener("venue-identity-changed", this.#refresh);
    this.#unsubscribeLocale?.();
    this.onConnectionFailure?.(false, () => this.#load());
    super.disconnectedCallback();
  }

  async #load(): Promise<void> {
    const generation = ++this.#generation;
    try {
      const card = await this.client.read();
      if (generation !== this.#generation) return;
      this.card = card;
      if (!card.filing) this.diagnosing = false;
      this.#setLoadError(undefined);
    } catch (error) {
      if (generation === this.#generation)
        this.#setLoadError(readFailure(error, t("aeat_certificate.load_error")));
    }
  }

  #setLoadError(failure: ReturnType<typeof readFailure> | undefined): void {
    this.loadError = failure;
    this.onConnectionFailure?.(failure?.unreachable ?? false, () => this.#load());
  }

  #action(card: CertificateCardView): TemplateResult | typeof nothing {
    if (this.readOnly || !card.filing) return nothing;
    const stage = card.installed === null ? undefined : cardStatus(card.installed, card)?.stage;
    const urgent = stage === "urgent" || stage === "expired" || stage === "not-accepted";
    const label = card.revision === null ? "aeat_certificate.install" : "aeat_certificate.replace";
    return html`<wt-button
      data-test="certificate-action"
      variant=${urgent ? "primary" : "secondary"}
      @click=${() => {
        this.checkedAt = undefined;
        this.dialog = { revision: card.revision };
      }}
      >${t(label)}</wt-button
    >`;
  }

  #row(label: AeatCertificateKey, test: string, value: unknown, stage?: string): TemplateResult {
    return html`<dt>${t(label)}</dt>
      <dd data-test=${test} data-stage=${stage ?? nothing}>${value}</dd>`;
  }

  #taxId(c: Installed): TemplateResult {
    if (c.taxId === null)
      return html`<span class="muted">${t("aeat_certificate.no_tax_id")}</span>`;
    if (c.taxIdMatches === false) {
      return html`${c.taxId}
        <span class="mismatch">· ${t("aeat_certificate.does_not_match")}</span>`;
    }
    return html`${c.taxId} <span class="muted">· ${t("aeat_certificate.matches")}</span>`;
  }

  #installedBy(c: Installed): string {
    if (c.source === "setup") return t("aeat_certificate.during_setup");
    return c.installedByName ?? t("aeat_certificate.not_recorded");
  }

  #acceptedRow(card: CertificateCardView, c: Installed): TemplateResult | typeof nothing {
    if (card.practice) {
      return c.checkedAt === undefined
        ? nothing
        : this.#row(
            "aeat_certificate.practice.accepted",
            "accepted",
            moment(c.checkedAt, card.timeZone),
          );
    }
    return this.#row(
      "aeat_certificate.last_accepted",
      "last-accepted",
      c.lastAcceptedAt === null
        ? t("aeat_certificate.none_since_installed")
        : moment(c.lastAcceptedAt, card.timeZone),
    );
  }

  #body(card: CertificateCardView): TemplateResult {
    const message = (key: AeatCertificateKey) =>
      html`<p data-test="certificate-message">${t(key)}</p>`;
    if (!card.filing) return message("aeat_certificate.not_filing");
    const c = card.installed;
    if (c === null) {
      if (card.revision === null) {
        return message(
          card.practice
            ? "aeat_certificate.practice.none_installed"
            : "aeat_certificate.none_installed",
        );
      }
      return html`<dl>
        ${this.#row("aeat_certificate.installed", "installed", t("aeat_certificate.not_recorded"))}
      </dl>`;
    }
    const zone = card.timeZone;
    const status = cardStatus(c, card);
    const until =
      c.stage === "expired"
        ? remaining(c, zone)
        : status?.stage === "not-accepted"
          ? day(c.validUntil, zone)
          : `${day(c.validUntil, zone)} · ${remaining(c, zone)}`;
    return html`${
        this.checkedAt === undefined
          ? nothing
          : html`<p class="status" data-test="certificate-installed" data-stage="installed">
              <span class="dot" aria-hidden="true"></span
              ><span
                >${card.practice ? t("aeat_certificate.practice.installed_line") : t("aeat_certificate.installed_line", { time: time(this.checkedAt, zone) })}</span
              >
            </p>`
      }${
        status === null
          ? nothing
          : html`<wt-notice duration="0">
              <p class="status" data-test="certificate-status" data-stage=${status.stage}>
                <span class="dot" aria-hidden="true"></span><span>${status.text}</span>
              </p>
            </wt-notice>`
      }
      <dl>
        ${this.#row("aeat_certificate.issued_to", "issued-to", c.organisation ?? "—")}
        ${this.#row("aeat_certificate.tax_id", "tax-id", this.#taxId(c))}
        ${this.#row("aeat_certificate.type", "type", t(`aeat_certificate.kind.${c.kind}`))}
        ${this.#row("aeat_certificate.issued_by", "issued-by", c.issuer ?? "—")}
        ${this.#row("aeat_certificate.valid_from", "valid-from", day(c.validFrom, zone))}
        ${this.#row("aeat_certificate.valid_until", "valid-until", until, c.stage ?? undefined)}
        ${this.#row(
          "aeat_certificate.installed",
          "installed",
          `${moment(c.installedAt, zone)} · ${this.#installedBy(c)}`,
        )}
        ${this.#acceptedRow(card, c)}
      </dl>`;
  }

  #windows(card: CertificateCardView | undefined): TemplateResult {
    return html`${
      this.dialog === undefined
        ? nothing
        : html`<dashboard-aeat-certificate-dialog
            .client=${this.client}
            .revision=${this.dialog.revision}
            .savedCard=${card!}
            .permissionContinuation=${this.permissionContinuation}
            @aeat-certificate-installed=${(event: CustomEvent<{ checkedAt: string }>) => {
              event.stopPropagation();
              this.checkedAt = event.detail.checkedAt;
              void this.#load();
            }}
            @aeat-certificate-changed=${(event: Event) => {
              event.stopPropagation();
              this.#stale = true;
            }}
            @wt-close=${() => {
              this.dialog = undefined;
              if (!this.#stale) return;
              this.#stale = false;
              void this.#load();
            }}
          ></dashboard-aeat-certificate-dialog>`
    }
    ${
      this.diagnosing && card?.filing
        ? html`<dashboard-aeat-certificate-diagnosis
            .client=${this.client}
            .savedCard=${card}
            .source=${this.#diagnosisSource}
            .readOnly=${this.readOnly}
            .permissionContinuation=${this.permissionContinuation}
            @diagnosis-reload-card=${(event: Event) => {
              event.stopPropagation();
              void this.#load();
            }}
            @diagnosis-edit=${(event: Event) => {
              event.stopPropagation();
              if (!this.readOnly && card.filing) this.dialog = { revision: card.revision };
            }}
            @wt-close=${(event: Event) => {
              event.stopPropagation();
              this.diagnosing = false;
              void this.updateComplete.then(() =>
                this.shadowRoot
                  ?.querySelector<HTMLElement>("[data-test=certificate-diagnose]")
                  ?.focus(),
              );
            }}
          ></dashboard-aeat-certificate-diagnosis>`
        : nothing
    }`;
  }

  override render(): TemplateResult {
    const failure = this.loadError;
    return html`${
      failure?.unreachable && this.onConnectionFailure ? nothing : this.#card(failure)
    }${this.#windows(this.card)}`;
  }

  #card(failure: ReturnType<typeof readFailure> | undefined): TemplateResult {
    const card = this.card;
    const state = failure ? "failed" : card === undefined ? "loading" : "loaded";
    const filing = state === "loaded" && card?.filing;
    return html`<section aria-labelledby="aeat-certificate-title" data-state=${state}>
      <header>
        <div class="heading">
          <h2 id="aeat-certificate-title">${t("aeat_certificate.title")}</h2>
          ${
            filing
              ? html`<wt-help-tooltip
                  mode="help-mode"
                  aria-label=${t("aeat_certificate.help_label")}
                  guide-href=${guideHref("aeat-certificate")}
                  guide-label=${t("aeat_certificate.help_guide")}
                  >${t("aeat_certificate.help")}</wt-help-tooltip
                >`
              : nothing
          }
        </div>
        ${
          state === "loaded"
            ? html`<div class="actions">
                ${this.#action(card!)}
                ${
                  filing
                    ? html`<wt-button
                        data-test="certificate-diagnose"
                        variant="secondary"
                        @click=${() => {
                          this.#diagnosisSource = "installed";
                          this.diagnosing = true;
                        }}
                        >${t("aeat_certificate.diagnosis.title")}</wt-button
                      >`
                    : nothing
                }
              </div>`
            : nothing
        }
      </header>
      ${
        failure
          ? firstReadNotice(
              failure.unreachable ? "unreachable" : { failed: failure.message },
              readStateCopy(currentLocale()),
              () => this.#load(),
              true,
            )
          : card
            ? this.#body(card)
            : this.#firstRead.render()
      }
    </section>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-aeat-certificate-card": AeatCertificateCard;
  }
}
