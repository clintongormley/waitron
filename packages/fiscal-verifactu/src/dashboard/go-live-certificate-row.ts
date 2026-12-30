import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-banner.js";
import "@waitron/ui/src/components/wt-button.js";
import {
  actionRowStyles,
  subscribeLocale,
  type DashboardModuleContext,
  type GoLiveCertificateRow,
  type GoLiveCertificateRowState,
  type TaxDetails,
  type TaxWindow,
} from "@waitron/dashboard-kit";
import { remaining } from "./certificate-card.js";
import { certificateAccess, TAX_WINDOW } from "./certificate-dialog.js";
import { VALIDATE_WINDOW } from "./certificate-validate.js";
import type { AeatCertificateClient, CertificateCardView } from "./client.js";
import { day } from "./dates.js";
import { certificateFault } from "./go-live-cause.js";
import { installedStrip, statusStripStyles } from "./status-strip.js";
import { t } from "./strings.js";

type Card = Omit<CertificateCardView, "filing">;
type Installed = NonNullable<Card["installed"]>;
type State = GoLiveCertificateRowState;
type Step = Parameters<GoLiveCertificateRow["open"]>[0];

const keep = (words: string) => words.replaceAll(" ", "\u00a0");

/** Keeps the date, and the days left after the dot, on one line each. */
function unbroken(line: string, date: string): string {
  const [first, left] = line.replace(date, keep(date)).split(" · ");
  return left === undefined ? first! : `${first} · ${keep(left)}`;
}

/** Why Go live cannot use the certificate the box holds. */
function unusable({ revision, timeZone, installed: c }: Card, state: State): string | undefined {
  if (c?.stage === "expired") return unbroken(remaining(c, timeZone), day(c.validUntil, timeZone));
  if (c?.notAcceptedAt !== undefined) {
    const date = keep(day(c.notAcceptedAt, timeZone));
    return t("aeat_certificate.go_live.not_accepted", { date });
  }
  if (c?.taxIdMatches === false)
    return t("aeat_certificate.go_live.other_taxpayer", { nif: c.taxId!, taxId: state.taxId });
  if (c?.notYetValid)
    return t("aeat_certificate.go_live.valid_from", { date: keep(day(c.validFrom, timeZone)) });
  const { error, pressed } = state.failure ?? {};
  const fault = error && certificateFault(error);
  if (!fault || pressed?.certificateAccepted) return;
  // Another certificate has not failed, nor this one for another tax ID.
  const { certificateRevision = revision, taxId = state.taxId } = pressed ?? {};
  if (certificateRevision !== revision) return;
  if (fault === "not_for_tax_id" && taxId !== state.taxId) return;
  return t(`aeat_certificate.go_live.${fault}`, { taxId });
}

/** Whether it was the agency that refused a certificate it could accept by now. */
function askableAgain(card: Card, state: State): boolean {
  const c = card.installed;
  if (c?.stage === "expired" || c?.notYetValid || c?.taxIdMatches === false) return false;
  if (c?.notAcceptedAt !== undefined) return true;
  const { error } = state.failure ?? {};
  return !!error && certificateFault(error) === "not_for_tax_id";
}

export function certificateNeeded(state: State): string | undefined {
  const card = state.certificate as Card | null;
  if (card === null) return;
  if (card.revision === null) return t("aeat_certificate.install");
  return unusable(card, state) && t("aeat_certificate.replace");
}

@customElement("vf-go-live-certificate-row")
export class GoLiveCertificateRowElement extends LitElement implements GoLiveCertificateRow {
  static override styles = [
    baseStyles,
    actionRowStyles,
    statusStripStyles,
    css`
      :host {
        display: block;
      }
      .value {
        font-variant-numeric: tabular-nums;
      }
      .bad {
        color: var(--wt-color-danger);
        font-weight: var(--wt-font-weight-bold);
      }
      /* Kept on the page while empty, so that the strip is announced when it comes. */
      .empty {
        position: absolute;
      }
      wt-banner {
        border-radius: var(--wt-radius-md);
      }
      wt-banner [slot="message"] {
        font-weight: var(--wt-font-weight-normal);
      }
    `,
  ];

