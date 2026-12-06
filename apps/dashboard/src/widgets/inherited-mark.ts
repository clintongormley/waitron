import { LitElement, css, html, type TemplateResult } from "lit";
import { customElement } from "lit/decorators.js";

/** A muted "↳" before what it wraps, for a value a device takes from its profile. It carries its
 * own styles, so it keeps its look inside a `wt-data-table` cell. */
@customElement("dashboard-inherited-mark")
export class InheritedMark extends LitElement {
  static override styles = css`
    :host {
      color: var(--wt-color-text-muted);
    }
  `;

  override render() {
    return html`<span aria-hidden="true">↳ </span><slot></slot>`;
  }
}

export function inheritedMark(name: string): TemplateResult {
  return html`<dashboard-inherited-mark>${name}</dashboard-inherited-mark>`;
}

/** The note under a table that shows `inheritedMark`; the screen adds `inheritedNoteStyles`. */
export function inheritedNote(sentence: string): TemplateResult {
  return html`<p class="inherited-note">${inheritedMark(sentence)}</p>`;
}

export const inheritedNoteStyles = css`
  .inherited-note {
    margin: var(--wt-space-2) 0 0;
  }
`;

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-inherited-mark": InheritedMark;
  }
}
