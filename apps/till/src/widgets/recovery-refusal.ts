import { isDashboardPath } from "@waitron/shared";
import { html, nothing } from "lit";
import { t } from "../i18n/t.js";

const CARD_CHECKS = "/check-card-payments";

export interface RecoveryRefusal {
  code: string;
  recoveryUrl?: string;
  manualCard?: true;
  reason?: string;
}

function recoveryPath(refusal: RecoveryRefusal | null): string | null {
  const path = refusal?.recoveryUrl;
  if (path === undefined || !isDashboardPath(path)) return null;
  const parsed = new URL(path, location.origin);
  return parsed.pathname === path ? path : null;
}

export function recoveryRefusalOf(value: unknown): RecoveryRefusal | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { code, recoveryUrl } = value as { code?: unknown; recoveryUrl?: unknown };
  if (typeof code !== "string" || typeof recoveryUrl !== "string") return undefined;
  const refusal = { code, recoveryUrl };
  return recoveryPath(refusal) === null ? undefined : refusal;
}

export function recoveryRefusalText(refusal: RecoveryRefusal): string | null {
  const path = recoveryPath(refusal);
  if (path === null) return null;
  if (path === CARD_CHECKS) {
    if (refusal.code !== "sale.charged_not_recorded") return null;
    return t(
      refusal.reason === "disk_full"
        ? "sale.charged_disk_full"
        : refusal.reason === "clock_unusable"
          ? "bill_pay.charged_clock_unusable"
          : refusal.reason === "clock_unconfirmed"
            ? "bill_pay.charged_clock_unconfirmed"
            : "recovery.charged",
    );
  }
  const next = t("recovery.issuance_stopped");
  if (refusal.manualCard === true) return `${t("recovery.manual_card")} ${next}`;
  return refusal.code === "sale.charged_not_recorded" ? `${t("recovery.charged")} ${next}` : next;
}

export function recoveryLink(refusal: RecoveryRefusal | null, inWords = false) {
  const path = recoveryPath(refusal);
  return path === null
    ? nothing
    : html`<a
        slot="secondary"
        data-recovery
        href=${path}
        target="_blank"
        rel="noopener"
        style=${inWords ? "color: inherit" : "color: var(--wt-color-primary-text)"}
        >${t(path === CARD_CHECKS ? "bill_pay.card_recovery_open" : "recovery.open")}</a
      >`;
}

/** The link on a payment window. Beside Check again (`checksAgain`), which sends the same payment
 * again from this device, the dashboard's Check card payments is not offered (owner, 2026-12-11);
 * any other recovery page still is. */
export function payRecoveryLink(refusal: RecoveryRefusal | null, checksAgain: boolean) {
  return checksAgain && recoveryPath(refusal) === CARD_CHECKS ? nothing : recoveryLink(refusal);
}
