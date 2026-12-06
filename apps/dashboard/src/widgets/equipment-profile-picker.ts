import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  baseStyles,
  draftScopeFor,
  saveActionState,
  tickListRows,
  tickListStyles,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
  type WtDialog,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-icon.js";
import { isSharedDisplay } from "../device-profile-types.js";
import type { DashboardApi } from "../api/client.js";
import { codeOf, codeMessage } from "../i18n/codes.js";
import { fill, t } from "../i18n/t.js";

export interface EquipmentProfileAssignment {
  name: string;
  kind: "reader" | "receipt" | "office";
  selectEligible?: boolean;
  load(): Promise<{ id: string; name: string; eligible: boolean }[]>;
  save(profileIds: string[]): Promise<void>;
}

type PrinterProfiles = Pick<DashboardApi, "listDeviceProfiles" | "assignPrinterProfiles">;

export function printerProfileAssignment(
  api: PrinterProfiles,
  id: string,
  name: string,
  kind: "receipt" | "office",
): EquipmentProfileAssignment {
  return {
    name,
    kind,
    load: async () =>
      (await api.listDeviceProfiles())
        .filter(({ formFactor }) => !isSharedDisplay(formFactor))
        .map(({ id, name }) => ({ id, name, eligible: true })),
    save: (profileIds) => api.assignPrinterProfiles(id, profileIds),
  };
}

@customElement("dashboard-equipment-profile-picker")
export class EquipmentProfilePicker extends LitElement {
  static override styles = [
    baseStyles,
    tickListStyles,
    css`
      .hint {
        display: block;
        color: var(--wt-color-text-muted);
      }
      .paired-tick {
        width: var(--wt-space-5);
        height: var(--wt-space-5);
        color: var(--wt-color-success);
      }
      .later {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-md);
      }
    `,
  ];

  @property({ attribute: false }) assignment!: EquipmentProfileAssignment;
  @state() private choices?: Awaited<ReturnType<EquipmentProfileAssignment["load"]>>;
  @state() private selected: string[] = [];
  @state() private busy = false;
  @state() private error: string | null = null;
  #scope?: DraftScope<string[]>;
  #leave?: LeaveCoordinator;

  override firstUpdated(): void {
    void this.#load();
  }

  override disconnectedCallback(): void {
    this.#scope?.dispose();
    super.disconnectedCallback();
  }

