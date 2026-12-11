import { css, html, nothing, type LitElement, type ReactiveController } from "lit";
import { watchFirstRead, type FirstReadView } from "@waitron/ui/src/first-read.js";
import * as readNotice from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { currentLocale } from "../i18n/t.js";

export class FirstListRead implements ReactiveController {
  static readonly styles = css`
    ${readNotice.firstReadNoticeBaseStyles}
    .first-content-read > .first-read-notice[data-stage="waiting"] {
      display: var(--dashboard-first-read-notice-display, flex);
      inset-inline: var(--dashboard-first-read-notice-inset, 0);
    }
  `;
  static readonly insideCardStyles = css`
    .first-content-read > .read-list-shapes {
      border: 0;
      padding: 0;
    }
    .first-content-read
      > .read-list-shapes
      + .first-read-notice[data-stage="waiting"]:not(.inline) {
      inset-block-start: 0;
    }
  `;
  #view: FirstReadView = "quiet";
  #stop?: () => void;

  get view(): FirstReadView {
    return this.#view;
  }

  constructor(
    private readonly host: LitElement,
    private readonly pending: () => boolean,
    private readonly options?: { reflectWaiting: boolean },
  ) {
    host.addController(this);
  }

  hostConnected(): void {
    this.host.requestUpdate();
  }

  hostUpdate(): void {
    if (!this.host.isConnected || !this.pending()) {
      this.hostDisconnected();
      return;
    }
    this.#stop ??= watchFirstRead((stage) => {
      this.#view = stage;
      if (this.options?.reflectWaiting)
        this.host.toggleAttribute("data-first-read-waiting", stage === "waiting");
      this.host.requestUpdate();
    });
  }

  hostDisconnected(): void {
    this.#stop?.();
    this.#stop = undefined;
    this.#view = "quiet";
    if (this.options?.reflectWaiting) this.host.removeAttribute("data-first-read-waiting");
  }

  render(testId = "loading", showNotice = true) {
    return html`<div
      data-test=${testId}
      class=${this.#view === "quiet" ? "" : "first-content-read"}
    >
      ${this.#view === "quiet" ? nothing : readNotice.listReadShapes()}
      ${readNotice.firstReadNotice(showNotice ? this.#view : "quiet", readStateCopy(currentLocale()))}
    </div>`;
  }
}
