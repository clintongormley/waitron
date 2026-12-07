import {
  css,
  nothing,
  type ReactiveController,
  type ReactiveControllerHost,
  type TemplateResult,
} from "lit";
import { createRef, ref } from "lit/directives/ref.js";
import { html, type StaticValue } from "lit/static-html.js";
import "@waitron/ui/src/components/wt-button.js";
import { t } from "../i18n/t.js";

/** The attributes a line's text and its Change carry, as `literal` values. */
export interface ChangeLineMarks {
  text: StaticValue;
  change: StaticValue;
}

export const changeLineStyles = css`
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

/** A line of text with a secondary Change beside it, which opens a sheet. Closing the sheet gives
 * focus back to Change. It draws into its host's shadow root, beside `changeLineStyles`. */
export class ChangeLine implements ReactiveController {
  open = false;
  readonly #change = createRef<HTMLElement>();

  constructor(
    private readonly host: ReactiveControllerHost & HTMLElement,
    private readonly marks: ChangeLineMarks,
  ) {
    host.addController(this);
  }

  hostConnected(): void {}

  async close(): Promise<void> {
    this.open = false;
    this.host.requestUpdate();
    await this.host.updateComplete;
    this.#change.value?.focus();
  }

  /** `text`, then Change when `changeable`, then `below`, then the sheet while it is open. */
  render(
    text: string | TemplateResult,
    sheet: () => unknown,
    { changeable = true, below = nothing }: { changeable?: boolean; below?: unknown } = {},
  ) {
    return html`<p class="line-text" ${this.marks.text}>${text}</p>
      ${
        changeable
          ? html`<wt-button
              variant="secondary"
              ${this.marks.change}
              ${ref(this.#change)}
              @click=${() => {
                this.open = true;
                this.host.requestUpdate();
              }}
              >${t("give_back.corrective_change")}</wt-button
            >`
          : nothing
      }
      ${below} ${this.open ? sheet() : nothing}`;
  }
}
