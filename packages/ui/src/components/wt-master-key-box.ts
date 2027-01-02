import { LitElement, type PropertyValues, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { formMessage, formMessageStyles } from "./wt-form-actions.js";
import { buttonRowStyles, fitButtonRow } from "../button-row-styles.js";
import { baseStyles } from "../base-styles.js";
import { saveFileUrl } from "../save-file.js";
import "./wt-button.js";

export const packWarningStyles = css`
  wt-banner[tone="warning"] {
    border-radius: var(--wt-radius-md);
    margin-bottom: var(--wt-space-3);
  }
  wt-banner [slot="message"] {
    font-weight: normal;
  }
`;

/** Every word the box shows, in the screen's language. `name` writes the whole line above the key. */
export type MasterKeyBoxCopy = {
  name: (name: string) => string;
  download: string;
  print: string;
  copy: string;
  copied: string;
  downloaded?: string;
  copyFailed: string;
  printFailed: string;
};

export type MasterKeyAction = "download" | "print" | "copy";

export interface MasterKeyUsedDetail {
  action: MasterKeyAction;
}

/**
 * A master key shown once: its name above the key as printed, and Download and Print for its pack's
 * PDF (when there is one) and Copy for the key. It fires `wt-master-key-used` for Download, for a
 * Print whose window opened and for a Copy the browser accepted; a refused Copy or a blocked Print
 * is said in an alert instead. The screen decides which presses let the person carry on.
 */
@customElement("wt-master-key-box")
export class WtMasterKeyBox extends LitElement {
  static override styles = [
    baseStyles,
    buttonRowStyles,
    formMessageStyles,
    css`
      :host {
        display: block;
      }
      .master-key {
        margin: var(--wt-space-3) 0;
        padding: var(--wt-space-3) var(--wt-space-4);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface);
      }
      .master-key-name {
        margin: 0 0 var(--wt-space-1);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
      }
      code {
        display: block;
        font-family: var(--wt-font-family-mono);
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
        color: var(--wt-color-text);
        overflow-wrap: anywhere;
      }
      .button-row {
        margin: var(--wt-space-3) 0;
      }
      .copied {
        margin: 0;
        color: var(--wt-color-success);
        font-weight: var(--wt-font-weight-bold);
      }
    `,
  ];

  @property({ attribute: false }) masterKey?: string;
  @property({ attribute: false }) keyName?: string;
  /** The pack's PDF; without one only Copy is offered. */
  @property({ attribute: false }) pdfUrl?: string;
  @property() fileName = "waitron-recovery-pack.pdf";
  /** Until it is set nothing is drawn. */
  @property({ attribute: false }) copy?: MasterKeyBoxCopy;

  @state() private feedback?: "copied" | "downloaded";
  /** The latest press that did not work, until one does. */
  @state() private failed?: "copy" | "print";

  override willUpdate(changed: PropertyValues<this>): void {
    if (!changed.has("masterKey")) return;
    this.feedback = undefined;
    this.failed = undefined;
  }

  #used(action: MasterKeyAction): void {
    this.failed = undefined;
    this.dispatchEvent(
      new CustomEvent<MasterKeyUsedDetail>("wt-master-key-used", {
        detail: { action },
        bubbles: true,
        composed: true,
      }),
    );
  }

  download(): void {
    if (this.pdfUrl === undefined) return;
    saveFileUrl(this.pdfUrl, this.fileName, document.body);
    this.feedback = "downloaded";
    this.#used("download");
  }

  #print(event: Event, url: string): void {
    event.stopPropagation();
    if (window.open(url, "_blank") === null) {
      this.failed = "print";
      return;
    }
    this.#used("print");
  }

  async #copyKey(event: Event, key: string): Promise<void> {
    event.stopPropagation();
    let refused = false;
    try {
      await navigator.clipboard.writeText(key);
    } catch {
      refused = true;
    }
    if (key !== this.masterKey) return;
    this.feedback = refused ? undefined : "copied";
    if (refused) this.failed = "copy";
    else this.#used("copy");
  }

  override render() {
    const { copy, masterKey: key, pdfUrl: url } = this;
    if (copy === undefined || key === undefined) return nothing;
    return html`<div class="master-key">
        ${
          this.keyName === undefined
            ? nothing
            : html`<p class="master-key-name" data-test="master-key-name">
                ${copy.name(this.keyName)}
              </p>`
        }
        <code data-test="master-key">${key}</code>
      </div>
      ${
        this.failed === undefined
          ? nothing
          : formMessage(
              html`<span data-test=${`${this.failed}-failed`}>
                ${this.failed === "copy" ? copy.copyFailed : copy.printFailed}
              </span>`,
            )
      }
      <div class="button-row tools" ${fitButtonRow()}>
        ${
          url === undefined
            ? nothing
            : html`<wt-button
                  data-test="download"
                  variant="secondary"
                  @click=${(event: Event) => {
                    event.stopPropagation();
                    this.download();
                  }}
                  >${copy.download}</wt-button
                >
                <wt-button
                  data-test="print"
                  variant="secondary"
                  @click=${(event: Event) => this.#print(event, url)}
                  >${copy.print}</wt-button
                >`
        }
        <wt-button
          data-test="copy"
          variant="secondary"
          @click=${(event: Event) => void this.#copyKey(event, key)}
          >${copy.copy}</wt-button
        >
      </div>
      ${
        this.feedback && copy[this.feedback]
          ? html`<p class="copied" data-test=${this.feedback} role="status">
              ${copy[this.feedback]}
            </p>`
          : nothing
      }`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-master-key-box": WtMasterKeyBox;
  }
}
