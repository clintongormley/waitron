import { html, nothing } from "lit";
export function callRestaurant(
  phone: string | null | undefined,
  label: string,
  variant = "primary",
) {
  return phone
    ? html`<wt-button variant=${variant} href=${"tel:" + phone}
        >${label.replace("{phone}", phone)}</wt-button
      >`
    : nothing;
}
