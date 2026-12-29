import { html, type TemplateResult } from "lit";
import { createRef, ref } from "lit/directives/ref.js";
import "@waitron/ui/src/components/wt-file-input.js";
import "@waitron/ui/src/components/wt-input.js";
import { detailRow, EMPTY_REQUIRED } from "@waitron/ui";
import { currentLocale, type TaxDetails, type TaxDetailsSave } from "@waitron/dashboard-kit";
import type { AeatCertificateClient, CertificateCheck, CertificateRead } from "./client.js";
import { day } from "./dates.js";
import { CERTIFICATE_MAX_BYTES } from "../certificate-limits.js";
import { certificatePasswordVisibility, t } from "./strings.js";

export type CertificateDraft = { file: File | null; passphrase: string };
export type CertificateField = "file" | "passphrase";
export type CertificateRefusal = { field?: CertificateField; message: string };

interface CertificateFieldsState {
  timeZone?: string;
  busy: boolean;
  /** The form's own checks show once it was pressed. */
  pressed: boolean;
  refusal?: CertificateRefusal;
  changed(field: CertificateField): void;
}

async function base64Of(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let at = 0; at < bytes.length; at += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  }
  return btoa(binary);
}

/** The file field's words; a touch screen has nothing to drag, so it is not told to drop a file. */
export const certificateFileCopy = () => ({
  drop: matchMedia("(hover: none)").matches ? "" : t("aeat_certificate.dialog.file_drop"),
  choose: t("aeat_certificate.dialog.file_choose"),
  replace: t("aeat_certificate.dialog.file_replace"),
  previewAlt: t("aeat_certificate.dialog.file_preview"),
});

/** The certificate's file and passphrase. The form that draws them draws again when `changed` is
 * called, and calls `clear` when the account changes. */
export class CertificateFields {
  draft: CertificateDraft = { file: null, passphrase: "" };
  readonly #passphrase = createRef<HTMLElementTagNameMap["wt-input"]>();

  #opened?: Extract<CertificateRead, { outcome: "read" }>;

  #valid?: { file: File | null; taxId: string; legalName?: string };

  validFor({ taxId, legalName }: TaxDetails): boolean {
    const valid = this.#valid;
    return (
      valid !== undefined &&
      valid.file === this.draft.file &&
      (!valid.file || !!this.#opened) &&
      valid.taxId === taxId &&
      (valid.legalName === undefined || valid.legalName === legalName)
    );
  }

  invalidate(): void {
    this.#valid = undefined;
  }

  canSave(details: TaxDetails, expected: TaxDetails, revision: string | null): boolean {
    const replacement = this.draft.file && !this.#opened?.installed;
    const changedId = revision !== null && details.taxId !== expected.taxId;
    return (!replacement && !changedId) || this.validFor(details);
  }

  async saveBody(
    details: TaxDetails,
    expected: TaxDetails,
    expectedRevision: string | null,
    signal: AbortSignal,
  ): Promise<TaxDetailsSave | undefined> {
    const draft = this.draft;
    if (signal.aborted || !this.canSave(details, expected, expectedRevision)) return;
    const body = { ...details, expected };
    if (!draft.file || this.#opened?.installed) return body;
    const file = await this.value();
    if (!file || signal.aborted || draft !== this.draft) return;
    return { ...body, certificate: { ...file, expectedRevision } };
  }

  async check(
    client: AeatCertificateClient,
    details: TaxDetails,
    signal: AbortSignal,
  ): Promise<CertificateCheck | undefined> {
    this.#valid = undefined;
    const draft = this.draft;
    const { taxId, legalName } = details;
    // A check without a file asks the box to use the installed certificate.
    if (draft.file && !this.#opened) return;
    const file = draft.file && !this.#opened?.installed ? await this.value() : undefined;
    if (signal.aborted || draft !== this.draft) return;
    const answer = await client.check({ taxId, legalName }, file, signal);
    if (signal.aborted || draft !== this.draft) return;
    if (answer.reason === "valid") {
      this.#valid = {
        file: draft.file,
        taxId,
        legalName: answer.nameBound ? legalName : undefined,
      };
    }
    return answer;
  }

  async read(
    client: AeatCertificateClient,
    signal: AbortSignal,
  ): Promise<CertificateRead | undefined> {
    const draft = this.draft;
    const file = await this.value();
    if (!file || signal.aborted || draft !== this.draft) return;
    const answer = await client.readFile(file, signal);
    if (signal.aborted || draft !== this.draft) return;
    this.#opened = answer.outcome === "read" ? answer : undefined;
    return answer;
  }

  clear(): void {
    this.#valid = undefined;
    this.#opened = undefined;
    this.draft = { file: null, passphrase: "" };
    this.#passphrase.value?.maskPassword();
  }

  get failsOwnChecks(): boolean {
    return this.#check("file") !== "" || this.#check("passphrase") !== "";
  }

  /** Nothing while a field is empty or fails its own check. */
  async value(): Promise<{ pfxBase64: string; passphrase: string } | undefined> {
    const { file, passphrase } = this.draft;
    if (file === null || this.failsOwnChecks) return undefined;
    return { pfxBase64: await base64Of(file), passphrase };
  }

  #check(field: CertificateField): string {
    if (field === "file") {
      if (this.draft.file === null) return EMPTY_REQUIRED;
      return this.draft.file.size > CERTIFICATE_MAX_BYTES
        ? t("aeat_certificate.refused.too_large")
        : "";
    }
    return this.draft.passphrase === "" ? EMPTY_REQUIRED : "";
  }

  #error(field: CertificateField, { pressed, refusal }: CertificateFieldsState): string {
    const own = pressed ? this.#check(field) : "";
    return own || (refusal?.field === field ? refusal.message : "");
  }

