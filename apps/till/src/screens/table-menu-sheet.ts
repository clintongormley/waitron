import { css, html, nothing, unsafeCSS, type TemplateResult } from "lit";
import { type ChildPart, Directive, directive } from "lit/async-directive.js";
import { DROPDOWN_ICONS, registerIcons } from "@waitron/ui";
import { sheetGone, sheetVeilStyles } from "@waitron/ui/src/components/menu-sheet-styles.js";
import {
  MENU_WIDE_SCREEN,
  menuTileHeight,
  menuWideTileHeight,
} from "@waitron/ui/src/menu-tile-styles.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import { countText, t } from "../i18n/t.js";
import { HeldAsItGoes } from "../widgets/leaving-sheet.js";
import { menuClearLayer, menuCover, menuCoverStyles } from "../widgets/menu-cover.js";
import { undoBarStyles } from "./draft-undo.js";

registerIcons(DROPDOWN_ICONS);

/** Placed against the nearest positioned box above the screen: the shell's drill box, whose
 * padding box reaches the screen's edges, or its region when the screen is embedded, which stops
 * at the page's padding. Nothing between the narrow screen and that box may be positioned. */
export const tableMenuSheetStyles = [
  menuCoverStyles,
  undoBarStyles,
  css`
    .menu-sheet-room:not(.wide) {
      --menu-sheet-bottom: calc(var(--wt-keyboard-inset) - var(--wt-till-page-bottom, 0px));
      position: absolute;
      inset: 0 0 var(--menu-sheet-bottom);
      z-index: 2;
      /* A sheet still below the edge would otherwise lengthen the box this is placed in. */
      overflow: clip;
    }

    .menu-sheet-room.wide {
      display: contents;
      /* Without it Chromium keeps the box of a sheet still sliding away as the screen widens. */
      transition: none;
    }

    .menu-sheet,
    .menu-sheet-veil {
      position: absolute;
      inset: var(--wt-space-3) 0 0;
    }

    .menu-sheet {
      display: grid;
      max-inline-size: none;
      gap: 0;
      block-size: auto;
      --menu-grid-end-room: 0px;
    }

    /* With the handle's own 2 below it, the first thing in the sheet sits 8 under the handle. */
    .menu-sheet-header {
      padding-block-start: calc(var(--wt-space-1) * 1.5);
    }

    .menu-sheet::part(body) {
      margin-block-end: var(--wt-space-3);
    }

    .menu-sheet-veil {
      inset-block-start: 0;
      ${sheetVeilStyles}
    }

    .menu-sheet-room.embedded {
      inset-inline: calc(-1 * var(--wt-page-padding, 0px));
      inset-block-end: calc(var(--menu-sheet-bottom) - var(--wt-page-padding, 0px));
    }

    .menu-sheet-room[hidden] {
      display: none;
    }

    /* Closed, it is drawn, though inert, until the sheet has slid back down. */
    @media (prefers-reduced-motion: no-preference) {
      .menu-sheet-room.risen {
        transition: display var(--wt-duration-move) allow-discrete;
      }

      .menu-sheet-room[hidden] > :is(.menu-sheet, .menu-sheet-veil) {
        transition-timing-function: ease-in;
      }

      .menu-sheet-room[hidden] > .menu-sheet {
        translate: ${sheetGone};
      }

      .menu-sheet-room[hidden] > .menu-sheet-veil {
        opacity: 0;
      }
    }

    .browsing {
      background: var(--wt-color-surface);
    }

    .menu-sheet:focus {
      outline: none;
    }

    .browsing:not(.menu-sheet) {
      block-size: auto;
    }

    .browsing:not(.menu-sheet)::part(body) {
      overflow: visible;
    }

    /* The sheet, its Last added strip and its foot bar reach the screen's edges; the menu does not. */
    .menu-sheet-header,
    .menu-sheet::part(body) {
      padding-inline: calc(var(--wt-space-3) - var(--wt-field-line-width));
    }

    /* Its height is the keypad's 100cqb below. */
    .menu-sheet::part(body) {
      container-type: size;
    }

    /* The keypad is outside .grid but must leave room for its tile height and gap. */
    .menu-sheet {
      --menu-sheet-tile-height: ${menuTileHeight};
    }

    @media ${unsafeCSS(MENU_WIDE_SCREEN)} {
      .menu-sheet {
        --menu-sheet-tile-height: ${menuWideTileHeight};
      }
    }

    /* The side padding leaves room for focus rings. The equal negative margin keeps the keys in place. */
    .menu-sheet till-menu-browser::part(weigh) {
      max-block-size: max(
        var(--wt-tap-min),
        calc(100cqb - var(--menu-sheet-tile-height) - var(--wt-space-2))
      );
      overflow-y: auto;
      padding-inline: var(--wt-space-1);
      margin-inline: calc(-1 * var(--wt-space-1));
      background-clip: content-box;
    }

    .browsing-header .service-period {
      margin-block-end: var(--wt-space-2);
    }

    .menu-sheet-service p {
      margin: 0 0 var(--wt-space-2);
      color: var(--wt-color-text-muted);
      font-size: var(--wt-font-size-sm);
    }

    .menu-sheet-notices {
      display: flex;
      flex-direction: column;
      gap: var(--wt-space-2);
      margin-block-end: var(--wt-space-2);
    }

    .menu-sheet-footer wt-foot-button-bar {
      --wt-foot-padding-inline: calc(var(--wt-space-3) - var(--wt-field-line-width));
      --wt-foot-padding-bottom: calc(var(--wt-space-5) - var(--wt-space-1) / 2);
    }

    .menu-foot {
      display: block;
    }

    .menu-foot-new {
      margin-inline-start: auto;
      color: var(--wt-color-text-muted);
      font-weight: var(--wt-font-weight-normal);
      white-space: nowrap;
    }
  `,
];

