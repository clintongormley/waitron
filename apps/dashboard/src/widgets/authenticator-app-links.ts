import { html } from "lit";
import { fill, t } from "../i18n/t.js";

const APP = "Google Authenticator";

function shopLink(shop: string, href: string) {
  return html`<a
    href=${href}
    target="_blank"
    rel="noopener noreferrer"
    aria-label=${fill("customer_menu.link_new_tab", { label: `${APP}: ${shop}` })}
    >${shop}</a
  >`;
}

export function authenticatorAppLinks() {
  return html`<p class="hint" data-test="authenticator-apps">
    ${t("profile.authenticator_no_app")} ${APP}:
    <span class="app-stores"
      >${shopLink("App Store", "https://apps.apple.com/app/google-authenticator/id388497605")} ·
      ${shopLink("Google Play", "https://play.google.com/store/apps/details?id=com.google.android.apps.authenticator2")}</span
    >
  </p>`;
}
