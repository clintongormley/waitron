import { css, html, nothing, type TemplateResult } from "lit";
import {
  codeOf,
  isUnreachableReadError,
  pickLocale,
  readFailureText,
  wordsLocale,
} from "@waitron/dashboard-kit";
import { formatPercent } from "@waitron/shared";
import { isDayOnlyTime, itemEditLink, rowActionTail, type DataTableColumn } from "@waitron/ui";
import {
  phoneRowJoined,
  type TablePhoneRow,
} from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import type { ReaderRow, ReaderStatusView } from "../api/payments-api.js";
import { codeMessage } from "../i18n/codes.js";
import { t } from "../i18n/t.js";
import { equipmentLabelItems, type EquipmentLabelWindow } from "./equipment-label-menu.js";
import { inheritedMark, inheritedNote } from "./inherited-mark.js";
import { relativeTime } from "./relative-time.js";
import { type ReaderStatusKey, readerStatusLabel, readerStatusTone } from "./reader-status.js";
import "./status-dot.js";

export function readerListReadError(
  failure: { error: unknown } | null,
  retry: () => Promise<void>,
) {
  if (failure === null) return;
  const { error } = failure;
  const code = codeOf(error);
  const locale = wordsLocale("payments.readers_load_failed");
  return {
    message: readFailureText(
      code,
      t("payments.readers_load_failed", locale),
      codeMessage(code, locale),
    ),
    unreachable: isUnreachableReadError(error),
    retry,
  };
}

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

/** Styles for the readers table and its inline connection notice. */
export const readerListStyles = css`
  .first-read-notice.inline[data-first-read-failed] {
    margin-block-end: var(--wt-space-3);
  }
  .reader-tools {
    display: flex;
    align-items: center;
    gap: var(--wt-space-3);
    margin-block: var(--wt-space-3);
    flex-wrap: wrap;
  }
  wt-data-table::part(reader-muted) {
    color: var(--wt-color-text-muted);
  }
  wt-data-table::part(reader-one-line) {
    white-space: nowrap;
  }
`;

interface ReaderListContext {
  readers: readonly ReaderRow[];
  /** Only while more than one card provider is connected. */
  showProvider: boolean;
  busy: boolean;
  statusKey: (reader: ReaderRow) => ReaderStatusKey;
  status: (reader: ReaderRow) => ReaderStatusView | string | undefined;
  providerName: (providerId: string) => string;
  href: (reader: ReaderRow, editor?: "details") => string;
  onEdit: (reader: ReaderRow, link: HTMLAnchorElement) => void;
  hasTest: (reader: ReaderRow) => boolean;
  canTest: (reader: ReaderRow) => boolean;
  onTest: (reader: ReaderRow, button: HTMLElement) => void;
  onDetails: (reader: ReaderRow, link: HTMLAnchorElement) => void;
  onLabel: (reader: ReaderRow, window: EquipmentLabelWindow, opener: HTMLElement) => void;
  onRemove: (reader: ReaderRow, event: Event) => void;
}

function muted(text: string, test: string): TemplateResult {
  return html`<span data-test=${test} part="reader-muted">${text}</span>`;
}

function statusView(context: ReaderListContext, reader: ReaderRow): ReaderStatusView | undefined {
  const status = context.status(reader);
  return typeof status === "object" ? status : undefined;
}

function lastSeen(context: ReaderListContext, reader: ReaderRow): string | undefined {
  const at = statusView(context, reader)?.lastSeenAt;
  return at !== undefined && isDayOnlyTime(at) ? at : undefined;
}

export function readerListNote(readers: readonly ReaderRow[]): TemplateResult | typeof nothing {
  return readers.some((reader) => reader.usedBy.some((user) => user.fromProfile))
    ? inheritedNote(t("payments.reader_from_profile_note"))
    : nothing;
}

function usedByNames(reader: ReaderRow): TemplateResult | typeof nothing {
  return phoneRowJoined(
    reader.usedBy.map((user) => (user.fromProfile ? inheritedMark(user.name) : user.name)),
    ", ",
  );
}

