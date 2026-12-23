import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, draftScopeFor, saveActionState, type LeaveReason } from "@waitron/ui";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-card.js";
import "@waitron/ui/src/components/wt-segmented-control.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { currentLocale } from "@waitron/dashboard-kit";
import { firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { venueReadPanel } from "./venue-departments-shell.js";
import type { TableOrderingArea, VenueServiceApi } from "./client.js";
import { t } from "./strings.js";
import { printTableCodes } from "./table-codes-print.js";
import "./table-codes-replace.js";

type Modes = Map<string, TableOrderingArea["mode"]>;

@customElement("dashboard-table-codes")
export class TableCodesDialog extends LitElement {
  static override styles = [
    baseStyles,
    FirstListRead.styles,
    firstReadNoticeStyles,
    FirstListRead.insideCardStyles,
    emptyReadMessageStyles,
    css`
      .row {
        display: flex;
        align-items: center;
        gap: var(--wt-space-3);
        flex-wrap: wrap;
        padding-block: var(--wt-space-3);
      }
      wt-modal {
        --wt-modal-medium-height: fit-content;
      }
      .area {
        margin-inline: calc(-1 * var(--wt-space-4));
        padding-inline: var(--wt-space-4);
        border-top: 1px solid var(--wt-color-border);
      }
      .area:last-child {
        padding-bottom: 0;
      }
      .name {
        flex: 1 1 calc(var(--wt-space-6) * 4);
        overflow-wrap: anywhere;
      }
      wt-segmented-control {
        max-width: 100%;
        min-width: 0;
      }
      small {
        display: block;
        color: var(--wt-color-text-muted);
      }
      .heading {
        font-weight: var(--wt-font-weight-bold);
        color: var(--wt-color-text-muted);
        margin-bottom: var(--wt-space-3);
      }
      wt-card {
        display: block;
        margin-block: var(--wt-space-4);
      }
    `,
  ];
  @property({ attribute: false }) api!: VenueServiceApi;
  @state() private areas: TableOrderingArea[] = [];
  @state() private modes: Modes = new Map();
  @state() private error = "";
  @state() private action?: "save" | { print: string };
  private get busy() {
    return !!this.action;
  }
  @state() private failure: { error: unknown } | null = null;
  private readonly firstRead = new FirstListRead(this, () => !this.draft && !this.failure, {
    locale: currentLocale,
  });
  @state() private closed = false;
  private saved: Modes = new Map();
  private draft?: ReturnType<typeof draftScopeFor<Modes>>;

  override connectedCallback() {
    super.connectedCallback();
    void this.load();
  }
  private readonly load = async () => {
    this.failure = null;
    try {
      const areas = await this.api.tableOrderingAreas();
      if (!this.isConnected) return;
      this.areas = areas;
      this.saved = new Map(areas.map((a) => [a.id, a.mode]));
      this.modes = new Map(this.saved);
      this.draft = draftScopeFor<Modes>(this, {
        id: this,
        current: () => this.modes,
        snapshot: (v) => new Map(v),
        equal: (a, b) => areas.every(({ id }) => a.get(id) === b.get(id)),
        restore: (v) => {
          this.modes = new Map(v);
        },
      });
    } catch (error) {
      this.failure = { error };
    }
  };
  override disconnectedCallback() {
    this.draft?.scope.dispose();
    super.disconnectedCallback();
  }
  private async run(pending: NonNullable<TableCodesDialog["action"]>, action: () => Promise<void>) {
    this.action = pending;
    this.error = "";
    try {
      await action();
    } catch {
      this.error = t("menu.save_error");
    } finally {
      this.action = undefined;
    }
  }
  private readonly beforeClose = async (reason: LeaveReason) => {
    if (this.busy) return false;
    if (!this.draft?.coordinator) return true;
    return (
      (await this.draft.coordinator.request({
        reason,
        scopes: [this.draft.scope.id],
        proceed() {},
      })) === "proceeded"
    );
  };
  private save() {
    if (!this.draft || this.busy || saveActionState(this.draft.scope).unchanged) return;
    void this.run("save", async () => {
      for (const [id, mode] of this.modes) {
        if (this.saved.get(id) === mode) continue;
        await this.api.saveTableOrdering(id, mode);
        this.saved.set(id, mode);
        this.draft!.scope.commit(this.saved);
      }
      this.renderRoot.querySelector("wt-modal")?.closeAfter("saved");
    });
  }
  override render() {
    if (this.closed) return nothing;
    const save = saveActionState(this.draft?.scope);
    return html`<wt-modal
      open
      size="standard"
      height="medium"
      .heading=${t("table_codes.title")}
      .dismissible=${!this.busy}
      .beforeClose=${this.beforeClose}
      @wt-close=${() => {
        this.closed = true;
      }}
    >
      <wt-card raised>
        <div class="heading">${t("table_codes.guests")}</div>
        ${this.failure ? venueReadPanel(this.failure, this.load) : !this.draft ? this.firstRead.render() : !this.areas.length ? emptyReadMessage(t("table_codes.empty")) : nothing}
        ${this.areas.length ? html`<p>${t("table_codes.reset")}</p>` : nothing}
        ${this.areas.map(
          ({ id, name, tablePayFirst }) =>
            html`<div class="row area">
              <div class="name">
                <strong>${name}</strong
                >${tablePayFirst ? html`<small>${t("venue.table_pay_first")}</small>` : nothing}
              </div>
              ${
                tablePayFirst
                  ? t("table_codes.off")
                  : html` <wt-segmented-control
                      hide-label
                      .label=${name}
                      .value=${this.modes.get(id)}
                      .disabled=${this.busy}
                      .options=${[
                        { value: "off", label: t("table_codes.off") },
                        { value: "once_seated", label: t("table_codes.seated") },
                      ]}
                      @wt-change=${(e: CustomEvent<{ value: TableOrderingArea["mode"] }>) => {
                        this.error = "";
                        this.modes = new Map(this.modes).set(id, e.detail.value);
                        this.draft!.scope.changed();
                      }}
                    ></wt-segmented-control>`
              }
              <wt-button
                variant="secondary"
                aria-label=${t("table_codes.print") + " " + name}
                ?loading=${typeof this.action === "object" && this.action.print === id}
                ?disabled=${this.busy}
                @click=${() =>
                  void this.run({ print: id }, async () => {
                    const result = await printTableCodes(this.api, id);
                    if (result !== true) this.error = result;
                  })}
                >${t("table_codes.print")}</wt-button
              >
            </div>`,
        )}
      </wt-card>
      <strong>${t("table_codes.misuse")}</strong>
      <div class="row">
        <span class="name">${t("table_codes.replaces")}</span>
        <dashboard-replace-table-codes
          .api=${this.api}
          .disabled=${this.busy || !this.areas.length}
        ></dashboard-replace-table-codes>
      </div>
      <wt-form-actions slot="footer" .error=${this.error}>
        <wt-button
          slot="cancel"
          variant="secondary"
          ?disabled=${this.busy}
          @click=${() => void this.renderRoot.querySelector("wt-modal")!.requestClose("cancel")}
          >${t("menu.cancel")}</wt-button
        >
        <wt-button
          variant=${save.variant}
          ?loading=${this.action === "save"}
          ?disabled=${!this.draft || this.busy || save.unchanged}
          @click=${this.save}
          >${t("menu.save")}</wt-button
        >
      </wt-form-actions></wt-modal
    >`;
  }
}
