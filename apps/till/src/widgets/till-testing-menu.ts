import { html } from "lit";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-disclosure.js";
import { t } from "../i18n/t.js";

export function tillTestingMenu(showStation: () => void) {
  return html`<wt-disclosure data-testing heading=${t("shell.testing")}>
    <wt-button icon="menu-open" class="station" @click=${showStation}
      >${t("station.open")}</wt-button
    >
  </wt-disclosure>`;
}