  @property({ attribute: false }) view!: State;
  @property({ attribute: false }) client!: AeatCertificateClient;
  @property({ attribute: false }) taxWindow!: () => Promise<TaxWindow>;
  @property({ attribute: false })
  permissionContinuation?: DashboardModuleContext["permissionContinuation"];
  @state() private opening = false;
  /** With the certificate it was opened over: the box refuses a Save when another was put in since. */
  @state() private dialog?: {
    card?: CertificateCardView;
    window: TaxWindow;
    details: boolean;
    edits?: Partial<TaxDetails>;
  };
  @state() private validating = false;
  /** What the Validate window is about: a new object takes its answer away. */
  #validated?: CertificateCardView;
  #opener?: HTMLElement;
  /** What a Save in the open window did, for the reading at its close. */
  #changed?: { installed: boolean };
  #unsubscribeLocale?: () => void;

  override connectedCallback(): void {
    super.connectedCallback();
    this.#unsubscribeLocale = subscribeLocale(() => this.requestUpdate());
  }

  override disconnectedCallback(): void {
    this.#unsubscribeLocale?.();
    super.disconnectedCallback();
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    const held = this.view.certificate as Card | null;
    if (!changed.has("view") || changed.get("view")?.certificate === held) return;
    this.#validated = held?.revision ? { ...held, filing: true, practice: true } : undefined;
    if (!this.#validated) this.validating = false;
  }

  protected override firstUpdated(): void {
    if (this.permissionContinuation?.takeHandOver(VALIDATE_WINDOW)) this.#validate();
    const resume = this.permissionContinuation?.takeHandOver(TAX_WINDOW) as
      "file" | { step: Step; edits: Partial<TaxDetails> } | undefined;
    if (resume === undefined) return;
    const { step, edits } = typeof resume === "object" ? resume : { step: resume };
    void this.#open(step, edits);
  }

  open(step: Step, button: HTMLElement): Promise<void> {
    if (!this.opening) this.#opener = button;
    return this.#open(step);
  }

  async #open(step: Step, edits?: Partial<TaxDetails>): Promise<void> {
    if (this.opening) return;
    const held = this.view.certificate as Card | null;
    const card = held ? { ...held, filing: true } : undefined;
    const details = step === "details";
    if (!details && !certificateAccess(this.permissionContinuation, card?.revision ?? null)) return;
    this.opening = true;
    try {
      const window = await this.taxWindow();
      if (!this.isConnected) return;
      this.dialog = { card, window, details, edits };
      this.view.opened();
    } catch (error) {
      if (this.isConnected) this.view.openFailed(error);
    } finally {
      this.opening = false;
    }
    await this.updateComplete;
  }

  #validate(button?: HTMLElement): void {
    if (this.opening || !this.#validated) return;
    this.#opener = button;
    this.#changed = { installed: false };
    this.validating = true;
    this.view.opened();
  }

