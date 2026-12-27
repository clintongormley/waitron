import { LitElement, css, html, nothing } from "lit";
import { customElement, property, query } from "lit/decorators.js";
import { localGuideHref } from "./guide-page-href.js";
import { baseStyles } from "./base-styles.js";
import type { WtModal } from "./components/wt-modal.js";
import "./components/wt-modal.js";
import "./components/wt-button.js";
import "./components/wt-form-actions.js";
import { guideText, type GuideKey } from "./i18n/guide-strings.js";

@customElement("waitron-guide-sheet")
export class GuideSheet extends LitElement {
  @property() locale = "en-GB";

  protected label(key: GuideKey) {
    return guideText(key, this.locale);
  }

  protected dialogTracker(): unknown {
    return nothing;
  }

  static override styles = [
    baseStyles,
    css`
      .frame {
        display: flex;
        flex-direction: column;
        gap: var(--wt-space-3);
        height: 100%;
      }

      h2 {
        margin: 0;
        font-size: var(--wt-font-size-lg);
        overflow-wrap: anywhere;
      }

      iframe {
        display: block;
        flex: 1;
        min-height: 0;
        width: 100%;
        border: 0;
      }
    `,
  ];

  @property() href = "";

  @property() heading = "";

  @query("wt-modal") private modal!: WtModal;

  #pageListeners?: AbortController;

  override disconnectedCallback(): void {
    this.#unlistenPage();
    super.disconnectedCallback();
  }

  #unlistenPage(): void {
    this.#pageListeners?.abort();
    this.#pageListeners = undefined;
  }

  /** Each page the frame loads is a new document, so its listeners are added on every load. */
  #onFrameLoad(frame: HTMLIFrameElement): void {
    this.#unlistenPage();
    // Null for a page from another origin, which the sheet cannot reach into.
    const page = frame.contentDocument;
    if (page === null) return;
    this.#pageListeners = new AbortController();
    const { signal } = this.#pageListeners;
    // The dialog behind the sheet uses Back to close. Frame history shares that step.
    page.addEventListener(
      "click",
      (event) => {
        const link = (event.target as Element | null)?.closest?.("a[href]");
        if (!link || event.defaultPrevented) return;
        const href = localGuideHref((link as HTMLAnchorElement).href);
        if (!href) return;
        event.preventDefault();
        page.location.replace(href);
      },
      { signal },
    );
    // Only the type is copied: no key and no position.
    const relay = (event: Event) =>
      this.dispatchEvent(new Event(event.type, { bubbles: true, composed: true }));
    page.addEventListener("pointerdown", relay, { signal });
    page.addEventListener(
      "keydown",
      (event) => {
        relay(event);
        if (event.key === "Escape") void this.modal.requestClose("escape");
      },
      { signal },
    );
  }

  #onClose(): void {
    this.#unlistenPage();
    this.dispatchEvent(new CustomEvent("guide-close", { bubbles: true, composed: true }));
  }

  override render() {
    const title = this.heading === "" ? this.label("help.guide_title") : this.heading;
    return html`<wt-modal
      ${this.dialogTracker()}
      size="full"
      aria-label=${title}
      .open=${this.href !== ""}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.#onClose();
      }}
    >
      <div class="frame">
        <h2>${title}</h2>
        ${
          this.href === ""
            ? nothing
            : html`<iframe
                src=${this.href}
                title=${title}
                @load=${(event: Event) => this.#onFrameLoad(event.target as HTMLIFrameElement)}
              ></iframe>`
        }
      </div>
      <wt-form-actions slot="footer">
        <wt-button slot="cancel" @click=${() => void this.modal.requestClose("cancel")}
          >${this.label("help.guide_close")}</wt-button
        >
      </wt-form-actions>
    </wt-modal>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "waitron-guide-sheet": GuideSheet;
  }
}
