import {
  dismissPickerPopup,
  popupIndex,
  popupPlacement,
  scrollingBox,
  setPopupPosition,
  watchPopupAnchor,
} from "../popup-helpers.js";
import { LitElement, type PropertyValues, css, html, nothing } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { styleMap } from "lit/directives/style-map.js";
import { fieldLabelState, fieldStyles } from "@waitron/ui-core/field-styles";
import { baseStyles, visuallyHiddenStyles } from "../base-styles.js";
import { delegatesFocusShadowRootOptions, dispatchWtChange, uniqueId } from "../interactive.js";
import "./wt-icon.js";

export interface ColourChoice {
  /** What `value` matches and `wt-change` carries, e.g. "red". */
  value: string;
  /** The row's name in the screen's language. */
  label: string;
  /** A theme colour for the square. Omit it for an empty square. */
  fill?: string;
  /** Draw the muted arrow for a choice that follows another value. */
  inherited?: true;
  /** Name the followed value in the closed field when it differs from the choice's label. */
  selectedLabel?: string;
  /** The names of the other things that use this colour, in the order to show them. */
  usedBy?: readonly string[];
}

/** A form field showing the chosen colour, which opens a list of named colours. */
@customElement("wt-colour-chooser")
export class WtColourChooser extends LitElement {
  static override shadowRootOptions = delegatesFocusShadowRootOptions;

  static override styles = [
    baseStyles,
    fieldStyles,
    css`
      :host {
        display: block;
        max-width: var(--wt-field-max-width);
      }

      /* The trigger under it takes the click: the label names the trigger through aria-labelledby,
         not through for. */
      .field-label {
        pointer-events: none;
      }

      .field-label.visually-hidden {
        ${visuallyHiddenStyles}
      }

      .trigger {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
        text-align: start;
        cursor: pointer;
      }

      .value {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        text-wrap: nowrap;
      }

      .inherited {
        color: var(--wt-color-text-muted);
      }

      .chevron {
        flex: none;
        width: var(--wt-font-size-lg);
        height: var(--wt-font-size-lg);
      }

      .swatch {
        flex: none;
        inline-size: calc(var(--wt-space-4) + var(--wt-space-1));
        block-size: calc(var(--wt-space-4) + var(--wt-space-1));
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-sm);
        background: var(--swatch-fill, transparent);
      }

      .trigger[aria-expanded="true"] .chevron {
        transform: rotate(180deg);
      }

      .field[data-expanded]:not([data-invalid]) {
        box-shadow: inset 0 calc(-1 * var(--wt-field-line-width-active)) 0 var(--wt-color-primary);
      }

      .field[data-expanded]:not([data-invalid]) .field-label {
        color: var(--wt-color-field-label-focus);
      }

      [popover] {
        position: fixed;
        margin: 0;
        padding: var(--wt-space-2);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-lg);
        background: var(--wt-color-surface);
        color: var(--wt-color-text);
        box-shadow: var(--wt-shadow-1);
        overflow-y: auto;
        overscroll-behavior: contain;
      }

      [role="radiogroup"] {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        grid-template-rows: repeat(var(--colour-rows), auto);
        grid-auto-flow: column;
        column-gap: var(--wt-space-2);
      }

      [data-phone] [role="radiogroup"] {
        grid-template-columns: minmax(0, 1fr);
        grid-template-rows: none;
        grid-auto-flow: row;
      }

      [data-phone][data-more]::after {
        content: "";
        position: sticky;
        display: block;
        bottom: calc(-1 * var(--wt-space-2));
        block-size: var(--wt-space-5);
        margin-block-start: calc(-1 * var(--wt-space-5));
        background: linear-gradient(transparent, var(--wt-color-surface));
        pointer-events: none;
      }

      .tile {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
        min-width: 0;
        min-height: var(--wt-tap-min);
        padding: var(--wt-space-1) var(--wt-space-3);
        border: 0;
        border-radius: var(--wt-radius-md);
        background: transparent;
        color: var(--wt-color-text);
        font: inherit;
        text-align: start;
        cursor: pointer;
      }

      .tile[aria-checked="true"] {
        background: var(--wt-color-row-selected);
        font-weight: var(--wt-font-weight-bold);
      }

      .tile .swatch {
        inline-size: calc(var(--wt-space-4) + var(--wt-space-3) / 2);
        block-size: calc(var(--wt-space-4) + var(--wt-space-3) / 2);
      }

      .colour-name {
        flex: none;
        margin-inline-end: auto;
        max-inline-size: 50%;
        overflow-wrap: anywhere;
      }

      .colour-name wt-icon {
        margin-inline-start: var(--wt-space-1);
        vertical-align: middle;
      }

      .used-by {
        max-inline-size: calc(6 * var(--wt-space-5));
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        text-wrap: nowrap;
        text-align: end;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-normal);
      }

      .check {
        flex: 0 0 var(--wt-font-size-md);
        inline-size: var(--wt-font-size-md);
        block-size: var(--wt-font-size-md);
      }

      wt-icon.check {
        color: var(--wt-color-primary);
      }

      @media (forced-colors: active) {
        wt-icon.check {
          color: Highlight;
        }

        [data-phone][data-more]::after {
          display: none;
        }

        .swatch {
          forced-color-adjust: none;
          border-color: CanvasText;
        }

        .tile {
          position: relative;
        }

        .tile[aria-checked="true"]::after {
          content: "";
          position: absolute;
          inset: 0;
          border: var(--wt-field-line-width-active) solid Highlight;
          border-radius: inherit;
          pointer-events: none;
        }
      }
    `,
  ];

