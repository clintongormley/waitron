import { LitElement, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, settingsCardStyles } from "@waitron/ui";
import { balanceCard, totalsModal, totalsContent, totalsStyles } from "@waitron/workforce/hours-ui";
import { hoursText } from "@waitron/workforce/hours-strings";
import type { PersonHours } from "../api/attendance-api.js";
import { trackDialog } from "./track-dialog.js";

@customElement("till-hours-balance")
export class TillHoursBalance extends LitElement {
  static override styles = [totalsStyles, baseStyles, settingsCardStyles];
  @property({ attribute: false }) view!: PersonHours;
  @property() locale = "";
  @state() private opener: HTMLElement | null = null;

  override render() {
    const {
      locale,
      view: { totals },
      opener,
    } = this;
    const words = hoursText.bind(null, locale);
    const action = html`<wt-button
      variant="secondary"
      @click=${(event: MouseEvent) => {
        this.opener = event.currentTarget as HTMLElement;
      }}
      >${words("hours.open_totals")}</wt-button
    >`;
    return html`${balanceCard(totals, locale, action)}${totalsModal(
      words("hours.day_close"),
      !!opener,
      opener,
      words("hours.my_totals"),
      () => {
        this.opener = null;
      },
      opener ? totalsContent(totals, locale, words("hours.total_difference"), true) : nothing,
      nothing,
      "",
      trackDialog(),
    )}`;
  }
}
