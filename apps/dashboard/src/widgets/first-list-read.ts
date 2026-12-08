import { html, nothing, type LitElement, type ReactiveController } from "lit";
import { watchFirstRead, type FirstReadView } from "@waitron/ui/src/first-read.js";
import * as readNotice from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { currentLocale } from "../i18n/t.js";

export class FirstListRead implements ReactiveController {
  static readonly styles = readNotice.firstReadNoticeBaseStyles;
  #view: FirstReadView = "quiet";
  #stop?: () => void;

  get view(): FirstReadView {
    return this.#view;
  }

  constructor(
    private readonly host: LitElement,
    private readonly pending: () => boolean,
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
      this.host.requestUpdate();
    });
  }

  hostDisconnected(): void {
    this.#stop?.();
    this.#stop = undefined;
    this.#view = "quiet";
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
