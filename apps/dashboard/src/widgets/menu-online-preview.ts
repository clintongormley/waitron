import "@waitron/customer-menu";
import { renderPrintMenu } from "@waitron/customer-menu/print";
import { prepareMenuAppearance } from "@waitron/customer-menu/appearance";
import { installedContentLanguagePresentation } from "@waitron/country-packs";
import {
  contentLanguageDisplayName,
  type CustomerMenuPrintPreferences,
  type CustomerMenuStyleAppearance,
  type CustomerMenuPreview,
  type CustomerMenuPhotoSize,
  type MenuStatus,
} from "@waitron/shared";
import { baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-segmented-control.js";
import { WAITRON_DEFAULTS } from "@waitron/ui-core/theme/waitron";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { MenuApi } from "../api/menu-api.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { mediaAddress } from "@waitron/ui/src/media-server.js";
import { liveMediaImage } from "@waitron/ui/src/live-media-image.js";

const previewPhoto = (image: string, use: "list" | "detail" | "logo") =>
  liveMediaImage(image, use === "list" ? "square" : use === "detail" ? "till" : "display");

function editionOf(status: MenuStatus): number | null {
  return status.state === "unpublished" ? null : status.version;
}

@customElement("dashboard-menu-online-preview")
export class MenuOnlinePreview extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
        padding-block: var(--menu-preview-space, var(--wt-space-4));
        container-type: inline-size;
      }
      p {
        margin: 0 0 var(--wt-space-3);
      }
      .unpublished {
        display: var(--menu-preview-unpublished-display, block);
      }
      .toolbar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--wt-space-3);
        margin-block: var(--menu-preview-space, var(--wt-space-4));
      }
      .print-tools {
        display: flex;
        align-items: center;
        gap: var(--wt-space-3);
        margin-inline-start: auto;
      }
      wt-combobox {
        inline-size: min(100%, 16ch);
      }
      .print-tools wt-combobox {
        inline-size: 16ch;
        min-inline-size: 0;
      }
      @container (width <= 420px) {
        .toolbar:has(.print-tools) {
          display: grid;
        }
        .print-tools {
          margin-inline-start: 0;
        }
      }
      @container online-editor (inline-size <= 760px) {
        .computer {
          min-inline-size: var(--menu-preview-computer-width, 720px);
        }
        @container (width < 720px) {
          .canvas:has(.computer) {
            overflow: auto;
            max-block-size: calc(100cqb - var(--wt-space-4));
          }
        }
      }
      .canvas:focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: var(--wt-focus-offset);
      }
      .paper-tray {
        background: var(--wt-color-surface-sunken);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        padding: var(--wt-space-3);
      }
      @container (width > 550px) {
        .paper-tray {
          padding: var(--wt-space-5);
        }
      }
      .paper-viewport {
        position: relative;
        overflow: clip;
      }
      iframe {
        position: absolute;
        inset: 0;
        width: 1px;
        height: 1px;
        border: 0;
        transform-origin: top left;
        /* Match the document so that empty space shows the tray in both themes. */
        color-scheme: only light;
      }
      .phone {
        max-inline-size: 390px;
        margin-inline: auto;
      }
    `,
  ];

  @property({ attribute: false }) api?: Pick<MenuApi, "getCustomerPreview">;
  @property({ attribute: false }) menuId = "";
  @property({ attribute: false }) status: MenuStatus | null = null;
  @property({ attribute: false }) defaultLanguage = "en";
  @property({ attribute: false }) print?: CustomerMenuPrintPreferences;
  @property({ attribute: false }) printAppearance?: CustomerMenuStyleAppearance;
  @property({ attribute: false }) photos: CustomerMenuPhotoSize = "large";
  @property({ attribute: false }) waitingForSettings = false;
  @property({ attribute: false }) previewHref = "";
  @property({ attribute: false }) openPreview?: (event: MouseEvent) => void;
  @property({ attribute: false }) savedStyleId?: string | null;
  @property({ attribute: false }) draftAppearance?: ReturnType<typeof prepareMenuAppearance>;

  @state() private answer: CustomerMenuPreview | null = null;
  @state() private failed = false;
  @state() private languages: string[] = [];
  @state() private language = "";
  @state() private size: "phone" | "computer" = matchMedia("(max-width: 760px)").matches
    ? "phone"
    : "computer";
  @state() private pageCount: number | null | undefined;
  #request = 0;
  #printRequest = 0;
  readonly #resize = new ResizeObserver(() => requestAnimationFrame(() => this.#fitPaper()));

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#resize.observe(this);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#resize.disconnect();
    this.#printRequest++;
  }

  protected override willUpdate(changed: PropertyValues<this> & Map<string, unknown>): void {
    if (
      this.print &&
      (changed.has("print") || changed.has("printAppearance") || changed.has("answer"))
    )
      this.pageCount = undefined;
    if (changed.has("menuId") || changed.has("api")) {
      this.language = "";
      this.languages = [];
      void this.reload();
      return;
    }
    const previous = changed.get("status");
    const modeChanged =
      changed.has("print") && Boolean(changed.get("print")) !== Boolean(this.print);
    if (
      modeChanged ||
      (this.print &&
        changed.has("printAppearance") &&
        changed.get("printAppearance")?.logoImage !== this.printAppearance?.logoImage) ||
      changed.get("savedStyleId") !== undefined ||
      (previous && this.status && editionOf(previous) !== editionOf(this.status))
    )
      void this.reload();
  }

  protected override updated(changed: PropertyValues<this> & Map<string, unknown>): void {
    if (
      this.print &&
      (changed.has("print") || changed.has("printAppearance") || changed.has("answer"))
    )
      void this.#showPaper();
  }

  #fitPaper(): void {
    const viewport = this.renderRoot.querySelector<HTMLElement>(".paper-viewport");
    const frame = viewport?.querySelector("iframe");
    const paper = frame?.contentDocument?.querySelector<HTMLElement>("main");
    if (!viewport || !frame || !paper) return;
    const width = paper.querySelector<HTMLElement>(".sheet")?.offsetWidth ?? 0;
    if (width === 0) return;
    const scale = Math.min(1, viewport.clientWidth / width);
    frame.style.width = `${width}px`;
    frame.style.insetInlineStart = `${(viewport.clientWidth - width * scale) / 2}px`;
    frame.style.height = `${paper.offsetHeight}px`;
    frame.style.transform = `scale(${scale})`;
    viewport.style.height = `${Math.ceil(paper.offsetHeight * scale)}px`;
  }

  async #showPaper(): Promise<void> {
    const doc = this.renderRoot.querySelector("iframe")?.contentDocument;
    const request = ++this.#printRequest;
    if (doc?.readyState !== "complete" || this.answer?.state !== "published" || !this.print) return;
    const photos = this.answer.printPhotos;
    const pages = await renderPrintMenu(doc, {
      menu: this.answer.menu,
      preferences: this.print,
      defaults: WAITRON_DEFAULTS,
      appearance: this.printAppearance ?? this.answer.appearance,
      defaultLanguage: this.defaultLanguage,
      photoSource: (filename, size) => {
        const source = photos?.[filename]?.[size === "small" ? "square" : "display"];
        return source && mediaAddress(source);
      },
    });
    if (!this.isConnected || request !== this.#printRequest) return;
    this.pageCount = pages;
    if (pages !== null) this.#fitPaper();
  }

  async reload(): Promise<void> {
    const request = ++this.#request;
    this.answer = null;
    this.failed = false;
    if (!this.api || !this.menuId) return;
    try {
      const answer = await this.api.getCustomerPreview(
        this.menuId,
        this.language,
        this.print ? "print" : "online",
        this.printAppearance?.logoImage,
      );
      if (!this.isConnected || request !== this.#request) return;
      this.answer = answer;
      if (answer.state === "published") {
        this.languages = answer.menu.languages;
        this.language = answer.menu.language;
      } else this.languages = [];
    } catch {
      if (this.isConnected && request === this.#request) this.failed = true;
    }
  }

  #toolbar() {
    const language = html`<wt-combobox
      name="customer-preview-language"
      label=${t("content_languages.language")}
      .value=${this.language}
      .options=${this.languages.map((value) => ({
        value,
        label: contentLanguageDisplayName(
          value,
          currentLocale(),
          installedContentLanguagePresentation(),
        ),
      }))}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        if (event.detail.value === this.language) return;
        this.language = event.detail.value;
        void this.reload();
      }}
    ></wt-combobox>`;
    return html`<div class="toolbar">
      ${
        this.print
          ? html`<span role="status"
              >${
                typeof this.pageCount === "number"
                  ? this.pageCount === 1
                    ? t("customer_menu.print_page")
                    : fill("customer_menu.print_pages", { count: String(this.pageCount) })
                  : this.pageCount === undefined
                    ? t("customer_menu.print_loading")
                    : nothing
              }</span
            >`
          : html`<wt-segmented-control
              name="customer-preview-size"
              label=${t("customer_menu.preview_size")}
              hide-label
              .options=${[
                { value: "phone", label: t("customer_menu.phone") },
                { value: "computer", label: t("customer_menu.computer") },
              ]}
              .value=${this.size}
              @wt-change=${(event: CustomEvent<{ value: "phone" | "computer" }>) => {
                event.stopPropagation();
                this.size = event.detail.value;
              }}
            ></wt-segmented-control>`
      }
      ${
        this.print
          ? html`<div class="print-tools">
              ${language}
              <wt-button
                variant="secondary"
                .disabled=${typeof this.pageCount !== "number"}
                @click=${() => this.renderRoot.querySelector("iframe")?.contentWindow?.print()}
                >${t("customer_menu.print_action")}</wt-button
              >
            </div>`
          : language
      }
    </div>`;
  }

  #page() {
    if (this.failed)
      return html`<p role="alert">${t("customer_menu.load_error")}</p>
        <wt-button variant="secondary" @click=${() => void this.reload()}
          >${t("menus.retry")}</wt-button
        >`;
    if (this.answer === null) return html`<p role="status">${t("customer_menu.loading")}</p>`;
    if (this.answer.state === "unpublished")
      return html`<div class="unpublished">
        <p>${t("customer_menu.unpublished")}</p>
        <a href=${this.previewHref} @click=${this.openPreview}
          >${t("customer_menu.go_to_preview")}</a
        >
      </div>`;
    if (this.print)
      return html` ${this.pageCount === null ? html`<p role="alert">${t("customer_menu.print_too_large")}</p>` : nothing}
        <div class="paper-tray">
          <div class="paper-viewport">
            <iframe
              srcdoc=${"<!doctype html><meta charset=utf-8>"}
              title=${t("customer_menu.print")}
              @load=${() => void this.#showPaper()}
            ></iframe>
          </div>
        </div>`;
    return html`<div
      class="canvas"
      role="region"
      aria-label=${t("customer_menu.online_preview")}
      tabindex=${this.size === "computer" ? "0" : nothing}
    >
      <customer-menu-page
        class=${this.size}
        .menu=${this.answer.menu}
        .appearance=${this.draftAppearance ?? prepareMenuAppearance(WAITRON_DEFAULTS, this.answer.appearance)}
        .photos=${this.photos}
        .photoSource=${previewPhoto}
        .defaultLanguage=${this.defaultLanguage}
      ></customer-menu-page>
    </div>`;
  }

  protected override render() {
    if (this.waitingForSettings) return nothing;
    return html`
      ${
        this.status?.state === "changed" && this.answer?.state === "published"
          ? html`<p>${t("customer_menu.published_only")}</p>`
          : nothing
      }
      ${this.languages.length ? this.#toolbar() : nothing} ${this.#page()}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-menu-online-preview": MenuOnlinePreview;
  }
}