function usedByCell(reader: ReaderRow): TemplateResult {
  const test = `reader-use-${reader.id}`;
  if (reader.usedBy.length === 0) return muted(t("payments.reader_used_by_none"), test);
  return html`<span data-test=${test}>${usedByNames(reader)}</span>`;
}

function statusDot(context: ReaderListContext, reader: ReaderRow): TemplateResult {
  return html`<dashboard-status-dot
    tone=${readerStatusTone(context.statusKey(reader))}
  ></dashboard-status-dot>`;
}

function batteryText(battery: number): string {
  return formatPercent(battery, wordsLocale("payments.reader_col_battery"));
}

function phoneSummary(context: ReaderListContext, reader: ReaderRow): TablePhoneRow {
  const battery = statusView(context, reader)?.batteryPercent;
  const at = lastSeen(context, reader);
  const used = reader.usedBy.length === 0 ? t("payments.reader_not_used") : usedByNames(reader);
  // The time takes the sentence's language, so a locale this screen has no words for never mixes;
  // `en` alone would write "Dec 1".
  const locale = pickLocale(
    {
      en: "en-GB",
      es: "es-ES",
      "ca-ES": "ca-ES",
      "ca-ES-valencia": "ca-ES-valencia",
      "gl-ES": "gl-ES",
      "eu-ES": "eu-ES",
    },
    wordsLocale("payments.reader_seen"),
  );
  return {
    title: reader.name,
    end: html`${statusDot(context, reader)}${readerStatusLabel(context.statusKey(reader))}${
      battery === undefined ? nothing : ` · ${batteryText(battery)}`
    }`,
    detail: phoneRowJoined(
      [
        at === undefined
          ? nothing
          : relativeTime(t("payments.reader_seen", locale), at, {
              dayOnly: true,
              midSentence: true,
              locale,
            }),
        used,
      ],
      " · ",
    ),
  };
}

function actionsColumn(context: ReaderListContext): DataTableColumn<ReaderRow> {
  return {
    key: "actions",
    label: t("payments.reader_col_actions"),
    align: "end",
    pinned: "end",
    cell: (reader) =>
      html`<wt-row-actions label=${`${t("payments.reader_col_actions")}: ${reader.name}`}>
        ${itemEditLink({
          test: `edit-${reader.id}`,
          href: context.href(reader),
          disabled: context.busy,
          content: t("action.edit_dialog"),
          open: (link) => context.onEdit(reader, link),
        })}
        ${itemEditLink({
          test: `details-${reader.id}`,
          href: context.href(reader, "details"),
          disabled: context.busy,
          icon: "menu-details",
          content: t("payments.details"),
          open: (link) => context.onDetails(reader, link),
        })}
        ${
          context.canTest(reader)
            ? html`<wt-button
                icon="menu-check"
                variant="secondary"
                data-test=${`test-${reader.id}`}
                ?disabled=${context.busy || (context.statusKey(reader) !== "online" && !context.hasTest(reader))}
                @click=${(event: Event) => context.onTest(reader, event.currentTarget as HTMLElement)}
                >${t("payments.test_reader")}</wt-button
              >`
            : nothing
        }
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
            >${t("action.delete_dialog")}</wt-button
          >`,
        ])}
      </wt-row-actions>`,
  };
}

function statusFilter(context: ReaderListContext): DataTableColumn<ReaderRow>["filter"] {
  return {
    preserveOrder: true,
    label: t("payments.reader_col_status"),
    allLabel: t("payments.filter_status_all"),
    multiple: true,
    value: (reader) => context.statusKey(reader),
    options: READER_STATUS_FILTER.map((key) => ({ value: key, label: readerStatusLabel(key) })),
  };
}

export function readerListPresentation(context: ReaderListContext) {
  const choosable = { choosable: "shown" as const };
  const statusText = (reader: ReaderRow) => readerStatusLabel(context.statusKey(reader));
  const columns: DataTableColumn<ReaderRow>[] = [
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
    actionsColumn(context),
  ];
  return { columns, phoneRow: (reader: ReaderRow) => phoneSummary(context, reader) };
}
