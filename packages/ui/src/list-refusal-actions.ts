import { css, html, nothing, type ReactiveController, type ReactiveControllerHost } from "lit";
import type { WtBannerTone } from "./components/wt-banner.js";
import "./components/wt-banner.js";
import { focusAsHeading } from "./heading-focus.js";

const actions = [
  "wt-row-actions-toggle",
  "wt-search-change",
  "wt-query-change",
  "wt-filter-change",
  "wt-sort-change",
  "wt-selection-change",
];

export class ListRefusalActions implements ReactiveController {
  static readonly styles = css`
    .list-refusal {
      position: sticky;
      inset-block-start: 0;
      inset-inline-start: 0;
      z-index: 4;
    }
  `;

  constructor(
    private readonly host: ReactiveControllerHost & HTMLElement,
    private readonly list: string,
    readonly clear: () => void,
    private readonly ignoreAction?: (event: Event) => boolean,
  ) {
    host.addController(this);
  }

  hostConnected(): void {
    for (const action of actions) this.host.addEventListener(action, this.#onAction, true);
  }

  hostDisconnected(): void {
    for (const action of actions) this.host.removeEventListener(action, this.#onAction, true);
  }

  readonly #onAction = (event: Event): void => {
    if (this.ignoreAction?.(event)) return;
    if (
      event.type === "wt-row-actions-toggle" &&
      !(event as CustomEvent<{ open: boolean }>).detail.open
    )
      return;
    if (event.composedPath().some((part) => part instanceof Element && part.matches(this.list)))
      this.clear();
  };

  static closeAndFocus(event: Event, clear: () => void, target: HTMLElement | null): void {
    event.stopPropagation();
    clear();
    if (target) focusAsHeading(target, { preventScroll: true });
  }

  render(
    message: string | null,
    closeLabel: string,
    slot?: string,
    announce = true,
    tone: WtBannerTone = "error",
  ) {
    return message
      ? html`<div class="list-refusal" slot=${slot ?? nothing}>
          <wt-banner
            variant="floating-dismissible"
            tone=${tone}
            role=${announce ? "alert" : "group"}
            .message=${message}
            .closeLabel=${closeLabel}
            @wt-close=${(event: Event) => {
              const root = this.host.shadowRoot ?? this.host;
              const list = root.querySelector<HTMLElement>(this.list);
              const target =
                list?.querySelector<HTMLElement>(":scope > :is(h1, h2, h3)") ??
                root.querySelector<HTMLElement>("h1") ??
                list;
              ListRefusalActions.closeAndFocus(event, () => this.clear(), target);
            }}
          ></wt-banner>
        </div>`
      : nothing;
  }
}
