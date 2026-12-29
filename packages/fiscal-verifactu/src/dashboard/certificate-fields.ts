import { html, type TemplateResult } from "lit";
import { createRef, ref } from "lit/directives/ref.js";
import "@waitron/ui/src/components/wt-file-input.js";
import "@waitron/ui/src/components/wt-input.js";
import { EMPTY_REQUIRED } from "@waitron/ui";
import { currentLocale } from "@waitron/dashboard-kit";
import { CERTIFICATE_MAX_BYTES } from "../certificate-limits.js";
import { certificatePasswordVisibility, t } from "./strings.js";

export type CertificateDraft = { file: File | null; passphrase: string };
export type CertificateField = "file" | "passphrase";
export type CertificateRefusal = { field?: CertificateField; message: string };

interface CertificateFieldsState {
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

  clear(): void {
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
    return html`<wt-file-input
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
        this.draft = { ...this.draft, file: event.detail.files[0] ?? null };
        state.changed("file");
      }}
    ></wt-file-input>`;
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
        this.draft = { ...this.draft, passphrase: event.detail.value };
        state.changed("passphrase");
      }}
    >
    </wt-input>`;
  }
}
