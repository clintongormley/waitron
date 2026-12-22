import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import type { LeaveReason } from "@waitron/ui-core/unsaved-changes";
import { baseStyles, visuallyHiddenStyles } from "../base-styles.js";
import type { WtModal } from "./wt-modal.js";
import "./wt-modal.js";
import "./wt-disclosure.js";
import { MediaQueryController } from "../media-query-controller.js";
import "./wt-textarea.js";
import "./wt-button.js";
import "./wt-form-actions.js";
import "./wt-text-preview.js";

type CloudAttachment = { available: true; id: string; attachment: string; admin?: true };

export interface ReportDialogCloud {
  saveProblemReport?(
    file: { reportId: string; text: string; description: string },
    signal: AbortSignal,
  ): Promise<void>;
  previewProblemReport(signal: AbortSignal): Promise<CloudAttachment | { available: false }>;
  sendProblemReport(
    id: string,
    signal: AbortSignal,
    description?: string,
  ): Promise<{ delivery: "queued" | "sent"; description?: "waiting" | "queued" }>;
}

export interface ReportDialogCopy {
  heading: string;
  scope: string;
  warning: string;
  description: string;
  preview: string;
  cancel: string;
  download: string;
  local?: {
    scope: string;
    readers: string;
    saved: string;
    details: string;
    close: string;
    failed: string;
  };
  cloud?: {
    scope: string;
    descriptionReview: string;
    descriptionDirect: string;
    waiting: string;
    descriptionQueued: string;
    preview: string;
    send: string;
    sent: string;
    queued: string;
    refused: string;
    descriptionRefused: string;
  };
}

