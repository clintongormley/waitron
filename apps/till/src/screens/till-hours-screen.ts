import { css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { HoursView } from "@waitron/workforce/hours-ui";
import { currentLocale, renderInLocale, t } from "../i18n/t.js";
import type { FirstReadView } from "../state/first-read.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { firstReadNotice, firstReadNoticeStyles } from "../widgets/first-read-notice.js";
import "@waitron/ui/src/components/wt-top-bar.js";

@customElement("till-hours-screen")
export class TillHoursScreen extends HoursView {
  static override styles = [
    ...HoursView.styles,
    ...firstReadNoticeStyles,
    css`
      wt-top-bar {
        position: sticky;
        inset-block-start: 0;
        z-index: 1;
      }
    `,
  ];
  @property() firstRead: FirstReadView = "quiet";
  @property() visitLocale?: string;
  @property() backLabel = "";

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  override willUpdate(changed: Parameters<HoursView["willUpdate"]>[0]): void {
    this.locale = this.visitLocale ?? currentLocale();
    super.willUpdate(changed);
  }

  protected override renderLoading() {
    return html`${
      this.firstRead === "quiet"
        ? nothing
        : html`<div class="first-content-read">
            <wt-placeholder></wt-placeholder><wt-placeholder></wt-placeholder
            ><wt-placeholder></wt-placeholder>
            ${renderInLocale(this.visitLocale, () => firstReadNotice(this.firstRead, this.retryRead ?? (() => this.send("hours-refresh"))))}
          </div>`
    }`;
  }

  override render() {
    return html`<wt-top-bar
        data-back
        .heading=${t("hours.mine", this.locale)}
        .backLabel=${this.backLabel || t("hours.back")}
        @wt-back=${(event: Event) => this.emit(event, "back")}
      ></wt-top-bar
      >${super.render()}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-hours-screen": TillHoursScreen;
  }
}
