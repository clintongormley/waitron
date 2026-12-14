import { css, html, unsafeCSS, type LitElement, type ReactiveController } from "lit";
import { isPhoneRowWidth, PHONE_ROW_MAX_WIDTH } from "./components/wt-data-table-phone-row.js";

export const phoneRowLayoutProbe = html`<div class="layout-probe" aria-hidden="true"></div>`;

export const phoneRowLayoutStyles = css`
  .layout-probe {
    block-size: 0;
  }
  /* Keep the phone controls mounted until the screen replaces the table. */
  .phone-row-table {
    max-inline-size: ${unsafeCSS(PHONE_ROW_MAX_WIDTH)};
  }
`;

export class PhoneRowLayout implements ReactiveController {
  narrow?: boolean;
  #observer?: ResizeObserver;

  constructor(
    private readonly host: LitElement,
    private readonly focusTarget: (focused: Element) => HTMLElement | null,
  ) {
    host.addController(this);
  }

  hostConnected(): void {
    void this.host.updateComplete.then(() => {
      if (!this.host.isConnected) return;
      const probe = this.host.renderRoot.querySelector(".layout-probe")!;
      this.#observer ??= new ResizeObserver(() => this.#measure(probe));
      this.#observer.observe(probe);
      this.#measure(probe);
    });
  }

  hostDisconnected(): void {
    this.#observer?.disconnect();
  }

  #measure(probe: Element): void {
    const narrow = isPhoneRowWidth(probe.getBoundingClientRect().width);
    if (narrow === this.narrow) return;
    const root = this.host.shadowRoot!;
    const focused = root.activeElement;
    const target = focused && this.focusTarget(focused);
    this.narrow = narrow;
    this.host.requestUpdate();
    if (target)
      void this.host.updateComplete.then(() => {
        if (target.isConnected && document.activeElement === document.body)
          target.focus({ preventScroll: true });
      });
  }
}
