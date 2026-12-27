import { css, html, nothing } from "lit";
import type { CloudConnectionStatus } from "../api/cloud-api.js";
import { codeMessage } from "../i18n/codes.js";
import { formatRecentMinute } from "@waitron/shared";
import { currentLocale, fill, t } from "../i18n/t.js";

export const serviceRowStyles = css`
  .page .first {
    margin-block-start: 0;
  }
  .switches {
    padding: 0;
  }
  .switches .rows {
    margin: 0;
  }
  .switches .rows > .entry:first-child::before {
    display: none;
  }
  .again {
    padding: var(--wt-space-1) var(--wt-space-4);
  }
  .again wt-button {
    --wt-action-text: var(--wt-color-primary-text);
    margin-inline-start: calc(-1 * var(--wt-space-4));
  }
  .service-switch {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 2px var(--wt-space-3);
    padding: var(--wt-space-3) var(--wt-space-4);
  }
  .service-switch h2,
  .service-switch span {
    grid-column: 1;
    overflow-wrap: anywhere;
  }
  .service-switch h2 {
    margin: 0;
    text-wrap: balance;
    font-weight: var(--wt-font-weight-bold);
  }
  .service-switch wt-button {
    grid-column: 2;
    grid-row: 1 / span 2;
  }
  .reports:has(+ *) {
    margin-block-end: var(--wt-space-4);
  }
  #cloud-signup {
    justify-content: center;
    padding: var(--wt-space-2) var(--wt-space-4);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    color: var(--wt-color-text);
    font-weight: var(--wt-font-weight-bold);
    text-decoration: none;
  }
  #cloud-signup:hover {
    border-color: var(--wt-color-primary-text);
  }
`;

export function connectionCard(
  s: CloudConnectionStatus,
  installation: Exclude<CloudConnectionStatus["installation"], { state: "revoked" }>,
  refresh: unknown,
) {
  const state = installation?.state ?? "pending";
  const tone = state === "active" ? "success" : state === "unavailable" ? "warning" : "muted";
  const date = (value: string | null | undefined) =>
    value
      ? html`<time datetime=${value}>${formatRecentMinute(value, currentLocale())}</time>`
      : t("cloud.never_contacted");
  return html`<section class="card">
    <p class="first" role="status">
      <dashboard-status-dot tone=${tone}></dashboard-status-dot
      ><span>${t(`cloud.access_${state}`)}</span>
    </p>
    ${!s.isPrimary ? html`<p>${t("cloud.not_primary")}</p>` : nothing}
    ${s.skippedMenus?.map((menu) => html`<p><wt-notice duration="0">${fill("cloud.skipped_menu", { menu })}</wt-notice></p>`)}
    <div class="rows">
      <div class="entry">
        <wt-menu-row label=${t("cloud.last_contact")}
          ><span>${date(installation?.lastContactAt)}</span></wt-menu-row
        >
      </div>
      ${refresh}
    </div>
  </section>`;
}

export function planRefusal(accountUrl?: string) {
  const message = codeMessage("cloud.tunnel_plan_required");
  return accountUrl
    ? html`<a href=${accountUrl} target="_blank" rel="noopener noreferrer">${message}</a>`
    : message;
}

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

export function switchRow(options: {
  id: string;
  heading: string;
  name: string;
  state: string;
  enabled: boolean;
  label: string;
  confirms?: boolean;
  busy: boolean;
  loading: boolean;
  toggle?: () => void;
}) {
  const { id, heading, name, state, enabled, label, confirms, busy, loading, toggle } = options;
  return html`<section class="entry service-switch" aria-labelledby=${heading}>
    <h2 id=${heading}>${name}</h2>
    <span role="status" data-test=${id + "-status"}>${state}</span>
    ${
      toggle
        ? html`<wt-button
            id=${id}
            variant="secondary"
            aria-label=${label}
            .loading=${loading}
            .disabled=${busy}
            @click=${toggle}
            >${t(enabled ? "cloud.turn_off" : "cloud.turn_on")}${confirms ? "…" : ""}</wt-button
          >`
        : nothing
    }
  </section>`;
}

export function reportRow(options: {
  enabled: boolean;
  example: string | undefined;
  busy: boolean;
  loading: boolean;
  error: unknown;
  open: boolean;
  show: (open: boolean) => void;
  toggle: (() => void) | undefined;
}) {
  const { enabled, example, busy, loading, error, open, show, toggle } = options;
  return html`<div class="reports">
    <div class="rows">
      ${switchRow({
        id: "error-reports-toggle",
        heading: "error-reports-heading",
        name: t("cloud.error_reports"),
        state: t(enabled ? "cloud.remote_on" : "cloud.remote_off"),
        enabled,
        label: t(enabled ? "cloud.error_reports_turn_off" : "cloud.error_reports_turn_on"),
        busy,
        loading,
        toggle,
      })}
    </div>
    ${error}
    <wt-button id="what-is-sent" variant="link" @click=${() => show(true)}
      >${t("cloud.what_is_sent")}</wt-button
    >
    <wt-modal
      id="report-dialog"
      size="compact"
      .open=${open}
      heading=${t("cloud.what_is_sent")}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        show(false);
      }}
    >
      <p>${t("cloud.error_reports_help")}</p>
      ${
        example === undefined
          ? nothing
          : html`<wt-text-preview
              .label=${t("cloud.error_reports_example")}
              .text=${JSON.stringify(JSON.parse(example), null, 2)}
            ></wt-text-preview>`
      }
      <wt-form-actions slot="footer">
        <wt-button id="report-close" @click=${() => show(false)}>${t("action.close")}</wt-button>
      </wt-form-actions>
    </wt-modal>
  </div>`;
}
