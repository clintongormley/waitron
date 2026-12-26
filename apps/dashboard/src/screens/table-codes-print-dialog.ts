import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  signInInPlace,
  type DashboardPermissionContinuation,
  type TableCodesProvider,
  type TableCodesZone,
} from "@waitron/dashboard-kit";
import { baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { firstReadNotice } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { togglePill, togglePillStyles } from "@waitron/ui/src/toggle-pill.js";
import { codeMessage, codeOf, refusedPermission } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { FirstListRead } from "../widgets/first-list-read.js";

/** A signed-in account change can redraw the page, so what was picked crosses it as a hand-over. */
export const CARRIED_PRINT = "table-codes.print";

export interface CarriedPrint {
  zoneId: string | null;
  /** Absent means All. */
  tables?: readonly string[];
}

const ALL_ZONES = "all";

/** The Print window, for one opening. It sends `closed` once it has closed itself. */
@customElement("dashboard-table-codes-print-dialog")
export class TableCodesPrintDialog extends LitElement {
  static override styles = [
    baseStyles,
    togglePillStyles,
    dashboardReadNoticeStyles,
    FirstListRead.styles,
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
    `,
  ];

  /** The zones that are on. */
  @property({ attribute: false }) zones: readonly TableCodesZone[] = [];
  /** The zone to open on; null, or a zone that is not on, opens on the only zone or All zones. */
  @property({ attribute: false }) zoneId: string | null = null;
  /** The tables of that zone to open with picked; absent means All. */
  @property({ attribute: false }) tables?: readonly string[];
  @property({ attribute: false }) provider!: TableCodesProvider;
  @property({ attribute: false }) permissionContinuation?: DashboardPermissionContinuation;

  /** Each zone's table names, once read. */
  @state() private codes?: ReadonlyMap<string, readonly string[]>;
  @state() private reading = true;
  @state() private failure?: { error: unknown };
  /** The tables picked by hand; undefined means All, and empty that a read took them all away. */
  @state() private picked?: ReadonlySet<string>;
  @state() private busy = false;
  @state() private printed = false;
  @state() private error = "";
  /** The permission a refused print named, which the next press signs in for. */
  @state() private refused?: string;
  readonly #firstRead = new FirstListRead(this, () => this.reading);

  override connectedCallback() {
    super.connectedCallback();
    if (this.zones.length === 1) this.zoneId = this.zones[0]!.id;
    if (!this.#zone) this.zoneId = null;
    this.picked = this.tables && new Set(this.tables);
    void this.#firstCodes();
  }

  get #zone() {
    return this.zones.find(({ id }) => id === this.zoneId);
  }

  /** The zone chosen went off while the window was open. */
  get #zoneOff() {
    return this.zoneId !== null && !this.#zone;
  }

  get #tables() {
    return (this.#zone && this.codes?.get(this.#zone.id)) ?? [];
  }

  get #count() {
    if (this.#zoneOff) return 0;
    if (this.#zone) return this.picked?.size ?? this.#tables.length;
    return this.zones.reduce((sum, { id }) => sum + (this.codes?.get(id)?.length ?? 0), 0);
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

  async #readCodes(): Promise<boolean> {
    const read = await this.provider.readCodes(this.zones.map(({ id }) => id));
    if (!read) return false;
    this.codes = new Map(read.map(({ zoneId, tables }) => [zoneId, tables]));
    this.picked = this.picked && new Set(this.#tables.filter((label) => this.picked!.has(label)));
    return true;
  }

  #clearRefusal() {
    this.error = "";
    this.refused = undefined;
  }

  #chooseZone(value: string) {
    this.zoneId = value === ALL_ZONES ? null : value;
    this.picked = undefined;
    // A missing address is every zone's, so its sentence stays.
    if (this.codes) this.#clearRefusal();
  }

  #pick(label: string) {
    const picked = new Set(this.picked);
    if (!picked.delete(label)) picked.add(label);
    this.picked = picked.size ? picked : undefined;
    this.#clearRefusal();
  }

  async #print() {
    const zone = this.#zone;
    const chosen = zone ? [zone] : this.zones;
    const tables = zone && this.picked ? { tables: [...this.picked] } : {};
    this.busy = true;
    this.#clearRefusal();
    try {
      const result = await this.provider.print(chosen.map(({ id }) => ({ zoneId: id, ...tables })));
      if (result === "printed") this.printed = true;
      else this.error = t(`table_codes.${result}`);
      // A list that cannot be read again stays as it was.
      if (result !== "no_address") await this.#readCodes().catch(() => {});
    } catch (error) {
      this.error = codeMessage(codeOf(error));
      this.refused = this.permissionContinuation && refusedPermission(error);
    } finally {
      this.busy = false;
    }
  }

  async #signIn(continuation: DashboardPermissionContinuation, permission: string) {
    this.busy = true;
    const value: CarriedPrint = {
      zoneId: this.zoneId,
      tables: this.picked && [...this.picked],
    };
    const outcome = await signInInPlace(continuation, permission, { key: CARRIED_PRINT, value });
    if (outcome === "signed-in") this.#clearRefusal();
    this.busy = false;
    if (this.isConnected) continuation.takeHandOver(CARRIED_PRINT);
  }

  #press() {
    if (this.busy) return;
    const { permissionContinuation, refused } = this;
    if (permissionContinuation && refused) void this.#signIn(permissionContinuation, refused);
    else if (this.#count) void this.#print();
  }

  /** All zones lists no tables, so its read draws no shapes. */
  #waiting() {
    if (this.#zone) return this.#firstRead.render();
    return this.#firstRead.view === "waiting"
      ? firstReadNotice("waiting", readStateCopy(currentLocale()), undefined, true)
      : nothing;
  }

  #choices() {
    if (this.reading) return this.#waiting();
    if (this.failure)
      return dashboardReadNotice(
        this.failure.error,
        this.#firstCodes,
        t("table_codes.load_failed"),
      );
    if (!this.codes || this.#zoneOff) return nothing;
    if (!(this.#zone ? this.#tables.length : this.#count))
      return html`<p>${t("table_codes.no_tables")}</p>`;
    if (!this.#zone) return nothing;
    const all = !this.picked;
    return html`<div class="tables" role="group" aria-labelledby="tables">
      <span id="tables">${t("floor_plan_editor.tables")}</span>
      <div class="toggle-pills">
        ${togglePill({
          label: t("table_codes.all"),
          pressed: all,
          disabled: this.busy,
          onClick: () => {
            this.picked = undefined;
            this.#clearRefusal();
          },
        })}${this.#tables.map((label) =>
          togglePill({
            label,
            pressed: all || !!this.picked?.has(label),
            derived: all,
            disabled: this.busy,
            onClick: () => this.#pick(label),
          }),
        )}
      </div>
    </div>`;
  }

  #action(count: number) {
    if (this.refused) return t("permission_sign_in.heading");
    if (count === 0) return t("table_codes.print_title");
    return count === 1
      ? t("table_codes.print_count_one")
      : fill("table_codes.print_count", { count: String(count) });
  }

  override render() {
    const count = this.#count;
    // Signing in prints nothing, so it needs no count.
    const ready = !!count || !!this.refused;
    return html`<wt-dialog
      open
      form-width
      heading=${t("table_codes.print_title")}
      .dismissible=${!this.busy}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.dispatchEvent(new Event("closed"));
      }}
    >
      <div class="fields">
        <wt-combobox
          name="zone"
          search="never"
          preserve-order
          label=${t("table_codes.zone")}
          .value=${this.#zoneOff ? "" : (this.zoneId ?? ALL_ZONES)}
          .options=${[
            { value: ALL_ZONES, label: t("device_profiles.all_zones") },
            ...this.zones.map(({ id, name }) => ({ value: id, label: name })),
          ]}
          ?disabled=${this.busy}
          @wt-change=${(event: CustomEvent<{ value: string }>) =>
            this.#chooseZone(event.detail.value)}
        ></wt-combobox>
        ${this.#choices()}
      </div>
      <wt-form-actions slot="footer" .error=${this.error}>
        <wt-button
          slot="cancel"
          variant="secondary"
          ?disabled=${this.busy}
          @click=${() => void this.renderRoot.querySelector("wt-dialog")?.requestClose("cancel")}
          >${t(this.printed ? "action.close" : "action.cancel")}</wt-button
        >
        <wt-button
          variant=${ready ? "primary" : "secondary"}
          ?loading=${this.busy}
          ?disabled=${this.busy || !ready}
          @click=${() => this.#press()}
          >${this.#action(count)}</wt-button
        >
      </wt-form-actions>
    </wt-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-table-codes-print-dialog": TableCodesPrintDialog;
  }
}
