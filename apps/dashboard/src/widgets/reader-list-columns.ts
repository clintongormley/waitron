import { css, html, nothing, type TemplateResult } from "lit";
import { pickLocale, wordsLocale } from "@waitron/dashboard-kit";
import { formatPercent } from "@waitron/shared";
import { isDayOnlyTime, rowActionTail, type DataTableColumn } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import type { ReaderRow, ReaderStatusView } from "../api/payments-api.js";
import { t } from "../i18n/t.js";
import { equipmentLabelItems, type EquipmentLabelWindow } from "./equipment-label-menu.js";
import { inheritedMark, inheritedNote } from "./inherited-mark.js";
import { phoneRow, phoneRowStyles } from "./phone-row.js";
import { relativeTime } from "./relative-time.js";
import { type ReaderStatusKey, readerStatusLabel, readerStatusTone } from "./reader-status.js";
import "./status-dot.js";

const READER_STATUS_FILTER: readonly ReaderStatusKey[] = [
  "online",
  "offline",
  "processing",
  "unknown",
  "timed_out",
  "unavailable",
  "unpaired",
];

const LOW_BATTERY_PERCENT = 20;

/** Kept on a phone, hidden by layout only, so their search, filters and sort still apply there. */
const WIDE_COLUMNS = ["name", "provider", "status", "battery", "usedBy", "lastSeen"];

/** The parts this table's cells use; the screen hosting the table adds them to its styles. */
export const readerListStyles = [
  phoneRowStyles,
  css`
    wt-data-table::part(reader-muted) {
      color: var(--wt-color-text-muted);
    }
    wt-data-table::part(reader-one-line) {
      white-space: nowrap;
    }
  `,
];

export interface ReaderListColumns {
  /** Adds the summary cell, from `PhoneRows`; `readerListHidden` then hides the other columns. */
  phone: boolean;
  readers: readonly ReaderRow[];
  /** Only while more than one card provider is connected. */
  showProvider: boolean;
  busy: boolean;
  statusKey: (reader: ReaderRow) => ReaderStatusKey;
  status: (reader: ReaderRow) => ReaderStatusView | string | undefined;
  providerName: (providerId: string) => string;
  onEdit: (reader: ReaderRow, event: Event) => void;
  onDetails: (reader: ReaderRow, event: Event) => void;
  onLabel: (reader: ReaderRow, window: EquipmentLabelWindow, opener: HTMLElement) => void;
  onRemove: (reader: ReaderRow, event: Event) => void;
}

function muted(text: string, test: string): TemplateResult {
  return html`<span data-test=${test} part="reader-muted">${text}</span>`;
}

function statusView(context: ReaderListColumns, reader: ReaderRow): ReaderStatusView | undefined {
  const status = context.status(reader);
  return typeof status === "object" ? status : undefined;
}

function lastSeen(context: ReaderListColumns, reader: ReaderRow): string | undefined {
  const at = statusView(context, reader)?.lastSeenAt;
  return at !== undefined && isDayOnlyTime(at) ? at : undefined;
}

export function readerListNote(readers: readonly ReaderRow[]): TemplateResult | typeof nothing {
  return readers.some((reader) => reader.usedBy.some((user) => user.fromProfile))
    ? inheritedNote(t("payments.reader_from_profile_note"))
    : nothing;
}

export function readerListHidden(phone: boolean): readonly string[] | undefined {
  return phone ? WIDE_COLUMNS : undefined;
}

function usedByNames(reader: ReaderRow): TemplateResult[] {
  return reader.usedBy.map(
    (user, index) =>
      html`${index > 0 ? ", " : nothing}${user.fromProfile ? inheritedMark(user.name) : user.name}`,
  );
}

function usedByCell(reader: ReaderRow): TemplateResult {
  const test = `reader-use-${reader.id}`;
  if (reader.usedBy.length === 0) return muted(t("payments.reader_used_by_none"), test);
  return html`<span data-test=${test}>${usedByNames(reader)}</span>`;
}

function statusDot(context: ReaderListColumns, reader: ReaderRow): TemplateResult {
  return html`<dashboard-status-dot
    tone=${readerStatusTone(context.statusKey(reader))}
  ></dashboard-status-dot>`;
}

function batteryText(battery: number): string {
  return formatPercent(battery, wordsLocale("payments.reader_col_battery"));
}

function phoneSummary(context: ReaderListColumns, reader: ReaderRow): TemplateResult {
  const battery = statusView(context, reader)?.batteryPercent;
  const at = lastSeen(context, reader);
  const used = reader.usedBy.length === 0 ? t("payments.reader_not_used") : usedByNames(reader);
  // The time takes the sentence's language, so a locale this screen has no words for never mixes;
  // `en` alone would write "Dec 1".
  const locale = pickLocale(
    { en: "en-GB", es: "es-ES", "ca-ES": "ca-ES", "ca-ES-valencia": "ca-ES-valencia" },
    wordsLocale("payments.reader_seen"),
  );
  return phoneRow({
    title: reader.name,
    end: html`${statusDot(context, reader)}${readerStatusLabel(context.statusKey(reader))}${
      battery === undefined ? nothing : ` · ${batteryText(battery)}`
    }`,
    detail:
      at === undefined
        ? used
        : html`${relativeTime(t("payments.reader_seen", locale), at, {
            dayOnly: true,
            midSentence: true,
            locale,
          })}
          · ${used}`,
  });
}