  @property() name = "";
  @property() label = "";
  /** Controlled: the field shows the choice whose value this is, or none. */
  @property() value = "";
  @property({ attribute: false }) choices: readonly ColourChoice[] = [];
  @property({ type: Boolean }) required = false;
  /** Keeps the label only as the trigger's name, for a field in a table row. */
  @property({ type: Boolean, attribute: "hide-label" }) hideLabel = false;
  @property({ type: Boolean, reflect: true }) disabled = false;
  @property() error = "";
  /** A used colour's accessible name; `names` are its `usedBy`, joined with ", ". */
  @property({ attribute: false }) usedByLabel: (colour: string, names: string) => string = (
    colour,
    names,
  ) => `${colour}, ${names}`;

  @state() private expanded = false;
  @query("button.trigger") private trigger!: HTMLButtonElement;
  @query("[popover]") private popup!: HTMLElement | null;
  @query(".popup-room") private popupRoom!: HTMLElement;
  private popupBox: HTMLElement | null = null;

  private readonly labelId = uniqueId("wt-colour-chooser-label");
  private readonly valueId = uniqueId("wt-colour-chooser-value");
  private readonly generatedTriggerId = uniqueId("wt-colour-chooser-trigger");
  private readonly panelId = uniqueId("wt-colour-chooser-panel");
  private readonly errorId = uniqueId("wt-colour-chooser-error");
  private stopWatchingAnchor?: () => void;

  /** Opens the panel. Does nothing while disabled, before the first render, while the host is off
   * the page (where a popover cannot open), or while it is already open. */
  show(): void {
    const popup = this.popup;
    if (this.disabled || !popup || !this.isConnected || popup.matches(":popover-open")) return;
    popup.showPopover();
    this.positionPopup();
    window.addEventListener("resize", this.onWindowResize);
    this.stopWatchingAnchor?.();
    this.stopWatchingAnchor = watchPopupAnchor(
      this.trigger,
      () => this.positionPopup(true),
      () => dismissPickerPopup(popup, this.trigger),
    );
    this.tabStop()?.focus();
  }

  hide(): void {
    if (this.popup?.matches(":popover-open")) this.popup.hidePopover();
  }

  override disconnectedCallback(): void {
    // A popover removed from the page closes without a toggle event.
    this.expanded = false;
    this.stopWatching();
    super.disconnectedCallback();
  }

  override updated(changed: PropertyValues<this>): void {
    if (changed.has("disabled") && this.disabled) this.hide();
    // New choices or names can change the open panel's size.
    if (this.popup!.matches(":popover-open")) this.positionPopup();
    // An arrow key chooses as it moves, and focus follows the choice once the host has set it.
    if (changed.has("value") && this.popup?.contains(this.shadowRoot!.activeElement))
      this.tabStop()?.focus();
  }

  private get chosen(): ColourChoice | undefined {
    return this.choices.find((choice) => choice.value === this.value);
  }

  private tabStop(): HTMLButtonElement | null {
    return this.popup!.querySelector<HTMLButtonElement>('[role="radio"][tabindex="0"]');
  }

