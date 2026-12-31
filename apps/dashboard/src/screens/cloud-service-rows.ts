import "@waitron/ui/src/components/wt-spinner.js";
import { switchHintStyles, switchWithHint } from "../widgets/switch-hint.js";
import "@waitron/ui/src/components/wt-switch.js";
import { css, html, nothing } from "lit";
import { lastIncludedDay } from "./cloud-billing-day.js";
import { priceDisplay } from "./cloud-price-display.js";
import type { CloudBilling, CloudConnectionStatus } from "../api/cloud-api.js";
import { codeMessage } from "../i18n/codes.js";
import { formatRecentMinute } from "@waitron/shared";
import { currentLocale, fill, t } from "../i18n/t.js";

export const serviceRowStyles = css`
  ${switchHintStyles}
  .page .first,
  wt-card > .first:first-child {
    margin-block-start: 0;
  }
  .switches {
    padding: 0;
  }
  .switches .rows > :is(.form-message, .refusal-action, [data-test="cloud-error"]) {
    margin-inline: calc(var(--wt-space-4) + var(--wt-tap-min) + var(--wt-space-3)) var(--wt-space-4);
    --wt-form-message-margin: 0 0 var(--wt-space-3);
    width: auto;
    margin-block-start: var(--wt-space-2);
  }
  .switches .rows {
    margin: 0;
  }
  .more .rows > .entry:first-child::before,
  .switches .rows > .entry:first-child::before {
    display: none;
  }
  .danger::part(trailing) {
    color: var(--wt-color-danger);
    font-weight: var(--wt-font-weight-bold);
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
    padding: var(--wt-space-2) var(--wt-space-4);
  }
  .service-switch .line {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--wt-space-3);
    min-block-size: var(--wt-tap-min);
  }
  .service-switch .switch-hint:empty {
    display: none;
  }
  .service-switch:has(.switch-hint:not(:empty)) {
    padding-block-end: var(--wt-space-3);
  }
  .service-switch .plain {
    padding-inline-start: 0;
    margin-block: calc(-1 * var(--wt-space-1)) 0;
  }
  .outside-address {
    display: flex;
    align-items: center;
    min-height: var(--wt-tap-min);
    margin-block-start: calc(-1 * var(--wt-space-3));
    padding: 0 var(--wt-space-4) var(--wt-space-1)
      calc(var(--wt-space-4) + var(--wt-tap-min) + var(--wt-space-3));
    overflow-wrap: anywhere;
  }
  .reports > wt-button,
  .reports > [data-test="cloud-error"] {
    margin-inline-start: calc(var(--wt-tap-min) + var(--wt-space-3));
  }
  .reports > wt-button {
    position: relative;
  }
  .reports > [data-test="cloud-error"] {
    margin-block-start: calc(var(--wt-space-4) + var(--wt-space-1));
  }
  .reports > [data-test="cloud-error"] + wt-button {
    margin-block-start: calc(-1 * var(--wt-space-2));
  }
  .more .reports {
    padding-inline: var(--wt-space-4);
  }
  .more .reports .rows {
    margin-block-end: calc(-1 * var(--wt-space-3));
  }
  wt-card > * + .reports {
    margin-block-start: var(--wt-space-4);
  }
  .more #cloud-account {
    display: block;
    color: inherit;
    text-decoration: none;
  }
  wt-card > .reports:has(+ *) {
    margin-block-end: var(--wt-space-4);
  }
  :host {
    display: block;
  }
  h2 {
    font-size: var(--wt-font-size-md);
    margin: var(--wt-space-5) 0 0;
  }
  h1 + [data-first-read-failed] {
    margin-block-end: var(--wt-space-3);
  }
`;

