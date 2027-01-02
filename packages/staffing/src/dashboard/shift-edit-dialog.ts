import { assignmentQuestion, confirmAssignment } from "./rota-conflicts.js";
import { compareNamedLabels } from "@waitron/shared";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import {
  baseStyles,
  draftScopeFor,
  saveActionState,
  EMPTY_REQUIRED,
  FormFeedback,
  submitOnEnter,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
} from "@waitron/ui";
import { contractsText } from "@waitron/workforce/dashboard/contracts-text";
import { hoursText } from "@waitron/workforce/hours-strings";
import { codeMessage, codeOf, currentLocale } from "@waitron/dashboard-kit";
import { areaOptions } from "./area-options.js";
import { areaKey, blockSpan, shiftWork, type ShiftWork } from "../slots.js";
import type { RotaWeek } from "../staffing-types.js";
import type { StaffingApi } from "./client.js";
import { slotInstants } from "./rota-model.js";
import { dateLabel } from "./format.js";
import { dailyBreaches, warnings } from "./rota-cards.js";
import { shiftBreaches } from "./rota-warnings.js";
import type { RosterBreach } from "@waitron/workforce/roster-validation";
import { wallTime } from "./rota-format.js";
import { t } from "./strings.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-delete-dialog.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";

import { shiftWorkFields, shiftWorkStyles } from "./shift-work-fields.js";

type Draft = ShiftWork & {
  personId: string;
  area: string;
  staffRoleId: string;
  startsAt: string;
  endsAt: string;
};
const fields = ["personId", "area", "staffRoleId", "startsAt", "endsAt"] as const;
type Field = (typeof fields)[number];
const copy = (draft: Draft): Draft => ({ ...draft });
const same = (a: Draft, b: Draft) =>
  fields.every((k) => a[k] === b[k]) &&
  (a.setupMinutes ?? 0) === (b.setupMinutes ?? 0) &&
  (a.cleanupMinutes ?? 0) === (b.cleanupMinutes ?? 0) &&
  (a.setupNote?.trim() ?? "") === (b.setupNote?.trim() ?? "") &&
  (a.cleanupNote?.trim() ?? "") === (b.cleanupNote?.trim() ?? "");
