import type { TableReadError } from "@waitron/ui/src/components/wt-data-table-message.js";
import { html, nothing } from "lit";
import { currentLocale, t as tableText, tableNoMatches } from "@waitron/dashboard-kit";
import { formatAbsoluteDate, formatDayLength, keepTimesTogether } from "@waitron/shared";
import { rowLinkColumn, type DataTableColumn } from "@waitron/ui";
import { phoneRowJoined } from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import type { ContractDraft } from "../contract-draft.js";
import { inForce } from "../dated-changes.js";
import { contractFor } from "./contract-window-dates.js";
import { contractHref } from "./contracts-address.js";
import { changeLabel } from "./changes-card.js";
import type { PersonLimit } from "../person-limits.js";
import { limitSummary } from "./limit-text.js";
import { customRules, visibleLimits } from "./custom-rules-card.js";
import { contractText } from "./i18n/strings/contract-window.js";
import { contractsText as shared } from "./i18n/strings/contracts.js";
import { pageText as t, wageText } from "./i18n/strings/contracts-page.js";

export interface ContractsData {
  countryCode?: string | null;
  socialSecurityBasisPoints?: number;
  today: string;
  profiles: { id: string; name: string }[];
  people: { personId: string; name: string; contracts: ContractDraft[]; limits: PersonLimit[] }[];
}

export function contractsList(
  data: ContractsData | undefined,
  open: (id: string, opener: HTMLElement) => void,
  error?: TableReadError,
) {
  const { today, profiles, people } = data ?? { today: "", profiles: [], people: [] };
  const allowed = data?.socialSecurityBasisPoints !== undefined;
  const rows = people.map(({ personId: id, name, contracts, limits }) => {
    const contract = contracts[contractFor(contracts, today).index];
    const terms = contract && (inForce(contract.terms, today) ?? contract.terms[0]);
    const note =
      contract && contract.startDate > today
        ? changeLabel(contract.startDate)
        : contract?.endDate && contract.endDate < today
          ? t("ended").replace("{date}", formatAbsoluteDate(contract.endDate, currentLocale()))
          : "";
    const hours = terms
      ? terms.minutesPerWeek
        ? formatDayLength(terms.minutesPerWeek)
        : contractText("noHours")
      : html`<span part="muted">${t("missing")}</span>`;
    const profile = profiles.find((p) => p.id === terms?.profileId)?.name;
    const rules = terms?.profileId
      ? customRules(terms.differences, data?.countryCode ?? undefined)
      : [];
    const active = visibleLimits(limits, today);
    const count = active.length + rules.length;
    const first = active.length ? keepTimesTogether(limitSummary(active[0]!)) : rules[0]?.text;
    const custom = first
      ? html`${first}${count > 1 ? html` <span part="muted">+${count - 1}</span>` : nothing}`
      : null;
    const relevant = contracts.flatMap((c) =>
      c.endDate && c.endDate < today
        ? []
        : c.terms.filter((_, i) => {
            const next = c.terms[i + 1];
            return !next || next.startsOn > today;
          }),
    );
    const uses = relevant.flatMap((term) => (term.profileId ? [term.profileId] : []));
    const pay = allowed && terms?.pay;
    const wage = pay ? wageText(pay) : "";
    const check = (wide = false) =>
      allowed && relevant.some((term) => term.pay?.toCheck)
        ? wide
          ? html`<small part="pay-warning wide-warning">${t("checkPay")}</small>`
          : html`<span part="pay-warning">${t("checkPay")}</span>`
        : nothing;
    return { id, name, hours, note, profile, wage, check, custom, uses };
  });
  type Row = (typeof rows)[number];
  const columns: DataTableColumn<Row>[] = [
    { key: "name", label: shared("name"), cell: (r) => r.name, searchValue: (r) => r.name },
    {
      key: "hours",
      label: contractText("weekly"),
      choosable: "shown",
      numeric: true,
      cell: (r) => html`${r.hours}${r.note ? html`<small part="note">${r.note}</small>` : nothing}`,
    },
    {
      key: "profile",
      label: contractText("profile"),
      choosable: "shown",
      cell: (r) => r.profile ?? "—",
      filter: {
        label: contractText("profile"),
        allLabel: t("any"),
        multiple: true,
        value: (r) => r.uses,
        options: profiles.map((p) => ({ value: p.id, label: p.name })),
      },
    },
    ...(allowed
      ? [
          {
            key: "pay",
            label: t("pay"),
            numeric: true,
            choosable: "shown" as const,
            cell: (r: Row) => html`${r.wage || "—"}${r.check(true)}`,
          },
        ]
      : []),
    { key: "custom", label: t("custom"), choosable: "shown", cell: (r) => r.custom ?? "—" },
    rowLinkColumn<Row>(shared("open")),
  ];
  return html`<wt-data-table
    .loading=${!data && !error}
    .readError=${error}
    wrap-to-fit
    searchable
    searchLabel=${t("search")}
    viewKey="waitron.contracts.table"
    aria-label=${t("contracts")}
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
    filtersLabel=${tableText("table.filters")}
    filteredColumnLabel=${tableText("table.filtered_column")}
    filtersClearAllLabel=${tableText("table.filters_clear_all")}
    filtersCloseLabel=${tableText("table.filters_close")}
    .rows=${rows}
    .columns=${columns}
    .rowKey=${(r: Row) => r.id}
    .rowClick=${(r: Row, opener: HTMLElement) => open(r.id, opener)}
    .rowHref=${(r: Row) => contractHref(r.id)}
    .rowClickLabel=${(r: Row) => r.name}
    .phoneRow=${(r: Row) => ({ title: r.name, end: r.hours, detail: phoneRowJoined([r.note, r.profile ?? "", r.wage, r.check(), r.custom ?? ""], " · ") })}
  ></wt-data-table>`;
}