  private positionPopup(keepRoom = false): void {
    const popup = this.popup!;
    const scrollTop = popup.scrollTop;
    const style = getComputedStyle(this);
    const singleColumn = style.getPropertyValue("--wt-colour-chooser-single-column").trim() === "1";
    const changedColumns = popup.hasAttribute("data-phone") !== singleColumn;
    popup.toggleAttribute("data-phone", singleColumn);
    const nearestBox = scrollingBox(this);
    let dialogBody = nearestBox;
    while (dialogBody && (!dialogBody.closest("dialog") || dialogBody.matches(":popover-open")))
      dialogBody = scrollingBox(dialogBody);
    if (this.popupBox !== dialogBody) {
      this.releasePopupRoom();
      this.popupBox = dialogBody;
    }

    const width = this.trigger.getBoundingClientRect().width;
    popup.style.width = dialogBody ? `${width}px` : "max-content";
    popup.style.minWidth = `${width}px`;
    popup.style.maxWidth = `${innerWidth - 16}px`;
    popup.style.maxHeight = `${innerHeight - 16}px`;
    const naturalHeight = popup.scrollHeight + 2 * popup.clientTop;
    const gap = dialogBody ? 4 : 0;
    let placement = this.placementIn(dialogBody, naturalHeight, gap);
    if (!keepRoom) {
      if (
        dialogBody &&
        dialogBody === nearestBox &&
        (singleColumn || style.getPropertyValue("--wt-colour-chooser-reserve-room").trim() === "1")
      ) {
        // A compact dialog can grow below its field. Leave only the space the list can use.
        this.popupRoom.style.blockSize = `${naturalHeight + gap}px`;
        placement = this.placementIn(dialogBody, naturalHeight, gap);
        this.popupRoom.style.blockSize = placement.above
          ? ""
          : `${Math.min(naturalHeight, placement.maxHeight) + gap}px`;
        placement = this.placementIn(
          dialogBody,
          naturalHeight,
          gap,
          placement.above ? "above" : "below",
        );
      } else if (this.popupRoom.style.blockSize) {
        this.popupRoom.style.removeProperty("block-size");
        placement = this.placementIn(dialogBody, naturalHeight, gap);
      }
    } else if (this.popupRoom.style.blockSize) {
      placement = this.placementIn(dialogBody, naturalHeight, gap, "below");
    }
    popup.style.maxHeight = `${placement.maxHeight}px`;
    const anchor = this.trigger.getBoundingClientRect();
    const popupBounds = popup.getBoundingClientRect();
    const { left } = popupPlacement(anchor, popupBounds.height, innerHeight, "above", {
      inline: {
        anchor,
        width: popupBounds.width,
        viewportWidth: document.documentElement.clientWidth,
      },
    });
    setPopupPosition(popup, { top: placement.top, left });
    popup.scrollTop = scrollTop;
    if (changedColumns) this.tabStop()?.scrollIntoView({ block: "nearest" });
    this.markRemainingRows();
  }

  private placementIn(
    body: HTMLElement | null,
    height: number,
    gap: number,
    mode: "above" | "below" = "above",
  ) {
    const anchor = this.trigger.getBoundingClientRect();
    const box = body?.getBoundingClientRect();
    const top = Math.max(0, box?.top ?? 0);
    const bottom = Math.min(innerHeight, box?.bottom ?? innerHeight);
    const local = { top: anchor.top - top, bottom: anchor.bottom - top };
    const placement = popupPlacement(local, height, bottom - top, mode, { gap });
    return {
      top: top + placement.top,
      maxHeight: placement.maxHeight,
      above: placement.top < local.top,
    };
  }

  private releasePopupRoom(): void {
    this.popupBox = null;
    this.popupRoom?.style.removeProperty("block-size");
  }

  private markRemainingRows(): void {
    const popup = this.popup!;
    popup.toggleAttribute(
      "data-more",
      popup.scrollHeight - popup.clientHeight - popup.scrollTop > 1,
    );
  }

  private readonly onWindowResize = (): void => {
    if (this.popup?.matches(":popover-open")) this.positionPopup();
  };

  private closeAndReturnFocus(): void {
    this.hide();
    this.trigger.focus();
  }