  render(state: CertificateFieldsState): TemplateResult {
    return html`${this.#file(state)} ${this.#password(state)}`;
  }

  #file(state: CertificateFieldsState): TemplateResult {
    const error = this.#error("file", state);
    const facts =
      this.#opened && state.timeZone && !error
        ? certificateFacts(this.#opened, state.timeZone)
        : null;
    const replace = facts
      ? html`<wt-button slot="trigger" variant="secondary" ?disabled=${state.busy}
          >${t("aeat_certificate.dialog.file_replace")}</wt-button
        >`
      : null;
    const picker = html`<wt-file-input
      ?trigger=${!!facts}
      name="certificate-file"
      .locale=${currentLocale()}
      accept=".pfx,.p12"
      label=${t("aeat_certificate.dialog.file_label")}
      required
      .files=${this.draft.file === null ? [] : [this.draft.file]}
      .copy=${certificateFileCopy()}
      .error=${error}
      ?invalid=${error !== ""}
      ?disabled=${state.busy}
      @wt-change=${(event: CustomEvent<{ files: File[] }>) => {
        event.stopPropagation();
        if (this.draft.file !== null) this.clear();
        this.draft = { ...this.draft, file: event.detail.files[0] ?? null };
        state.changed("file");
      }}
      >${replace}</wt-file-input
    >`;
    return html`${facts}${picker}`;
  }

  #password(state: CertificateFieldsState): TemplateResult {
    const error = this.#error("passphrase", state);
    return html`<wt-input
      ${ref(this.#passphrase)}
      name="certificate-passphrase"
      label=${t("aeat_certificate.dialog.passphrase_label")}
      type="password"
      .passwordVisibility=${certificatePasswordVisibility()}
      autocomplete="off"
      required
      .value=${this.draft.passphrase}
      .error=${error}
      ?invalid=${error !== ""}
      ?disabled=${state.busy}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        this.#opened = undefined;
        this.draft = { ...this.draft, passphrase: event.detail.value };
        state.changed("passphrase");
      }}
    >
    </wt-input>`;
  }
}

export function certificateFacts(
  {
    holder,
    validUntil,
  }: Pick<Extract<CertificateRead, { outcome: "read" }>, "holder" | "validUntil">,
  timeZone: string,
  expired = false,
): TemplateResult {
  const who = [holder.legalName, holder.taxId ?? t("aeat_certificate.no_tax_id")]
    .filter(Boolean)
    .join(" · ");
  return html`<dl class="details">
    ${holder.legalName || holder.taxId ? detailRow(t("aeat_certificate.issued_to"), who) : null}
    ${detailRow(t("aeat_certificate.valid_until"), expired ? html`<strong style="color: var(--wt-color-danger)">${t("aeat_certificate.expired_on", { date: day(validUntil, timeZone) })}</strong>` : day(validUntil, timeZone))}
  </dl>`;
}
