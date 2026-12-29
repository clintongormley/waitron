import { divertToPhone } from "@waitron/ui/src/phone-action.js";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  signInInPlace,
  type DashboardPermissionContinuation,
  type TableCodesPrinter,
  type TableCodesProvider,
  type TableCodesTable,
  type TableCodesZone,
} from "@waitron/dashboard-kit";
import { compareLabels } from "@waitron/shared";
import { baseStyles, fieldFeedbackStyles, type WtButton, type WtRowActions } from "@waitron/ui";
import { requiredMarker } from "@waitron/ui-core/field-styles";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-placeholder.js";
import { firstReadNotice } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { togglePill, togglePillStyles } from "@waitron/ui/src/toggle-pill.js";
import { codeMessage, codeOf, refusedPermission } from "../i18n/codes.js";
import { currentLocale, t } from "../i18n/t.js";
import { countOf } from "../widgets/count-text.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { FirstListRead } from "../widgets/first-list-read.js";
import { menuButtonStyles, printerMenu } from "../widgets/printer-menu.js";

/** A signed-in account change can redraw the page, so what was picked crosses it as a hand-over. */
export const CARRIED_PAPER = "table-codes.paper";

export type PaperUse = "print" | "replace";

export interface CarriedPaper {
  use: PaperUse;
  /** Null means All zones. Absent, Replace opens on the only zone, or on none. */
  zoneId?: string | null;
  /** Table ids; absent means All. */
  tables?: readonly string[];
}

const ALL_ZONES = "all";

/** The window that prints or replaces codes, for one opening. It sends `closed` once it has closed
 *  itself, with the choice whose codes it replaced as the detail. */
@customElement("dashboard-table-codes-paper-dialog")
export class TableCodesPaperDialog extends LitElement {
  static override styles = [
    baseStyles,
    fieldFeedbackStyles,
    togglePillStyles,
    dashboardReadNoticeStyles,
    FirstListRead.styles,
    menuButtonStyles,
    css`
      .fields {
        display: grid;
        gap: var(--wt-space-4);
      }
      .tables {
        display: grid;
        gap: var(--wt-space-3);
      }
      p {
        margin: 0;
      }
      .irreversible {
        margin-block-start: var(--wt-space-3);
        font-weight: var(--wt-font-weight-bold);
      }
    `,
  ];

  @property({ attribute: false }) use!: PaperUse;
  @property({ attribute: false }) zones: readonly TableCodesZone[] = [];
  /** The zone to open on. Print turns one that is not offered into the only zone or All zones;
   *  Replace shows none, and turns only an absent one into the only zone. */
  @property({ attribute: false }) zoneId?: string | null;
  /** The ids of that zone's tables to open with picked; absent means All. */
  @property({ attribute: false }) tables?: readonly string[];
  @property({ attribute: false }) provider!: TableCodesProvider;
  @property({ attribute: false }) permissionContinuation?: DashboardPermissionContinuation;

  /** Each zone's tables, once read. */
  @state() private codes?: ReadonlyMap<string, readonly TableCodesTable[]>;
  @state() private reading = true;
  @state() private failure?: { error: unknown };
  @state() private printers: readonly TableCodesPrinter[] = [];
  @state() private readingPrinters = false;
  @state() private printersFailure?: { error: unknown };
  /** How many labels the last print queued on a receipt printer. */
  @state() private queued = 0;
  /** The ids of the tables picked by hand; undefined means All, and empty means none. */
  @state() private picked?: ReadonlySet<string>;
  @state() private busy = false;
  @state() private printed = false;
  @state() private error = "";
  /** The permission a refusal named, which the next press signs in for. */
  @state() private refused?: string;
  #replaced?: CarriedPaper;
  #reads = 0;
  readonly #firstRead = new FirstListRead(this, () => this.reading);
  readonly #printerRead = new FirstListRead(this, () => this.readingPrinters);

