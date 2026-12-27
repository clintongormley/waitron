import { divertToPhone } from "@waitron/ui/src/phone-action.js";
import { dashboardReadNotice, dashboardReadNoticeStyles } from "./dashboard-read-notice.js";
import { FirstListRead } from "./first-list-read.js";
import { isUnreachableReadError } from "@waitron/dashboard-kit";
import { addMenuFont } from "@waitron/customer-menu";
import { renderPrintMenu } from "@waitron/customer-menu/print";
import { prepareMenuAppearance, staffMenuFontUrl } from "@waitron/customer-menu/appearance";
import { installedContentLanguagePresentation } from "@waitron/country-packs";
import {
  contentLanguageDisplayName,
  type CustomerMenuPrintPreferences,
  type CustomerMenuStyleAppearance,
  type CustomerMenuPreview,
  type CustomerMenuPhotoSize,
  type MenuStatus,
  type PrintSection,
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
import { scrollAncestors } from "@waitron/ui/src/reorder-table.js";
import { mediaAddress } from "@waitron/ui/src/media-server.js";
import { liveMediaImage } from "@waitron/ui/src/live-media-image.js";

const previewPhoto = (image: string, use: "list" | "detail" | "logo") =>
  liveMediaImage(image, use === "list" ? "square" : use === "detail" ? "till" : "display");

type PreviewSize = "phone" | "computer" | "paper";
type PaperBounds = (
  preview: HTMLElement,
) => { editor: HTMLElement; actions: HTMLElement } | undefined;

function editionOf(status: MenuStatus): number | null {
  return status.state === "unpublished" ? null : status.version;
}

@customElement("dashboard-menu-online-preview")
export class MenuOnlinePreview extends LitElement {
  static override styles = [
    dashboardReadNoticeStyles,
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
      .unpublished a {
        color: var(--wt-color-primary-text);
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
      .print-toolbar {
        align-items: end;
      }
      .print-tools,
      .paper-paging {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
      }
      .print-tools {
        align-items: end;
        margin-inline-start: auto;
      }
      .paper-paging {
        gap: var(--wt-space-1);
        min-block-size: var(--wt-tap-min);
        white-space: nowrap;
      }
      .paper-paging wt-button {
        --wt-button-padding-inline: 0;
      }
      .paper-paging wt-button::part(button) {
        font-size: var(--wt-font-size-lg);
      }
      wt-combobox {
        inline-size: min(100%, 16ch);
      }
      @container online-editor (inline-size > 760px) {
        .print-tools {
          gap: var(--wt-space-3);
        }
        .print-tools wt-combobox {
          inline-size: clamp(12ch, 21cqi, 16ch);
        }
        .print-tools wt-button {
          inline-size: max-content;
        }
      }
      @container online-editor (inline-size <= 760px) {
        .print-toolbar,
        .print-tools {
          display: grid;
          grid-template-columns: minmax(0, 1fr);
        }
        .print-tools {
          margin-inline-start: 0;
        }
        .print-tools wt-combobox,
        .print-tools wt-button::part(button) {
          inline-size: 100%;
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
      @container (inline-size <= 760px) {
        .computer {
          --menu-search-extra-width: var(--wt-space-2);
        }
      }
      :is(.canvas, .paper-tray):focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: var(--wt-focus-offset);
      }
      .paper-tray {
        display: grid;
        place-items: center;
        background: var(--wt-color-surface-sunken);
        border-radius: var(--wt-radius-lg);
        box-shadow: inset 0 0 0 1px var(--wt-color-border);
        padding: var(--wt-space-2);
      }
      @container online-editor (inline-size > 760px) {
        .paper-tray[data-desk] {
          --print-sheet-at-a-time: 1;
          block-size: max(calc(3 * var(--wt-tap-min)), var(--print-tray-height, 0px));
          background: light-dark(var(--wt-color-surface-sunken), var(--wt-color-surface-raised));
          padding: var(--wt-space-6);
        }
        .paper-viewport {
          box-shadow: var(--wt-shadow-2);
        }
      }
      .paper-viewport {
        position: relative;
        overflow: clip;
      }
      iframe {
        position: absolute;
        inset-inline-start: 0;
        width: 1px;
        height: 1px;
        border: 0;
        transform-origin: top left;
        pointer-events: none;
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
  @property({ attribute: false }) standaloneSet = false;
  @property({ attribute: false }) paperBounds?: PaperBounds;
  @property({ attribute: false }) fontSource = staffMenuFontUrl;
  @property({ attribute: false }) printAppearance?: CustomerMenuStyleAppearance;
  @property({ attribute: false }) photos: CustomerMenuPhotoSize = "large";
  @property({ attribute: false }) waitingForSettings = false;
  @property({ attribute: false }) settingsConnectionFailed = false;
  @property({ attribute: false }) previewHref = "";
  @property({ attribute: false }) openPreview?: (event: MouseEvent) => void;
  @property({ attribute: false }) savedStyleId?: string | null;
  @property({ attribute: false }) draftAppearance?: ReturnType<typeof prepareMenuAppearance>;

  @state() private answer: CustomerMenuPreview | null = null;
  @state() private readError: { error: unknown } | null = null;
  readonly #firstRead = new FirstListRead(this, () => this.answer === null && !this.readError);
  @state() private languages: string[] = [];
  @state() private language = "";
  @state() private size: PreviewSize = matchMedia("(max-width: 760px)").matches
    ? "phone"
    : "computer";
  @state() private pageCount: number | null | undefined;
  @state() private pageIndex = 0;
  @state() private allPaperFits = false;
  #request = 0;
  #printRequest = 0;
  readonly #screenFonts = new Map<string, FontFace>();
  #scrollTarget?: EventTarget;
  readonly #resize = new ResizeObserver(() => requestAnimationFrame(() => this.#fitPaper()));

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    const scroller = this.#scrollBox();
    this.#scrollTarget = scroller ?? document;
    this.#scrollTarget.addEventListener("scroll", this.#followPaper, { passive: true });
    this.#resize.observe(this);
    this.#resize.observe(scroller ?? document.documentElement);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#resize.disconnect();
    this.#scrollTarget?.removeEventListener("scroll", this.#followPaper);
    this.#printRequest++;
    this.#useScreenFonts([]);
  }

  get showingPaper() {
    return (
      this.print !== undefined &&
      (this.standaloneSet || this.paperBounds !== undefined || this.size === "paper")
    );
  }

  get connectionFailed(): boolean {
    return isUnreachableReadError(this.readError?.error);
  }

  protected override willUpdate(changed: PropertyValues<this> & Map<string, unknown>): void {
    if (this.showingPaper && this.#paperChanged(changed)) {
      this.pageCount = undefined;
      this.pageIndex = 0;
    }
    if (changed.has("menuId") || changed.has("api")) {
      this.language = "";
      this.languages = [];
      void this.reload();
      return;
    }
    const previous = changed.get("status");
    const modeChanged =
      changed.has("paperBounds") ||
      (this.size === "paper" &&
        changed.has("print") &&
        Boolean(changed.get("print")) !== Boolean(this.print)) ||
      (changed.has("size") && (this.size === "paper" || changed.get("size") === "paper"));
    if (
      modeChanged ||
      (this.showingPaper &&
        changed.has("printAppearance") &&
        changed.get("printAppearance")?.logoImage !== this.printAppearance?.logoImage) ||
      changed.get("savedStyleId") !== undefined ||
      (previous && this.status && editionOf(previous) !== editionOf(this.status))
    )
      void this.reload();
  }

  #paperChanged(changed: Map<string, unknown>) {
    return changed.has("print") || changed.has("printAppearance") || changed.has("answer");
  }

  protected override updated(changed: PropertyValues<this> & Map<string, unknown>): void {
    if (this.showingPaper && this.#paperChanged(changed)) void this.#showPaper();
    this.#useScreenFonts(this.showingPaper ? [] : (this.#screenAppearance()?.fontHashes ?? []));
  }

  #screenAppearance() {
    if (this.answer?.state !== "published") return undefined;
    return this.draftAppearance ?? prepareMenuAppearance(WAITRON_DEFAULTS, this.answer.appearance);
  }

  #useScreenFonts(hashes: readonly string[]): void {
    const doc = this.ownerDocument;
    for (const [hash, face] of this.#screenFonts) {
      if (hashes.includes(hash)) continue;
      doc.fonts.delete(face);
      this.#screenFonts.delete(hash);
    }
    for (const hash of hashes) {
      if (this.#screenFonts.has(hash)) continue;
      this.#screenFonts.set(hash, addMenuFont(doc, hash, this.fontSource(hash)));
    }
  }

  #scrollBox() {
    return scrollAncestors(this).find(
      (target): target is HTMLElement =>
        target instanceof HTMLElement && /^(auto|scroll)$/.test(getComputedStyle(target).overflowY),
    );
  }

  #fitPaper(): void {
    if (!this.showingPaper) return;
    const bounds = this.paperBounds?.(this);
    const scroller = this.#scrollBox();
    const bottom = scroller?.getBoundingClientRect().bottom ?? window.innerHeight;
    const scrollTop = scroller?.scrollTop ?? window.scrollY;
    if (bounds) {
      const editorTop = bounds.editor.getBoundingClientRect().top + scrollTop;
      bounds.editor.style.setProperty(
        "--print-editor-min-height",
        `${Math.max(0, bottom - editorTop)}px`,
      );
      this.#resize.observe(bounds.actions);
    }

    const tray = this.renderRoot.querySelector<HTMLElement>(".paper-tray");
    const viewport = tray?.querySelector<HTMLElement>(".paper-viewport");
    const frame = viewport?.querySelector("iframe");
    const paper = frame?.contentDocument?.querySelector<HTMLElement>("main");
    const sheet = paper?.querySelectorAll<HTMLElement>(".sheet")[this.pageIndex];
    if (!tray || !viewport || !frame || !paper || !sheet || !tray.clientWidth) return;

    const styles = getComputedStyle(tray);
    const insets = 2 * parseFloat(styles.paddingInlineStart);
    const availableWidth = tray.clientWidth - insets;
    const oneSheet = bounds && styles.getPropertyValue("--print-sheet-at-a-time") !== "";
    if (oneSheet) {
      // The column can be held by sticky positioning while the settings scroll.
      const travel = tray.getBoundingClientRect().top - this.getBoundingClientRect().top;
      const deskTop = this.parentElement!.getBoundingClientRect().top + travel + scrollTop;
      this.style.setProperty(
        "--print-tray-height",
        `${bottom - deskTop - bounds.actions.offsetHeight}px`,
      );
    }
    const height = oneSheet ? sheet.offsetHeight : paper.offsetHeight;
    const heightScale = oneSheet ? (tray.clientHeight - insets) / height : 1;
    const scale = Math.min(1, availableWidth / sheet.offsetWidth, heightScale);
    frame.style.width = `${sheet.offsetWidth}px`;
    frame.style.height = `${paper.offsetHeight}px`;
    frame.style.insetBlockStart = `${oneSheet ? -sheet.offsetTop * scale : 0}px`;
    frame.style.transform = `scale(${scale})`;
    viewport.style.width = `${sheet.offsetWidth * scale}px`;
    viewport.style.height = `${height * scale}px`;
    if (!oneSheet) this.#followPaper();
  }

  readonly #followPaper = (): void => {
    if (!this.showingPaper || typeof this.pageCount !== "number") return;
    const tray = this.renderRoot.querySelector<HTMLElement>(".paper-tray");
    const frame = tray?.querySelector("iframe");
    if (!tray || !frame || getComputedStyle(tray).getPropertyValue("--print-sheet-at-a-time"))
      return;
    const bounds = frame.getBoundingClientRect();
    if (!bounds.width || !tray.clientWidth) return;
    const scroller = this.#scrollBox();
    const clipTop = scroller?.getBoundingClientRect().top ?? 0;
    const scrolling = scroller ?? document.scrollingElement;
    this.allPaperFits =
      !this.paperBounds && bounds.height <= (scroller?.clientHeight ?? window.innerHeight) + 1;
    if (
      !this.allPaperFits &&
      scrolling &&
      scrolling.scrollTop > 0 &&
      scrolling.scrollHeight - scrolling.scrollTop - scrolling.clientHeight <= 1
    ) {
      this.pageIndex = this.pageCount - 1;
      return;
    }
    const paperTop = ((clipTop - bounds.top + 1) * frame.offsetWidth) / bounds.width;
    const sheets = frame.contentDocument?.querySelectorAll<HTMLElement>(".sheet");
    if (!sheets) return;
    let index = 0;
    for (const [page, sheet] of sheets.entries()) {
      if (sheet.offsetTop > paperTop) break;
      index = page;
    }
    this.pageIndex = index;
  };

  #stepPage(step: number): void {
    if (this.allPaperFits || typeof this.pageCount !== "number") return;
    const index = this.pageIndex + step;
    if (index < 0 || index >= this.pageCount) return;
    const tray = this.renderRoot.querySelector<HTMLElement>(".paper-tray")!;
    if (index === 0 || index === this.pageCount - 1) tray.focus({ preventScroll: true });
    if (getComputedStyle(tray).getPropertyValue("--print-sheet-at-a-time")) {
      this.pageIndex = index;
      this.#fitPaper();
      return;
    }
    const frame = tray.querySelector("iframe")!;
    const sheet = frame.contentDocument!.querySelectorAll(".sheet")[index]!;
    const bounds = frame.getBoundingClientRect();
    const top = bounds.top + (sheet.getBoundingClientRect().top * bounds.width) / frame.offsetWidth;
    const scroller = this.#scrollBox();
    (scroller ?? window).scrollBy(0, top - (scroller?.getBoundingClientRect().top ?? 0));
  }

  #paperKeys(event: KeyboardEvent): void {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    this.#stepPage(event.key === "ArrowLeft" ? -1 : 1);
  }

  async #showPaper(): Promise<void> {
    const doc = this.renderRoot.querySelector("iframe")?.contentDocument;
    const request = ++this.#printRequest;
    if (
      // The initial about:blank document can already be complete.
      doc?.URL !== "about:srcdoc" ||
      doc.readyState !== "complete" ||
      this.answer?.state !== "published" ||
      !this.showingPaper ||
      !this.print
    )
      return;
    const photos = this.answer.printPhotos;
    const pages = await renderPrintMenu(doc, {
      menu: this.answer.menu,
      menuId: this.menuId,
      preferences: this.print,
      standaloneSet: this.standaloneSet,
      defaults: WAITRON_DEFAULTS,
      appearance: this.printAppearance ?? this.answer.appearance,
      fontSource: this.fontSource,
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
    this.readError = null;
    if (!this.api || !this.menuId) return;
    try {
      const answer = await this.api.getCustomerPreview(
        this.menuId,
        this.language,
        this.standaloneSet || this.showingPaper ? "print" : "online",
        this.printAppearance?.logoImage,
      );
      if (!this.isConnected || request !== this.#request) return;
      this.answer = answer;
      if (this.paperBounds) {
        const sections: PrintSection[] =
          answer.state === "published"
            ? answer.menu.members.flatMap((member) =>
                member.kind === "section" && member.printSectionId !== undefined
                  ? [{ id: member.printSectionId, name: member.name }]
                  : [],
              )
            : [];
        this.dispatchEvent(
          new CustomEvent("customer-print-sections", {
            detail: sections,
            bubbles: true,
            composed: true,
          }),
        );
      }
      if (answer.state === "published") {
        this.languages = answer.menu.languages;
        this.language = answer.menu.language;
      } else this.languages = [];
    } catch (error) {
      if (this.isConnected && request === this.#request) this.readError = { error };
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
    return html`<div class=${this.paperBounds ? "toolbar print-toolbar" : "toolbar"}>
      ${this.paperBounds ? this.#paperPaging() : nothing}
      ${
        this.paperBounds || this.standaloneSet
          ? nothing
          : html`<wt-segmented-control
              name="customer-preview-size"
              label=${t("customer_menu.preview_size")}
              hide-label
              .options=${[
                { value: "phone", label: t("customer_menu.phone") },
                { value: "computer", label: t("customer_menu.computer") },
                ...(this.print ? [{ value: "paper", label: t("customer_menu.print_paper") }] : []),
              ]}
              .value=${this.size}
              @wt-change=${(event: CustomEvent<{ value: PreviewSize }>) => {
                event.stopPropagation();
                this.size = event.detail.value;
              }}
            ></wt-segmented-control>`
      }
      ${
        this.paperBounds
          ? html`<div class="print-tools">
              ${language}
              <wt-button
                variant="secondary"
                .disabled=${typeof this.pageCount !== "number"}
                @click=${() => {
                  if (!divertToPhone())
                    this.renderRoot.querySelector("iframe")?.contentWindow?.print();
                }}
                >${t("customer_menu.print_action")}</wt-button
              >
            </div>`
          : language
      }
    </div>`;
  }

  #paperPaging() {
    const count = this.pageCount;
    if (typeof count !== "number")
      return count === undefined
        ? html`<span role="status">${t("customer_menu.print_loading")}</span>`
        : nothing;
    const position = fill("customer_menu.print_position", {
      page: String(this.pageIndex + 1),
      count: String(count),
    });
    return html`<div class="paper-paging">
      <span role="status">${position}</span>
      ${
        this.allPaperFits
          ? nothing
          : html` <wt-button
                aria-label=${t("table.previous_page")}
                .disabled=${this.pageIndex === 0}
                @click=${() => this.#stepPage(-1)}
                ><span aria-hidden="true">‹</span></wt-button
              >
              <wt-button
                aria-label=${t("table.next_page")}
                .disabled=${this.pageIndex === count - 1}
                @click=${() => this.#stepPage(1)}
                ><span aria-hidden="true">›</span></wt-button
              >`
      }
    </div>`;
  }

  #page() {
    if (this.settingsConnectionFailed && this.connectionFailed) return nothing;
    if (this.readError)
      return dashboardReadNotice(
        this.readError.error,
        () => this.reload(),
        t("customer_menu.load_error"),
      );
    if (this.answer === null) return this.#firstRead.render();
    if (this.answer.state === "unpublished" && this.standaloneSet)
      return html`<div class="unpublished"><p>${t("customer_menu.set_unpublished")}</p></div>`;
    if (this.answer.state === "unpublished")
      return html`<div class="unpublished">
        <p>${t("customer_menu.unpublished")}</p>
        <a href=${this.previewHref} @click=${this.openPreview}
          >${t("customer_menu.go_to_preview")}</a
        >
      </div>`;
    if (this.showingPaper)
      return html` ${this.paperBounds ? nothing : this.#paperPaging()}
        ${this.pageCount === null ? html`<p role="alert">${t("customer_menu.print_too_large")}</p>` : nothing}
        <div
          class="paper-tray"
          ?data-desk=${Boolean(this.paperBounds)}
          role="region"
          aria-label=${t("customer_menu.print_preview")}
          tabindex="0"
          @keydown=${this.#paperKeys}
        >
          <div class="paper-viewport">
            <iframe
              srcdoc=${"<!doctype html><meta charset=utf-8>"}
              title=${t("customer_menu.print")}
              tabindex="-1"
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
        .appearance=${this.#screenAppearance()}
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
