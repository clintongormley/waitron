import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles } from "../base-styles.js";

export type WtIconSize = "sm" | "md" | "lg";

const MENU_SEARCH_ICON_PATH =
  "M12.73 7.33A5.4 5.4 0 1 1 1.93 7.33A5.4 5.4 0 1 1 12.73 7.33ZM11.27 7.33A3.93 3.93 0 1 0 3.4 7.33A3.93 3.93 0 1 0 11.27 7.33ZM11.52 10.48L13.85 12.81A0.73 0.73 0 0 1 12.81 13.85L10.48 11.52A0.73 0.73 0 0 1 11.52 10.48Z";

export const CLOSE_ICON_PATH =
  "M3 4.4 4.4 3 8 6.6 11.6 3 13 4.4 9.4 8 13 11.6 11.6 13 8 9.4 4.4 13 3 11.6 6.6 8Z";

export const CHEVRON_DOWN_PATH = "M2 4L8 10L14 4L14 6.8L8 12.8L2 6.8Z";

/*! check: Material Symbols, Copyright Google, Apache-2.0 (https://www.apache.org/licenses/LICENSE-2.0). */
export const CHECK_ICON_PATH = "M6.37 12L2.57 8.2L3.52 7.25L6.37 10.1L12.48 3.98L13.43 4.93Z";

const registry = new Map<string, string>([
  ["check", CHECK_ICON_PATH],
  /*! account-person and menu-retry adapted from Google Material Symbols, Copyright Google, Apache-2.0 (https://www.apache.org/licenses/LICENSE-2.0).
   * menu-retry source: google/material-design-icons@10ecc14790612ca8fd164e3f4ffe9c16fc50d5b7. */
  [
    "account-person",
    "M8 8q-1.1 0-1.88-0.78t-0.78-1.88q0-1.1 0.78-1.88t1.88-0.78q1.1 0 1.88 0.78t0.78 1.88q0 1.1-0.78 1.88t-1.88 0.78ZM2.67 13.33v-1.87q0-0.57 0.29-1.04T3.73 9.7q1.03-0.52 2.1-0.78T8 8.67q1.1 0 2.17 0.26T12.27 9.7q0.48 0.25 0.78 0.72T13.33 11.47v1.87H2.67Zm1.33-1.33h8v-0.53q0-0.18-0.09-0.33T11.67 10.9q-0.9-0.45-1.82-0.68T8 10q-0.93 0-1.85 0.23T4.33 10.9q-0.15 0.08-0.24 0.23t-0.09 0.33v0.53Zm4-5.33q0.55 0 0.94-0.39T9.33 5.33q0-0.55-0.39-0.94T8 4q-0.55 0-0.94 0.39T6.67 5.33q0 0.55 0.39 0.94T8 6.67Zm0-1.33Zm0 6.67Z",
  ],
  [
    "menu-retry",
    "M8 13.33q-2.23 0-3.78-1.55t-1.55-3.78q0-2.23 1.55-3.78t3.78-1.55q1.15 0 2.2 0.47T12 4.5v-1.83h1.33v4.66H8.67v-1.33h2.8q-0.53-0.93-1.46-1.47T8 4q-1.67 0-2.83 1.17t-1.17 2.83q0 1.67 1.17 2.83t2.83 1.17q1.28 0 2.32-0.73t1.45-1.94h1.4q-0.47 1.77-1.9 2.89t-3.27 1.11Z",
  ],
  ["hamburger", "M2 3.5H14V4.8H2ZM2 7.35H14V8.65H2ZM2 11.2H14V12.5H2Z"],
  [
    "download",
    "M7.25 1h1.5v7.13l2.38-2.38 1.06 1.06L8 11 3.81 6.81l1.06-1.06 2.38 2.38ZM2 12.5h12V14H2Z",
  ],
  [
    "warning",
    "M0.67 14 8 1.33 15.33 14ZM2.97 12.67h10.06L8 4ZM8 12a0.67 0.67 0 1 0 0-1.33A0.67 0.67 0 0 0 8 12ZM7.33 10h1.34V6.67H7.33Z",
  ],
  ["chevron-left", "M10.5 2.5L5 8l5.5 5.5 1.1-1.1L7.2 8l4.4-4.4Z"],
  [
    "close-thin",
    "M2 3.06 3.06 2 8 6.94 12.94 2 14 3.06 9.06 8 14 12.94 12.94 14 8 9.06 3.06 14 2 12.94 6.94 8Z",
  ],
  ["chevron-right", "M5.5 2.7 10.8 8l-5.3 5.3-1.1-1.1L8.6 8 4.4 3.8z"],
  ["chevron-down", CHEVRON_DOWN_PATH],
  ["close", CLOSE_ICON_PATH],
  [
    "calendar",
    "M3 3h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM3 8v5h10V8ZM3 5v1h10V5ZM4 1h2v4H4ZM10 1h2v4h-2Z",
  ],
  // Keep the search action's mark consistent when an app registers its own close icon.
  ["search-clear", CLOSE_ICON_PATH],
  ["search", MENU_SEARCH_ICON_PATH],
  ["menu-search", MENU_SEARCH_ICON_PATH],
  ["inherit", "M3 2h1.5v7.25h6.94L8.22 6.03l1.06-1.06 5.03 5.03-5.03 5.03-1.06-1.06 3.22-3.22H3Z"],
]);

/** Registers icon path data by name. Values are the `d` attribute of a 16x16 SVG path. */
export function registerIcons(icons: Record<string, string>): void {
  for (const [name, path] of Object.entries(icons)) {
    registry.set(name, path);
  }
}

@customElement("wt-icon")
export class WtIcon extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: inline-flex;
        flex: var(--wt-action-icon-flex, 0 1 auto);
        color: var(--wt-action-native-icon-color, var(--wt-color-text));
        width: var(--wt-font-size-md);
        height: var(--wt-font-size-md);
      }

      :host([size="sm"]) {
        width: var(--wt-font-size-sm);
        height: var(--wt-font-size-sm);
      }

      :host([size="lg"]) {
        width: var(--wt-font-size-lg);
        height: var(--wt-font-size-lg);
      }

      svg {
        width: 100%;
        height: 100%;
        fill: currentColor;
      }
    `,
  ];

  @property({ reflect: true }) name = "";
  @property({ reflect: true }) size: WtIconSize = "md";

  override render() {
    const path = registry.get(this.name);
    if (!path) return nothing;
    return html`
      <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
        <path d=${path}></path>
      </svg>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "wt-icon": WtIcon;
  }
}
