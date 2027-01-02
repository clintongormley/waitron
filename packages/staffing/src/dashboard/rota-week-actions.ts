import { css, html, nothing } from "lit";
import { currentLocale } from "@waitron/dashboard-kit";
import { compareLabels, conjunctionList, formatDateRange } from "@waitron/shared";
import type { OmittedShift, RotaWeek } from "../staffing-types.js";
import { rotaModel, type Show } from "./rota-model.js";
import { countWords, t, tf } from "./strings.js";

export function canCopy(read: RotaWeek) {
  return (
    read.previousWeekHasShifts &&
    !read.shifts.length &&
    read.version?.status !== "published" &&
    !read.version?.changedSincePublished
  );
}
export function copyExpired(before: RotaWeek | undefined, read: RotaWeek) {
  return (
    read.version?.status === "published" ||
    (before && JSON.stringify(before.shifts) !== JSON.stringify(read.shifts))
  );
}
export function focusWeek(root: ParentNode, notice = false) {
  root.querySelector<HTMLElement>(notice ? "[data-test=copy-notice]" : "[data-test=week]")?.focus();
}
export function copyNotice(items?: OmittedShift[]) {
  if (!items) return nothing;
  const locale = currentLocale();
  const groups = new Map<string, OmittedShift[]>();
  for (const item of items) {
    const key = item.personId + ":" + item.reason;
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }
  const lines = [...groups.values()]
    .sort((a, b) => compareLabels(a[0]!.name, b[0]!.name, locale))
    .map((group) => {
      const { reason, name } = group[0]!;
      const dates = [
        ...new Set(group.map((item) => formatDateRange(item.startsOn, item.endsOn, locale))),
      ];
      return html`<div>
        ${tf(`staffing.rota.not_copied_${reason}`, { name, dates: conjunctionList(dates, locale) })}
      </div>`;
    });
  return html`<div class="swap" role="status" tabindex="-1" data-test="copy-notice">
    ${lines.length ? lines : t("staffing.rota.none_copied")}
  </div>`;
}
export function rotaAttention(
  read: RotaWeek,
  show: Show,
  step: (kind: "unfilled" | "partly" | "over") => void,
) {
  const { summary: kind, counts } = rotaModel(read, show);
  if (kind !== "counts") {
    const words = t(`staffing.rota.${kind}`);
    return {
      words,
      body: html`<span class="summary" data-test="summary" data-summary=${kind}>${words}</span>`,
    };
  }
  const kinds = (["unfilled", "partly", "over"] as const).filter((k) => counts[k] > 0);
  return {
    words: kinds.map((k) => countWords(k, counts[k])).join(" · "),
    body: kinds.map((k, i) => {
      const button = html`<button
        type="button"
        class="count"
        data-kind=${k}
        @click=${() => step(k)}
      >
        ${countWords(k, counts[k])}
      </button>`;
      return i ? html`<span class="joined"> ·&nbsp;${button}</span>` : button;
    }),
  };
}

export const weekActionStyles = css`
  .swap {
    margin: 0 0 var(--wt-space-3);
    padding: var(--wt-space-2) var(--wt-space-3);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface-raised);
  }
  .foot {
    display: grid;
    gap: var(--wt-space-2);
    position: sticky;
    bottom: 0;
    margin-block-start: var(--wt-space-3);
    padding-block: var(--wt-space-2);
    background: var(--wt-color-bg);
  }
  .foot wt-button {
    display: block;
    width: 100%;
  }

  .swap[tabindex] {
    display: grid;
    gap: var(--wt-space-1);
    outline: none;
  }
`;
