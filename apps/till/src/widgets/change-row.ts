import { css, nothing, type ReactiveControllerHost, type TemplateResult } from "lit";
import { createRef, ref } from "lit/directives/ref.js";
import { html, type StaticValue } from "lit/static-html.js";
import "@waitron/ui/src/components/wt-button.js";

/** The attributes a row's text and its button carry, as `literal` values. */
interface ChangeRowMarks {
  text: StaticValue;
  change: StaticValue;
}

export const changeRowStyles = css`
  :host {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-2) var(--wt-space-3);
  }
  p {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .line-text {
    flex: 1 1 0;
    min-width: 0;
  }
`;

/** A row of text with a secondary button beside it, which opens a sheet. Closing the sheet gives
 * focus back to the button. It draws into its host's shadow root, beside `changeRowStyles`. */
export class ChangeRow {
  open = false;
  readonly #change = createRef<HTMLElement>();

  constructor(
    private readonly host: ReactiveControllerHost & HTMLElement,
    private readonly marks: ChangeRowMarks,
  ) {}

  async close(): Promise<void> {
    this.open = false;
    this.host.requestUpdate();
    await this.host.updateComplete;
    this.#change.value?.focus();
  }

  /** `text`, then the button reading `button` when `changeable`, then `below`, then the sheet
   * while it is open. The button is announced as `button` and `label`, which is `text` unless
   * given; give it whenever `text` is not a string. */
  render(
    text: string | TemplateResult,
    sheet: () => unknown,
    {
      button,
      label = typeof text === "string" ? text : "",
      changeable = true,
      below = nothing,
    }: { button: string; label?: string; changeable?: boolean; below?: unknown },
  ) {
    return html`<p class="line-text" ${this.marks.text}>${text}</p>
      ${
        changeable
          ? html`<wt-button
              variant="secondary"
              ${this.marks.change}
              ${ref(this.#change)}
              aria-label=${label === "" ? button : `${button} · ${label}`}
              @click=${() => {
                this.open = true;
                this.host.requestUpdate();
              }}
              >${button}</wt-button
            >`
          : nothing
      }
      ${below} ${this.open ? sheet() : nothing}`;
  }
}