const empty = (): Draft => ({ personId: "", area: "", staffRoleId: "", startsAt: "", endsAt: "" });
@customElement("rota-shift-dialog")
export class ShiftEditDialog extends LitElement {
  static override styles = [
    baseStyles,
    shiftWorkStyles,
    css`
      .danger {
        color: var(--wt-color-danger);
      }
      .warning {
        color: var(--wt-color-warning);
      }
      .form {
        display: grid;
        gap: var(--wt-space-4);
        padding-block: var(--wt-space-3);
      }
    `,
  ];
  @property({ type: Boolean }) open = false;
  @property({ attribute: false }) api!: StaffingApi;
  @property({ attribute: false }) week!: RotaWeek;
  @property({ attribute: false }) breaches: RosterBreach[] = [];
  @property() shiftId?: string;
  @property() businessDay = "";
  @property() personId = "";
  @property() area = "";
  @property() staffRoleId = "";
  @state() private draft: Draft = empty();
  @state() private busy = false;
  get submitting() {
    return this.open && this.busy;
  }
  get hasEdits() {
    return this.open && !same(this.draft, this.baseline);
  }
  readonly #feedback = new FormFeedback(this);
  @state() private reloading = false;
  @state() private conflict?: "save" | "delete" | "gone" | "published";
  @state() private refusal?: { code: string; field?: string };
  @state() private confirmation?: "delete" | "save";
  @state() private deleteError = "";
  private identity?: object;
  private subject = "";
  private baseline: Draft = empty();
  /** As the window opened it; `week` can be refreshed underneath. */
  private revision = "";
  private scope?: DraftScope<Draft>;
  private leave?: LeaveCoordinator;
  override connectedCallback() {
    super.connectedCallback();
    this.requestUpdate();
  }
  override disconnectedCallback() {
    this.scope?.dispose();
    this.scope = undefined;
    this.leave = undefined;
    super.disconnectedCallback();
  }
  override willUpdate() {
    if (!this.open) {
      this.scope?.dispose();
      this.scope = undefined;
      this.identity = undefined;
      this.busy = this.reloading = false;
      return;
    }
    const subject = `${this.week.week}:${this.shiftId ?? `${this.businessDay}:${this.personId}:${this.area}:${this.staffRoleId}`}`;
    if (!this.identity || this.subject !== subject) {
      this.scope?.dispose();
      this.scope = undefined;
      this.identity = {};
      this.subject = subject;
      this.busy = this.reloading = false;
      this.confirmation = undefined;
      this.deleteError = "";
      this.load();
    }
    if (this.confirmation === "save" && !this.conflictWords()) void this.answerQuestion(false);
    if (this.isConnected && !this.scope) {
      const { scope, coordinator } = draftScopeFor(this, {
        id: this.identity,
        current: () => copy(this.draft),
        snapshot: copy,
        equal: same,
        restore: (v) => {
          this.draft = copy(v);
        },
      });
      this.scope = scope;
      this.leave = coordinator;
      scope.commit(this.baseline);
    }
  }
  private load() {
    const shift = this.week.shifts.find((s) => s.shiftId === this.shiftId);
    this.draft = shift
      ? {
          ...shiftWork(shift),
          personId: shift.personId,
          area: shift.area ? areaKey(shift.area) : "",
          staffRoleId: shift.staffRoleId ?? "",
          startsAt: wallTime(shift.startsAt, shift.startsOffsetMinutes),
          endsAt: wallTime(shift.endsAt, shift.endsOffsetMinutes),
        }
      : {
          ...empty(),
          personId: this.personId,
          area: this.area,
          staffRoleId: this.staffRoleId,
        };
    this.baseline = copy(this.draft);
    this.revision = shift?.revision ?? "";
    this.#feedback.reset();
    this.refusal = undefined;
    this.conflict = undefined;
  }
  private ownError(field: Field): string {
    if (!this.draft[field]) return EMPTY_REQUIRED;
    if (
      field === "area" &&
      !this.week.areas.some((a) => a.active && areaKey(a.area) === this.draft.area)
    )
      return t("staffing.shift.invalid_area");
    if (field === "personId" && !this.week.people.some((p) => p.personId === this.draft.personId))
      return t("staffing.shift.invalid_personId");
    if (
      field === "staffRoleId" &&
      !this.week.staffRoles.some(
        (r) =>
          r.id === this.draft.staffRoleId &&
          (!r.hidden || (this.shiftId && r.id === this.baseline.staffRoleId)),
      )
    )
      return t("staffing.shift.invalid_staffRoleId");
    if (
      (field === "startsAt" || field === "endsAt") &&
      !/^([01]\d|2[0-3]):(00|15|30|45)$/.test(this.draft[field])
    )
      return t(`staffing.shift.invalid_${field}`);
    if (field === "endsAt" && this.draft.startsAt && this.draft.endsAt) {
      const shift = this.week.shifts.find((s) => s.shiftId === this.shiftId);
      const day = shift?.businessDay ?? this.businessDay;
      const cutover =
        this.week.days.find((d) => d.businessDay === day)?.cutover ?? this.week.days[0]!.cutover;
      const span = blockSpan(this.draft, cutover);
      if (span.end <= span.start) return t("staffing.shift.invalid_endsAt");
    }
    return "";
  }
  private workTooLong() {
    const minutes = (this.draft.setupMinutes ?? 0) + (this.draft.cleanupMinutes ?? 0);
    if (!minutes || this.ownError("startsAt") || this.ownError("endsAt")) return false;
    const businessDay =
      this.week.shifts.find((s) => s.shiftId === this.shiftId)?.businessDay ?? this.businessDay;
    if (!this.week.days.some((day) => day.businessDay === businessDay)) return false;
    const at = slotInstants(this.week, { ...this.draft, businessDay });
    return !!at && minutes * 60_000 > at.end.getTime() - at.start.getTime();
  }
  private fieldError(field: Field): string {
    if (this.refusal?.field === field) return t(`staffing.shift.invalid_${field}`);
    return this.#feedback.attempted ? this.ownError(field) : "";
  }
  private bottom(): string {
    const refusal = this.refusal;
    if (!refusal || fields.some((field) => field === refusal.field)) return this.conflictText();
    return codeMessage(refusal.code);
  }
  private conflictText(): string {
    if (!this.conflict) return "";
    if (this.conflict === "gone") return t("staffing.rota.shift_unavailable");
    const refused = t(
      this.conflict === "published"
        ? "staffing.rota.already_published"
        : this.conflict === "delete"
          ? "staffing.shift.delete_changed"
          : "staffing.shift.changed",
    );
    return !this.hasEdits ? refused : `${refused} ${t("staffing.shift.changes_kept")}`;
  }
  private async offersReload(code: string, action: "save" | "delete"): Promise<boolean> {
    if (code === "shift.not_found") this.conflict = "gone";
    else if (this.shiftId && code === "roster.not_draft") this.conflict = "published";
    else if (code === "shift.changed") this.conflict = action;
    else return false;
    const identity = this.identity;
    this.confirmation = undefined;
    this.busy = false;
    await this.updateComplete;
    if (this.open && identity === this.identity)
      this.shadowRoot!.querySelector<HTMLElement>(
        action === "save" && this.conflict !== "gone" ? "[data-test=save]" : "[data-reload]",
      )?.focus();
    return true;
  }
  private change(field: Field, value: string) {
    this.draft = { ...this.draft, [field]: value };
    if (this.refusal?.field === field) this.refusal = undefined;
    this.scope?.changed();
  }
  private changesAssignment() {
    return ["personId", "startsAt", "endsAt"].some(
      (k) => this.draft[k as Field] !== this.baseline[k as Field],
    );
  }
  private conflictWords() {
    const businessDay =
      this.week.shifts.find((s) => s.shiftId === this.shiftId)?.businessDay ?? this.businessDay;
    const cutover =
      this.week.days.find((d) => d.businessDay === businessDay)?.cutover ??
      this.week.days[0]!.cutover;
    return assignmentQuestion(
      this.week,
      this.draft.personId,
      {
        ...this.draft,
        area: this.week.areas.find((a) => areaKey(a.area) === this.draft.area)?.area ?? null,
        businessDay,
        shiftId: this.shiftId,
        ...blockSpan(this.draft, cutover),
      },
      this.hasSwap(),
    );
  }
  private async answerQuestion(accepted: boolean) {
    const identity = this.identity;
    this.confirmation = undefined;
    if (accepted) await this.save(true);
    await this.updateComplete;
    if (this.open && identity === this.identity)
      this.shadowRoot!.querySelector<HTMLElement>(
        accepted && this.conflict === "gone" && !this.refusal
          ? "[data-reload]"
          : "[data-test=save]",
      )?.focus();
  }
  private hasSwap(): boolean {
    return this.week.openSwaps.some(
      (s) => s.fromShiftId === this.shiftId || s.toShiftId === this.shiftId,
    );
  }
  private emit(name: string) {
    this.dispatchEvent(new CustomEvent(name, { bubbles: true, composed: true }));
  }
  private readonly beforeClose = async (reason: LeaveReason): Promise<boolean> => {
    if (this.busy || this.confirmation) return false;
    const identity = this.identity;
    const outcome =
      this.scope && this.leave
        ? await this.leave.request({ scopes: [this.scope.id], reason, proceed() {} })
        : "proceeded";
    return this.isConnected && identity === this.identity && outcome === "proceeded";
  };
  private async save(confirmed = false) {
    if (
      !this.open ||
      !this.isConnected ||
      this.busy ||
      this.confirmation ||
      saveActionState(this.scope).unchanged
    )
      return;
    this.#feedback.press();
    this.refusal = undefined;
    if (fields.some((f) => this.ownError(f)) || this.workTooLong()) {
      await this.#feedback.focus(this.shadowRoot!);
      return;
    }
    if (!confirmed && this.changesAssignment() && this.conflictWords()) {
      this.confirmation = "save";
      return;
    }
    const submitted = copy(this.draft),
      identity = this.identity;
    const area = this.week.areas.find((a) => areaKey(a.area) === submitted.area)!.area;
    const input = {
      ...shiftWork(submitted),
      ...(submitted.setupMinutes === 0 && { setupNote: "" }),
      ...(submitted.cleanupMinutes === 0 && { cleanupNote: "" }),
      personId: submitted.personId,
      area,
      staffRoleId: submitted.staffRoleId,
      startsAt: submitted.startsAt,
      endsAt: submitted.endsAt,
    };
    this.busy = true;
    try {
      if (this.shiftId) await this.api.updateRotaShift(this.shiftId, this.revision, input);
      else
        await this.api.addRotaShift({
          ...input,
          week: this.week.week,
          businessDay: this.businessDay,
        });
      if (identity !== this.identity) return;
      this.scope?.commit(submitted);
      this.open = false;
      this.emit("shift-saved");
    } catch (error) {
      if (identity !== this.identity) return;
      const code = codeOf(error);
      if (await this.offersReload(code, "save")) return;
      const params = (error as { params?: { field?: string; staffRoleId?: string; area?: string } })
        .params;
      const field =
        params?.field ??
        (code === "staff_role.not_found" && params?.staffRoleId
          ? "staffRoleId"
          : code === "staffing_area.not_found" && params?.area
            ? "area"
            : undefined);
      this.refusal = { code, field };
    } finally {
      if (identity === this.identity) this.busy = false;
    }
  }
  private async deleteShift() {
    if (this.busy || !this.shiftId || !this.open || !this.isConnected) return;
    const identity = this.identity;
    this.busy = true;
    this.refusal = undefined;
    this.deleteError = "";
    try {
      await this.api.removeRotaShift(this.shiftId, this.revision);
      if (identity !== this.identity) return;
      this.open = false;
      this.emit("shift-saved");
    } catch (error) {
      if (identity !== this.identity) return;
      const code = codeOf(error);
      if (!(await this.offersReload(code, "delete"))) this.deleteError = codeMessage(code);
    } finally {
      if (identity === this.identity) this.busy = false;
    }
  }
  private async reload() {
    const identity = this.identity;
    const before = this.week;
    this.busy = this.reloading = true;
    this.refusal = undefined;
    try {
      const week = await this.api.readRota(before.week);
      if (identity !== this.identity) return;
      if (this.week === before) this.week = week;
      this.load();
      this.scope?.commit(this.baseline);
      this.dispatchEvent(new CustomEvent("shift-reload", { detail: this.week }));
      await this.updateComplete;
      if (this.open && identity === this.identity)
        this.shadowRoot!.querySelector("wt-modal")!.focusHeading();
    } catch (error) {
      if (identity === this.identity) this.refusal = { code: codeOf(error) };
    } finally {
      if (identity === this.identity) this.busy = this.reloading = false;
    }
  }
  private renderDeleteConfirmation() {
    return html`<wt-delete-dialog
      open
      .impact=${{ target: { id: this.shiftId!, name: "" }, ends: [], removes: [], refusals: [] }}
      .copy=${{
        heading: t("staffing.shift.delete_question"),
        summary: () => ({
          sentence: "",
          paragraphs: this.hasSwap() ? [t("staffing.shift.swap_delete")] : [],
          ends: [],
          irreversible: t("staffing.shift.delete_irreversible"),
        }),
        ends: "",
        refusals: "",
        cancel: t("staffing.role.cancel"),
        confirm: t("staffing.grid.delete"),
        retry: "",
        loading: "",
        refusal: () => "",
      }}
      .dismissible=${!this.busy}
      .submitting=${this.busy}
      .actionError=${this.deleteError}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.confirmation = undefined;
        this.deleteError = "";
      }}
      @wt-delete-confirm=${(event: Event) => {
        event.stopPropagation();
        void this.deleteShift();
      }}
    ></wt-delete-dialog>`;
  }
  override render(): unknown {
    if (!this.open) return nothing;
    const identity = this.identity;
    const shift = this.week.shifts.find((s) => s.shiftId === this.shiftId);
    const action = saveActionState(this.scope);
    const tooLong = this.#feedback.attempted && this.workTooLong();
    const disabled =
      tooLong ||
      action.unchanged ||
      this.busy ||
      !!this.confirmation ||
      (this.#feedback.attempted && fields.some((f) => !!this.ownError(f)));
    const choices: Record<
      "personId" | "area" | "staffRoleId",
      { value: string; label: string; disabled?: boolean }[]
    > = {
      personId: this.week.people.map((p) => ({ value: p.personId, label: p.name })),
      area: areaOptions(this.week.areas.filter((a) => a.active)),
      staffRoleId: this.week.staffRoles
        .filter((r) => !r.hidden || (this.shiftId && r.id === this.baseline.staffRoleId))
        .sort((a, b) => compareNamedLabels(a, b, currentLocale()))
        .map((r) => ({ value: r.id, label: r.name, disabled: r.hidden === true })),
    };
    return keyed(
      identity,
      html`<wt-modal
          open
          size="compact"
          heading=${shift ? `${t("staffing.shift.edit")}, ${dateLabel(shift.businessDay)}` : t("staffing.shift.add")}
          .dismissible=${!this.busy && !this.confirmation}
          .beforeClose=${this.beforeClose}
          @wt-close=${(e: Event) => {
            e.stopPropagation();
            if (identity === this.identity) {
              this.open = false;
              this.emit("shift-close");
            }
          }}
          @keydown=${(e: KeyboardEvent) => submitOnEnter(e, this.shadowRoot!.querySelector("[data-test=save]"))}
        >
          <div class="form">
            ${(["personId", "area", "staffRoleId"] as const).map(
              (f) =>
                html`<wt-combobox
                  required
                  name=${f}
                  ?preserve-order=${f === "staffRoleId"}
                  label=${t(`staffing.shift.${f}`)}
                  .value=${this.draft[f]}
                  .options=${choices[f]}
                  .error=${this.fieldError(f)}
                  ?disabled=${this.busy || !!this.confirmation}
                  @wt-change=${(e: CustomEvent<{ value: string }>) => {
                    e.stopPropagation();
                    this.change(f, e.detail.value);
                  }}
                ></wt-combobox>`,
            )}
            ${(["startsAt", "endsAt"] as const).map(
              (f) =>
                html`<wt-input
                  type="time"
                  .badInputMessage=${hoursText(currentLocale(), "attendance.time_required")}
                  .step=${900}
                  required
                  name=${f}
                  label=${t(`staffing.shift.${f}`)}
                  .value=${this.draft[f]}
                  .error=${this.fieldError(f)}
                  ?disabled=${this.busy || !!this.confirmation}
                  @wt-change=${(e: CustomEvent<{ value: string }>) => {
                    e.stopPropagation();
                    this.change(f, e.detail.value);
                  }}
                ></wt-input>`,
            )}
            ${shiftWorkFields(
              this.draft,
              this.busy || !!this.confirmation,
              (patch) => {
                this.draft = { ...this.draft, ...patch };
                this.scope?.changed();
              },
              undefined,
              tooLong,
            )}
            ${shift ? warnings(this.week, [...shiftBreaches(this.breaches, shift.shiftId), ...dailyBreaches(this.breaches, shift.personId, shift.businessDay)]) : nothing}
          </div>
          <wt-form-actions slot="footer" .error=${this.bottom()}>
            <wt-button
              slot="cancel"
              variant="secondary"
              ?disabled=${this.busy || !!this.confirmation}
              @click=${() => void this.shadowRoot!.querySelector("wt-modal")!.requestClose("cancel")}
              >${t("staffing.role.cancel")}</wt-button
            >
            ${
              this.shiftId
                ? html`<wt-button
                    slot="cancel"
                    variant="danger"
                    data-test="delete"
                    ?disabled=${this.busy || !!this.confirmation}
                    @click=${() => {
                      this.confirmation = "delete";
                    }}
                    >${t("staffing.grid.delete")}</wt-button
                  >`
                : nothing
            }
            ${
              this.conflict
                ? html`<wt-button
                    data-reload
                    slot="cancel"
                    variant="secondary"
                    ?loading=${this.reloading}
                    ?disabled=${!this.reloading && (this.busy || !!this.confirmation)}
                    @click=${() => void this.reload()}
                    >${contractsText("reload")}</wt-button
                  >`
                : nothing
            }
            <wt-button
              data-test="save"
              .variant=${action.variant}
              ?disabled=${disabled}
              @click=${() => void this.save()}
              >${t("staffing.role.save")}</wt-button
            >
          </wt-form-actions>
        </wt-modal>
        ${
          this.confirmation === "save"
            ? confirmAssignment(
                this.conflictWords()!,
                false,
                () => void this.answerQuestion(false),
                () => void this.answerQuestion(true),
              )
            : nothing
        }
        ${this.confirmation === "delete" ? this.renderDeleteConfirmation() : nothing}`,
    );
  }
}
