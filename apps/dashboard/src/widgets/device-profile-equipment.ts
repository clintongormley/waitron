import { type ReactiveControllerHost, type TemplateResult, css, html, nothing } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { createLabelComparator } from "@waitron/shared";
import type { DataTableColumn } from "@waitron/ui/src/components/wt-data-table.js";
import { type PrinterPaper, printerDetail } from "@waitron/ui";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { printerChoiceDetail } from "../i18n/domain.js";
import { currentLocale, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { renderSwitchGroup } from "./device-profile-switch-group.js";
import { FirstListRead } from "./first-list-read.js";
import type { DashboardQueries } from "../api/query-controller.js";
import type { PagePrinterRow, Printer } from "../api/printing-api.js";

export type PrinterListKey =
  "receiptPrinterIds" | "paymentSlipPrinterIds" | "cashDrawerPrinterIds" | "invoicePrinterIds";
type PrinterDefaultKey =
  | "receiptPrinterDefaultId"
  | "paymentSlipPrinterDefaultId"
  | "cashDrawerPrinterDefaultId"
  | "invoicePrinterDefaultId";

export interface PrinterList {
  key: PrinterListKey;
  defaultKey: PrinterDefaultKey;
  test: string;
  defaultLabel: StringKey;
  columnLabel: StringKey;
}

export interface PrinterAssignmentRow {
  id: string;
  name: string;
  active: boolean;
  paperWidth: PrinterPaper;
  hasCashDrawer?: boolean;
}

/** A printer's name for a sentence, with "switched off" in words where it is. */
function spokenName(printer: PrinterAssignmentRow): string {
  if (printer.active) return printer.name;
  return `${printer.name}, ${printerDetail(currentLocale(), { state: "switched_off" })}`;
}

export function availableForPrinterJob(
  printer: PrinterAssignmentRow,
  job: PrinterListKey,
): boolean {
  return (
    printer.active &&
    (job === "invoicePrinterIds" ||
      (printer.hasCashDrawer !== undefined &&
        (job !== "cashDrawerPrinterIds" || printer.hasCashDrawer)))
  );
}

interface PrinterListEntry<L extends PrinterList> {
  list: L;
  listed: readonly string[];
  error: string | undefined;
  defaultValue: string;
}

export type PrinterRead = "printers" | "pages";

/** Both printer reads must answer before the lists are drawn. */
export class PrinterListReads {
  readonly #answered = new Set<PrinterRead>();
  readonly #sending = new Set<PrinterRead>();

  constructor(private readonly host: ReactiveControllerHost) {}

  get loading(): boolean {
    return this.#answered.size < 2;
  }

  get reading(): boolean {
    return this.#sending.size > 0;
  }

  /** Both printer reads, each only where `again` says so. */
  watch(
    queries: DashboardQueries,
    again: (name: "listPrinters" | "listPagePrinters") => boolean,
    apply: { printers: (value: Printer[]) => void; pages: (value: PagePrinterRow[]) => void },
  ) {
    return [
      again("listPrinters") &&
        queries.watchSent(
          "listPrinters",
          [],
          (read) => this.send("printers", read),
          (value) => {
            apply.printers(value);
            this.answered("printers");
          },
        ),
      again("listPagePrinters") &&
        queries.watchSent(
          "listPagePrinters",
          [],
          (read) => this.send("pages", read),
          (value) => {
            apply.pages(value);
            this.answered("pages");
          },
        ),
    ];
  }

  answered(read: PrinterRead): void {
    this.#answered.add(read);
    this.host.requestUpdate();
  }

  async send<T>(read: PrinterRead, send: () => Promise<T>): Promise<T> {
    this.#sending.add(read);
    this.host.requestUpdate();
    try {
      return await send();
    } finally {
      this.#sending.delete(read);
      this.host.requestUpdate();
    }
  }
}

export interface PrinterListState {
  loading: boolean;
  reading: boolean;
  readFailed: boolean;
  rows: readonly PrinterAssignmentRow[];
}

/** One condition for the shapes' timer and the draw. */
export function printerListLoading({ loading, reading, readFailed, rows }: PrinterListState) {
  const unread = rows.length === 0 && readFailed;
  return (loading || unread) && !(unread && !reading);
}

interface PrinterListsProps<L extends PrinterList> extends PrinterListState {
  loadingView: TemplateResult;
  lists: readonly PrinterListEntry<L>[];
  onPrinterToggle: (checkbox: HTMLInputElement, list: L, printerId: string) => void;
  onPrinterDefault: (list: L, printerId: string) => void;
}

export const profileEquipmentStyles = css`
  ${emptyReadMessageStyles}
  ${FirstListRead.insideCardStyles}
  @media (width > 768px) {
    wt-data-table[data-test="printer-assignments"]::part(printer-name-line) {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: var(--wt-space-4);
    }
  }
  wt-data-table[data-test="printer-assignments"]::part(printer-job-cell) {
    padding-block: var(--wt-space-1);
    vertical-align: middle;
  }
  wt-data-table[data-test="printer-assignments"]::part(printer-assignment) {
    display: flex;
    align-items: center;
    gap: var(--wt-space-1);
    min-block-size: var(--wt-tap-min);
  }
  wt-data-table[data-test="printer-assignments"]::part(printer-tick) {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-block-size: var(--wt-tap-min);
    min-inline-size: var(--wt-space-5);
  }
  wt-data-table[data-test="printer-assignments"]::part(printer-checkbox) {
    margin: 0;
    inline-size: var(--wt-space-4);
    block-size: var(--wt-space-4);
    accent-color: var(--wt-color-primary);
  }
  wt-data-table[data-test="printer-assignments"]::part(printer-checkbox):disabled {
    opacity: var(--wt-opacity-disabled);
  }
  wt-data-table[data-test="printer-assignments"]::part(printer-note) {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  .equipment-heading,
  #profile-readers-heading {
    margin: var(--wt-space-3) 0 var(--wt-space-2);
    color: var(--wt-color-text-muted);
    text-transform: uppercase;
    font-size: var(--wt-font-size-sm);
  }
  [data-test="profile-readers-default"] {
    max-inline-size: var(--wt-form-max-width);
  }
  [data-test="printer-jobs-hint"] {
    font-size: var(--wt-font-size-md);
    max-inline-size: min(var(--wt-form-max-width), 55ch);
    margin-block-end: var(--wt-space-4);
  }
  .printer-job-error {
    margin-block-end: var(--wt-space-5);
  }
  [data-test="no-profile-readers"] a {
    color: var(--wt-color-primary-text);
  }
  .printer-frame:has(.first-content-read, .empty-read-message) {
    padding: var(--wt-space-4);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface);
  }
  [data-test="no-profile-readers"] {
    display: grid;
    justify-items: center;
  }
  [data-test="printer-assignments"],
  .printer-frame,
  [data-test="no-profile-readers"] {
    inline-size: max-content;
    min-inline-size: min(100%, var(--wt-modal-standard-width));
    max-inline-size: 100%;
    margin-block-end: var(--wt-space-5);
  }
`;

interface ReaderChoice {
  id: string;
  label: string;
  listed: boolean;
}

interface ReadersProps {
  choices: readonly ReaderChoice[];
  defaultValue: string;
  error: string;
  onReaderToggle: (
    event: CustomEvent<{ checked: boolean }>,
    readerId: string,
    visible: readonly string[],
  ) => void;
  onReaderDefault: (event: CustomEvent<{ value: string }>) => void;
}

function renderDefaultPicker(
  test: string,
  name: string,
  label: string,
  options: readonly { value: string; label: string }[],
  value: string,
  error: string,
  onChange: (event: CustomEvent<{ value: string }>) => void,
): TemplateResult {
  return html`<wt-combobox
    class="field"
    data-test=${test}
    name=${name}
    label=${label}
    search="auto"
    show-empty-option
    searchPlaceholder=${t("categories.combobox_search")}
    noResultsLabel=${t("categories.combobox_no_results")}
    .options=${[{ value: "", label: t("device_profiles.default_none") }, ...options]}
    .value=${value}
    .error=${error}
    .invalid=${error !== ""}
    @wt-change=${onChange}
  ></wt-combobox>`;
}

function printerColumn<L extends PrinterList>(
  { list, listed, error, defaultValue }: PrinterListEntry<L>,
  { rows, onPrinterToggle, onPrinterDefault }: PrinterListsProps<L>,
): DataTableColumn<PrinterAssignmentRow> {
  const label = t(list.columnLabel);
  const showDefaults = rows.filter(({ id }) => listed.includes(id)).length > 1;
  return {
    key: list.key,
    label,
    sortValue: (printer) => Number(!listed.includes(printer.id)),
    cell: (printer) => {
      const checked = listed.includes(printer.id);
      const officeOnly = printer.hasCashDrawer === undefined && list.key !== "invoicePrinterIds";
      const drawerless = list.key === "cashDrawerPrinterIds" && !printer.hasCashDrawer;
      if (officeOnly || (drawerless && !checked)) {
        const reason = t(
          officeOnly
            ? "device_profiles.printer_invoice_only"
            : "device_profiles.no_drawer_attached",
        );
        return html`<span part="printer-note" role="img" aria-label=${reason} title=${reason}
          >–</span
        >`;
      }
      const unavailable = !availableForPrinterJob(printer, list.key);
      const note = drawerless ? t("device_profiles.no_drawer_attached") : "";
      return html`<span part="printer-assignment">
        <label part="printer-tick">
          <input
            type="checkbox"
            part="printer-checkbox"
            data-test="${list.test}-${printer.id}"
            data-printer-job=${list.test}
            data-printer-id=${printer.id}
            ?data-printer-drawerless=${drawerless}
            name=${list.key}
            aria-label="${label}: ${spokenName(printer)}${note ? ` (${note})` : ""}"
            aria-invalid=${error ? "true" : nothing}
            .checked=${checked}
            ?disabled=${unavailable && !checked}
            @change=${(event: Event) =>
              onPrinterToggle(event.currentTarget as HTMLInputElement, list, printer.id)}
          />
        </label>
        ${note ? html`<small part="printer-note">${note}</small>` : nothing}
        ${
          !checked || !showDefaults
            ? nothing
            : defaultValue === printer.id
              ? html`<span part="printer-note" data-test="${list.test}-current-${printer.id}"
                  >${t("device_profiles.printer_default")}</span
                >`
              : unavailable
                ? nothing
                : html`<wt-button
                    variant="link"
                    size="sm"
                    data-test="${list.test}-default-${printer.id}"
                    aria-label="${t("device_profiles.printer_make_default")}: ${printer.name} · ${label}"
                    @click=${(event: Event) => {
                      (event.currentTarget as HTMLElement).parentElement
                        ?.querySelector("input")
                        ?.focus();
                      onPrinterDefault(list, printer.id);
                    }}
                    >${t("device_profiles.printer_make_default")}</wt-button
                  >`
        }
      </span>`;
    },
  };
}

export function renderDeviceProfilePrinterLists<L extends PrinterList>(
  props: PrinterListsProps<L>,
): TemplateResult | typeof nothing {
  const { reading, readFailed, rows, lists } = props;
  // The failed read is the form's bottom message.
  if (rows.length === 0 && readFailed && !reading) return nothing;
  const title = t("nav.printers");
  if (printerListLoading(props))
    return html`<h2 class="equipment-heading">${title}</h2>
      <div class="printer-frame">${props.loadingView}</div>`;
  const compare = createLabelComparator(currentLocale());
  const byName = [...rows].sort((a, b) => compare(a.name, b.name));
  const columns: DataTableColumn<PrinterAssignmentRow>[] = [
    {
      key: "name",
      label: t("device_profiles.printer_name"),
      rowHeader: true,
      pinned: "start",
      cell: (printer) =>
        html`<span part="printer-name-line"
          ><span part="printer-assignment-name pinned-label">${printer.name}</span>
          <span part="printer-note">${printerChoiceDetail(printer)}</span></span
        >`,
      sortValue: (printer) => printer.name,
    },
    ...lists.map((entry) => printerColumn(entry, props)),
  ];
  return html`<h2 class="equipment-heading">${title}</h2>
    ${
      rows.length === 0
        ? html`<div class="printer-frame" data-test="no-printers">
            ${emptyReadMessage(t("printers.no_printers"))}
          </div>`
        : html`<p class="hint" data-test="printer-jobs-hint">
              ${t("device_profiles.printer_jobs_hint")}
            </p>
            <wt-data-table
              data-test="printer-assignments"
              aria-label=${title}
              sortKey="name"
              .rowKey=${(printer: PrinterAssignmentRow) => printer.id}
              .rowCellParts=${() => "printer-job-cell"}
              .rows=${byName}
              .columns=${columns}
            ></wt-data-table>`
    }
    ${lists.map(({ list, error }) =>
      error
        ? html`<p
            tabindex="-1"
            role="alert"
            class="error printer-job-error"
            data-test="${list.test}-error"
          >
            ${t(list.columnLabel)} · ${error}
          </p>`
        : nothing,
    )}`;
}

export function renderEmptyProfileReaders(canOpen: boolean): TemplateResult {
  return html`<h2 class="equipment-heading">${t("device_profiles.card_readers")}</h2>
    <div data-test="no-profile-readers">
      ${emptyReadMessage(t("device_profiles.readers_empty"))}
      ${canOpen ? html`<a href="/payments">${t("device_profiles.readers_empty_link")}</a>` : nothing}
    </div>`;
}

export function renderDeviceProfileReaders({
  choices,
  defaultValue,
  error,
  onReaderToggle,
  onReaderDefault,
}: ReadersProps): TemplateResult {
  const visible = choices.map(({ id }) => id);
  return html`${renderSwitchGroup(
    "profile-readers",
    t("device_profiles.card_readers"),
    undefined,
    html`${repeat(
      choices,
      ({ id }) => id,
      (reader) =>
        html`<wt-switch
          data-test="profile-reader-${reader.id}"
          name="readerIds"
          label=${reader.label}
          .checked=${reader.listed}
          @wt-change=${(e: CustomEvent<{ checked: boolean }>) =>
            onReaderToggle(e, reader.id, visible)}
        ></wt-switch>`,
    )}`,
  )}
  ${renderDefaultPicker(
    "profile-readers-default",
    "defaultReaderId",
    t("device_profiles.reader_default"),
    choices
      .filter(({ listed }) => listed)
      .map((reader) => ({ value: reader.id, label: reader.label })),
    defaultValue,
    error,
    onReaderDefault,
  )}`;
}