@customElement("wt-report-dialog")
export class WtReportDialog extends LitElement {
  static override styles = [
    baseStyles,
    css`
      p,
      .delivery,
      .words {
        margin: 0 0 var(--wt-space-3);
      }
      wt-textarea {
        display: block;
        margin-bottom: var(--wt-space-3);
      }
      .label {
        margin-bottom: var(--wt-space-1);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      .words {
        font: inherit;
        text-wrap: wrap;
        overflow-wrap: anywhere;
      }
      .cloud-status {
        flex-basis: 100%;
      }
      .description-notice {
        ${visuallyHiddenStyles}
      }
      .local::part(dialog) {
        height: fit-content;
      }
      wt-disclosure::part(header),
      wt-disclosure::part(body) {
        padding-inline: 0;
      }
    `,
  ];
  @property({ type: Boolean }) open = false;
  @property({ attribute: false }) copy?: ReportDialogCopy;
  @property() description = "";
  @property() preview = "";
  @property() validationError = "";
  @property() downloadError = "";
  @property({ attribute: false }) opener: HTMLElement | null = null;
  @property({ attribute: false }) beforeClose?: (reason: LeaveReason) => Promise<boolean>;
  @property({ attribute: false }) cloud?: ReportDialogCloud;
  readonly #phone = new MediaQueryController(
    this,
    "(max-width: 40rem) and (orientation: portrait)",
  );
  @property() reportId?: string;
  @state() private localState?: "saving" | "saved" | "failed";
  @state() private cloudPreview?: CloudAttachment;
  @state() private delivery?: "sending" | "sent" | "queued" | "refused";
  @state() private descriptionDelivery?: "waiting" | "queued";
  @query("wt-modal") private modal!: WtModal;
  private cloudRequest?: AbortController;
  private descriptionBusy = false;

  override willUpdate(changed: PropertyValues): void {
    if (!changed.has("open") && !changed.has("cloud")) return;
    this.cloudRequest?.abort();
    if (changed.has("open")) this.localState = undefined;
    else if (
      this.localState === "saved" &&
      (this.delivery === "sent" || this.delivery === "queued")
    )
      return;
    else if (this.localState === "saving") this.localState = "failed";
    this.cloudPreview = undefined;
    this.delivery = undefined;
    this.descriptionDelivery = undefined;
    if (this.open && this.cloud) {
      this.cloudRequest = new AbortController();
      void this.loadCloudPreview(this.cloud, this.cloudRequest.signal);
    }
  }

  override disconnectedCallback(): void {
    this.cloudRequest?.abort();
    super.disconnectedCallback();
  }

  private async loadCloudPreview(cloud: ReportDialogCloud, signal: AbortSignal): Promise<void> {
    try {
      const preview = await cloud.previewProblemReport(signal);
      if (!signal.aborted && preview.available) this.cloudPreview = preview;
    } catch {
      // The download works when the box cannot supply a Cloud preview.
    }
  }

  private async save(event: Event): Promise<void> {
    event.stopPropagation();
    const signal = this.cloudRequest?.signal;
    if (
      !this.cloud?.saveProblemReport ||
      !this.reportId ||
      !signal ||
      signal.aborted ||
      this.localState === "saving" ||
      this.localState === "saved" ||
      !this.preview ||
      this.validationError
    )
      return;
    this.localState = "saving";
    const description = this.description;
    try {
      await this.cloud.saveProblemReport(
        { reportId: this.reportId, text: this.preview, description },
        signal,
      );
      if (signal.aborted) return;
      this.localState = "saved";
      this.focusClose();
      this.dispatchEvent(
        new CustomEvent("wt-description-saved", {
          detail: { value: description },
          bubbles: true,
          composed: true,
        }),
      );
    } catch {
      if (!signal.aborted) this.localState = "failed";
    }
  }

  private focusClose(): void {
    void this.updateComplete.then(() =>
      this.renderRoot.querySelector<HTMLElement>('[slot="cancel"]')?.focus(),
    );
  }

  private async send(event: Event): Promise<void> {
    event.stopPropagation();
    const cloud = this.cloud;
    const preview = this.cloudPreview;
    const signal = this.cloudRequest?.signal;
    if (!cloud || !preview || !signal || signal.aborted || !this.canSend) return;
    this.descriptionBusy = false;
    this.delivery = "sending";
    try {
      const text = this.description.trim() ? this.description : undefined;
      const result =
        text === undefined
          ? await cloud.sendProblemReport(preview.id, signal)
          : await cloud.sendProblemReport(preview.id, signal, text);
      if (signal.aborted) return;
      this.delivery =
        result.delivery === "sent" || result.delivery === "queued" ? result.delivery : "refused";
      if (this.localState === "saved" && this.delivery !== "refused") this.focusClose();
      this.descriptionDelivery = result.description;
      if (text !== undefined && this.delivery !== "refused" && result.description) {
        this.dispatchEvent(
          new CustomEvent("wt-description-saved", {
            detail: { value: text },
            bubbles: true,
            composed: true,
          }),
        );
      }
    } catch (error) {
      if (signal.aborted) return;
      this.descriptionBusy =
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "cloud.busy";
      this.delivery = "refused";
    }
  }

  private get canSend(): boolean {
    return !this.validationError && (this.delivery === undefined || this.delivery === "refused");
  }

  private edited(event: CustomEvent<{ value: string }>): void {
    event.stopPropagation();
    const afterFailure = this.localState === "failed" && event.detail.value !== this.description;
    if (afterFailure) this.localState = undefined;
    this.dispatchEvent(
      new CustomEvent("wt-description-change", {
        detail: afterFailure ? { ...event.detail, afterFailure } : event.detail,
        bubbles: true,
        composed: true,
      }),
    );
  }
  private download(event: Event): void {
    event.stopPropagation();
    if (this.validationError || !this.preview) return;
    this.dispatchEvent(
      new CustomEvent("wt-report-download", {
        detail: { description: this.description, preview: this.preview },
        bubbles: true,
        composed: true,
      }),
    );
  }
  private cancel(event: Event): void {
    event.stopPropagation();
    void this.modal.requestClose("cancel");
  }
  private closed(event: Event): void {
    event.stopPropagation();
    if (!this.open) return;
    this.open = false;
    this.dispatchEvent(new CustomEvent("wt-close", { detail: {}, bubbles: true, composed: true }));
  }
  override render() {
    const c = this.copy;
    if (!c) return nothing;
    const invalid = this.validationError !== "",
      ready = !invalid && this.preview !== "";
    const saved = this.localState === "saved";
    const local = this.open && (saved || this.cloud) && c.local;
    const saving = this.localState === "saving";
    const cloudCopy = this.cloudPreview && c.cloud;
    const delivery = this.delivery;
    const delivered = delivery === "sent" || delivery === "queued";
    const showSend = cloudCopy && (!local || (saved && !delivered));
    const threeButtons = local && (!saved || showSend);
    const deliveryMessage =
      cloudCopy && delivered
        ? [
            cloudCopy[delivery],
            this.descriptionDelivery === "waiting"
              ? cloudCopy.waiting
              : this.descriptionDelivery === "queued"
                ? cloudCopy.descriptionQueued
                : "",
          ]
            .filter(Boolean)
            .join(" ")
        : "";
    const preview = this.preview
      ? html`<wt-text-preview .label=${c.preview} .text=${this.preview}></wt-text-preview>`
      : nothing;
    const cloudAttachment =
      cloudCopy && this.cloudPreview
        ? html`<p>${cloudCopy.preview}</p>
            <wt-text-preview
              data-cloud-preview
              .label=${cloudCopy.preview}
              .text=${this.cloudPreview.attachment}
            ></wt-text-preview>`
        : nothing;
    const feedback =
      this.delivery === "refused"
        ? this.descriptionBusy && this.description.trim()
          ? cloudCopy?.descriptionRefused
          : cloudCopy?.refused
        : this.downloadError || (this.localState === "failed" && c.local ? c.local.failed : "");
    return html`<wt-modal
      class=${local ? "local" : nothing}
      size=${saved && !showSend ? "compact" : "standard"}
      .open=${this.open}
      .heading=${saved && local ? local.saved : c.heading}
      .opener=${this.opener}
      .beforeClose=${this.beforeClose}
      @wt-close=${this.closed}
    >
      <span class="description-notice" aria-live="polite"
        >${saved && local ? local.saved : this.validationError}</span
      >
      ${local ? html`<p>${saved ? nothing : local.scope} ${local.readers}</p>` : html`<p>${cloudCopy ? cloudCopy.scope : c.scope}</p>`}
      ${local ? nothing : cloudAttachment} ${saved ? nothing : html`<p>${c.warning}</p>`}
      ${
        saved
          ? this.description.trim()
            ? html`<p class="label">${c.description}</p>
                <pre class="words">${this.description}</pre>`
            : nothing
          : html`
              <wt-textarea
                name="problemDescription"
                ?disabled=${saving}
                .label=${c.description}
                .value=${this.description}
                .error=${this.validationError}
                @wt-change=${this.edited}
              ></wt-textarea>
            `
      }
      ${!saved && cloudCopy ? html`<p>${this.cloudPreview?.admin ? cloudCopy.descriptionDirect : cloudCopy.descriptionReview}</p>` : nothing}
      ${
        saved
          ? nothing
          : local
            ? html`<wt-disclosure .heading=${local.details}>
                ${cloudAttachment}${cloudCopy ? html`<p>${c.preview}</p>` : nothing}${preview}
              </wt-disclosure>`
            : html`${cloudCopy && this.preview ? html`<p>${c.preview}</p>` : nothing}${preview}`
      }
      ${saved && cloudCopy ? html`<div class=${delivered ? "delivery" : nothing} role="status">${deliveryMessage}</div>` : nothing}
      <wt-form-actions
        slot="footer"
        ?stacked=${threeButtons && this.#phone.matches}
        .error=${feedback ?? ""}
      >
        <wt-button slot="cancel" variant="secondary" @click=${this.cancel}
          >${saved && local ? local.close : c.cancel}</wt-button
        >
        ${local && !saved ? html`<wt-button data-save variant="primary" ?loading=${saving} ?disabled=${!ready} @click=${this.save}>${c.heading}</wt-button>` : nothing}
        ${
          showSend && cloudCopy
            ? html`${local ? nothing : html`<div class="cloud-status" slot="secondary" role="status">${deliveryMessage}</div>`}<wt-button
                  data-send
                  variant=${!local && (this.canSend || this.delivery === "sending") ? "primary" : "secondary"}
                  ?disabled=${!this.canSend}
                  @click=${this.send}
                  >${cloudCopy.send}</wt-button
                >`
            : nothing
        }
        <wt-button
          slot=${local || cloudCopy ? "secondary" : ""}
          data-download
          variant=${ready && !cloudCopy && !local ? "primary" : "secondary"}
          ?disabled=${!ready}
          @click=${this.download}
          >${c.download}</wt-button
        >
      </wt-form-actions>
    </wt-modal>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "wt-report-dialog": WtReportDialog;
  }
}
