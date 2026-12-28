import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, query } from "lit/decorators.js";
import type { DeleteImpact, DeleteImpactItem, DeleteImpactRefusal } from "../delete-impact.js";
import { popoverBaseStyles as baseStyles } from "../base-styles.js";
import { choicesBesideClose } from "../choices-beside-close.js";
import { firstReadNotice, firstReadNoticeStyles } from "../first-read-notice.js";
import type { WtModal } from "./wt-modal.js";
import type { WtButton } from "./wt-button.js";
import "./wt-modal.js";
import "./wt-button.js";
import "./wt-form-actions.js";
import "./wt-spinner.js";

type DeleteDialogLine = string | TemplateResult;

type DeleteDialogWords<Line = string> = {
  heading: string;
  refusals: string;
  ends: string;
  cancel: string;
  confirm: string;
  retry: string;
  secondary?: string;
  blockedPrimary?: string;
  loading: string;
  refusal: (item: DeleteImpactRefusal) => Line;
  /** Asked only while the impact has refusals; an answer replaces the refusal list and Delete with Try again. */
  refused?: (impact: DeleteImpact) => { heading: string; lines: DeleteDialogLine[] } | undefined;
  alternative?: (impact: DeleteImpact) =>
    | {
        warning: string;
        heading: string;
        guidance: string;
        link?: { href: string; label: string };
        confirm: string;
        cancel: string;
      }
    | undefined;
};

export type DeleteDialogCopy = DeleteDialogWords & {
  removes: string;
  note?: string;
  irreversible?: string;
  targetDetail?: string;
  nameInHeading?: boolean;
  item: (item: DeleteImpactItem) => string;
};

export type DeleteDialogSummaryCopy = DeleteDialogWords<DeleteDialogLine> & {
  beforeRefusals?: (impact: DeleteImpact) => DeleteDialogLine;
  summary: (impact: DeleteImpact) => {
    sentence: DeleteDialogLine;
    paragraphs?: DeleteDialogLine[];
    ends: string[];
    note?: string;
    irreversible?: string;
  };
};

@customElement("wt-delete-dialog")
export class WtDeleteDialog extends LitElement {
  static override styles = [
    baseStyles,
    firstReadNoticeStyles,
    choicesBesideClose('[data-test="delete-cancel"]:not(:only-child)'),
    css`
      wt-modal {
        --wt-modal-inline-margin: var(--wt-delete-dialog-inline-margin, var(--wt-space-6));
      }

      .target {
        display: flex;
        align-items: center;
        gap: var(--wt-space-3);
        margin: 0 0 var(--wt-space-3);
        overflow-wrap: anywhere;
      }

      ::slotted([slot="media"]) {
        flex: none;
      }

      .target p {
        margin: 0;
      }

      .target-name {
        font-weight: var(--wt-font-weight-bold);
      }

      .target-detail {
        color: var(--wt-color-text-muted);
      }

      .summary {
        margin: 0 0 var(--wt-space-3);
        overflow-wrap: anywhere;
      }

      .group {
        margin: 0 0 var(--wt-space-3);
      }

      h3 {
        margin: 0 0 var(--wt-space-2);
        font-size: var(--wt-font-size-md);
        font-weight: var(--wt-font-weight-bold);
      }

      ul {
        margin: 0;
        padding-inline-start: var(--wt-space-5);
      }

      li {
        overflow-wrap: anywhere;
      }

      li + li {
        margin-top: var(--wt-space-1);
      }

      [data-first-read-failed]:has(~ slot:not([name])) {
        margin-bottom: var(--wt-space-3);
      }

      .status {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
        margin: 0 0 var(--wt-space-3);
        color: var(--wt-color-text-muted);
      }

      .status:empty {
        margin: 0;
      }

      .summary a,
      .guidance a,
      .group a {
        color: var(--wt-color-primary-text);
      }

      .note {
        margin: 0 0 var(--wt-space-3);
        overflow-wrap: anywhere;
      }

      .note:last-child {
        margin: 0;
      }

      .irreversible {
        margin: 0;
        font-weight: var(--wt-font-weight-bold);
      }

      wt-form-actions wt-button {
        overflow-wrap: anywhere;
      }
    `,
  ];

