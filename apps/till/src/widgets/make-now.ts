import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import { t } from "../i18n/t.js";
import type { MadeHereItem } from "../api/client.js";
import { dishLine, extraLine } from "./dish-format.js";
import { kitchenExtraLine, kitchenExtraStyles } from "./kitchen-extra.js";
import { optionAnswers } from "./option-snapshot.js";

@customElement("till-make-now")
export class TillMakeNow extends LitElement {
  static override styles = [
    baseStyles,
    kitchenExtraStyles,
    css`
      /* The card's own margin already leaves the room the app's page-notice rule adds below a
         notice (till-app-styles.ts). */
      :host {
        display: block;
        --till-notice-room: 0px;
      }
      section {
        margin: var(--wt-space-3);
        padding: var(--wt-space-3);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface-raised);
        color: var(--wt-color-text);
        overflow-wrap: anywhere;
      }
      h2 {
        margin: 0 0 var(--wt-space-2);
        font-size: var(--wt-font-size-md);
      }
      ul {
        list-style: none;
        padding: 0;
        margin: 0 0 var(--wt-space-3);
      }
      li {
        padding: var(--wt-space-2) 0;
        border-bottom: 1px solid var(--wt-color-border);
      }
      .dish-extras {
        margin-block-start: var(--wt-space-1);
      }
      button {
        min-height: var(--wt-tap-min);
        padding: var(--wt-space-2) var(--wt-space-3);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface);
        color: var(--wt-color-text);
        font: inherit;
        cursor: pointer;
      }
    `,
  ];

  @property({ attribute: false }) items: MadeHereItem[] = [];

  override render() {
    if (this.items.length === 0) return nothing;
    return html`<section role="region" aria-labelledby="make-now-heading">
      <h2 id="make-now-heading" aria-live="polite">${t("make_now.title")}</h2>
      <ul role="list">
        ${this.items.map((item) => {
          const answers = optionAnswers(item.optionSnapshots, { reads: "staff" });
          return html`<li>
            <span>${dishLine(item, item.name)}</span>
            ${
              answers.length === 0 && item.extras.length === 0 && !item.note
                ? nothing
                : html`<span class="dish-extras">
                    ${answers.map((answer) => html`<span>${answer}</span>`)}
                    ${item.extras.map((extra) => kitchenExtraLine(extraLine(extra)))}
                    ${item.note ? html`<span>${item.note}</span>` : nothing}
                  </span>`
            }
          </li>`;
        })}
      </ul>
      <button
        type="button"
        @click=${() =>
          this.dispatchEvent(
            new CustomEvent("dismiss", {
              bubbles: true,
              composed: true,
            }),
          )}
      >
        ${t("make_now.dismiss")}
      </button>
    </section>`;
  }
}
