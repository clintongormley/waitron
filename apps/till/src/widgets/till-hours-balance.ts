import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, settingsCardStyles } from "@waitron/ui";
import { balanceCard, totalsModal, totalsContent, totalsStyles } from "@waitron/workforce/hours-ui";
import { hoursText } from "@waitron/workforce/hours-strings";
import type { PersonHours } from "../api/attendance-api.js";
import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import { trackDialog } from "./track-dialog.js";

@customElement("till-hours-balance")
export class TillHoursBalance extends LitElement {
  static override styles = [
    totalsStyles,
    FirstListRead.styles,
    baseStyles,
    settingsCardStyles,
    css`
      :host {
        display: block;
        padding-block-start: var(--wt-space-2);
      }
    `,
  ];
  @property({ attribute: false }) view!: PersonHours;
  @property() locale = "";
  @property({ attribute: false }) setOpen!: (open: boolean) => void;
  @state() private opener: HTMLElement | null = null;

  readonly #loading = new FirstListRead(
    this,
    () => !!this.opener && this.view.totals.tips === undefined,
    { locale: () => this.locale },
  );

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
        this.setOpen(true);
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
        this.setOpen(false);
      },
      !opener
        ? nothing
        : totals.tips === undefined
          ? this.#loading.render()
          : totalsContent(totals, locale, words("hours.total_difference"), true),
      nothing,
      "",
      trackDialog(),
    )}`;
  }
}
