import "@waitron/ui/src/components/wt-lozenge.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import { formatRecentMinute, formatUpcomingMinute } from "@waitron/shared";
import { css, html, nothing, type TemplateResult } from "lit";
import type { StringKey } from "../i18n/strings.js";
import { currentLocale, t } from "../i18n/t.js";
import { relativeTime } from "../widgets/relative-time.js";
import type { CopyRow } from "./backup-faults.js";

const PLACES: Record<string, StringKey> = {
  bucket: "backup.destination.bucket",
  cloud: "backup.destination.choice_cloud",
  primary: "backup.destination.local",
};
export function placeName(id: string, weekly = false): string {
  const name = t(PLACES[id] ?? "backup.destination.local");
  return weekly ? `${name} · ${t("backup.destination.weekly")}` : name;
}

export function confirmedAge(at: string) {
  const now = () => new Date(Math.max(Date.now(), Date.parse(at)));
  return html`<span class="value">${relativeTime("{time}", at, { now })}</span>`;
}

export function nextBackup(dueAt?: string) {
  return dueAt
    ? html`<span class="next">${t("backup.front.next_backup")}</span
        ><span class="next value quiet">${formatUpcomingMinute(dueAt, currentLocale())}</span>`
    : nothing;
}

/** The time a copy was last made, or the word that stands for it. */
export function copyValue({ time, word }: Pick<CopyRow, "time" | "word">): string {
  if (time !== null) return formatRecentMinute(time, currentLocale());
  if (word === "safe") return t("mode.safe.off");
  if (word === "starting") return t("stream.state.opening");
  return word === null ? "" : t(`backup.front.${word}`);
}

export function faultLine(
  badge: TemplateResult | null,
  reason: string | null,
): TemplateResult | typeof nothing {
  return badge === null && reason === null
    ? nothing
    : html`<span class="fault"
        >${badge}${reason === null ? nothing : html`<span>${reason}</span>`}</span
      >`;
}

export function copyFault({
  badge,
  reason,
}: Pick<CopyRow, "badge" | "reason">): TemplateResult | typeof nothing {
  return faultLine(
    badge && html`<wt-lozenge tone="danger">${t(`backup.front.${badge}`)}</wt-lozenge>`,
    reason,
  );
}

/** Rows of last times in a card, with each badge and reason under its row. */
export const copyRowStyles = css`
  /* The shared row, from edge to edge of the card, with its line inside the card's edge. */
  .rows {
    margin: 0 calc(-1 * var(--wt-space-4)) calc(-1 * var(--wt-space-3));
  }
  .entry {
    position: relative;
  }
  .rows > .entry::before {
    content: "";
    position: absolute;
    inset-block-start: 0;
    inset-inline: var(--wt-space-4);
    border-block-start: 1px solid var(--wt-color-border);
  }
  wt-menu-row {
    --wt-menu-row-height: calc(var(--wt-tap-min) + var(--wt-space-3));
    --wt-menu-row-label-size: var(--wt-font-size-md);
    --wt-menu-row-padding-start: var(--wt-space-4);
    --wt-menu-row-padding-end: var(--wt-space-4);
    --wt-menu-row-gap: var(--wt-space-3);
    --wt-menu-row-value-gap: var(--wt-space-3);
  }
  .value,
  wt-menu-row::part(trailing) {
    color: var(--wt-color-text);
    font-weight: var(--wt-font-weight-bold);
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
  wt-menu-row::part(chevron) {
    color: var(--wt-color-text-muted);
  }
  .value.quiet,
  wt-menu-row.quiet::part(trailing) {
    font-weight: var(--wt-font-weight-normal);
  }
  .value {
    text-align: end;
  }
  .under {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: var(--wt-space-2) var(--wt-space-3);
    margin-block-start: calc(-1 * var(--wt-space-2));
    padding: 0 var(--wt-space-4) var(--wt-space-4);
  }
  wt-menu-row:has(> .under) {
    --wt-menu-row-height: calc(var(--wt-tap-min) + var(--wt-space-1));
  }
  .under > .next {
    margin-block-start: calc(-1 * var(--wt-space-1));
    color: var(--wt-color-text-muted);
    font-weight: var(--wt-font-weight-normal);
  }
  .next:has(+ .next + span) {
    margin-block-end: var(--wt-space-1);
  }
  .fault {
    grid-column: 1 / -1;
    display: flex;
    align-items: flex-start;
    gap: var(--wt-space-2);
  }
  /* A reason stands closer to its own place than to the next one. */
  .value + .fault {
    margin-block: calc(-1 * var(--wt-space-1)) var(--wt-space-1);
  }
  .fault > wt-lozenge {
    flex: none;
  }
  .fault > wt-lozenge + span {
    padding-block-start: 3px;
  }
  .fault > span {
    text-wrap: pretty;
  }
`;
