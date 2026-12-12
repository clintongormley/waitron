import { isDashboardPath } from "@waitron/shared";
import { html, nothing, type TemplateResult } from "lit";
import { t } from "../i18n/t.js";

export interface RecoveryRefusal {
  code: string;
  recoveryUrl?: string;
  manualCard?: true;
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
  if (recoveryPath(refusal) === null) return null;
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
        >${t("recovery.open")}</a
      >`;
}

/** A payment's red line, with the owner's words (2026-12-12) after it where Check again cannot settle
 * the card payment: `checkAgain` is `pressed` once the box answered it without settling the payment, and
 * `unavailable` where it cannot be pressed. They name a next step, and a manager, by the owner's
 * exception. */
export function orManagerFinalises(
  message: string,
  checkAgain: "pressed" | "unavailable" | null,
): string | TemplateResult {
  if (checkAgain === null || message === "") return message;
  const words = t(
    checkAgain === "pressed" ? "bill_pay.recheck_or_manager" : "bill_pay.manager_finalises",
  );
  return html`${message} <span data-manager-finalises>${words}</span>`;
}
