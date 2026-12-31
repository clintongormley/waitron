import { html, nothing } from "lit";
export function callRestaurant(phone: string | null | undefined, label: string) {
  return phone
    ? html`<wt-button variant="primary" href=${"tel:" + phone}
        >${label.replace("{phone}", phone)}</wt-button
      >`
    : nothing;
}
