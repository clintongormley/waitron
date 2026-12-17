import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, draftScopeFor, type DraftScope } from "@waitron/ui";
import { cropRect, DEFAULT_FRAMING, rasterCrop, type ImageFraming } from "../framing.js";
import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { currentLocale } from "@waitron/dashboard-kit";
import { imageReadFailure } from "./image-read-feedback.js";
import { t } from "./strings.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-slider.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";

export function sameFraming(a: ImageFraming, b: ImageFraming): boolean {
  return a.x === b.x && a.y === b.y && a.zoom === b.zoom;
}

@customElement("media-photo-preview")
export class PhotoPreview extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      canvas {
        display: block;
        width: 100%;
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface);
      }
    `,
  ];
  @property() source = "";
  @property({ attribute: false }) framing: ImageFraming = { ...DEFAULT_FRAMING };
  @property({ type: Number }) ratio = 1;
  @property() label = "";
  @state() private loaded = false;
  #generation = 0;
  #image?: HTMLImageElement;
  override connectedCallback(): void {
    super.connectedCallback();
    if (this.hasUpdated) this.#load();
  }
  override disconnectedCallback(): void {
    this.#generation++;
    this.#image = undefined;
    this.loaded = false;
    super.disconnectedCallback();
  }
  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("source")) this.#load();
  }
  #load(): void {
    const generation = ++this.#generation;
    this.loaded = false;
    this.#image = undefined;
    const image = new Image();
    image.onload = () => {
      if (generation !== this.#generation || !this.isConnected) return;
      this.#image = image;
      this.loaded = true;
      this.dispatchEvent(
        new CustomEvent("photo-load", {
          detail: { width: image.naturalWidth, height: image.naturalHeight },
          bubbles: true,
          composed: true,
        }),
      );
    };
    image.onerror = () => {
      if (generation !== this.#generation || !this.isConnected) return;
      this.dispatchEvent(new CustomEvent("photo-error", { bubbles: true, composed: true }));
    };
    image.src = this.source;
  }
  override updated(): void {
    const canvas = this.shadowRoot!.querySelector("canvas")!;
    const context = canvas.getContext("2d")!;
    context.clearRect(0, 0, canvas.width, canvas.height);
    const image = this.#image;
    if (!image || !this.loaded) return;
    const crop = rasterCrop(image.naturalWidth, image.naturalHeight, this.ratio, this.framing);
    // Centre the outward-rounded extraction just as the server's final cover resize does.
    const width = Math.min(crop.width, crop.height * this.ratio);
    const height = Math.min(crop.height, crop.width / this.ratio);
    context.drawImage(
      image,
      crop.left + (crop.width - width) / 2,
      crop.top + (crop.height - height) / 2,
      width,
      height,
      0,
      0,
      canvas.width,
      canvas.height,
    );
  }
  override render() {
    return html`<canvas
      width="480"
      height=${Math.round(480 / this.ratio)}
      role="img"
      aria-label=${this.label}
      data-loaded=${String(this.loaded)}
    ></canvas>`;
  }
}

@customElement("media-photo-framing-dialog")
export class PhotoFramingDialog extends LitElement {
  static override styles = [
    baseStyles,
    firstReadNoticeStyles,
    css`
      :host {
        display: block;
      }
      wt-modal {
        --wt-modal-compact-width: calc(var(--wt-tap-min) * 18 + var(--wt-space-6));
      }
      .content,
      .controls {
        display: grid;
        align-content: start;
        gap: var(--wt-space-4);
      }
      .content {
        grid-template-columns: minmax(0, 1fr) minmax(
            0,
            calc(var(--wt-tap-min) * 7 + var(--wt-space-4))
          );
        align-items: start;
      }
      .frame wt-placeholder {
        position: absolute;
        inset: 0;
      }
      .frame {
        position: relative;
        width: min(100%, calc(var(--wt-tap-min) * 9.5));
        justify-self: center;
        touch-action: none;
        cursor: grab;
        border: 2px solid var(--wt-color-focus);
        border-radius: var(--wt-radius-md);
        overflow: hidden;
      }
      .frame[data-dragging] {
        cursor: grabbing;
      }
      .frame:focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: var(--wt-focus-offset);
      }
      .previews {
        display: grid;
        grid-template-columns: minmax(0, calc(var(--wt-tap-min) * 2 - var(--wt-space-1))) minmax(
            0,
            calc(var(--wt-tap-min) * 5)
          );
        column-gap: calc(var(--wt-space-4) + var(--wt-space-1));
        row-gap: var(--wt-space-1);
      }
      .previews-heading {
        margin: 0 0 var(--wt-space-2);
        font-size: var(--wt-font-size-sm);
        color: var(--wt-color-text-muted);
        text-transform: uppercase;
      }
      figure {
        display: grid;
        grid-template-rows: subgrid;
        grid-row: span 2;
        margin: 0;
      }
      figure wt-placeholder {
        inline-size: 100%;
        aspect-ratio: 1;
      }
      figure:nth-child(2) wt-placeholder {
        aspect-ratio: 4 / 3;
      }
      figure :is(media-photo-preview, wt-placeholder) {
        grid-area: 1 / 1;
        align-self: end;
      }
      [data-test="reset"]:not([disabled]) {
        --wt-action-text: var(--wt-color-primary-text);
      }
      @media (max-width: 48rem) {
        wt-modal[full-screen] {
          --wt-modal-inline-padding: var(--wt-space-4);
        }
        wt-modal[full-screen]::part(body) {
          padding: var(--wt-space-4);
          overflow: auto;
        }
        .content {
          grid-template-columns: minmax(0, 1fr);
        }
        .frame {
          box-sizing: border-box;
          width: 100%;
        }
      }
      figcaption,
      .instruction {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      .instruction {
        margin: 0;
      }
    `,
  ];
  @property() source = "";
  @property({ attribute: false }) framing: ImageFraming = { ...DEFAULT_FRAMING };
  @property({ attribute: false }) draftParent?: object;
  @property({ attribute: false }) opener: HTMLElement | null = null;
  @state() private draft: ImageFraming = { ...DEFAULT_FRAMING };
  @state() private dimensions?: { width: number; height: number };
  @state() private failed = false;
  readonly #photoRead = new FirstListRead(this, () => !this.failed && !this.dimensions, {
    locale: currentLocale,
  });
  #finishRetry?: () => void;
  #retryPhoto() {
    this.failed = false;
    return new Promise<void>((resolve) => {
      this.#finishRetry = resolve;
      for (const preview of this.shadowRoot!.querySelectorAll("media-photo-preview"))
        preview.requestUpdate("source");
    });
  }
  #pointer?: { id: number; x: number; y: number };
  @state() private dragging = false;
  #scope?: DraftScope<ImageFraming>;
  #baseline: ImageFraming = { ...DEFAULT_FRAMING };
  readonly #phone = matchMedia("(max-width: 48rem)");
  readonly #resize = () => this.requestUpdate();
  override connectedCallback(): void {
    super.connectedCallback();
    this.#phone.addEventListener("change", this.#resize);
    const { scope } = draftScopeFor(this, {
      id: this,
      parent: this.draftParent,
      current: () => this.draft,
      snapshot: (v: ImageFraming) => ({ ...v }),
      equal: sameFraming,
      restore: (v) => {
        this.draft = { ...v };
      },
    });
    this.#scope = scope;
    this.#scope.commit(this.#baseline);
  }
  override disconnectedCallback(): void {
    this.#finishRetry?.();
    this.#phone.removeEventListener("change", this.#resize);
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#pointer = undefined;
    this.dragging = false;
    super.disconnectedCallback();
  }
  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("framing")) {
      this.draft = { ...this.framing };
      this.#baseline = { ...this.framing };
      this.#scope?.commit(this.draft);
    }
    if (changed.has("source")) {
      this.#finishRetry?.();
      this.dimensions = undefined;
      this.failed = false;
      this.#end();
    }
  }
  #change(framing: ImageFraming): void {
    this.draft = framing;
    this.#scope?.changed();
  }
  #key(event: KeyboardEvent): void {
    const direction = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }[event.key];
    if (!direction || !this.dimensions) return;
    event.preventDefault();
    event.stopPropagation();
    const step = event.shiftKey ? 1000 : 100;
    this.#change({
      ...this.draft,
      x: Math.max(0, Math.min(10000, this.draft.x + direction[0]! * step)),
      y: Math.max(0, Math.min(10000, this.draft.y + direction[1]! * step)),
    });
  }
  #start(event: PointerEvent): void {
    if (event.button !== 0 || (event.pointerType === "mouse" && event.ctrlKey)) return;
    if (this.#pointer || !this.dimensions) return;
    event.preventDefault();
    event.stopPropagation();
    const frame = event.currentTarget as HTMLElement;
    frame.focus();
    frame.setPointerCapture(event.pointerId);
    this.#pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
    this.dragging = true;
  }
  #move(event: PointerEvent): void {
    const pointer = this.#pointer;
    const size = this.dimensions;
    if (!pointer || pointer.id !== event.pointerId || !size) return;
    const { clientWidth, clientHeight } = event.currentTarget as HTMLElement;
    if (!clientWidth || !clientHeight) return;
    const crop = cropRect(size.width, size.height, 1, this.draft);
    this.#change({
      ...this.draft,
      x: Math.max(
        0,
        Math.min(
          10000,
          Math.round(
            this.draft.x -
              (((event.clientX - pointer.x) * crop.width) / clientWidth / size.width) * 10000,
          ),
        ),
      ),
      y: Math.max(
        0,
        Math.min(
          10000,
          Math.round(
            this.draft.y -
              (((event.clientY - pointer.y) * crop.height) / clientHeight / size.height) * 10000,
          ),
        ),
      ),
    });
    pointer.x = event.clientX;
    pointer.y = event.clientY;
  }
  #end(event?: PointerEvent): void {
    if (event && this.#pointer?.id !== event.pointerId) return;
    const frame = this.shadowRoot?.querySelector<HTMLElement>("[data-test=frame]");
    const id = this.#pointer?.id;
    this.#pointer = undefined;
    this.dragging = false;
    if (id !== undefined && frame?.hasPointerCapture(id)) frame.releasePointerCapture(id);
  }
  #close(): void {
    this.dispatchEvent(new CustomEvent("close", { bubbles: true, composed: true }));
  }
  #backdrop(event: MouseEvent): void {
    const target = event.composedPath()[0];
    if (!(target instanceof HTMLDialogElement)) return;
    const box = target.getBoundingClientRect();
    if (
      event.clientX < box.left ||
      event.clientX > box.right ||
      event.clientY < box.top ||
      event.clientY > box.bottom
    )
      void this.shadowRoot!.querySelector("wt-modal")!.requestClose("cancel");
  }
  override render() {
    return html`<wt-modal
      size=${this.#phone.matches ? nothing : "compact"}
      ?full-screen=${this.#phone.matches}
      open
      heading=${t("image.adjust_framing")}
      .opener=${this.opener}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.#close();
      }}
      @click=${this.#backdrop}
      @keydown=${(event: KeyboardEvent) => {
        if (event.key === "Enter") event.stopPropagation();
      }}
    >
      <div class="content">
        <div
          class="frame"
          data-test="frame"
          role="group"
          tabindex="0"
          ?hidden=${this.failed}
          aria-label=${t("image.photo_position")}
          aria-describedby="framing-instruction"
          ?data-dragging=${this.dragging}
          @keydown=${this.#key}
          @pointerdown=${this.#start}
          @pointermove=${this.#move}
          @pointerup=${(e: PointerEvent) => {
            this.#move(e);
            this.#end(e);
          }}
          @pointercancel=${this.#end}
          @lostpointercapture=${this.#end}
        >
          <media-photo-preview
            data-test="frame-image"
            data-zoom=${this.draft.zoom}
            .source=${this.source}
            .framing=${this.draft}
            .label=${t("image.preview")}
            @photo-load=${(event: CustomEvent<{ width: number; height: number }>) => {
              event.stopPropagation();
              this.dimensions = event.detail;
              this.#finishRetry?.();
              this.failed = false;
            }}
            @photo-error=${(event: Event) => {
              event.stopPropagation();
              this.dimensions = undefined;
              this.failed = true;
              this.#finishRetry?.();
            }}
          ></media-photo-preview>
          ${this.#photoRead.view !== "quiet" ? html`<wt-placeholder></wt-placeholder>` : nothing}
          ${
            this.#photoRead.view === "waiting" && !this.source.startsWith("blob:")
              ? firstReadNotice("waiting", readStateCopy(currentLocale()))
              : nothing
          }
        </div>
        ${
          this.failed
            ? imageReadFailure(undefined, t("image.photo_load_error"), () => this.#retryPhoto())
            : nothing
        }
        <div class="controls">
          <p class="instruction" id="framing-instruction">${t("image.framing_instruction")}</p>
          <wt-slider
            name="photo-zoom"
            label=${t("image.zoom")}
            .min=${100}
            .max=${400}
            .step=${1}
            .value=${this.draft.zoom}
            .continuous=${true}
            ?disabled=${!this.dimensions}
            @wt-change=${(event: CustomEvent<{ value: number }>) => {
              event.stopPropagation();
              this.#change({ ...this.draft, zoom: event.detail.value });
            }}
          ></wt-slider>
          <div>
            <h3 class="previews-heading">${t("image.customer_previews")}</h3>
            <div class="previews">
              <figure>
                <media-photo-preview
                  data-test="lists"
                  .source=${this.source}
                  .framing=${this.draft}
                  .label=${t("image.menu_list")}
                ></media-photo-preview>
                ${this.failed || this.#photoRead.view !== "quiet" ? html`<wt-placeholder></wt-placeholder>` : nothing}
                <figcaption>${t("image.menu_list")}</figcaption>
              </figure>
              <figure>
                <media-photo-preview
                  data-test="dish"
                  .source=${this.source}
                  .framing=${this.draft}
                  .ratio=${4 / 3}
                  .label=${t("image.dish_page")}
                ></media-photo-preview>
                ${this.failed || this.#photoRead.view !== "quiet" ? html`<wt-placeholder></wt-placeholder>` : nothing}
                <figcaption>${t("image.dish_page")}</figcaption>
              </figure>
            </div>
          </div>
        </div>
      </div>
      <wt-form-actions slot="footer">
        <wt-button
          slot="cancel"
          variant="secondary"
          @click=${() => void this.shadowRoot!.querySelector("wt-modal")!.requestClose("cancel")}
          >${t("image.framing_cancel")}</wt-button
        >
        <wt-button
          data-test="reset"
          variant="ghost"
          ?disabled=${sameFraming(this.draft, DEFAULT_FRAMING)}
          @click=${() => this.#change({ ...DEFAULT_FRAMING })}
          >${t("image.reset")}</wt-button
        >
        <wt-button
          data-test="done"
          variant="primary"
          @click=${() => {
            this.#baseline = { ...this.draft };
            this.#scope?.commit(this.draft);
            this.dispatchEvent(
              new CustomEvent("done", {
                detail: { framing: { ...this.draft } },
                bubbles: true,
                composed: true,
              }),
            );
          }}
          >${t("image.done")}</wt-button
        ></wt-form-actions
      >
    </wt-modal>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "media-photo-framing-dialog": PhotoFramingDialog;
    "media-photo-preview": PhotoPreview;
  }
}
