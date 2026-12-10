import { css, html, nothing, type ReactiveController, type ReactiveControllerHost } from "lit";
import "./components/wt-banner.js";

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

    .list-refusal[data-in-page] {
      position: static;
      margin-block-end: var(--wt-space-3);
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

  render(
    message: string | null,
    closeLabel: string,
    placement?: string | { inPage: true },
    announce = true,
  ) {
    const inPage = typeof placement === "object";
    return message
      ? html`<div
          class="list-refusal"
          ?data-in-page=${inPage}
          slot=${typeof placement === "string" ? placement : nothing}
        >
          <wt-banner
            variant="floating-dismissible"
            ?in-page=${inPage}
            tone="error"
            role=${announce ? "alert" : "group"}
            .message=${message}
            .closeLabel=${closeLabel}
            @wt-close=${(event: Event) => {
              event.stopPropagation();
              this.clear();
            }}
          ></wt-banner>
        </div>`
      : nothing;
  }
}
