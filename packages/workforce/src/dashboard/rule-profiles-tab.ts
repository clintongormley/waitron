import { html } from "lit";
import { currentLocale, t as tableText, tableNoMatches } from "@waitron/dashboard-kit";
import { formatDayLength, formatPercent } from "@waitron/shared";
import { settingsCard, settingsRows, rowLinkColumn, type DataTableColumn } from "@waitron/ui";
import { phoneRowJoined } from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import { inForce } from "../dated-changes.js";
import { contractsText as t } from "./i18n/strings/contracts.js";
import { ruleProfileHref } from "./contracts-address.js";
import type { CountryWorkRules, RuleFigures } from "@waitron/country";

interface Profile {
  id: string;
  name: string;
  versions: {
    id: string;
    startsOn: string;
    figures: Pick<RuleFigures, "maxWeekMinutes" | "minRestMinutes" | "daysOff">;
  }[];
  uses: { personId: string; before: string | null }[];
}

export function profilePeople(profile: Pick<Profile, "uses">, today: string) {
  return new Set(
    profile.uses
      .filter((use) => use.before === null || use.before > today)
      .map((use) => use.personId),
  ).size;
}

export function addProfileAction(add: () => void) {
  return html`<wt-button slot="actions" variant="primary" @click=${add}>${t("add")}</wt-button>`;
}

function breakSummary(rule: CountryWorkRules["breakRule"]) {
  if (!rule.minutes) return t("none");
  return t(rule.counts ? "counted" : "unpaid")
    .replace("{minutes}", String(rule.minutes))
    .replace("{time}", formatDayLength(rule.overMinutes));
}

export function duration(minutes: number | null, detail?: "perWeek" | "resting") {
  if (minutes === null) return t("off");
  const time = formatDayLength(minutes);
  return detail ? t(detail).replace("{time}", time) : time;
}

export function ruleProfilesTab(
  {
    today,
    venue,
    profiles,
  }: {
    today: string;
    venue: { socialSecurityBasisPoints?: number; break: CountryWorkRules["breakRule"] };
    profiles: Profile[];
  },
  edit: () => void,
  open: (id: string, opener: HTMLElement) => void,
) {
  const rows = profiles.map(({ id, name, versions, uses }) => {
    const {
      maxWeekMinutes: week,
      minRestMinutes: rest,
      daysOff,
    } = inForce(versions, today)!.figures;
    return { id, name, week, rest, daysOff, people: profilePeople({ uses }, today) };
  });
  type Row = (typeof rows)[number];
  const columns: DataTableColumn<Row>[] = [
    { key: "name", label: t("name"), cell: (r) => r.name, searchValue: (r) => r.name },
    {
      key: "week",
      label: t("week"),
      numeric: true,
      choosable: "shown",
      cell: (r) => duration(r.week),
    },
    {
      key: "rest",
      label: t("rest"),
      numeric: true,
      choosable: "shown",
      cell: (r) => duration(r.rest),
    },
    { key: "daysOff", label: t("daysOff"), choosable: "shown", cell: (r) => t(r.daysOff ?? "off") },
    { key: "people", label: t("people"), numeric: true, choosable: "shown", cell: (r) => r.people },
    rowLinkColumn<Row>(t("open")),
  ];
  return html` ${settingsCard({
      id: "venue-rules",
      heading: t("venue"),
      editing: false,
      action: html`<wt-button variant="secondary" @click=${edit}>${t("edit")}</wt-button>`,
      body: settingsRows([
        { label: t("break"), value: breakSummary(venue.break), dataTest: "break" },
        ...(venue.socialSecurityBasisPoints === undefined
          ? []
          : [
              {
                label: t("socialSecurity"),
                value: formatPercent(venue.socialSecurityBasisPoints / 100, currentLocale()),
                dataTest: "rate",
              },
            ]),
      ]),
    })}
    <wt-data-table
      wrap-to-fit
      searchable
      searchLabel=${t("search")}
      viewKey="waitron.rule-profiles.table"
      aria-label=${t("profiles")}
      emptyMessage=${t("empty")}
      noMatchesMessage=${tableNoMatches()}
      customiseColumnsLabel=${tableText("table.customise_columns")}
      customiseLabel=${tableText("table.customise")}
      restoreColumnsLabel=${tableText("table.restore_columns")}
      doneLabel=${tableText("table.done")}
      moveColumnLabel=${tableText("table.move_column")}
      showColumnLabel=${tableText("table.show_column")}
      hideColumnLabel=${tableText("table.hide_column")}
      alwaysShownColumnLabel=${tableText("table.column_always_shown")}
      lastShownColumnLabel=${tableText("table.column_last_shown")}
      columnPositionLabel=${tableText("table.column_position")}
      .rows=${rows}
      .columns=${columns}
      .rowKey=${(r: Row) => r.id}
      .rowClick=${(r: Row, opener: HTMLElement) => open(r.id, opener)}
      .rowHref=${(r: Row) => ruleProfileHref(r.id)}
      .rowClickLabel=${(r: Row) => r.name}
      .phoneRow=${(r: Row) => ({ title: r.name, end: r.people === 1 ? t("one") : t("many").replace("{count}", String(r.people)), detail: phoneRowJoined([duration(r.week, "perWeek"), duration(r.rest, "resting"), t(r.daysOff ?? "off")], " · ") })}
    ></wt-data-table>`;
}
