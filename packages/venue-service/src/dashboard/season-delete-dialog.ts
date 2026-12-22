import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { currentLocale, isUnreachableReadError } from "@waitron/dashboard-kit";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-delete-dialog.js";
import type { Season } from "../season-rules.js";
import type { OpeningHoursApi, SeasonDeleteImpact } from "./opening-hours-client.js";
import type { SeasonChip } from "./season-chips.js";
import { draftOf, seasonReceivers } from "./season-draft.js";
import { format, formatMonthDay } from "./hours-view.js";
import { listOf } from "./painter-labels.js";
import { seasonRefusalText } from "./season-refusal.js";
import { clockChangeConflictText } from "./clock-change-conflict.js";
import { refusalOf } from "./refusal.js";
import { namedDeleteCopy } from "./service-delete-copy.js";
import { t } from "./strings.js";

@customElement("season-delete-dialog")
export class SeasonDeleteDialog extends LitElement {
  static override styles = [
    baseStyles,
    css`
      p {
        margin: 0;
      }
      p + p {
        margin-block-start: var(--wt-space-3);
      }
      .muted {
        margin-block-end: var(--wt-space-3);
        color: var(--wt-color-text-muted);
      }
    `,
  ];
  @property({ attribute: false }) api!: Pick<
    OpeningHoursApi,
    "readOpeningHours" | "readSeasonDeleteImpact" | "saveSeasons"
  >;
  @property({ attribute: false }) season!: SeasonChip;
  @property({ attribute: false }) seasons: readonly Season[] = [];
  @property({ type: Number }) clockRevision = 0;
  @state() private impact?: SeasonDeleteImpact;
  @state() private loading = true;
  @state() private busy = false;
  @state() private error = "";
  @state() private refreshedReceivers?: string[];
  private refreshNeeded = false;
  private unreachable = false;
  private revision = 0;

  protected override firstUpdated() {
    this.revision = this.clockRevision;
    void this.readImpact();
  }

  private receiversOf(seasons: readonly Season[]) {
    const stored = draftOf(seasons).rows;
    const season = stored.find((row) => row.id === this.season.id);
    return season ? seasonReceivers(season, stored) : [];
  }

  private async readImpact(refresh = false) {
    this.refreshNeeded = refresh;
    this.loading = true;
    this.impact = undefined;
    try {
      if (refresh) {
        const model = await this.api.readOpeningHours();
        if (!this.isConnected) return;
        this.refreshNeeded = false;
        this.revision = model.clockRevision;
        this.refreshedReceivers = this.receiversOf(model.seasons);
      }
      this.impact = await this.api.readSeasonDeleteImpact(this.season.id);
    } catch (error) {
      this.unreachable = isUnreachableReadError(error);
    } finally {
      this.loading = false;
    }
  }

  private close(type: "season-cancel" | "season-deleted" | "season-delete-missing") {
    this.dispatchEvent(
      new CustomEvent(type, {
        detail: { message: this.error },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private async confirm() {
    if (this.loading || this.busy || !this.isConnected) return;
    this.busy = true;
    this.error = "";
    try {
      await this.api.saveSeasons({ save: [], delete: [this.season.id] }, this.revision);
    } catch (error) {
      if (!this.isConnected) return;
      const refusal = refusalOf(error);
      if (refusal.code === "hours.clock_changed") {
        this.error = t("season.delete_clock_changed");
        void this.readImpact(true);
      } else {
        this.error = clockChangeConflictText(refusal) ?? seasonRefusalText(refusal);
      }
      if (refusal.code === "season.not_found") this.close("season-delete-missing");
      return;
    } finally {
      this.busy = false;
    }
    if (this.isConnected) this.close("season-deleted");
  }

  private losses() {
    if (!this.impact)
      return this.unreachable && !this.loading ? t("season.delete_loses_unknown") : nothing;
    const { departments } = this.impact;
    const name = this.season.name;
    if (!departments.length) return format("season.delete_loses_none", { name });
    return html`<strong>${format("season.delete_loses", { name })}</strong> ${departments
        .map(({ name }, index) =>
          format(index ? "season.delete_and_for" : "season.delete_for", { name }),
        )
        .join(", ")}.`;
  }

  override render() {
    const { name, startsOn, lastDay } = this.season;
    const receivers = this.refreshedReceivers ?? this.receiversOf(this.seasons);
    return html`<wt-delete-dialog
      .open=${true}
      .impact=${{ target: { id: this.season.id, name }, refusals: [], ends: [], removes: [] }}
      .copy=${namedDeleteCopy(format("season.delete_heading", { name }))}
      .loading=${this.loading}
      .readError=${this.loading || this.impact ? "" : this.unreachable ? readStateCopy(currentLocale()).unreachable : t("season.delete_loses_unknown")}
      .readUnreachable=${this.unreachable}
      .readErrorKeepsImpact=${true}
      .submitting=${this.busy}
      .actionError=${this.error}
      @wt-delete-confirm=${(event: Event) => {
        event.stopPropagation();
        void this.confirm();
      }}
      @wt-delete-retry=${(event: Event) => {
        event.stopPropagation();
        void this.readImpact(this.refreshNeeded);
      }}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.close("season-cancel");
      }}
    >
      ${
        receivers.length
          ? html`<p>
              ${format("season.delete_days", {
                name,
                from: formatMonthDay(startsOn),
                to: formatMonthDay(lastDay),
                previous: listOf(receivers),
              })}
            </p>`
          : nothing
      }
      <p role="status" data-test="delete-impact">${this.losses()}</p>
      <p class="muted">${format("season.delete_special", { name })}</p>
    </wt-delete-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "season-delete-dialog": SeasonDeleteDialog;
  }
}
