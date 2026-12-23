import {
  html,
  nothing,
  type LitElement,
  type ReactiveController,
  type ReactiveControllerHost,
  type TemplateResult,
} from "lit";
import { MediaQueryController } from "@waitron/ui";
import { LANDSCAPE_PHONE } from "./chooser-styles.js";

/**
 * Whether the phone is on its side, where a foot bar puts its buttons in a row with the main one
 * last. Turning the phone draws a moved button afresh, so focus on a foot button, matched by its
 * attribute starting with `prefix`, goes back to its new copy if the update left nothing in the host
 * focused; a disabled copy waits until it is enabled, unless the person focuses something else first.
 */
export class SidewaysFoot implements ReactiveController {
  readonly #host: ReactiveControllerHost & HTMLElement;
  readonly #prefix: string;
  readonly #query: MediaQueryController;
  #refocus: string | null = null;

  constructor(host: ReactiveControllerHost & HTMLElement, prefix: string) {
    this.#host = host;
    this.#prefix = prefix;
    this.#query = new MediaQueryController(host, LANDSCAPE_PHONE);
    host.addController(this);
  }

  get matches(): boolean {
    return this.#query.matches;
  }

  hostUpdate(): void {
    const focused = this.#host.shadowRoot!.activeElement;
    if (!focused) {
      if (document.activeElement !== document.body) this.#refocus = null;
      return;
    }
    const key = focused.matches("wt-foot-button-bar wt-button")
      ? focused.getAttributeNames().find((name) => name.startsWith(this.#prefix))
      : undefined;
    this.#refocus = key
      ? `wt-foot-button-bar wt-button[${key}]`
      : focused.matches(".receipt-way wt-input")
        ? ".receipt-way wt-input"
        : null;
  }

  hostUpdated(): void {
    const selector = this.#refocus;
    if (!selector) return;
    const root = this.#host.shadowRoot!;
    const target = root.querySelector<LitElement & { disabled: boolean }>(selector);
    if (target?.disabled) return;
    this.#refocus = null;
    // A new button hands focus on only once it has drawn the control inside it.
    void target?.updateComplete.then(() => {
      if (!root.activeElement) target.focus();
    });
  }
}

/**
 * A foot's buttons: the main one first when upright, last when sideways. One template, so a turn
 * redraws only the main button and the others keep their elements.
 */
export function mainLast(sideways: boolean, main: unknown, ...others: unknown[]): TemplateResult {
  return html`${sideways ? nothing : main}${others}${sideways ? main : nothing}`;
}