  private onTriggerKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented || this.disabled || this.popup!.matches(":popover-open")) return;
    if (!["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) return;
    // Prevented, or Enter and Space would also click the trigger and close what this opens.
    event.preventDefault();
    this.trigger.scrollIntoView({ block: "nearest", inline: "nearest" });
    this.show();
  }

  private onPanelKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      this.closeAndReturnFocus();
      return;
    }
    if (event.key === "Tab") {
      // Not prevented: from the trigger, the browser's own Tab moves on out of the chooser.
      this.closeAndReturnFocus();
      return;
    }
    const tiles = [...this.popup!.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    const current = tiles.indexOf(this.shadowRoot!.activeElement as HTMLButtonElement);
    const key =
      event.key === "ArrowRight" ? "ArrowDown" : event.key === "ArrowLeft" ? "ArrowUp" : event.key;
    const next = popupIndex(key, current, tiles.length);
    if (next === undefined) return;
    event.preventDefault();
    const value = tiles[next]!.dataset.value!;
    if (value === this.value) {
      event.stopPropagation();
      tiles[next]!.focus();
    } else dispatchWtChange(this, event, { value });
  }

  private onTriggerClick(event: MouseEvent): void {
    // Prevented so the popovertarget's own toggle does not undo the one made here.
    event.preventDefault();
    if (this.popup!.matches(":popover-open")) this.hide();
    else this.show();
  }

  private onToggle(): void {
    // Not the event's newState: an open event queued before a removal arrives after it.
    this.expanded = this.popup!.matches(":popover-open");
    if (!this.expanded) this.stopWatching();
  }

  private stopWatching(): void {
    window.removeEventListener("resize", this.onWindowResize);
    this.stopWatchingAnchor?.();
    this.stopWatchingAnchor = undefined;
    this.releasePopupRoom();
  }

  private onTileClick(choice: ColourChoice, event: MouseEvent): void {
    if (choice.value !== this.value) dispatchWtChange(this, event, { value: choice.value });
    this.closeAndReturnFocus();
  }

  private renderSwatch(fill: string | undefined) {
    return html`<span
      class="swatch"
      part="swatch"
      style=${styleMap({ "--swatch-fill": fill })}
    ></span>`;
  }

  private renderInheritedIcon() {
    return html`<wt-icon class="inherited" name="inherit" size="sm" aria-hidden="true"></wt-icon>`;
  }

  private renderTile(choice: ColourChoice, tabStop: boolean) {
    const usedBy = (choice.usedBy ?? []).join(", ");
    const checked = choice.value === this.value;
    return html`<button
      type="button"
      class="tile"
      role="radio"
      aria-checked=${checked ? "true" : "false"}
      tabindex=${tabStop ? "0" : "-1"}
      data-value=${choice.value}
      aria-label=${usedBy ? this.usedByLabel(choice.label, usedBy) : choice.label}
      @click=${(event: MouseEvent) => this.onTileClick(choice, event)}
    >
      ${this.renderSwatch(choice.fill)}
      <span class=${choice.inherited ? "colour-name inherited" : "colour-name"} aria-hidden="true"
        >${choice.label}${choice.inherited ? this.renderInheritedIcon() : nothing}</span
      >
      ${usedBy ? html`<span class="used-by" aria-hidden="true">${usedBy}</span>` : nothing}
      ${
        checked
          ? html`<wt-icon class="check" name="check" aria-hidden="true"></wt-icon>`
          : html`<span class="check" aria-hidden="true"></span>`
      }
    </button>`;
  }

  override render() {
    const chosen = this.chosen;
    const selectedLabel = chosen?.selectedLabel ?? chosen?.label ?? "";
    const hasError = this.error !== "";
    const stopIndex = chosen ? this.choices.indexOf(chosen) : 0;
    const triggerId = this.name || this.generatedTriggerId;
    return html`
      <div
        class="field"
        part="field"
        data-label=${fieldLabelState({ value: selectedLabel, hint: "", placeholder: "" })}
        ?data-invalid=${hasError}
        ?data-disabled=${this.disabled}
        ?data-expanded=${this.expanded}
        ?data-compact=${this.hideLabel}
      >
        <label
          class=${this.hideLabel ? "field-label visually-hidden" : "field-label"}
          id=${this.labelId}
          ><span class="field-label-text">${this.label}</span>${
            this.required && !this.hideLabel
              ? html`<span class="required" data-required aria-hidden="true">*</span>`
              : nothing
          }</label
        >
        <button
          type="button"
          id=${triggerId}
          name=${this.name || nothing}
          class="field-control trigger"
          role="combobox"
          aria-haspopup="dialog"
          aria-expanded=${this.expanded ? "true" : "false"}
          aria-controls=${this.panelId}
          aria-required=${this.required ? "true" : nothing}
          aria-labelledby=${`${this.labelId} ${this.valueId}`}
          aria-invalid=${hasError ? "true" : nothing}
          aria-describedby=${hasError ? this.errorId : nothing}
          popovertarget=${this.panelId}
          ?disabled=${this.disabled}
          @click=${this.onTriggerClick}
          @keydown=${this.onTriggerKeydown}
        >
          ${chosen ? this.renderSwatch(chosen.fill) : nothing}
          ${chosen?.inherited ? this.renderInheritedIcon() : nothing}
          <span id=${this.valueId} class=${chosen?.inherited ? "value inherited" : "value"}
            >${selectedLabel}</span
          >
          <wt-icon class="chevron" name="chevron-down"></wt-icon>
        </button>
      </div>
      ${hasError ? html`<p id=${this.errorId} class="error" part="error" data-error>${this.error}</p>` : nothing}
      <div
        id=${this.panelId}
        popover
        part="panel"
        role="dialog"
        aria-labelledby=${this.labelId}
        @toggle=${this.onToggle}
        @keydown=${this.onPanelKeydown}
        @scroll=${this.markRemainingRows}
      >
        <div
          role="radiogroup"
          style=${styleMap({ "--colour-rows": String(Math.max(1, Math.ceil(this.choices.length / 2))) })}
          aria-labelledby=${this.labelId}
          aria-required=${this.required ? "true" : "false"}
        >
          ${this.choices.map((choice, index) => this.renderTile(choice, index === stopIndex))}
        </div>
      </div>
      <div class="popup-room"></div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-colour-chooser": WtColourChooser;
  }
}
