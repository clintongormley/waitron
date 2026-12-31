import { css, LitElement, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import { OnlineSharing, onlineSharingStyles } from "./widgets/online-sharing.js";

@customElement("booking-page-share")
export class BookingPageShare extends LitElement {
  static override styles = [
    baseStyles,
    onlineSharingStyles,
    css`
      :host {
        display: block;
        margin-block-start: var(--wt-space-4);
      }
      .online-sharing {
        margin-block-start: var(--wt-space-3);
        width: fit-content;
        max-width: 100%;
      }
    `,
  ];
  @property() url?: string;
  @property() label = "";
  private readonly sharing = new OnlineSharing(this);

  protected override render() {
    this.sharing.setPublicUrl(this.url);
    return this.url ? this.sharing.controls(this.url, this.label, false, false) : nothing;
  }
}
