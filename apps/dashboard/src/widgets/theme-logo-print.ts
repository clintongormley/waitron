import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import { watchMediaImage } from "@waitron/ui/src/live-media-image.js";
import "@waitron/ui/src/components/wt-placeholder.js";
import { firstReadNotice } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import "@waitron/ui/src/components/wt-icon.js";
import { dashboardReadNotice, dashboardReadNoticeStyles } from "./dashboard-read-notice.js";
import { FirstListRead } from "./first-list-read.js";
import type { DashboardApi } from "../api/client.js";
import type { ThemeLogoPrint } from "../api/email-theme-api.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { fixLineStyles } from "./fix-line-styles.js";
import { paperGround, rasterUrl } from "./print-paper.js";

type Shown =
  | { kind: "asking" }
  | { kind: "failed"; error: unknown }
  | { kind: "none" }
  | {
      kind: "shown";
      papers: { paper: "80mm" | "58mm"; url: string; width: string; blank: boolean }[];
    };

@customElement("dashboard-theme-logo-print")
export class ThemeLogoPrintFigure extends LitElement {
  static override styles = [
    baseStyles,
    dashboardReadNoticeStyles,
    fixLineStyles,
    css`
      :host {
        display: grid;
        gap: var(--wt-space-3);
      }
      figure {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-3);
        margin: 0;
      }
      .paper {
        ${paperGround}
        box-sizing: content-box;
        width: calc(var(--wt-space-6) * 6);
        padding: var(--wt-space-2);
        border: 1px solid var(--wt-color-border);
      }
      .paper img {
        display: block;
        height: auto;
        image-rendering: pixelated;
      }
      figcaption {
        flex: 1 1 calc(var(--wt-space-6) * 5);
        font-size: var(--wt-font-size-sm);
        color: var(--wt-color-text-muted);
      }
      .paper wt-placeholder {
        --wt-color-border: color-mix(in srgb, var(--wt-color-ink) 15%, var(--wt-color-paper));
        height: var(--wt-space-6);
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  @property({ attribute: false }) image: string | null = null;

  @state() private shown: Shown = { kind: "none" };

  readonly #read = new FirstListRead(this, () => this.shown.kind === "asking");
  #generation = 0;
  #watched: string | null = null;
  #stopWatching: (() => void) | undefined;
  /** The image's `display` address as last heard: `undefined` before the first, `null` once gone. */
  #heard: string | null | undefined;
  /** The address the shown answer was drawn from. */
  #drawnFrom: string | null | undefined;

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#watch();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#watch();
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("image")) {
      this.#heard = undefined;
      this.#watch();
      void this.#ask();
    }
  }

  /** Holds one watch on the current image while connected, and none otherwise. */
  #watch(): void {
    const wanted = this.isConnected ? this.image : null;
    if (wanted === this.#watched) return;
    this.#stopWatching?.();
    this.#stopWatching = undefined;
    this.#watched = wanted;
    if (wanted !== null)
      this.#stopWatching = watchMediaImage(wanted, "display", (address) => this.#hear(address));
  }

  #hear(address: string | undefined): void {
    const previous = this.#heard;
    if (address === undefined) {
      this.#heard = null;
      this.#generation++;
      this.shown = { kind: "none" };
      return;
    }
    this.#heard = address;
    if (this.shown.kind === "asking") return;
    if (previous === null) void this.#ask();
    else if (this.shown.kind === "failed") {
      if (typeof previous === "string" && previous !== address) void this.#ask();
    } else if (address !== this.#drawnFrom && address !== previous) void this.#ask();
  }

  async #ask(): Promise<void> {
    const generation = ++this.#generation;
    const image = this.image;
    if (image === null) {
      this.shown = { kind: "none" };
      return;
    }
    // An answer is not re-asked while the heard address is still the one this ask began from, so
    // two spellings of one address cannot loop.
    const basis = this.#heard;
    this.shown = { kind: "asking" };
    let print: ThemeLogoPrint;
    try {
      print = await this.api.getThemeLogoPrint(image);
    } catch (error) {
      if (generation === this.#generation) this.shown = { kind: "failed", error };
      return;
    }
    if (generation !== this.#generation) return;
    this.#drawnFrom = print.address;
    const papers = (["80mm", "58mm"] as const).flatMap((paper) => {
      const { picture, paperDots, blackDots } = print.papers[paper];
      return picture === null
        ? []
        : [
            {
              paper,
              url: rasterUrl(picture),
              width: `${(picture.widthDots / paperDots) * 100}%`,
              blank: blackDots === 0,
            },
          ];
    });
    this.shown = papers.length === 0 ? { kind: "none" } : { kind: "shown", papers };
    const heard = this.#heard;
    if (typeof heard === "string" && heard !== print.address && heard !== basis) void this.#ask();
  }

  override render() {
    const shown = this.shown;
    if (shown.kind === "none") return nothing;
    if (shown.kind === "failed")
      return html`<div data-test="logo-print-failed">
        ${dashboardReadNotice(shown.error, () => this.#ask(), t("appearance.logo_print_failed"))}
      </div>`;
    const waiting = shown.kind === "asking";
    const papers = (["80mm", "58mm"] as const).map((paper) => {
      const picture =
        shown.kind === "shown" ? shown.papers.find((entry) => entry.paper === paper) : undefined;
      if (shown.kind === "shown" && !picture) return nothing;
      const width = paper === "80mm" ? "80" : "58";
      return html`<div>
        <figure data-test="logo-print" aria-busy=${picture ? "false" : "true"}>
          <div class="paper">
            ${picture ? html`<img src=${picture.url} style=${`width:${picture.width}`} alt="" />` : this.#read.view !== "quiet" ? html`<wt-placeholder></wt-placeholder>` : nothing}
          </div>
          <figcaption>${fill("appearance.logo_print", { width })}</figcaption>
        </figure>
        ${picture?.blank ? html`<p class="warning" data-test="logo-print-blank"><wt-icon name="warning"></wt-icon><span>${fill("appearance.logo_print_blank", { width })}</span></p>` : nothing}
      </div>`;
    });
    return html`${
      waiting && this.#read.view === "waiting"
        ? firstReadNotice("waiting", readStateCopy(currentLocale()), undefined, true)
        : nothing
    }${papers}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-theme-logo-print": ThemeLogoPrintFigure;
  }
}
