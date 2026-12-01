import { LitElement, css, html } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import type { OrderSheetInsets } from "../screens/table-action-panel-placement.js";
import { baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-dialog.js";
import type { WtDialog } from "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import { trackDialog } from "./track-dialog.js";

/** How far a press from the top of the sheet must travel down before it closes the sheet. */
const SWIPE_CLOSE_PX = 60;

/** A sheet rising from the bottom over the bill it is about; a swipe down from its top or a press on
 * the dimmed bill closes it, as does `closeSheet`, and each close calls `sheetClosed`. */
export abstract class BottomSheet extends LitElement {
  static override styles = [
    baseStyles,
    css`
      wt-dialog {
        --wt-dialog-surface: transparent;
      }
      wt-dialog::part(body) {
        display: grid;
        grid-template-rows: minmax(0, 1fr);
        place-items: end center;
        padding-inline-end: var(--sheet-end-inset, 0px);
      }
      wt-full-screen-panel {
        inline-size: 100%;
        block-size: auto;
        max-block-size: 100%;
        background: var(--wt-color-surface);
        box-shadow: var(--wt-shadow-2);
      }
      section {
        display: grid;
        padding: 0 var(--wt-space-4) var(--wt-space-5);
      }
      /* The browser would take a drag here as a scroll and cancel the swipe down that closes. */
      wt-full-screen-panel::part(handle),
      .top {
        touch-action: none;
      }
      .top {
        padding-block-start: var(--wt-space-3);
      }
      h2 {
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
      }
    `,
  ];

  protected abstract sheetClosed(): void;

  #press?: { pointerId: number; y: number; on: "dimmed" | "top" | "sheet" };

  protected closeSheet(reason: "cancel" | "backdrop"): void {
    void this.renderRoot.querySelector<WtDialog>("wt-dialog")!.requestClose(reason);
  }

  #inSheet(event: Event): boolean {
    return event.composedPath().includes(this.renderRoot.querySelector("wt-full-screen-panel")!);
  }

  #pressed(event: PointerEvent): void {
    if (!event.isPrimary) {
      this.#press = undefined;
      return;
    }
    const path = event.composedPath();
    const top = path.some((node) => node instanceof Element && node.matches("[part=handle], .top"));
    this.#press = {
      pointerId: event.pointerId,
      y: event.clientY,
      on: !this.#inSheet(event) ? "dimmed" : top ? "top" : "sheet",
    };
  }

  #released(event: PointerEvent): void {
    const press = this.#press;
    if (press?.on !== "top" || press.pointerId !== event.pointerId) return;
    this.#press = undefined;
    if (event.clientY - press.y >= SWIPE_CLOSE_PX) this.closeSheet("cancel");
  }

  // wt-dialog's dismiss-on-backdrop never fires here: a full-screen dialog covers the whole screen,
  // so the dimmed bill above the sheet is inside the dialog, not its backdrop. Like that option, a
  // press must start on the dimmed bill, so a press that starts on the sheet does not close it.
  #clicked(event: MouseEvent): void {
    const press = this.#press;
    this.#press = undefined;
    if (press?.on === "dimmed" && !this.#inSheet(event)) this.closeSheet("backdrop");
  }

  /** The sheet named `name`, with `top` (where a swipe down starts) above `body`. */
  protected frame(name: string, top: unknown, body: unknown, insets?: OrderSheetInsets) {
    return html`<wt-dialog
      ${trackDialog()}
      open
      full-screen
      .panelInset=${insets?.start}
      style=${styleMap({ "--sheet-end-inset": insets === undefined ? undefined : `${insets.end}px` })}
      aria-label=${name}
      @pointerdown=${(event: PointerEvent) => this.#pressed(event)}
      @pointerup=${(event: PointerEvent) => this.#released(event)}
      @pointercancel=${() => (this.#press = undefined)}
      @click=${(event: MouseEvent) => this.#clicked(event)}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.sheetClosed();
      }}
    >
      <wt-full-screen-panel rising body-label=${name}>
        <section>
          <div class="top">${top}</div>
          ${body}
        </section>
      </wt-full-screen-panel>
    </wt-dialog>`;
  }
}