function actionsColumn(context: ReaderListColumns): DataTableColumn<ReaderRow> {
  return {
    key: "actions",
    label: t("payments.reader_col_actions"),
    align: "end",
    pinned: "end",
    cell: (reader) =>
      html`<wt-row-actions label=${`${t("payments.reader_col_actions")}: ${reader.name}`}>
        <wt-button
          icon="menu-edit"
          data-test=${`edit-${reader.id}`}
          ?disabled=${context.busy}
          @click=${(event: Event) => context.onEdit(reader, event)}
          >${t("action.edit_dialog")}</wt-button
        >
        <wt-button
          icon="menu-details"
          data-test=${`details-${reader.id}`}
          ?disabled=${context.busy}
          @click=${(event: Event) => context.onDetails(reader, event)}
          >${t("payments.details")}</wt-button
        >
        ${equipmentLabelItems(reader.id, (window, opener) =>
          context.onLabel(reader, window, opener),
        )}
        ${rowActionTail(true, [
          html`<wt-button
            icon="menu-delete"
            variant=${context.busy ? "secondary" : "danger"}
            data-test=${`delete-${reader.id}`}
            ?disabled=${context.busy}
            @click=${(event: Event) => context.onRemove(reader, event)}
            >${t("action.remove_dialog")}</wt-button
          >`,
        ])}
      </wt-row-actions>`,
  };
}

function statusFilter(context: ReaderListColumns): DataTableColumn<ReaderRow>["filter"] {
  return {
    preserveOrder: true,
    label: t("payments.reader_col_status"),
    allLabel: t("payments.filter_status_all"),
    multiple: true,
    value: (reader) => context.statusKey(reader),
    options: READER_STATUS_FILTER.map((key) => ({ value: key, label: readerStatusLabel(key) })),
  };
}

function summaryColumn(context: ReaderListColumns): DataTableColumn<ReaderRow> {
  return {
    key: "summary",
    label: t("payments.reader_col_summary"),
    cell: (reader) => phoneSummary(context, reader),
  };
}

export function readerListColumns(context: ReaderListColumns): DataTableColumn<ReaderRow>[] {
  // On a phone the chooser would change nothing in sight yet save choices for the wide table.
  const choosable = !context.phone && { choosable: "shown" as const };
  const statusText = (reader: ReaderRow) => readerStatusLabel(context.statusKey(reader));
  return [
    {
      key: "name",
      label: t("payments.reader_col_name"),
      cell: (reader) => reader.name,
      searchValue: (reader) => reader.name,
      sortValue: (reader) => reader.name,
    },
    ...(context.showProvider
      ? [
          {
            key: "provider",
            ...choosable,
            filter: {
              label: t("payments.reader_col_provider"),
              allLabel: t("payments.filter_provider_all"),
              multiple: true,
              value: (reader: ReaderRow) => reader.provider,
              options: [...new Set(context.readers.map((reader) => reader.provider))].map(
                (provider) => ({ value: provider, label: context.providerName(provider) }),
              ),
            },
            label: t("payments.reader_col_provider"),
            cell: (reader: ReaderRow) => context.providerName(reader.provider),
            searchValue: (reader: ReaderRow) => context.providerName(reader.provider),
            sortValue: (reader: ReaderRow) => context.providerName(reader.provider),
          },
        ]
      : []),
    {
      key: "status",
      ...choosable,
      filter: statusFilter(context),
      label: t("payments.reader_col_status"),
      searchValue: statusText,
      cell: (reader) =>
        html`<span part="reader-one-line"
          >${statusDot(context, reader)}<span data-test="reader-status-${reader.id}"
            >${statusText(reader)}</span
          ></span
        >`,
    },
    {
      key: "battery",
      ...choosable,
      label: t("payments.reader_col_battery"),
      cell: (reader) => {
        const battery = statusView(context, reader)?.batteryPercent;
        const test = `reader-battery-${reader.id}`;
        if (battery === undefined) return muted("—", test);
        return html`<span part="reader-one-line"
          >${
            battery <= LOW_BATTERY_PERCENT
              ? html`<dashboard-status-dot tone="warning"></dashboard-status-dot>`
              : nothing
          }<span data-test=${test}>${batteryText(battery)}</span></span
        >`;
      },
    },
    {
      key: "usedBy",
      ...choosable,
      label: t("payments.reader_col_used_by"),
      searchValue: (reader) => reader.usedBy.map((user) => user.name).join(" "),
      cell: usedByCell,
      sortValue: (reader) => reader.usedBy.length,
    },
    {
      key: "lastSeen",
      ...choosable,
      label: t("payments.last_seen"),
      cell: (reader) => {
        const at = lastSeen(context, reader);
        const test = `reader-seen-${reader.id}`;
        if (at === undefined) return muted("—", test);
        return html`<span data-test=${test}
          >${relativeTime("{time}", at, { dayOnly: true })}</span
        >`;
      },
      sortValue: (reader) => {
        const at = lastSeen(context, reader);
        return at === undefined ? undefined : Date.parse(at);
      },
    },
    ...(context.phone ? [summaryColumn(context)] : []),
    actionsColumn(context),
  ];
}