  async #closed(): Promise<void> {
    this.dialog = undefined;
    this.validating = false;
    const changed = this.#changed;
    this.#changed = undefined;
    if (changed) await this.view.readAgain(changed.installed);
    await this.updateComplete;
    const opener = this.#opener?.isConnected ? this.#opener : undefined;
    (opener ?? this.shadowRoot!.querySelector<HTMLElement>("wt-button"))?.focus();
  }

  #window(): TemplateResult | typeof nothing {
    if (!this.dialog) return nothing;
    const { card, window, details, edits } = this.dialog;
    return html`<dashboard-aeat-certificate-dialog
      .client=${this.client}
      .resumedEdits=${edits}
      .startDetails=${details}
      .revision=${card?.revision ?? null}
      .taxWindow=${window}
      .savedCard=${card}
      .permissionContinuation=${this.permissionContinuation}
      @venue-identity-changed=${({ detail }: CustomEvent<{ replaced?: boolean } | null>) => {
        this.#changed = { installed: !!this.#changed?.installed || detail?.replaced === true };
      }}
      @aeat-certificate-changed=${(event: Event) => {
        event.stopPropagation();
        this.#changed ??= { installed: false };
      }}
      @wt-close=${() => void this.#closed()}
    ></dashboard-aeat-certificate-dialog>`;
  }

  #check(): TemplateResult | typeof nothing {
    if (!this.validating) return nothing;
    return html`<dashboard-aeat-certificate-validate
      .client=${this.client}
      .card=${this.#validated!}
      .permissionContinuation=${this.permissionContinuation}
      @aeat-certificate-changed=${() => void this.view.readAgain(false)}
      @aeat-certificate-replace=${async () => {
        await this.#closed();
        if (this.isConnected) await this.#open("file");
      }}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        void this.#closed();
      }}
    ></dashboard-aeat-certificate-validate>`;
  }

  /** The date it ends, red when that is near. */
  #until(c: Installed, zone: string): TemplateResult {
    const date = day(c.validUntil, zone);
    if (c.stage !== "urgent")
      return html`${t("aeat_certificate.go_live.valid_until", { date: keep(date) })}`;
    const ends =
      c.daysLeft < 2
        ? remaining(c, zone)
        : t("aeat_certificate.go_live.expires_on", { date, days: c.daysLeft });
    return html`<span class="bad">${unbroken(ends, date)}</span>`;
  }

  #row(
    value: unknown,
    action?: "replace" | "validate",
    long = false,
    under: unknown = nothing,
  ): TemplateResult {
    return html`<div class="action-row next ${long ? "long" : ""}">
      <div class="fact">
        <div class="caption">${t("aeat_certificate.title")}</div>
        <div class="value">${value}</div>
      </div>
      ${
        action === "replace"
          ? html`<wt-button
              data-test="certificate-replace"
              variant="secondary"
              ?disabled=${this.view.busy}
              ?loading=${this.opening}
              @click=${(event: Event) => void this.open("file", event.currentTarget as HTMLElement)}
              >${t("aeat_certificate.replace")}</wt-button
            >`
          : action === "validate"
            ? html`<wt-button
                data-test="certificate-validate"
                variant="secondary"
                ?disabled=${this.view.busy}
                @click=${(event: Event) => this.#validate(event.currentTarget as HTMLElement)}
                >${t("aeat_certificate.validate.title")}</wt-button
              >`
            : nothing
      }
      ${under}
    </div>`;
  }

  #certificate(card: Card): TemplateResult {
    if (card.revision === null) return this.#row(t("aeat_certificate.go_live.none"));
    const fault = unusable(card, this.view);
    if (fault) {
      const action = askableAgain(card, this.view) ? "validate" : undefined;
      return this.#row(html`<span class="bad">${fault}</span>`, action, action !== undefined);
    }
    const c = card.installed;
    if (c === null) return this.#row(t("aeat_certificate.not_recorded"), "replace");
    const holder = (c.nameDiffers && c.holder?.legalName) || "";
    const person = holder !== "" && c.holder!.kind === "person";
    const urgent = c.stage === "urgent";
    const accepted = this.view.installed && c.checkedAt !== undefined;
    const otherName = c.holder?.taxId === null ? "other_name_no_tax_id" : "other_name";
    return this.#row(
      html`${this.#until(c, card.timeZone)}${
        person
          ? html`<div class="issued-to">
              ${t("aeat_certificate.go_live.issued_to", { holder })}
            </div>`
          : nothing
      }`,
      "replace",
      urgent || person,
      html`${urgent ? html`<p class="under">${t("aeat_certificate.go_live.after_expiry")}</p>` : nothing}
        <div class="under ${accepted ? "" : "empty"}" role="status">
          ${accepted ? installedStrip(t("aeat_certificate.practice.installed_line")) : nothing}
        </div>
        ${
          holder && !person
            ? html`<wt-banner class="under" tone="warning"
                ><span slot="message"
                  >${t(`aeat_certificate.go_live.${otherName}`, { holder, name: this.view.legalName })}</span
                ></wt-banner
              >`
            : nothing
        }`,
    );
  }

  override render(): TemplateResult {
    const card = this.view.certificate as Card | null;
    return html`${card === null ? nothing : this.#certificate(card)}${this.#window()}${this.#check()}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "vf-go-live-certificate-row": GoLiveCertificateRowElement;
  }
}
