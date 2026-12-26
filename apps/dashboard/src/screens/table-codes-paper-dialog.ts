import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  signInInPlace,
  type DashboardPermissionContinuation,
  type TableCodesProvider,
  type TableCodesTable,
  type TableCodesZone,
} from "@waitron/dashboard-kit";
import { baseStyles, fieldFeedbackStyles } from "@waitron/ui";
import { requiredMarker } from "@waitron/ui-core/field-styles";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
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
  /** The ids of the tables picked by hand; undefined means All, and empty means none. */
  @state() private picked?: ReadonlySet<string>;
  @state() private busy = false;
  @state() private printed = false;
  @state() private error = "";
  /** The permission a refusal named, which the next press signs in for. */
  @state() private refused?: string;
  #replaced?: CarriedPaper;
  readonly #firstRead = new FirstListRead(this, () => this.reading);

  override connectedCallback() {
    super.connectedCallback();
    if (this.zones.length === 1 && (!this.#replacing || this.zoneId === undefined))
      this.zoneId = this.zones[0]!.id;
    if (!this.#replacing && !this.#zone) this.zoneId = null;
    this.picked = this.tables && new Set(this.tables);
    void this.#firstCodes();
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

  async #readCodes(): Promise<boolean> {
    const read = await this.provider.readCodes(this.zones.map(({ id }) => id));
    if (!read) return false;
    this.codes = new Map(read.map(({ zoneId, tables }) => [zoneId, tables]));
    this.picked = this.picked && new Set(this.#chosen.map(({ id }) => id));
    return true;
  }

  #refuse(error: unknown) {
    this.error = codeMessage(codeOf(error));
    this.refused = this.permissionContinuation && refusedPermission(error);
  }

  #clearRefusal() {
    this.error = "";
    this.refused = undefined;
  }

  #chooseZone(value: string) {
    this.zoneId = value === ALL_ZONES ? null : value;
    this.picked = this.#replacing && this.zoneId !== null ? new Set() : undefined;
    // A missing address is every zone's, so its sentence stays.
    if (this.codes) this.#clearRefusal();
  }

  #pick(id: string) {
    const picked = new Set(this.picked);
    if (!picked.delete(id)) picked.add(id);
    this.picked = picked.size || this.#replacing ? picked : undefined;
    this.#clearRefusal();
  }

  async #print() {
    const zone = this.#zone;
    const chosen = zone ? [zone] : this.zones;
    const tables = zone && this.picked ? { tables: this.#chosen.map(({ label }) => label) } : {};
    this.busy = true;
    this.#clearRefusal();
    try {
      const result = await this.provider.print(chosen.map(({ id }) => ({ zoneId: id, ...tables })));
      if (result === "printed") this.printed = true;
      else this.error = t(`table_codes.${result}`);
      // A list that cannot be read again stays as it was.
      if (result !== "no_address") await this.#readCodes().catch(() => {});
    } catch (error) {
      this.#refuse(error);
    } finally {
      this.busy = false;
    }
  }

  async #replace() {
    this.busy = true;
    this.#clearRefusal();
    try {
      await this.provider.replace(this.#chosen.map(({ id }) => id));
      this.#replaced = this.#choice;
      this.renderRoot.querySelector("wt-dialog")?.closeAfter("saved");
    } catch (error) {
      this.#refuse(error);
      // A list that cannot be read again stays as it was.
      if (codeOf(error) === "table.not_found") await this.#readCodes().catch(() => {});
    } finally {
      this.busy = false;
    }
  }

  get #choice(): CarriedPaper {
    return { use: this.use, zoneId: this.zoneId, tables: this.picked && [...this.picked] };
  }

  async #signIn(continuation: DashboardPermissionContinuation, permission: string) {
    this.busy = true;
    const outcome = await signInInPlace(continuation, permission, {
      key: CARRIED_PAPER,
      value: this.#choice,
    });
    if (outcome === "signed-in") this.#clearRefusal();
    this.busy = false;
    if (this.isConnected) continuation.takeHandOver(CARRIED_PAPER);
  }

  #press() {
    if (this.busy) return;
    const { permissionContinuation, refused } = this;
    if (permissionContinuation && refused) void this.#signIn(permissionContinuation, refused);
    else if (this.#chosen.length) void (this.#replacing ? this.#replace() : this.#print());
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
            this.#clearRefusal();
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

  #action(count: number) {
    if (this.refused) return t("permission_sign_in.heading");
    if (count === 0) return t(`table_codes.${this.use}_title`);
    return countOf(`table_codes.${this.use}_count`, count);
  }

  override render() {
    const count = this.#chosen.length;
    // Signing in neither prints nor replaces, so it needs no count.
    const ready = !!count || !!this.refused;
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
          variant=${!ready ? "secondary" : this.#replacing && !this.refused ? "danger" : "primary"}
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
    "dashboard-table-codes-paper-dialog": TableCodesPaperDialog;
  }
}
