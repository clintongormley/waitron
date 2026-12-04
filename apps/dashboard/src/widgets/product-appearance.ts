import { liveMediaImage } from "@waitron/ui/src/live-media-image.js";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property } from "lit/decorators.js";
import {
  baseStyles,
  disabledStyles,
  CALENDAR_COLOUR_TOKENS,
  popupSurfaceStyles,
  visuallyHiddenStyles,
  uniqueId,
} from "@waitron/ui";
import {
  popupPlacement,
  setPopupPosition,
  watchPopupAnchor,
} from "@waitron/ui/src/popup-helpers.js";
import { tabbables } from "@waitron/ui/src/tabbable.js";
import "@waitron/ui/src/components/wt-icon.js";
import { t } from "../i18n/t.js";
import { isCalendarColour, type CalendarColour } from "@waitron/shared";

@customElement("dashboard-product-appearance")
export class ProductAppearance extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        align-items: center;
        gap: var(--wt-space-3);
        max-width: var(--wt-field-max-width);
      }
      .thumb {
        position: relative;
        width: var(--wt-tap-min);
        height: var(--wt-tap-min);
        padding: 0;
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        background: var(--product-appearance-colour, var(--wt-color-surface));
        cursor: pointer;
      }
      .thumb:disabled {
        ${disabledStyles}
      }
      .thumb[aria-invalid="true"] {
        border-color: var(--wt-color-danger);
      }
      .thumb img {
        display: block;
        width: 100%;
        height: 100%;
        object-fit: cover;
        border-radius: inherit;
      }
      .pencil {
        position: absolute;
        inset-inline-end: calc(-1 * var(--wt-space-1));
        inset-block-end: calc(-1 * var(--wt-space-1));
        display: grid;
        place-items: center;
        width: var(--wt-space-5);
        height: var(--wt-space-5);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-full);
        color: var(--wt-color-text-muted);
        background: var(--wt-color-surface);
      }
      .pencil wt-icon {
        width: var(--wt-space-3);
        height: var(--wt-space-3);
      }
      .caption {
        ${visuallyHiddenStyles}
      }
      [popover] {
        position: fixed;
        margin: 0;
        width: min(var(--wt-form-max-width), calc(100vw - 2 * var(--wt-space-2)));
        overflow: auto;
        padding: var(--wt-space-4);
        ${popupSurfaceStyles}
      }
      [popover]:is(:popover-open, .\\:popover-open) {
        display: grid;
        gap: var(--wt-space-4);
      }
    `,
  ];
  @property() image: string | null = null;
  @property() inheritedImage: string | null = null;
  @property() color: CalendarColour | null = null;
  @property({ type: Boolean }) disabled = false;
  @property({ type: Boolean }) invalid = false;
  @property() error = "";
  readonly #captionId = uniqueId("product-appearance-caption");
  #stopWatchingAnchor?: () => void;

  override disconnectedCallback(): void {
    this.#stopWatching();
    super.disconnectedCallback();
  }

  override updated(changed: PropertyValues<this>): void {
    if (this.disabled) {
      this.closePanel();
    } else if ((changed.has("invalid") || changed.has("disabled")) && this.invalid) {
      this.openPanel();
    }
  }

  openPanel(): void {
    if (this.disabled) return;
    const panel = this.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
    if (panel.matches(":popover-open")) return;
    const thumb = this.shadowRoot!.querySelector<HTMLButtonElement>(".thumb")!;
    panel.showPopover({ source: thumb });
    this.#positionPanel();
    this.#stopWatching();
    this.#stopWatchingAnchor = watchPopupAnchor(thumb, this.#positionPanel, () => {
      if (!panel.matches(":popover-open")) return;
      const restoreFocus = panel.matches(":focus-within");
      this.closePanel();
      if (restoreFocus) thumb.focus({ preventScroll: true });
    });
    window.addEventListener("resize", this.#positionPanel);
    const first = tabbables(panel, undefined, true).next().value ?? panel;
    first.focus({ preventScroll: true });
  }

  closePanel(): void {
    this.shadowRoot!.querySelector<HTMLElement>("[popover]")!.hidePopover();
    this.#stopWatching();
  }

  readonly #positionPanel = (): void => {
    const panel = this.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
    if (!panel.matches(":popover-open")) return;
    const anchor = this.shadowRoot!.querySelector(".thumb")!.getBoundingClientRect();
    const { width } = panel.getBoundingClientRect();
    const height = panel.scrollHeight + panel.offsetHeight - panel.clientHeight;
    const gap = parseFloat(getComputedStyle(this).getPropertyValue("--wt-space-1"));
    const placement = popupPlacement(anchor, height, innerHeight, "above", {
      gap,
      inline: { anchor, width, viewportWidth: document.documentElement.clientWidth },
    });
    panel.style.maxHeight = `${placement.maxHeight}px`;
    setPopupPosition(panel, placement);
  };

  #stopWatching(): void {
    this.#stopWatchingAnchor?.();
    this.#stopWatchingAnchor = undefined;
    window.removeEventListener("resize", this.#positionPanel);
  }

  async focusImage(): Promise<void> {
    await this.updateComplete;
    this.openPanel();
    const upload = this.querySelector("dashboard-image-upload");
    await upload?.updateComplete;
    upload?.shadowRoot!.querySelector<HTMLElement>("[data-test=choose-image]")?.focus();
  }

  async focusColor(): Promise<void> {
    await this.updateComplete;
    this.openPanel();
    const chooser = this.querySelector("wt-colour-chooser");
    await chooser?.updateComplete;
    chooser?.focus();
  }

  override render() {
    const shown = this.image ?? this.inheritedImage;
    const paint = isCalendarColour(this.color) ? CALENDAR_COLOUR_TOKENS[this.color].fill : null;
    return html`<button
        type="button"
        class="thumb"
        style=${paint ? `--product-appearance-colour:${paint}` : nothing}
        aria-label=${`${t("image.label")} · ${t("editor.color")}`}
        aria-describedby=${!this.error && !this.image && this.inheritedImage ? this.#captionId : nothing}
        aria-invalid=${this.invalid ? "true" : nothing}
        aria-description=${this.error || nothing}
        aria-haspopup="dialog"
        ?disabled=${this.disabled}
        @click=${(event: Event) => {
          event.stopPropagation();
          this.openPanel();
        }}
      >
        ${shown ? html`<img src=${liveMediaImage(shown, "square")} alt="" />` : nothing}
        <span class="pencil"><wt-icon name="pencil"></wt-icon></span></button
      ><slot></slot>
      ${!this.image && this.inheritedImage ? html`<span class="caption" data-test="inherited-caption" id=${this.#captionId}>${t("editor.inherited_image_alt")}</span>` : nothing}
      <div
        popover="auto"
        role="dialog"
        aria-label=${`${t("image.label")} · ${t("editor.color")}`}
        tabindex="-1"
        @toggle=${(event: Event) => {
          if (!(event.currentTarget as HTMLElement).matches(":popover-open")) this.#stopWatching();
        }}
        @keydown=${(event: KeyboardEvent) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          this.closePanel();
          this.shadowRoot!.querySelector<HTMLButtonElement>(".thumb")!.focus();
        }}
      >
        <slot name="controls"></slot>
      </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-product-appearance": ProductAppearance;
  }
}
