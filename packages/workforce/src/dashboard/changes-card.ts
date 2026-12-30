import { hoursText } from "../hours-ui/strings.js";
import { profilePeople } from "./rule-profiles-tab.js";
import { html, nothing, type TemplateResult } from "lit";
import { currentLocale } from "@waitron/dashboard-kit";
import { formatAbsoluteDate } from "@waitron/shared";
import { EMPTY_REQUIRED, settingsCard, settingsRows, submitOnEnter } from "@waitron/ui";
import { inForce, nextAfter, type Dated } from "../dated-changes.js";
import { contractsText as t } from "./i18n/strings/contracts.js";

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
) {
  const current = today === undefined ? undefined : inForce(rows, today);
  return settingsCard({
    id: "changes",
    heading: t("changes"),
    editing: false,
    action: nothing,
    body: html`${[...rows]
      .reverse()
      .map(
        (row, i) =>
          html` <wt-menu-row
            action
            chevron
            ?divider=${i > 0}
            .label=${changeLabel(row.startsOn)}
            .description=${describe(row)}
            .value=${row === current ? html`<wt-lozenge tone="success">${t("now")}</wt-lozenge>` : ""}
            @click=${() => open(row)}
          ></wt-menu-row>`,
      )}`,
  });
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
  min,
  max,
  details,
  change,
  save,
  cancel,
}: {
  day: string;
  min?: string;
  max?: string | null;
  details: TemplateResult;
  change: (day: string) => void;
  save: (day: string) => void;
  cancel: () => void;
}) {
  const error = !day
    ? EMPTY_REQUIRED
    : (min && day < min) || (max && day > max)
      ? t("outside")
      : "";
  return html`<wt-modal
    open
    size="compact"
    heading=${t("saveChanges")}
    @wt-close=${cancel}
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
      ${error ? nothing : details}
    </div>
    <wt-form-actions slot="footer">
      <wt-button slot="cancel" variant="secondary" @click=${cancel}
        >${hoursText(currentLocale(), "action.cancel")}</wt-button
      >
      <wt-button
        data-apply
        variant="primary"
        ?disabled=${!!error}
        @click=${() => {
          if (!error) save(day);
        }}
        >${hoursText(currentLocale(), "attendance.save")}</wt-button
      >
    </wt-form-actions></wt-modal
  >`;
}