export function menuSheetNotices(notices: unknown): TemplateResult | typeof nothing {
  return notices === nothing ? nothing : html`<div class="menu-sheet-notices">${notices}</div>`;
}

/** The sheet's way back to Order: "Order", then how many new dishes and any rise in the bill. */
export function menuSheetFoot(
  items: number,
  amount: string | null,
  open: () => void,
  bill?: string,
  message: TemplateResult | typeof nothing = nothing,
): TemplateResult {
  const title = bill === undefined ? t("table.view_order") : `${t("table.view_order")} · ${bill}`;
  const fresh =
    items === 0
      ? nothing
      : html`<span class="menu-foot-new" data-menu-foot-new
          >${
            amount === null
              ? countText(items, "table.menu_foot_count", "table.menu_foot_count_one")
              : countText(items, "table.menu_foot_new", "table.menu_foot_new_one").replace(
                  "{amount}",
                  () => amount,
                )
          }</span
        >`;
  return html`<wt-foot-button-bar>
    ${message}
    <wt-button class="menu-foot" data-menu-foot icon="chevron-down" align="start" @click=${open}
      >${title} ${fresh}</wt-button
    >
  </wt-foot-button-bar>`;
}

class HeldAsMenuSlides extends HeldAsItGoes {
  protected override leave(part: ChildPart) {
    const at = part.parentNode;
    const room = at instanceof Element ? at.closest(".menu-sheet-room") : null;
    const slide = room
      ?.getAnimations()
      .find((run) => run instanceof CSSTransition && run.transitionProperty === "display");
    return slide?.finished.then(
      () => undefined,
      () => undefined,
    );
  }
}

/** What the sheet draws above the menu, for an owner that gives it `nothing` as soon as
 * the sheet closes: kept until the sheet has slid down, so the menu does not move as it goes. */
export const heldAsMenuSlides = directive(HeldAsMenuSlides);

/** `risen` while the menu last shown was a sheet: only that slides away. A column whose screen
 * narrows to Order goes at once. */
const roomClass = directive(
  class extends Directive {
    #risen = false;

    render(parts: { wide: boolean; hidden: boolean; embedded: boolean }): string {
      if (!parts.hidden) this.#risen = !parts.wide;
      const edge = parts.embedded ? " embedded" : "";
      return `menu-sheet-room${parts.wide ? " wide" : edge}${this.#risen ? " risen" : ""}`;
    }
  },
);

/** The narrow screen's menu, risen over the order; side by side, the same element laid out as a
 * plain column, so the browser inside keeps its state when the width crosses. The browser stays a
 * child of the screen's shadow root so the screen's queries and styles reach it. */
