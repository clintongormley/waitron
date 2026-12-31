import { html, nothing, type LitElement } from "lit";
import { formatTimeRange } from "@waitron/shared";
import { draftScopeFor, type LeaveReason } from "@waitron/ui";
import "@waitron/ui/src/components/wt-modal.js";
import { clockAt, stepSpan } from "../day-paint.js";
import { paintStretch, deleteBlock, samePaint, type Paint } from "../paint-model.js";
import { hoursDay, hoursFields, quarterSteps } from "./paint-grid-add-hours.js";
import { format } from "./hours-view.js";
import { t } from "./strings.js";
import { periodPencil, type PaintPot } from "./paint-row.js";

import { inheritedHours, reopenClosure } from "./special-day-hours.js";

export class HoursEdit {
  private draft: Paint;
  private readonly leave;
  constructor(
    private host: LitElement,
    parent: object | undefined,
    readonly target: string,
    readonly key: string,
    readonly original: Paint,
    readonly cutover: string,
    private close: () => void,
    readonly adding = false,
    private special = false,
    private quartersOnly = false,
  ) {
    const steps = adding && quartersOnly ? quarterSteps(cutover, true) : [];
    if (steps[0] && (original.startsAt === cutover || original.endsAt === cutover)) {
      const at = original.startsAt === cutover ? 0 : steps.length - 2;
      this.original = {
        ...original,
        startsAt: clockAt(steps[at]!, cutover),
        endsAt: clockAt(steps[at + 1]!, cutover),
      };
    }
    this.draft = { ...this.original };
    this.leave = draftScopeFor(host, {
      id: {},
      parent,
      current: () => this.draft,
      snapshot: (v) => ({ ...v }),
      equal: (a, b) => samePaint([a], [b]),
      restore: (v) => {
        this.draft = { ...v };
        host.requestUpdate();
      },
    });
    this.leave.scope.commit(this.original);
  }

  private readonly beforeClose = async (reason: LeaveReason) => {
    const { scope, coordinator } = this.leave;
    return (
      !coordinator ||
      (await coordinator.request({ scopes: [scope.id], reason, proceed() {} })) === "proceeded"
    );
  };

  private async focusHours(key: string, block?: Paint) {
    await this.host.updateComplete;
    const grid = this.host.renderRoot.querySelector("paint-grid");
    if (grid) return grid.focusHours(key, block?.startsAt);
    const list = this.host.renderRoot.querySelector("painter-day-list");
    await list?.updateComplete;
    const row = list?.shadowRoot?.querySelector<HTMLElement>(
      `button[data-starts="${block?.startsAt}"]`,
    );
    (row ?? this.host.renderRoot.querySelector<HTMLElement>("[data-test=add-hours]"))?.focus();
  }
  dispose() {
    this.leave.scope.dispose();
  }

  get scopeId() {
    return this.leave.scope.id;
  }

  choosePeriod(periodId: string | null) {
    this.change({ periodId });
  }

  private change(patch: Partial<Paint>) {
    this.draft = { ...this.draft, ...patch };
    this.leave.scope.changed();
    this.host.requestUpdate();
  }

  private preview(
    day: readonly Paint[],
    periods: readonly PaintPot[],
    zone: boolean,
    season: readonly Paint[],
    empty: string,
  ) {
    const span = (p: Paint) => stepSpan(p, this.cutover);
    const [start, end] = span(this.draft);
    const [from, to] = span(this.original);
    const time = (a: number, b: number) =>
      formatTimeRange(clockAt(a, this.cutover), clockAt(b, this.cutover));
    const changes: string[] = [];
    for (const block of day) {
      const [a, b] = span(block);
      if (
        (!this.adding && a === from) ||
        block.periodId === this.draft.periodId ||
        (zone && this.draft.periodId !== null && block.periodId !== null) ||
        a >= end ||
        b <= start
      )
        continue;
      const name = periods.find((p) => p.id === block.periodId)?.name ?? empty;
      const text = format("paint.replaces", {
        names: `${name} ${time(Math.max(start, a), Math.min(end, b))}`,
      });
      changes.push(text.charAt(0).toUpperCase() + text.slice(1));
    }
    if (!this.adding && this.original.periodId !== null) {
      const warnClosed = (left: number, right: number) => {
        for (const block of zone ? season : [this.original]) {
          if (zone && block.periodId !== null) continue;
          const [a, b] = span(block);
          if (a < right && b > left)
            changes.push(`${empty} ${time(Math.max(a, left), Math.min(b, right))}`);
        }
      };
      if (start > from) warnClosed(from, Math.min(start, to));
      if (end < to) warnClosed(Math.max(end, from), to);
    }
    return changes.join(", ");
  }