  override connectedCallback() {
    super.connectedCallback();
    if (this.zones.length === 1 && (!this.#replacing || this.zoneId === undefined))
      this.zoneId = this.zones[0]!.id;
    if (!this.#replacing && !this.#zone) this.zoneId = null;
    this.picked = this.tables && new Set(this.tables);
    void this.#firstCodes();
    if (!this.#replacing) void this.#firstPrinters();
  }

  get #replacing() {
    return this.use === "replace";
  }

  get #zone() {
    return this.zones.find(({ id }) => id === this.zoneId);
  }

  /** No zone is chosen yet, or the one chosen is no longer offered. */
  get #noZone() {
    return this.zoneId !== null && !this.#zone;
  }

  get #tables() {
    return (this.#zone && this.codes?.get(this.#zone.id)) ?? [];
  }

  get #chosen(): readonly TableCodesTable[] {
    if (this.#noZone) return [];
    if (this.#zone) return this.#tables.filter(({ id }) => !this.picked || this.picked.has(id));
    return this.zones.flatMap(({ id }) => this.codes?.get(id) ?? []);
  }

  readonly #firstCodes = async () => {
    this.reading = true;
    this.failure = undefined;
    try {
      if (!(await this.#readCodes())) this.error = t("table_codes.no_address");
    } catch (error) {
      this.failure = { error };
    } finally {
      this.reading = false;
    }
  };

  async #firstPrinters() {
    this.readingPrinters = true;
    this.printersFailure = undefined;
    try {
      this.printers = await this.provider.readPrinters();
    } catch (error) {
      this.printersFailure = { error };
    } finally {
      this.readingPrinters = false;
    }
  }

  /** The pressed button is gone while the printers are read, so focus moves to Cancel. */
  #retryPrinters() {
    this.renderRoot.querySelector<WtButton>("[slot=cancel]")?.focus();
    void this.#firstPrinters();
  }

  async #readCodes(turn = ++this.#reads): Promise<boolean> {
    const read = await this.provider.readCodes(this.zones.map(({ id }) => id));
    if (!read || turn !== this.#reads) return !!read;
    this.codes = new Map(read.map(({ zoneId, tables }) => [zoneId, tables]));
    this.picked = this.picked && new Set(this.#chosen.map(({ id }) => id));
    return true;
  }

  #refuse(error: unknown) {
    this.error = codeMessage(codeOf(error));
    this.refused = this.permissionContinuation && refusedPermission(error);
  }

  #clearOutcome() {
    this.queued = 0;
    this.error = "";
    this.refused = undefined;
  }