export function tableMenuSheet(parts: {
  wide: boolean;
  hidden: boolean;
  embedded: boolean;
  header: unknown;
  body: unknown;
  footer: unknown;
  /** The weighing keypad takes the footer's place as an on-screen keyboard would. */
  footerHidden: boolean;
}): TemplateResult {
  const { wide } = parts;
  return html`${wide ? menuClearLayer : nothing}
    <div class=${roomClass(parts)} ?hidden=${parts.hidden} ?inert=${parts.hidden}>
      ${
        wide
          ? nothing
          : html`<div class="menu-sheet-veil" data-menu-sheet-veil aria-hidden="true"></div>`
      }${menuCover}<wt-full-screen-panel
        ?rising=${!wide}
        class=${wide ? "browsing" : "menu-sheet browsing"}
        ?data-menu-sheet=${!wide}
        data-menu-area
        ?data-menu-cover-to-foot=${wide}
        data-browsing
        role=${wide ? nothing : "region"}
        aria-label=${wide ? nothing : t("table.view_menu")}
        body-label=${t("table.view_menu")}
        tabindex=${wide ? nothing : "-1"}
        ?hidden=${parts.hidden}
      >
        <div
          slot=${wide ? nothing : "header"}
          class=${wide ? "browsing-header" : "menu-sheet-header"}
        >
          ${parts.header}
        </div>
        ${parts.body}
        ${
          wide
            ? nothing
            : html`<div slot="footer" class="menu-sheet-footer" ?hidden=${parts.footerHidden}>
                ${parts.footer}
              </div>`
        }
      </wt-full-screen-panel>
    </div>`;
}

/** While the sheet covers the screen, focus goes to the sheet, as Menu sends it there, rather than
 * to nothing or to what the sheet covers (made inert, or hidden with Order): when `meant` is
 * covered, or, given no `meant`, when nothing on the page has focus or what has it is covered. */
export function focusSheetOverCovered(root: ShadowRoot, meant?: Element | null): void {
  const sheet = root.querySelector<HTMLElement>("[data-menu-sheet]:not([hidden])");
  if (sheet === null) return;
  const covered = (element: Element) =>
    !sheet.contains(element) && (element.closest("[inert]") !== null || !element.checkVisibility());
  const active = root.activeElement;
  const takes = meant
    ? covered(meant)
    : active === null
      ? document.activeElement === document.body
      : covered(active);
  if (takes) sheet.focus({ preventScroll: true });
}

/** A closing window hands focus back to the control it was opened from, or, when the sheet now
 * covers that control, to the nearest tab stop, which is Search. This sends it to the sheet
 * instead: as soon as it comes back from a closed window, which a wt-dialog does before its
 * wt-close, and again at wt-close. Returns the stop. */
export function returnCoveredFocusToSheet(root: ShadowRoot): () => void {
  let from: Element | null = null;
  let into: Element | null = null;
  const left = (event: Event) => {
    const { target, relatedTarget } = event as FocusEvent;
    if (!(target instanceof Element) || !(relatedTarget instanceof Element)) return;
    if (target.closest(WINDOWS) !== null) return;
    const opened = root.contains(relatedTarget) ? relatedTarget.closest(WINDOWS) : relatedTarget;
    if (opened === null) return;
    from = target;
    into = opened;
  };
  const handedBack = (event: Event) => {
    const opened = into;
    if (opened === null || !opened.matches(WINDOWS) || opened.hasAttribute("open")) return;
    if (!event.composedPath().includes(opened)) focusSheetOverCovered(root, from);
  };
  const closed = (event: Event) => {
    const path = event.composedPath();
    if (into === null || !(path[0] as Element).matches(WINDOWS) || !path.includes(into)) return;
    if (root.activeElement !== null || document.activeElement === document.body)
      focusSheetOverCovered(root, from);
    from = into = null;
  };
  root.addEventListener("focusout", left);
  root.addEventListener("focusin", handedBack);
  window.addEventListener("wt-close", closed, true);
  return () => {
    root.removeEventListener("focusout", left);
    root.removeEventListener("focusin", handedBack);
    window.removeEventListener("wt-close", closed, true);
  };
}

const WINDOWS = "wt-dialog, wt-modal";