  render(
    label: string,
    day: readonly Paint[],
    periods: readonly PaintPot[],
    zone: boolean,
    choice: (() => void) | { label: string; empty: string },
    apply: (next: Paint[]) => void,
    season: readonly Paint[] = [],
    previewPeriods = periods,
  ) {
    const addPeriod = typeof choice === "function" ? choice : undefined;
    const empty = typeof choice === "function" ? t("hours.closed") : choice.empty;
    const selected = periods.find((p) => p.id === this.draft.periodId);
    const index = day.findIndex((p) => samePaint([p], [this.original]));
    const [start, end] = stepSpan(this.draft, this.cutover);
    const error = start >= end ? t("paint.add_range_error") : "";
    const { scope } = this.leave;
    const closedOnly = zone && !this.special;
    const rest = this.adding
      ? [...day]
      : this.special && !zone && this.original.periodId !== null
        ? paintStretch(day, { ...this.original, periodId: null }, this.cutover, false)
        : deleteBlock(day, index);
    const visible = [...day, ...inheritedHours(season, day, this.cutover)];
    if (this.special && !this.adding && !visible.some((p) => samePaint([p], [this.original]))) {
      this.close();
      return nothing;
    }
    let base: readonly Paint[] = rest;
    if (this.special && !this.adding && this.original.periodId === null) {
      if (this.draft.periodId !== null) base = day;
      else if (zone) base = reopenClosure(rest, this.original, season, this.cutover);
    }
    const changed = paintStretch(base, this.draft, this.cutover, !zone && !this.special);
    const disabled =
      !!error ||
      (this.adding ? samePaint(day, changed) : !scope.isDirty()) ||
      (this.draft.periodId !== null && !selected);
    const submit = (remove: boolean) => {
      if ((!this.special && !this.adding && index < 0) || (!remove && disabled)) return;
      const next = remove ? rest : changed;
      const near = next.find((p) => stepSpan(p, this.cutover)[1] > start) ?? next.at(-1);
      apply(next);
      this.close();
      void this.focusHours(this.key, near);
    };
    const title = this.adding
      ? closedOnly
        ? "paint.add_closed_on_day"
        : "paint.add_on_day"
      : closedOnly
        ? "paint.change_closed"
        : "paint.change_on_day";
    return html`<wt-modal
      open
      size="compact"
      heading=${format(title, { day: hoursDay(label) })}
      .beforeClose=${this.beforeClose}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.close();
      }}
    >
      ${
        closedOnly
          ? nothing
          : html`<div class="hours-period">
              <wt-combobox
                name="period"
                label=${typeof choice === "function" ? t("paint.add_period") : choice.label}
                .options=${[...periods.map((p) => ({ value: p.id, label: p.name })), { value: "", label: empty }, ...(zone || !addPeriod ? [] : [{ value: "add", label: t("painter.new_period") + "…", action: true }])]}
                .value=${this.draft.periodId ?? ""}
                search="never"
                show-empty-option
                preserve-order
                required
                @wt-combobox-action=${addPeriod}
                @wt-change=${(e: CustomEvent<{ value: string }>) => this.choosePeriod(e.detail.value || null)}
              ></wt-combobox
              >${selected?.edit ? periodPencil(selected, selected.edit, false) : nothing}
            </div>`
      }
      ${hoursFields(this.draft, this.cutover, error, (edge, value) => this.change({ [edge]: value }), { quartersOnly: this.quartersOnly })}
      ${error ? nothing : html`<strong>${this.preview(visible, previewPeriods, zone, season, empty)}</strong>`}
      ${hoursActions(this.adding, disabled, submit, zone && index < 0)}
    </wt-modal>`;
  }
}
export function hoursActions(
  adding: boolean,
  disabled: boolean,
  submit: (remove: boolean) => void,
  hideDelete = false,
) {
  return html`<wt-form-actions slot="footer">
    <wt-button
      slot="cancel"
      variant="secondary"
      @click=${(e: Event) => void (e.currentTarget as HTMLElement).closest("wt-modal")!.requestClose("cancel")}
      >${t("hours.cancel")}</wt-button
    >
    ${
      adding || hideDelete
        ? nothing
        : html`<wt-button
            slot="cancel"
            variant="danger"
            data-test="delete-hours"
            @click=${() => submit(true)}
            >${t("paint.delete")}</wt-button
          >`
    }
    <wt-button
      variant=${disabled ? "secondary" : "primary"}
      ?disabled=${disabled}
      data-test="apply-hours"
      @click=${() => submit(false)}
      >${t(adding ? "paint.add" : "hours.save")}</wt-button
    >
  </wt-form-actions>`;
}
