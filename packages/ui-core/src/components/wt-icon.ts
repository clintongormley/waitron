import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles } from "../base-styles.js";

export type WtIconSize = "sm" | "md" | "lg";

const MENU_SEARCH_ICON_PATH =
  "M12.73 7.33A5.4 5.4 0 1 1 1.93 7.33A5.4 5.4 0 1 1 12.73 7.33ZM11.27 7.33A3.93 3.93 0 1 0 3.4 7.33A3.93 3.93 0 1 0 11.27 7.33ZM11.52 10.48L13.85 12.81A0.73 0.73 0 0 1 12.81 13.85L10.48 11.52A0.73 0.73 0 0 1 11.52 10.48Z";

export const CLOSE_ICON_PATH =
  "M3 4.4 4.4 3 8 6.6 11.6 3 13 4.4 9.4 8 13 11.6 11.6 13 8 9.4 4.4 13 3 11.6 6.6 8Z";

export const CHEVRON_DOWN_PATH = "M2 4L8 10L14 4L14 6.8L8 12.8L2 6.8Z";

const registry = new Map<string, string>([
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