  #chooseZone(value: string) {
    this.zoneId = value === ALL_ZONES ? null : value;
    this.picked = this.#replacing && this.zoneId !== null ? new Set() : undefined;
    // A missing address is every zone's, so its sentence stays.
    if (this.codes) this.#clearOutcome();
  }

  #pick(id: string) {
    const picked = new Set(this.picked);
    if (!picked.delete(id)) picked.add(id);
    this.picked = picked.size || this.#replacing ? picked : undefined;
    this.#clearOutcome();
  }

  /** Prints the A4 sheet, or a label for each table on the receipt printer given. */
  async #print(printer?: TableCodesPrinter) {
    if (this.busy || (!printer && divertToPhone())) return;
    this.busy = true;
    this.#clearOutcome();
    try {
      const result = await (printer ? this.#queueOn(printer) : this.#printSheet());
      if (result === "printed") this.printed = true;
      else this.error = t(`table_codes.${result}`);
      if (result !== "no_address") void this.#readCodes().catch(() => {});
    } catch (error) {
      this.#refuse(error);
      this.#readAgainAfter(error);
    } finally {
      this.busy = false;
    }
    await this.#refocusPrint();
  }

  async #queueOn(printer: TableCodesPrinter) {
    const tables = [...this.#chosen].sort((a, b) => compareLabels(a.label, b.label));
    const ids = tables.map(({ id }) => id);
    this.queued = await this.provider.printOn(printer.id, ids);
    return this.queued ? "printed" : "no_address";
  }

  #printSheet() {
    const zone = this.#zone;
    const chosen = zone ? [zone] : this.zones;
    const tables = zone && this.picked ? { tables: this.#chosen.map(({ label }) => label) } : {};
    return this.provider.print(chosen.map(({ id }) => ({ zoneId: id, ...tables })));
  }

  /** Print changes between a button and a menu, taking the one focus was on away with it. */
  async #refocusPrint() {
    await this.updateComplete;
    const control = this.renderRoot.querySelector<WtButton | WtRowActions>("[data-test=print]");
    await control?.updateComplete;
    if (this.shadowRoot!.activeElement === null) control?.focus();
  }

  /** Reads again the list that named what is gone, without holding the window. */
  #readAgainAfter(error: unknown) {
    const code = codeOf(error);
    if (code === "table.not_found") void this.#readCodes().catch(() => {});
    if (code === "printer.not_found") void this.#firstPrinters().then(() => this.#refocusPrint());
  }

  async #replace() {
    this.busy = true;
    this.#clearOutcome();
    try {
      await this.provider.replace(this.#chosen.map(({ id }) => id));
      this.#replaced = this.#choice;
      this.renderRoot.querySelector("wt-dialog")?.closeAfter("saved");
    } catch (error) {
      this.#refuse(error);
      this.#readAgainAfter(error);
    } finally {
      this.busy = false;
    }
  }

  get #choice(): CarriedPaper {
    return { use: this.use, zoneId: this.zoneId, tables: this.picked && [...this.picked] };
  }

  async #signIn(continuation: DashboardPermissionContinuation, permission: string) {
    this.busy = true;
    const outcome = await signInInPlace(
      continuation,
      permission,
      this.#replacing ? "permission_sign_in.replace_codes" : "permission_sign_in.print_codes",
      {
        key: CARRIED_PAPER,
        value: this.#choice,
      },
    );
    if (outcome === "signed-in") this.#clearOutcome();
    this.busy = false;
    if (this.isConnected) continuation.takeHandOver(CARRIED_PAPER);
  }

  #press() {
    if (this.busy) return;
    const { permissionContinuation, refused } = this;
    if (permissionContinuation && refused) void this.#signIn(permissionContinuation, refused);
    else if (this.#chosen.length) void (this.#replacing ? this.#replace() : this.#print());
  }

  #stillWaiting({ view }: FirstListRead) {
    if (view !== "waiting") return nothing;
    return firstReadNotice(view, readStateCopy(currentLocale()), undefined, true);
  }

  #choices() {
    // All zones lists no tables, so its read draws no shapes.
    if (this.reading)
      return this.#zone ? this.#firstRead.render() : this.#stillWaiting(this.#firstRead);
    if (this.failure)
      return dashboardReadNotice(
        this.failure.error,
        () => {
          void this.#firstCodes();
          if (this.printersFailure) void this.#firstPrinters();
        },
        t("table_codes.load_failed"),
      );
    if (!this.codes || this.#noZone) return nothing;
    if (!(this.#zone ? this.#tables : this.#chosen).length)
      return html`<p>${t("table_codes.no_tables")}</p>`;
    return html`${this.#zone ? this.#pills() : nothing}${
      this.#replacing
        ? html`<div>
            <p>${t("table_codes.replace_body")}</p>
            <p class="irreversible">${t("printers.delete_irreversible")}</p>
          </div>`
        : nothing
    }`;
  }

  #pills() {
    const all = !this.picked;
    return html`<div class="tables" role="group" aria-labelledby="tables">
      <span id="tables">${t("floor_plan_editor.tables")}${requiredMarker(this.#replacing)}</span>
      <div class="toggle-pills">
        ${togglePill({
          label: t("table_codes.all"),
          pressed: all,
          disabled: this.busy,
          onClick: () => {
            this.picked = undefined;
            this.#clearOutcome();
          },
        })}${this.#tables.map(({ id, label }) =>
          togglePill({
            label,
            pressed: all || !!this.picked?.has(id),
            derived: all,
            disabled: this.busy,
            onClick: () => this.#pick(id),
          }),
        )}
      </div>
    </div>`;
  }

  /** The codes' own notice comes first: without them there is nothing to print. */
  #printerNotice() {
    if (this.codes && this.readingPrinters) return this.#stillWaiting(this.#printerRead);
    if (!this.codes || !this.printersFailure) return nothing;
    return dashboardReadNotice(
      this.printersFailure.error,
      () => this.#retryPrinters(),
      t("equipment.printers_load_failed"),
    );
  }

  #action(count: number) {
    if (this.refused) return t("permission_sign_in.heading");
    if (count === 0) return t(`table_codes.${this.use}_title`);
    return countOf(`table_codes.${this.use}_count`, count);
  }

  #main() {
    const count = this.#chosen.length;
    // Signing in neither prints nor replaces, so it needs no count.
    const ready = !!count || !!this.refused;
    const waiting = !!count && !this.refused && this.readingPrinters;
    const button = html`<wt-button
      data-test="print"
      variant=${!ready ? "secondary" : this.#replacing && !this.refused ? "danger" : "primary"}
      ?loading=${this.busy || waiting}
      ?disabled=${this.busy || !ready}
      @click=${() => this.#press()}
      >${this.#action(count)}</wt-button
    >`;
    if (waiting)
      return html`<div class="print-control pending">
        ${this.#printerRead.view === "quiet" ? nothing : html`<wt-placeholder></wt-placeholder>`}
        ${button}
      </div>`;
    const choice = this.printers.length > 0 || !!this.printersFailure;
    if (!choice || !count || this.refused || this.busy) return button;
    return printerMenu(
      this.#action(count),
      "print",
      this.printers,
      t("table_codes.a4_sheet"),
      (printer) => void this.#print(printer),
    );
  }

  override render() {
    return html`<wt-dialog
      open
      form-width
      heading=${t(`table_codes.${this.use}_title`)}
      .dismissible=${!this.busy}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent("closed", { detail: this.#replaced }));
      }}
    >
      <div class="fields">
        <wt-combobox
          name="zone"
          search="never"
          preserve-order
          label=${t("table_codes.zone")}
          ?required=${this.#replacing}
          .value=${this.#noZone ? "" : (this.zoneId ?? ALL_ZONES)}
          .options=${[
            { value: ALL_ZONES, label: t("device_profiles.all_zones") },
            ...this.zones.map(({ id, name }) => ({ value: id, label: name })),
          ]}
          ?disabled=${this.busy}
          @wt-change=${(event: CustomEvent<{ value: string }>) =>
            this.#chooseZone(event.detail.value)}
        ></wt-combobox>
        ${this.#choices()}${this.#printerNotice()}
        ${
          this.queued
            ? html`<p role="status">${countOf("table_codes.queued_count", this.queued)}</p>`
            : nothing
        }
      </div>
      <wt-form-actions slot="footer" .error=${this.error}>
        <wt-button
          slot="cancel"
          variant="secondary"
          ?disabled=${this.busy}
          @click=${() => void this.renderRoot.querySelector("wt-dialog")?.requestClose("cancel")}
          >${t(this.printed ? "action.close" : "action.cancel")}</wt-button
        >
        ${this.#main()}
      </wt-form-actions>
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-table-codes-paper-dialog": TableCodesPaperDialog;
  }
}
