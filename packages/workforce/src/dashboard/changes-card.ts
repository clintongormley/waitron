import { contractText } from "./i18n/strings/contract-window.js";
import { hoursText } from "../hours-ui/strings.js";
import { profilePeople } from "./rule-profiles-tab.js";
import { css, html, nothing, type TemplateResult } from "lit";
import { currentLocale } from "@waitron/dashboard-kit";
import { formatAbsoluteDate, formatDateRange } from "@waitron/shared";
import { EMPTY_REQUIRED, settingsRows, submitOnEnter } from "@waitron/ui";
import { inForce, nextAfter, type Dated } from "../dated-changes.js";
import { contractsText as t } from "./i18n/strings/contracts.js";

export const changesCardStyles = css`
  .changes wt-menu-row::part(label) {
    white-space: pre-line;
  }
  wt-disclosure::part(header),
  wt-disclosure::part(body) {
    padding-inline: 0;
  }
  wt-disclosure::part(header) {
    margin-block-start: calc((1lh - var(--wt-tap-min)) / 2);
  }
  .two {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--wt-space-4);
    align-items: start;
  }
  @container (max-width:26rem) {
    .two {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  .rule-heading,
  .changes wt-menu-row::part(label) {
    font-size: var(--wt-font-size-md);
    font-weight: var(--wt-font-weight-bold);
    margin: 0;
  }
  .changes wt-menu-row {
    --wt-menu-row-padding-start: 0;
    --wt-menu-row-padding-end: 0;
    --wt-menu-row-label-size: var(--wt-font-size-md);
  }
`;
export function changeLabel(day: string) {
  return day === "0001-01-01"
    ? t("original")
    : t("fromDate").replace("{date}", formatAbsoluteDate(day, currentLocale()));
}

export function changesCard<T extends Dated>(
  rows: readonly T[],
  today: string | undefined,
  describe: (row: T) => string,
  open: (row: T) => void,
  label: (row: T) => string = (row) => changeLabel(row.startsOn),
) {
  const current = today === undefined ? undefined : inForce(rows, today);
  return html`<wt-card class="changes" raised
    ><h3 class="rule-heading" tabindex="-1" id="changes" style="margin-block-end:var(--wt-space-2)">
      ${t("changes")}
    </h3>
    ${[...rows]
      .reverse()
      .map(
        (row, i) =>
          html` <wt-menu-row
            action
            chevron
            ?divider=${i < rows.length - 1}
            .label=${label(row)}
            .description=${describe(row)}
            .value=${row === current ? html`<wt-lozenge tone="success">${t("now")}</wt-lozenge>` : ""}
            @click=${() => open(row)}
          ></wt-menu-row>`,
      )}</wt-card
  >`;
}

export function changeDetails<T extends Dated>(
  rows: readonly T[],
  day: string,
  today: string,
  describe: (row: T) => string,
  uses?: { personId: string; from: string; before: string | null }[],
) {
  const next = nextAfter(rows, day);
  const affected = next ? uses?.filter((use) => use.from < next.startsOn) : uses;
  return html`${affected ? settingsRows([{ label: t("people"), value: String(profilePeople({ uses: affected }, day)), dataTest: "people" }]) : nothing}
  ${
    next
      ? html`<p style="margin: 0">
          ${t(next.startsOn > today ? "planned" : "entered")
            .replace("{date}", formatAbsoluteDate(next.startsOn, currentLocale()))
            .replace("{summary}", () => describe(next))}
        </p>`
      : nothing
  }`;
}

export function changeDateWindow({
  day,
  dateError = "",
  min,
  max,
  details,
  change,
  save,
  saveLabel = hoursText(currentLocale(), "attendance.save"),
  cancel,
}: {
  day: string;
  dateError?: string;
  min?: string;
  max?: string | null;
  details: TemplateResult;
  change: (day: string) => void;
  save: (day: string) => void;
  saveLabel?: string;
  cancel: () => void;
}) {
  const error = !day
    ? EMPTY_REQUIRED
    : (min && day < min) || (max && day > max)
      ? t("outside")
      : dateError;
  return html`<wt-modal
    open
    size="compact"
    heading=${t("saveChanges")}
    @wt-close=${(e: Event) => {
      e.stopPropagation();
      if ((e.currentTarget as HTMLElement).hasAttribute("data-applying")) save(day);
      else cancel();
    }}
    @keydown=${(e: KeyboardEvent) => {
      e.stopPropagation();
      submitOnEnter(e, (e.currentTarget as HTMLElement).querySelector("[data-apply]"));
    }}
  >
    <div style="display:grid; gap:var(--wt-space-4)">
      <wt-input
        name="applies"
        type="date"
        required
        label=${t("applies")}
        .value=${day}
        .error=${error}
        @wt-change=${(e: CustomEvent<{ value: string }>) => {
          e.stopPropagation();
          change(e.detail.value);
        }}
      ></wt-input>
      <div role="status" style="display:grid; gap:var(--wt-space-4)">
        ${error ? nothing : details}
      </div>
    </div>
    <wt-form-actions slot="footer">
      <wt-button
        slot="cancel"
        variant="secondary"
        @click=${(e: Event) => (e.currentTarget as HTMLElement).closest("wt-modal")!.requestClose("cancel")}
        >${hoursText(currentLocale(), "action.cancel")}</wt-button
      >
      <wt-button
        data-apply
        variant="primary"
        ?disabled=${!!error}
        @click=${(e: Event) => {
          if (!error) {
            const modal = (e.currentTarget as HTMLElement).closest("wt-modal")!;
            modal.toggleAttribute("data-applying", true);
            modal.open = false;
          }
        }}
        >${saveLabel}</wt-button
      >
    </wt-form-actions></wt-modal
  >`;
}

export function newContractFrom(day: string) {
  return contractText("newFrom").replace("{date}", formatAbsoluteDate(day, currentLocale()));
}
export function dates(start: string, end: string | null) {
  return end ? formatDateRange(start, end, currentLocale()) : changeLabel(start);
}
export function overlapMessage(startDate: string, endDate: string | null) {
  return contractText("overlap").replace(
    "{dates}",
    endDate
      ? dates(startDate, endDate)
      : changeLabel(startDate).replace(/^./u, (letter) =>
          letter.toLocaleLowerCase(currentLocale()),
        ),
  );
}
