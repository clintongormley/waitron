import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property } from "lit/decorators.js";
import { visuallyHiddenStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-icon.js";
import { t } from "../i18n/t.js";

/** The shared inherit arrow, muted, before what it wraps: a value a device takes from its profile.
 * It carries its own styles, so it keeps its look inside a `wt-data-table` cell. */
@customElement("dashboard-inherited-mark")
export class InheritedMark extends LitElement {
  static override styles = css`
    :host {
      color: var(--wt-color-text-muted);
    }
    :host([note]) {
      display: block;
      margin: var(--wt-space-2) 0 0;
    }
    wt-icon {
      color: inherit;
      vertical-align: middle;
      margin-inline-end: var(--wt-space-1);
    }
    .spoken {
      ${visuallyHiddenStyles}
    }
  `;

  /** Read after the name in place of the arrow, which screen readers skip. */
  @property() spoken = "";

  override render() {
    return html`<wt-icon name="inherit" size="sm" aria-hidden="true"></wt-icon><slot></slot>${
        this.spoken ? html`<span class="spoken" data-test="spoken"> ${this.spoken}</span>` : nothing
      }`;
  }
}

export function inheritedMark(name: string): TemplateResult {
  return html`<dashboard-inherited-mark spoken=${t("devices.from_profile")}
    >${name}</dashboard-inherited-mark
  >`;
}

/** The note under a table that shows `inheritedMark`, spaced from the table by itself. */
export function inheritedNote(sentence: string): TemplateResult {
  return html`<dashboard-inherited-mark note data-test="inherited-note"
    >${sentence}</dashboard-inherited-mark
  >`;
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-inherited-mark": InheritedMark;
  }
}