  @property({ type: Boolean }) open = false;
  @property({ type: Boolean }) closeOnly = false;
  @property({ attribute: false }) impact: DeleteImpact | null = null;
  @property({ type: Boolean }) loading = false;
  @property({ type: Boolean }) dismissible = true;
  @property({ type: Boolean, attribute: "confirm-disabled" }) confirmDisabled = false;
  @property({ attribute: false }) confirmDescription = "";
  @property({ attribute: false }) beforeClose?: WtModal["beforeClose"];
  @property({ type: Boolean }) submitting = false;
  @property({ type: Boolean }) submittingSecondary = false;
  @property() readError = "";
  @property({ type: Boolean, attribute: "read-unreachable" }) readUnreachable = false;
  @property({ type: Boolean }) readErrorKeepsImpact = false;
  @property() actionError: string | TemplateResult = "";
  /** Until it is set nothing is drawn, so no unnamed dialog can open. */
  @property({ attribute: false }) copy?: DeleteDialogCopy | DeleteDialogSummaryCopy;
  @property({ attribute: false }) opener: HTMLElement | null = null;

  @query("wt-modal") private modal!: WtModal;
  @query('[data-test="delete-cancel"]') private cancelButton!: WtButton;

  private get ready(): boolean {
    return (
      this.impact !== null &&
      !this.loading &&
      !this.confirmDisabled &&
      (this.readError === "" || this.readErrorKeepsImpact) &&
      this.impact.refusals.length === 0
    );
  }

  private get busy(): boolean {
    return this.submitting || this.submittingSecondary;
  }

  private shown = false;
  private focusedBeforeUpdate: Element | null = null;

  override willUpdate(): void {
    this.focusedBeforeUpdate = this.shadowRoot?.activeElement ?? null;
  }

  override updated(changed: PropertyValues<this>): void {
    const shown = this.open && this.copy !== undefined;
    const focusRemoved = this.focusedBeforeUpdate?.isConnected === false;
    this.focusedBeforeUpdate = null;
    const closeBecameAvailable =
      !this.busy &&
      this.dismissible &&
      (changed.has("dismissible") ||
        (this.closeOnly && changed.has("closeOnly")) ||
        ((this.closeOnly || !this.ready) &&
          (changed.has("submitting") || changed.has("submittingSecondary"))));
    if (shown && this.dismissible && (!this.shown || closeBecameAvailable || focusRemoved)) {
      void this.focusCancel();
    }
    this.shown = shown;
  }

  private async focusCancel(): Promise<void> {
    await this.modal.updateComplete;
    await this.cancelButton.updateComplete;
    if (this.open && this.isConnected) this.cancelButton.focus();
  }

  private emit(type: string, detail: object): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  private onConfirm(event: Event): void {
    event.stopPropagation();
    if (this.busy || !this.ready) return;
    this.emit("wt-delete-confirm", { id: this.impact!.target.id });
  }

  private onRetry(event: Event): void {
    event.stopPropagation();
    if (this.loading || this.busy) return;
    this.emit("wt-delete-retry", {});
  }

  private onSecondary(event: Event): void {
    event.stopPropagation();
    if (this.busy) return;
    this.emit("wt-delete-secondary", {});
  }

  private onCancel(event: Event): void {
    event.stopPropagation();
    if (this.busy || !this.dismissible) return;
    if (this.beforeClose) {
      void this.modal.requestClose("cancel");
      return;
    }
    this.close();
  }

  /** The modal also reports a close the parent asked for, which is not passed on. */
  private onModalClose(event: Event): void {
    event.stopPropagation();
    this.close();
  }

  private close(): void {
    if (!this.open) return;
    this.open = false;
    this.emit("wt-close", {});
  }

  private group(name: string, heading: string, lines: DeleteDialogLine[]) {
    if (lines.length === 0) return nothing;
    return html`<section class="group" data-group=${name}>
      <h3>${heading}</h3>
      <ul>
        ${lines.map((line) => html`<li>${line}</li>`)}
      </ul>
    </section>`;
  }

  private impactDetails(
    copy: DeleteDialogCopy | DeleteDialogSummaryCopy,
    impact: DeleteImpact,
    summary?: ReturnType<DeleteDialogSummaryCopy["summary"]>,
  ) {
    if (summary) {
      const { sentence, paragraphs = [], ends } = summary;
      return html`
        ${sentence ? html`<p class="summary">${sentence}</p>` : nothing}
        ${paragraphs.map((line) => html`<p class="summary">${line}</p>`)}
        ${this.group("ends", copy.ends, ends)}
      `;
    }
    if ("summary" in copy) return nothing;
    return html`
      ${this.group(
        "ends",
        copy.ends,
        impact.ends.map((item) => copy.item(item)),
      )}
      ${this.group(
        "removes",
        copy.removes,
        impact.removes.map((item) => copy.item(item)),
      )}
    `;
  }