  async #load(): Promise<void> {
    this.error = null;
    try {
      const choices = await this.assignment.load();
      if (!this.isConnected) return;
      this.choices = choices;
      this.selected = this.assignment.selectEligible
        ? choices
            .filter(({ eligible }) => eligible)
            .map(({ id }) => id)
            .sort()
        : [];
      ({ scope: this.#scope, coordinator: this.#leave } = draftScopeFor(this, {
        id: this,
        snapshot: (ids) => [...ids],
        equal: (a, b) => a.length === b.length && a.every((id, index) => id === b[index]),
        current: () => this.selected,
        restore: (ids) => {
          this.selected = ids;
        },
      }));
    } catch (error) {
      this.error = codeOf(error);
    }
  }

  get #loading(): boolean {
    return this.choices === undefined && this.error === null;
  }

  readonly #beforeClose = async (reason: LeaveReason) =>
    !this.busy &&
    (!this.#leave ||
      !this.#scope ||
      (await this.#leave.request({ scopes: [this.#scope.id], reason, proceed: () => {} })) ===
        "proceeded");

  #select(selected: ReadonlySet<string>): void {
    this.selected = [...selected].sort();
    this.#scope?.changed();
  }

  /** A reader's step may finish with nothing ticked: the route only adds, so there is nothing to
   * send, and the empty ticks are committed so the unsaved-changes guard does not ask. */
  async #save(addAnother = false): Promise<void> {
    if (
      this.busy ||
      this.#loading ||
      (this.selected.length === 0 && this.assignment.kind !== "reader")
    )
      return;
    this.error = null;
    this.busy = true;
    const submitted = this.selected;
    try {
      if (submitted.length > 0) await this.assignment.save(submitted);
      if (!this.isConnected) return;
      this.#scope?.commit(submitted);
      if (addAnother) this.dispatchEvent(new CustomEvent("equipment-profiles-add-another"));
      this.renderRoot.querySelector<WtDialog>("wt-dialog")!.closeAfter("saved");
    } catch (error) {
      this.error = codeOf(error);
    } finally {
      this.busy = false;
    }
  }

  override render() {
    const { kind, name } = this.assignment;
    const reader = kind === "reader";
    const failed = this.choices === undefined && this.error !== null;
    const loading = this.#loading;
    const retry = html`<wt-button variant="primary" @click=${() => void this.#load()}
      >${t("equipment_profiles.retry")}</wt-button
    >`;
    return html`<wt-dialog
      data-test="equipment-profile-picker"
      heading=${
        reader
          ? fill("equipment_profiles.reader_paired", { name })
          : t("equipment_profiles.printer_heading")
      }
      .open=${true}
      .beforeClose=${this.#beforeClose}
      @wt-close=${() => this.dispatchEvent(new CustomEvent("equipment-profiles-closed"))}
    >
      ${
        reader
          ? html`<wt-icon
                slot="heading-icon"
                class="paired-tick"
                name="check"
                aria-hidden="true"
              ></wt-icon>
              <p>${t("equipment_profiles.reader_heading")}</p>`
          : html`<p>${name}<span class="hint">${t(`equipment_profiles.${kind}`)}</span></p>`
      }
      ${
        this.choices === undefined
          ? this.error === null
            ? html`<p role="status">${t("equipment_profiles.loading")}</p>`
            : nothing
          : this.choices.length === 0
            ? html`<p>${t("equipment_profiles.empty")}</p>`
            : html`<fieldset class="tick-list">
                <legend>${t("device_profiles.title")}</legend>
                ${tickListRows({
                  rows: this.choices.map(({ id, name, eligible }) => ({
                    id,
                    label: name,
                    disabled: !eligible,
                    description: eligible ? undefined : t("equipment_profiles.reader_unavailable"),
                  })),
                  name: "profileIds",
                  inputIdPrefix: "equipment-profile-",
                  disabled: this.busy,
                  getSelected: () => new Set(this.selected),
                  change: (selected) => this.#select(selected),
                })}
              </fieldset>`
      }
      ${reader ? html`<p class="later">${t("equipment_profiles.reader_later")}</p>` : nothing}
      <wt-form-actions slot="footer" .error=${this.error === null ? "" : codeMessage(this.error)}>
        ${
          reader
            ? html`<wt-button
                slot="cancel"
                data-test="add-another-reader"
                ?disabled=${this.busy || loading}
                @click=${() => void this.#save(true)}
                >${t("equipment_profiles.add_another_reader")}</wt-button
              >`
            : html`<wt-button
                slot="cancel"
                data-test="leave-equipment-unassigned"
                ?disabled=${this.busy}
                @click=${() => void this.renderRoot.querySelector<WtDialog>("wt-dialog")!.requestClose("cancel")}
              >
                ${t("equipment_profiles.leave")}
              </wt-button>`
        }
        ${
          failed
            ? retry
            : reader
              ? html`<wt-button
                  data-test="save-equipment-profiles"
                  variant=${loading ? "secondary" : "primary"}
                  ?disabled=${loading}
                  ?loading=${this.busy}
                  @click=${() => void this.#save()}
                  >${t("action.done")}</wt-button
                >`
              : this.#printerSave()
        }
      </wt-form-actions>
    </wt-dialog>`;
  }

  #printerSave() {
    const action = saveActionState(this.#scope, {
      savableAtOpen: this.assignment.selectEligible ?? false,
    });
    return html`<wt-button
      data-test="save-equipment-profiles"
      variant=${this.selected.length === 0 ? "secondary" : action.variant}
      ?disabled=${this.selected.length === 0}
      ?loading=${this.busy}
      @click=${() => void this.#save()}
      >${t("equipment_profiles.save")}</wt-button
    >`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-equipment-profile-picker": EquipmentProfilePicker;
  }
}
