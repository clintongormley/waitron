import { css, html, noChange, nothing, type TemplateResult } from "lit";
import type { RotaWeek } from "../staffing-types.js";
import type { RotaWarnings } from "./client.js";
import { warningList, type WarningActions } from "./rota-warning-list.js";
import { openPersonWeek } from "./rota-person-menu.js";
import type { RotaView } from "./rota-view.js";
import { layoutFor, type Show } from "./rota-model.js";
import { anyoneUnderContract } from "./rota-warnings.js";
import { t, tf } from "./strings.js";

export const rotaHeadStyles = css`
  :host > .cost-failed {
    display: block;
    margin-block-end: var(--wt-space-3);
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-2) var(--wt-space-1);
    margin-block-end: var(--wt-space-3);
  }
  .head wt-combobox {
    min-width: calc(var(--wt-tap-min) * 4);
  }
  .end {
    justify-content: flex-end;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-3);
    margin-inline-start: auto;
  }
`;

export function warningSummary(read: RotaWeek, show: Show, warnings: RotaWarnings, view: RotaView) {
  function afterClose(open: () => void) {
    const modal =
      view.renderRoot.querySelector<HTMLElementTagNameMap["wt-modal"]>("[data-test=warnings]")!;
    modal.addEventListener("wt-close", open, { once: true });
    modal.open = false;
  }
  const actions: WarningActions | undefined =
    view.canWrite && read.version?.status === "draft"
      ? {
          around: warnings.around,
          by: view.layout ?? layoutFor(show),
          shift: (id, week, area) => afterClose(() => view.openShift?.(id, week, area)),
          hours: (person) =>
            afterClose(() => {
              const anchor = view.renderRoot.querySelector<HTMLElement>(".labour");
              if (anchor) void openPersonWeek(view, person, anchor);
            }),
        }
      : undefined;
  const result = warningList(read, warnings.breaches, show, actions);
  const { count, list, shown, wishes, brokenDays } = result;
  if (!count) {
    const shifts = read.shifts.filter((s) => shown.has(s.personId));
    const checked =
      anyoneUnderContract({ ...read, shifts }, warnings.rules) ||
      warnings.rules.limits.some(
        ({ personId, fromDate, untilDate, kind, startsAt }) =>
          (kind !== "prefers" || startsAt !== null) &&
          shifts.some(
            ({ personId: id, businessDay }) =>
              id === personId &&
              read.days.some((day) => day.businessDay === businessDay) &&
              (!fromDate || fromDate <= businessDay) &&
              (!untilDate || businessDay <= untilDate),
          ),
      );
    if (!checked) return { count, list, brokenDays, title: "" };
  }
  const broken = count - wishes;
  const rules = !broken
    ? t("staffing.rota.no_broken")
    : broken === 1
      ? t("staffing.rota.broken_one")
      : tf("staffing.rota.broken_count", { count: String(broken) });
  const preferences = !wishes
    ? t("staffing.rota.all_kept")
    : wishes === 1
      ? t("staffing.rota.missed_one")
      : tf("staffing.rota.missed_count", { count: String(wishes) });
  return {
    count,
    list,
    brokenDays,
    title: rules + " · " + preferences,
    broken,
    wishes,
    rules,
    preferences,
  };
}

function labour(
  summary: ReturnType<typeof warningSummary> | undefined,
  open: boolean,
  toggle: (open: boolean) => void,
) {
  if (!summary?.count && !open)
    return summary?.title
      ? html`<span class="summary" data-test="labour-count">${summary.title}</span>`
      : nothing;
  return html`${
      summary
        ? html`<button
            type="button"
            class="labour"
            aria-haspopup="dialog"
            @click=${() => toggle(true)}
          >
            <span data-test="labour-count" class=${summary.broken ? "danger" : "summary"}
              >${summary.broken ? html`<span aria-hidden="true">⚠</span> ` : nothing}${summary.rules}
              <span class="joined ${summary.wishes ? "preference" : "summary"}"
                >· ${summary.preferences}</span
              ></span
            >
          </button>`
        : nothing
    }
    <wt-modal
      size="compact"
      data-test="warnings"
      .open=${open}
      heading=${summary?.title ?? noChange}
      @wt-close=${() => toggle(false)}
    >
      ${open ? (summary?.list ?? noChange) : nothing}
      <wt-form-actions slot="footer">
        <wt-button slot="cancel" variant="secondary" @click=${() => toggle(false)}
          >${t("staffing.role.close_notice")}</wt-button
        >
      </wt-form-actions>
    </wt-modal>`;
}

export function rotaHead(
  read: RotaWeek,
  summary: ReturnType<typeof warningSummary> | undefined,
  open: boolean,
  toggle: (open: boolean) => void,
  attention: TemplateResult | TemplateResult[],
  action: TemplateResult | typeof nothing,
) {
  const published = read.version?.status === "published";
  return html`<div class="end">
    <wt-lozenge data-test="state" tone=${published ? "success" : "neutral"}
      >${t(published ? "staffing.rota.published" : "staffing.rota.draft")}</wt-lozenge
    >
    ${
      !published && read.version?.changedSincePublished
        ? html`<span class="note" data-test="still-published"
            >${t("staffing.rota.still_published")}</span
          >`
        : nothing
    }
    <span class="attention" data-test="attention">${attention}</span>
    <span class="visually-hidden" role="status" data-test="warning-status"
      >${summary?.rules ? summary.rules + ", " + summary.preferences : ""}</span
    >
    ${labour(summary, open, toggle)} ${action}
  </div>`;
}
