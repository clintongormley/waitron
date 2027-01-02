import { fitButtonRow } from "@waitron/ui";
import { html, nothing, type TemplateResult } from "lit";
import type { BoxNetwork } from "../api/servers-api.js";
import { fill, t } from "../i18n/t.js";
import { guideHref } from "../help-guide.js";
import { networkOutcome, ssidName } from "./box-status-rows.js";

export function networkState(network: BoxNetwork | null) {
  if (!network) return undefined;
  if (network.wired.connected) return "ok";
  return network.wifi.connectedSsidHex && network.bootCopy.state === "current" ? "ok" : "attention";
}

function observations(network: BoxNetwork) {
  const { wired, wifi } = network;
  const connected = wifi.connectedSsidHex;
  const name = connected && ssidName(connected);
  return html`<p class="line">
      ${
        wired.connected
          ? t("box_status.network.cable")
          : name
            ? fill("box_status.network.by_wifi", { name })
            : t("box_status.network.disconnected")
      }
    </p>
    ${wired.connected && wired.address ? html`<p class="detail">${fill("box_status.network.address", { address: wired.address })}</p>` : nothing}
    ${wired.connected && name ? html`<p class="detail">${fill("box_status.network.by_wifi", { name })}</p>` : nothing}
    ${wifi.savedSsidHex ? html`<p class="detail">${fill("box_status.network.saved_as", { name: ssidName(wifi.savedSsidHex) })}</p>` : nothing}
    ${name && networkState(network) === "attention" ? html`<p class="detail">${t("box_status.network.after_restart")}</p>` : nothing}
    ${network.change ? html`<p class="detail" role="status">${networkOutcome(network)}</p>` : nothing}`;
}

export function networkRow(
  network: BoxNetwork | null,
  pending: TemplateResult | typeof nothing,
  accepted: boolean,
  busy: boolean,
  stopped: boolean,
  scan: () => void,
  forget: () => void,
) {
  const state = networkState(network);
  return html`<section class="box-network" data-test="box-network" aria-labelledby="network-title">
    ${state ? html`<span class=${"dot " + state}><span class="state-words">${t(`box_status.state.${state}`)}</span></span>` : nothing}
    <h2 class="name" id="network-title" tabindex="-1">${t("box_status.network.title")}</h2>
    <div class="words">
      ${network ? observations(network) : pending}
      ${accepted ? html`<p role="status">${t("box_status.network.accepted")}</p>` : nothing}
    </div>
    ${
      network && !stopped
        ? html`<div class="actions button-row tools" ${fitButtonRow()}>
            <span class="wifi-action"
              ><wt-button data-test="wifi-scan" variant="secondary" ?disabled=${busy} @click=${scan}
                >${t("box_status.network.scan")}</wt-button
              >
              <wt-help-tooltip
                mode="help-mode"
                aria-label=${t("box_status.network.guide")}
                guide-href=${guideHref("box-status.network")}
                guide-label=${t("box_status.network.guide")}
                >${t("box_status.network.warning")}</wt-help-tooltip
              ></span
            >
            ${network.wifi.savedSsidHex === null ? nothing : html`<wt-button data-test="wifi-forget" variant="secondary" ?disabled=${busy} @click=${forget}>${t("box_status.network.forget")}</wt-button>`}
          </div>`
        : nothing
    }
  </section>`;
}