  override render() {
    const { copy, impact, closeOnly } = this;
    if (!copy) return nothing;
    const ready = this.ready;
    const blockedPrimary = closeOnly ? copy.blockedPrimary : undefined;
    const secondary = closeOnly ? blockedPrimary : copy.secondary;
    const compact = "summary" in copy;
    const summary = compact && impact && !closeOnly ? copy.summary(impact) : undefined;
    const irreversible = compact ? summary?.irreversible : copy.irreversible;
    const note = compact ? summary?.note : copy.note;
    const beforeRefusals = compact && impact?.refusals.length ? copy.beforeRefusals?.(impact) : "";
    const refused = !closeOnly && impact?.refusals.length ? copy.refused?.(impact) : undefined;
    const alternative = !closeOnly && impact && !refused ? copy.alternative?.(impact) : undefined;
    const readNotice =
      !closeOnly && this.readError
        ? firstReadNotice(
            this.readUnreachable ? "unreachable" : { failed: this.readError },
            { waiting: copy.loading, retry: copy.retry, unreachable: this.readError },
            refused ? undefined : (event) => this.onRetry(event),
            true,
            this.loading || this.busy,
          )
        : nothing;
    const status = this.loading
      ? html`<wt-spinner size="sm" decorative></wt-spinner>${copy.loading}`
      : nothing;
    return html`
      <wt-modal
        size="compact"
        .open=${this.open}
        .heading=${refused?.heading ?? copy.heading}
        .opener=${this.opener}
        .beforeClose=${this.beforeClose}
        .dismissible=${this.dismissible && !this.busy}
        @wt-close=${this.onModalClose}
      >
        ${
          impact && !compact && !refused && !copy.nameInHeading
            ? html`<div class="target">
                <slot name="media"></slot>
                <div>
                  <p class="target-name" data-target>${impact.target.name}</p>
                  ${copy.targetDetail ? html`<p class="target-detail" data-target-detail>${copy.targetDetail}</p>` : nothing}
                </div>
              </div>`
            : nothing
        }
        ${
          closeOnly
            ? html`<slot name="blocked-detail"></slot>`
            : html`<p class="status" role="status">${status}</p>`
        }
        ${readNotice}
        ${
          refused
            ? refused.lines.map((line) => html`<p class="summary" data-refused-line>${line}</p>`)
            : nothing
        }
        ${
          impact && !closeOnly && !refused
            ? html`
                ${beforeRefusals ? html`<p class="summary">${beforeRefusals}</p>` : nothing}
                ${this.group(
                  "refusals",
                  copy.refusals,
                  impact.refusals.map((each) => copy.refusal(each)),
                )}
                ${this.impactDetails(copy, impact, summary)}
                <slot></slot>
                ${note ? html`<p class="note" data-note>${note}</p>` : nothing}
                ${
                  irreversible
                    ? html`<p class="irreversible" data-irreversible>${irreversible}</p>`
                    : nothing
                }
                ${
                  alternative
                    ? html`
                        <p>${alternative.warning}</p>
                        <div class="guidance" data-test="delete-guidance">
                          <h3>${alternative.heading}</h3>
                          ${alternative.guidance}
                          ${
                            alternative.link
                              ? html`<a href=${alternative.link.href}>${alternative.link.label}</a>`
                              : nothing
                          }
                        </div>
                      `
                    : nothing
                }
              `
            : nothing
        }
        <wt-form-actions slot="footer" .error=${closeOnly ? "" : this.actionError}>
          <wt-button
            data-test="delete-cancel"
            variant="secondary"
            ?disabled=${this.busy || !this.dismissible}
            @click=${this.onCancel}
            >${alternative?.cancel ?? copy.cancel}</wt-button
          >
          ${
            refused
              ? html`<wt-button
                  data-test="delete-refused-retry"
                  variant="primary"
                  ?disabled=${this.busy}
                  ?loading=${this.loading}
                  @click=${this.onRetry}
                  >${copy.retry}</wt-button
                >`
              : secondary
                ? html`<wt-button
                    data-test="delete-secondary"
                    variant=${blockedPrimary ? "primary" : "secondary"}
                    ?disabled=${this.busy}
                    ?loading=${this.submittingSecondary}
                    @click=${this.onSecondary}
                    >${secondary}</wt-button
                  >`
                : nothing
          }
          ${
            closeOnly || refused
              ? nothing
              : html`<wt-button
                  data-test="delete-confirm"
                  variant=${this.submitting || ready ? "danger" : "secondary"}
                  ?disabled=${this.busy || !ready}
                  .ariaDescription=${this.confirmDescription || null}
                  ?loading=${this.submitting}
                  @click=${this.onConfirm}
                  >${alternative?.confirm ?? copy.confirm}</wt-button
                >`
          }
        </wt-form-actions>
      </wt-modal>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-delete-dialog": WtDeleteDialog;
  }
}
