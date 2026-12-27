import { html, nothing } from "lit";
import type { CloudConnectionStatus } from "../api/cloud-api.js";
import { t } from "../i18n/t.js";

export function serviceRows({ installation, remoteAccessEnabled }: CloudConnectionStatus) {
  const cutoff = Date.now() - 300_000;
  const recent =
    installation?.state === "active"
      ? installation.services.filter(
          ({ observedAt }) => observedAt && Date.parse(observedAt) > cutoff,
        )
      : [];
  const remote = recent.find(({ service }) => service === "remote_access");
  const trouble =
    remote?.state === "failed" || remote?.state === "provisioning"
      ? t(`cloud.state_${remote.state}`)
      : remote?.health === "failed" || remote?.health === "degraded"
        ? t(`cloud.health_${remote.health}`)
        : "";
  const translationFailed = recent.some(
    ({ service, health }) => service === "content_translation" && health === "failed",
  );
  return {
    remoteStatus: remoteAccessEnabled
      ? [t("cloud.remote_on"), trouble].filter(Boolean).join(" · ")
      : t("cloud.remote_off"),
    links: html`<div class="rows">
      <div class="entry">
        <wt-menu-row href="/backup" label=${t("nav.backup")} chevron></wt-menu-row>
      </div>
      ${translationFailed ? html`<div class="entry"><wt-menu-row label=${t("cloud.translation")} value=${t("cloud.health_failed")}></wt-menu-row></div>` : nothing}
    </div>`,
  };
}