export const stateLine = (label: string) =>
  html`<p class="first">
    <dashboard-status-dot tone="muted"></dashboard-status-dot>
    <span>${label}</span>
  </p>`;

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
  return html`${s.skippedMenus?.map((menu) => html`<p><wt-notice duration="0">${fill("cloud.skipped_menu", { menu })}</wt-notice></p>`)}
    <section class="card">
      <p class="first" role="status">
        <dashboard-status-dot tone=${tone}></dashboard-status-dot
        ><span>${t(`cloud.access_${state}`)}</span>
      </p>
      ${!s.isPrimary ? html`<p>${t("cloud.not_primary")}</p>` : nothing}
      <div class="rows">
        <div class="entry">
          <wt-menu-row label=${t("cloud.last_contact")}
            ><span class="value">${date(installation?.lastContactAt)}</span></wt-menu-row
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

/** Each row is a name, with its ID under it where given; a row with neither is left out. */
export function businessAndVenue(
  business: readonly (string | undefined)[],
  venue: readonly (string | undefined)[],
) {
  const row = (label: string, given: readonly (string | undefined)[]) => {
    const lines = given.filter(Boolean);
    return lines.length
      ? html`<dt>${label}</dt>
          <dd>${lines.map((line, i) => html`${i ? html`<br />` : nothing}${line}`)}</dd>`
      : nothing;
  };
  return html`${row(t("venue_settings.card.business"), business)}
  ${row(t("venue_settings.card.venue"), venue)}`;
}

export function detailRow(
  id: string,
  label: string,
  value: string,
  danger: boolean,
  open: boolean,
  show: (open: boolean) => void,
  body: unknown,
  disabled = false,
) {
  return html`<div class="entry">
    <wt-menu-row
      id=${id + "-row"}
      .disabled=${disabled}
      action
      chevron
      label=${label}
      value=${value}
      class=${danger ? "danger" : ""}
      @click=${() => show(true)}
    ></wt-menu-row>
    <wt-modal
      size="compact"
      heading=${label}
      .open=${open}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        show(false);
      }}
    >
      <section aria-label=${label} data-test=${"cloud-" + id}>${body}</section>
      <wt-button slot="footer" @click=${() => show(false)}>${t("action.close")}</wt-button>
    </wt-modal>
  </div>`;
}

export function serviceRows(
  { installation, remoteAccessEnabled, isPrimary }: CloudConnectionStatus,
  details: unknown[],
  remoteOnAt: number,
  planRefused: boolean,
) {
  const now = Date.now();
  const cutoff = now - 300_000;
  const remote =
    installation?.state === "pending"
      ? undefined
      : installation?.services.find(({ service }) => service === "remote_access");
  const observed = remote?.observedAt ? Date.parse(remote.observedAt) : 0;
  const waiting = now - remoteOnAt < 60_000 && observed <= remoteOnAt;
  const health = remote?.state === "ready" && observed > cutoff ? remote.health : "unknown";
  const trouble =
    remote?.state === "failed" || remote?.state === "provisioning"
      ? t(`cloud.state_${remote.state}`)
      : waiting || health === "healthy"
        ? ""
        : health === "degraded"
          ? t("cloud.health_degraded")
          : isPrimary && !planRefused
            ? t("cloud.health_failed")
            : "";
  const recent =
    installation?.state === "active"
      ? installation.services.filter(
          ({ observedAt }) => observedAt && Date.parse(observedAt) > cutoff,
        )
      : [];
  const translationFailed = recent.some(
    ({ service, health }) => service === "content_translation" && health === "failed",
  );
  const backup = html`<wt-menu-row href="/backup" label=${t("nav.backup")} chevron></wt-menu-row>`;
  return {
    remoteStatus: remoteAccessEnabled && installation?.state !== "pending" ? trouble : "",
    links:
      !translationFailed && !details.length
        ? html`<div class="card lone">${backup}</div>`
        : html`<div class="card switches">
            <div class="rows">
              <div class="entry">${backup}</div>
              ${details}
              ${translationFailed ? html`<div class="entry"><wt-menu-row label=${t("cloud.translation")} value=${t("cloud.health_failed")}></wt-menu-row></div>` : nothing}
            </div>
          </div>`,
  };
}

export function switchRow(options: {
  id: string;
  name: string;
  hint?: string;
  enabled: boolean;
  asks?: boolean;
  busy: boolean;
  loading: boolean;
  toggle?: () => void;
}) {
  const { id, name, hint = "", enabled, busy, loading, toggle, asks } = options;
  const line = html`<span class="line"
    ><wt-switch
      id=${id}
      label=${name}
      .description=${hint}
      .checked=${loading && !asks ? !enabled : enabled}
      .disabled=${busy || !toggle}
      aria-busy=${loading}
      @click=${
        asks
          ? (event: MouseEvent) => {
              event.preventDefault();
              if (!busy) toggle?.();
            }
          : nothing
      }
      @wt-change=${asks ? nothing : toggle}
    ></wt-switch
    >${loading ? html`<wt-spinner decorative></wt-spinner>` : nothing}</span
  >`;
  return html`<section class="entry service-switch">
    ${switchWithHint(line, hint, hint ? id + "-status" : undefined)}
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
        name: t("cloud.error_reports"),
        enabled,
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

export function billingRow(
  answer: CloudBilling | undefined,
  failure: unknown,
  open: boolean,
  show: (open: boolean) => void,
) {
  const locale = currentLocale();
  const level = (value: string) =>
    t(`cloud.billing_level_${value}` as "cloud.billing_level_hosted");
  const facts = answer?.billing;
  const prices = answer?.prices;
  const { money, vat } = priceDisplay(prices);
  const ready = facts?.status === "ready" ? facts : undefined;
  const danger = ready?.state === "payment_failing" || ready?.state === "lapsed";
  return detailRow(
    "billing",
    t("cloud.billing"),
    ready ? (danger ? t(`cloud.billing_state_${ready.state}`) : level(ready.level)) : "",
    danger,
    open,
    show,
    html`
      ${failure}
      ${
        facts?.status === "unavailable"
          ? html`<p>${t("cloud.billing_unavailable")}</p>`
          : facts?.status === "ready"
            ? html`<dl>
                <dt>${t("cloud.billing_plan")}</dt>
                <dd>${level(facts.level)}</dd>
                <dt>${t("cloud.billing_status")}</dt>
                <dd>${t(`cloud.billing_state_${facts.state}`)}</dd>
                ${
                  facts.period
                    ? html`<dt>
                          ${t(facts.period.kind === "trial" ? "cloud.billing_last_trial" : "cloud.billing_last_paid")}
                        </dt>
                        <dd>
                          ${lastIncludedDay(facts.period.until, locale)}${
                            facts.period.level === facts.level
                              ? ""
                              : ` (${level(facts.period.level)})`
                          }
                        </dd>`
                    : nothing
                }
              </dl>`
            : nothing
      }
      ${
        prices?.status === "published"
          ? html`<dl>
              <dt>${level("registered")}</dt>
              <dd>${t("cloud.billing_free")}</dd>
              <dt>${level("connected")}</dt>
              <dd>
                ${fill("cloud.billing_monthly", { price: money(prices.connectedMonthlyCents), vat })}
              </dd>
              <dt>${level("hosted")}</dt>
              <dd>
                ${fill("cloud.billing_daily", { price: money(prices.hostedMonthlyCents), vat })}
              </dd>
            </dl>`
          : prices?.status === "unavailable"
            ? html`<p>${t("cloud.billing_prices_unpublished")}</p>`
            : nothing
      }
    `,
  );
}
