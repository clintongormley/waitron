import { guideHref } from "../help-guide.js";
import {
  rowActionTail,
  ReorderController,
  baseStyles,
  belongsToComposition,
  reorder,
  type ReorderModel,
} from "@waitron/ui";
import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { keyed } from "lit/directives/keyed.js";
import { live } from "lit/directives/live.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-delete-dialog.js";
import type { ContentLanguages, DeleteImpact } from "@waitron/shared";
import { courseDeleteCopy } from "./course-delete-copy.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import { DashboardQueries } from "../api/query-controller.js";
import type { DashboardApi } from "../api/client.js";
import type { Course, CourseTimingPatch } from "../api/kitchen-api.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { t } from "../i18n/t.js";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import { ListWriteQueue } from "./section-writes.js";
import "./course-names-dialog.js";

const NEW = "new";
const SCOPE = "courses";

/** A name being typed: a course's rename, or the new row's (`id` is `NEW`). Only one is shown;
 * one replaced while its field still had focus is committed when that field loses it. */
interface Edit {
  id: string;
  name: string;
  error: string;
  saving: boolean;
  /** Saved, abandoned or dropped: losing focus must not commit it. */
  done: boolean;
  timing?: string;
}

interface Deleting {
  course: Course;
  impact: DeleteImpact | null;
  readError: string;
  actionError: string;
  loading: boolean;
  busy: boolean;
  opener: HTMLElement | null;
}

function namesTheName(error: unknown): boolean {
  const field = (error as { params?: { field?: unknown } } | null)?.params?.field;
  return codeOf(error) === "course.name_taken" || field === "name";
}

const FIRE_NOW = "fire-now";
const OFF = "off";
const WARNING_MINUTES = [0, 5, 10, 15, 20, 30];

function timingValue(course: Course): string {
  return course.heldUntilFired ? String(course.warnMinutes ?? OFF) : FIRE_NOW;
}

function timingPatch(value: string): CourseTimingPatch {
  return value === FIRE_NOW
    ? { heldUntilFired: false }
    : { heldUntilFired: true, warnMinutes: value === OFF ? null : Number(value) };
}

function timingOptions(savedMinutes: number | null) {
  const minutes =
    savedMinutes !== null && !WARNING_MINUTES.includes(savedMinutes)
      ? [...WARNING_MINUTES, savedMinutes].sort((a, b) => a - b)
      : WARNING_MINUTES;
  const group = t("courses.hold_group");
  return [
    { value: FIRE_NOW, label: t("courses.fire_now") },
    ...minutes.map((n) => ({
      value: String(n),
      label:
        n === 0 ? t("courses.warn_at_once") : t("courses.warn_after").replace("{n}", String(n)),
      group,
    })),
    { value: OFF, label: t("courses.no_warning"), group },
  ];
}

@customElement("dashboard-course-list")
export class CourseList extends LitElement {
  static override styles = [
    baseStyles,
    ReorderController.styles,
    ReorderController.tableStyles,
    css`
      :host {
        display: block;
      }
      thead th {
        padding: var(--wt-space-3) var(--wt-space-1);
        border: 0;
      }
      /* Not the shared baseline, which lines the grip and row menu up with the name button's LAST
         line once the name wraps. The name pads its first line to the centre of a tap target
         instead, where the top-aligned grip and menu have theirs. */
      tbody td {
        vertical-align: top;
        padding-block: var(--wt-space-1);
      }
      tfoot td {
        vertical-align: middle;
      }
      td.handle-cell,
      td.actions-cell {
        width: 1%;
        padding-inline: 0;
        white-space: nowrap;
      }
      td.actions-cell {
        text-align: end;
      }
      .open-name {
        width: 100%;
        min-height: var(--wt-tap-min);
        padding: calc((var(--wt-tap-min) - 1lh) / 2) 0;
        border: 0;
        background: transparent;
        color: inherit;
        font: inherit;
        text-align: start;
        overflow-wrap: anywhere;
        cursor: pointer;
      }
      .open-name:hover {
        opacity: var(--wt-opacity-hover);
      }
      th.name-heading,
      td.name-cell {
        width: calc(7 * var(--wt-tap-min));
      }
      td.handle-cell {
        padding-inline-start: var(--wt-space-3);
      }
      td.actions-cell {
        padding-inline-end: var(--wt-space-3);
      }
      .heading-label {
        position: relative;
        display: inline-block;
      }
      .with-course-settings .name-heading,
      .with-course-settings .name-cell {
        width: calc(6 * var(--wt-tap-min));
      }
      .timing-heading,
      .timing-cell {
        width: calc(10 * var(--wt-tap-min));
      }
      .timing-cell wt-combobox {
        display: block;
        max-inline-size: calc(10 * var(--wt-tap-min) + 2 * var(--wt-space-2));
      }
      .timing-cell wt-combobox::part(option-list) {
        max-height: 60vh;
      }
      .timing-cell wt-combobox::part(value) {
        font-size: var(--wt-font-size-md);
        white-space: normal;
        overflow-wrap: anywhere;
      }
      .with-course-settings thead {
        border-block-end: 1px solid var(--wt-color-border);
      }
      .product-count {
        text-align: end;
        color: var(--wt-color-text-muted);
        white-space: nowrap;
      }
      td.product-count {
        padding-block-start: calc((var(--wt-tap-min) - 1lh) / 2 + var(--wt-space-1));
      }
      :host([show-course-settings]) {
        container: course-list / inline-size;
      }
      @container course-list (width < 620px) {
        .with-course-settings thead,
        .with-course-settings tbody,
        .with-course-settings tfoot {
          display: block;
        }
        .with-course-settings thead {
          border: 0;
        }
        .with-course-settings tbody,
        .with-course-settings tfoot {
          border: 1px solid var(--wt-color-border);
          border-radius: var(--wt-radius-md);
          background: var(--wt-color-surface);
        }
        .with-course-settings tbody:not(:has(tr)) {
          display: none;
        }
        .with-course-settings:has(tfoot) tbody {
          border-end-start-radius: 0;
          border-end-end-radius: 0;
        }
        .with-course-settings tbody:has(tr) + tfoot {
          border-block-start: 0;
          border-start-start-radius: 0;
          border-start-end-radius: 0;
        }
        .with-course-settings tr {
          display: grid;
          grid-template-columns: auto minmax(0, 1fr) auto auto;
        }
        .with-course-settings tbody tr + tr {
          border-block-start: 1px solid var(--wt-color-border);
        }
        .with-course-settings thead tr {
          grid-template-columns: minmax(0, 1fr) auto;
        }
        .with-course-settings thead th {
          padding-inline: 0;
          font-weight: normal;
          color: var(--wt-color-text-muted);
        }
        .with-course-settings thead th:not(.timing-heading):not(.product-count) {
          display: none;
        }
        .with-course-settings td {
          padding-block: 0;
          border: 0;
        }
        .with-course-settings td.product-count {
          padding-block-start: calc((var(--wt-tap-min) - 1lh) / 2);
        }
        .with-course-settings .timing-heading,
        .with-course-settings .name-cell,
        .with-course-settings .handle-cell,
        .with-course-settings .actions-cell {
          width: auto;
        }
        .with-course-settings .timing-cell {
          grid-column: 2 / -1;
          grid-row: 2;
          width: auto;
          padding-block-end: var(--wt-space-2);
          padding-inline-end: var(--wt-space-2);
        }
      }
      .empty {
        margin: 0;
        padding: var(--wt-space-3);
        color: var(--wt-color-text-muted);
      }
      .error {
        margin: 0;
        padding: var(--wt-space-3);
        color: var(--wt-color-danger);
      }
      .add {
        margin-top: var(--wt-space-3);
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  @property({ attribute: false }) readOnly = false;
  @property({ type: Boolean, reflect: true, attribute: "show-course-settings" })
  showCourseSettings = false;
  @state() private timingPending = new Map<string, string>();
  @property({ attribute: false }) languages?: ContentLanguages;
  @state() private editingNames: Course | null = null;
  /** The active courses, in firing order: the only ones a move reorders. */
  @state() private courses: Course[] = [];
  @state() private edit: Edit | null = null;
  @state() private errorKey: string | null = null;
  /** A Delete waiting for its confirmation; a refused one stays open with its refusal. */
  @state() private deleting: Deleting | null = null;
  /** Woken whenever `deleting` changes. */
  #deletingWaiters: (() => void)[] = [];
  /** Whether `errorKey` is a read's failure, the only message the reads' recovery may clear. */
  #readErrorShown = false;
  readonly #writes = new ListWriteQueue();
  /** Moves shown on screen but not yet answered: a list read meanwhile would put their rows back. */
  #movesOut = 0;
  /** A list read arrived while moves were out, so what it carried has not been shown yet. */
  #readDropped = false;
  #dragFrom: number | null = null;
  #deleteGeneration = 0;
  readonly #impactQueries = new DashboardQueries(
    this,
    () => this.api,
    (error) => this.#impactFailed(error),
  );

  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    (error) => this.#showReadError(error),
    () => {
      if (this.#readErrorShown) this.#showError(null);
    },
  );

  readonly #reorder = new ReorderController(
    this,
    {
      order: () => this.courses.map((course) => course.id),
      move: (id, to, via) => this.#move(id, to, via),
      drop: (id) => this.#drop(id),
      label: (id) => this.courses.find((course) => course.id === id)!.name,
      // Never busy: that would disable the grip a keyboard user is on and drop their focus.
      busy: () => false,
      get reorderLabel(): string {
        return t("kitchen.reorder_course");
      },
    } satisfies ReorderModel,
    { announce: () => t("action.reordered") },
  );

  override connectedCallback(): void {
    super.connectedCallback();
    void this.#load();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#setDeleting(null);
  }

  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("readOnly") && this.readOnly) {
      this.#setDeleting(null);
      this.editingNames = null;
    }
  }

  /** Settles once no change is left unanswered and no Delete confirmation waits for an answer,
   *  counting those made while it waits. */
  async settled(): Promise<void> {
    for (;;) {
      await this.#writes.idle;
      const open = this.deleting;
      if (open === null || open.actionError !== "" || open.readError !== "") return;
      await new Promise<void>((resolve) => this.#deletingWaiters.push(resolve));
    }
  }

  /** Whether a name field or a Delete confirmation is open: not yet answered, or refused. */
  get unsaved(): boolean {
    return this.edit !== null || this.deleting !== null;
  }

  async #load(): Promise<void> {
    // A watch started after the host disconnected is never released.
    if (!this.isConnected) return;
    // A failed read is reported through the query controller's error callback.
    await this.#queries.watch("listCourses", [], (rows) => this.#show(rows)).catch(() => undefined);
  }

  #showError(code: string | null, fromRead = false): void {
    this.errorKey = code;
    this.#readErrorShown = fromRead;
  }

  /** A read's failure never replaces an action's message. */
  #showReadError(error: unknown): void {
    if (this.errorKey === null || this.#readErrorShown) this.#showError(codeOf(error), true);
  }

  #show(rows: Course[]): void {
    this.#readDropped = this.#movesOut > 0 || this.#reorder.dragging;
    if (this.#readDropped) return;
    this.courses = rows.filter((course) => course.active);
    const edit = this.edit;
    if (edit !== null && edit.id !== NEW && !this.courses.some((course) => course.id === edit.id))
      this.#close(edit, false);
  }

  async #focus(selector: string): Promise<void> {
    await this.updateComplete;
    const target = this.shadowRoot!.querySelector<
      HTMLElement & { updateComplete?: Promise<unknown> }
    >(selector);
    await target?.updateComplete;
    target?.focus();
  }

  async #focusName(id: string): Promise<void> {
    if (id === NEW && !this.showAddButton) {
      await this.updateComplete;
      this.dispatchEvent(new Event("focus-add-course", { bubbles: true, composed: true }));
      return;
    }
    return this.#focus(id === NEW ? '[data-test="add-course"]' : `[data-test="name-${id}"]`);
  }

  // ── Moves ──────────────────────────────────────────────────────────────────────────────────────

  #move(id: string, to: number, via: "key" | "pointer"): void {
    const from = this.courses.findIndex((course) => course.id === id);
    this.courses = reorder(this.courses, from, to);
    if (via === "key") this.#saveMove(id, to);
    else this.#dragFrom ??= from;
  }

  #drop(id: string): void {
    const from = this.#dragFrom;
    this.#dragFrom = null;
    const to = this.courses.findIndex((course) => course.id === id);
    if (from !== null && to >= 0 && to !== from) this.#saveMove(id, to);
    else if (this.#readDropped) void this.#load();
  }

  #saveMove(id: string, to: number): void {
    this.#showError(null);
    this.#movesOut += 1;
    this.#writes.move(
      SCOPE,
      () => this.api.moveCourse(id, to),
      async (courses, last) => {
        this.#movesOut -= 1;
        // An earlier answer would pull rows back under a keyboard that has moved on.
        if (last && !this.#readDropped) this.#show(courses);
        else if (this.#movesOut === 0 && this.#readDropped) await this.#load();
      },
      async (error) => {
        // The queue drops, unsent, every move still waiting behind a refused one.
        this.#movesOut = 0;
        this.#showError(codeOf(error));
        await this.#load();
      },
    );
  }

  // ── Names ──────────────────────────────────────────────────────────────────────────────────────

  async #open(id: string, name: string): Promise<void> {
    this.edit = { id, name, error: "", saving: false, done: false };
    await this.#focus('wt-input[name="course-name"]');
  }

  /** Reads `edit` when clicked: leaving a blank new row to press this has already dropped it. */
  #add(): Promise<void> {
    if (this.edit?.id === NEW) return this.#focus('wt-input[name="course-name"]');
    return this.#open(NEW, "");
  }

  #nextOrder(): number {
    return Math.max(-1, ...this.courses.map((course) => course.displayOrder)) + 1;
  }

  #mark(edit: Edit, error: string): void {
    edit.error = error;
    this.requestUpdate();
  }

  #close(edit: Edit, refocus: boolean): void {
    edit.done = true;
    if (this.edit !== edit) return;
    this.edit = null;
    if (refocus) void this.#focusName(edit.id);
  }

  #commit(edit: Edit, via: "enter" | "leave"): void {
    if (edit.done || edit.saving) return;
    const name = edit.name.trim();
    if (name === "") {
      if (edit.id === NEW && via === "leave") this.#close(edit, false);
      else this.#mark(edit, t("kitchen.course_name_required"));
      return;
    }
    if (edit.id !== NEW && name === this.courses.find((course) => course.id === edit.id)?.name) {
      this.#close(edit, via === "enter");
      return;
    }
    edit.saving = true;
    this.#showError(null);
    this.requestUpdate();
    this.#writes.run(SCOPE, async () => {
      let added: string | null = null;
      try {
        if (edit.id === NEW)
          ({ id: added } = await this.api.createCourse({
            name,
            displayOrder: this.#nextOrder(),
            ...(edit.timing === undefined ? {} : timingPatch(edit.timing)),
          }));
        else await this.api.updateCourse(edit.id, { name });
      } catch (error) {
        edit.saving = false;
        this.requestUpdate();
        if (this.edit === edit && namesTheName(error)) this.#mark(edit, codeMessage(codeOf(error)));
        else this.#showError(codeOf(error));
        return;
      }
      if (added !== null)
        this.dispatchEvent(
          new CustomEvent("course-added", { detail: { id: added }, bubbles: true, composed: true }),
        );
      this.#close(edit, via === "enter");
      await this.#load();
    });
  }

  #onKeydown(event: KeyboardEvent, edit: Edit): void {
    if ((event.key !== "Enter" && event.key !== "Escape") || belongsToComposition(event)) return;
    // Kept from a surrounding dialog, which would close on Escape or act on Enter.
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Enter") this.#commit(edit, "enter");
    else this.#close(edit, true);
  }

  #nameField(edit: Edit, label: string): TemplateResult {
    return html`<wt-input
      name="course-name"
      label=${label}
      ?hide-label=${edit.id !== NEW}
      hint=${edit.id === NEW ? t("courses.name_hint") : ""}
      required
      ?readonly=${edit.saving}
      .value=${edit.name}
      error=${edit.error}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        edit.name = event.detail.value;
        this.#mark(edit, "");
      }}
      @keydown=${(event: KeyboardEvent) => this.#onKeydown(event, edit)}
      @focusout=${() => {
        if (edit.id !== NEW || !this.showCourseSettings) this.#commit(edit, "leave");
      }}
    ></wt-input>`;
  }

  #leaveAddRow(event: FocusEvent, edit: Edit): void {
    const row = event.currentTarget as HTMLElement;
    if (!row.contains(event.relatedTarget as Node | null)) this.#commit(edit, "leave");
  }

  #saveTiming(course: Course, value: string): void {
    if (this.readOnly || timingValue(course) === value || this.timingPending.has(course.id)) return;
    this.timingPending = new Map(this.timingPending).set(course.id, value);
    this.#showError(null);
    this.#writes.run(SCOPE, async () => {
      try {
        await this.api.updateCourse(course.id, timingPatch(value));
        await this.#load();
      } catch (error) {
        this.#showError(codeOf(error));
      } finally {
        const pending = new Map(this.timingPending);
        pending.delete(course.id);
        this.timingPending = pending;
      }
    });
  }

  #timingSelect(
    name: string,
    value: string,
    savedMinutes: number | null,
    disabled: boolean,
    change: (value: string) => void,
  ): TemplateResult {
    return html`<wt-combobox
      name="course-timing"
      label=${`${t("courses.when_at_table")} · ${name}`}
      hide-label
      search="never"
      preserve-order
      .options=${timingOptions(savedMinutes)}
      .value=${live(value)}
      ?disabled=${disabled}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        change(event.detail.value);
      }}
    ></wt-combobox>`;
  }

  #setDeleting(next: Deleting | null): void {
    if (next === null) {
      this.#deleteGeneration++;
      this.#impactQueries.release("getCourseDeleteImpact");
    }
    this.deleting = next;
    for (const wake of this.#deletingWaiters.splice(0)) wake();
  }

  #remove(course: Course, opener: HTMLElement): void {
    if (this.readOnly) return;
    this.#setDeleting(null);
    this.#setDeleting({
      course,
      impact: null,
      loading: true,
      readError: "",
      actionError: "",
      busy: false,
      opener,
    });
    this.#readImpact();
  }

  #readImpact(): void {
    const target = this.deleting;
    if (!target || target.busy) return;
    const generation = this.#deleteGeneration;
    this.#setDeleting({ ...target, loading: true, readError: "" });
    void this.#impactQueries
      .watch("getCourseDeleteImpact", [target.course.id], (impact) => {
        if (generation !== this.#deleteGeneration || !this.deleting) return;
        if (impact.target.id !== target.course.id) {
          this.#impactFailed({ code: "connection.failed" });
          return;
        }
        this.#setDeleting({ ...this.deleting, impact, loading: false, readError: "" });
      })
      .catch(() => undefined);
  }

  #impactFailed(error: unknown): void {
    const target = this.deleting;
    if (!target) return;
    if (codeOf(error) === "course.not_found") {
      if (!target.busy) this.#courseGone(target.course.id, true);
      return;
    }
    this.#setDeleting({ ...target, loading: false, readError: codeMessage(codeOf(error)) });
  }

  #courseGone(id: string, refused: boolean): void {
    this.courses = this.courses.filter((course) => course.id !== id);
    if (this.edit?.id === id) this.#close(this.edit, false);
    if (this.deleting?.course.id === id) this.#setDeleting(null);
    if (refused) this.#showError("course.not_found");
  }

  #confirmDelete(id: string, generation: number): void {
    const target = this.deleting;
    if (
      generation !== this.#deleteGeneration ||
      !target ||
      target.course.id !== id ||
      target.busy ||
      this.readOnly ||
      target.loading ||
      target.readError ||
      !target.impact ||
      target.impact.target.id !== id ||
      target.impact.refusals.length
    )
      return;
    this.#showError(null);
    this.#setDeleting({ ...target, busy: true, actionError: "" });
    this.#writes.run(SCOPE, async () => {
      try {
        await this.api.deleteCourse(id);
      } catch (error) {
        if (generation !== this.#deleteGeneration || !this.deleting) return;
        if (codeOf(error) === "course.not_found") {
          this.#courseGone(id, true);
          await this.#load();
        } else
          this.#setDeleting({
            ...this.deleting,
            busy: false,
            actionError: codeMessage(codeOf(error)),
          });
        return;
      }
      if (generation !== this.#deleteGeneration) return;
      const at = this.courses.findIndex((row) => row.id === id);
      const focusId = (this.courses[at + 1] ?? this.courses[at - 1])?.id ?? NEW;
      this.#courseGone(id, false);
      await this.#focusName(focusId);
      await this.#load();
      if (!this.courses.some((row) => row.id === focusId)) await this.#focusName(NEW);
    });
  }

  #actions(course: Course): TemplateResult {
    return html`<td class="actions-cell">
      <wt-row-actions align="end" label=${`${t("kitchen.course_actions")}: ${course.name}`}>
        <wt-button
          icon="menu-rename"
          data-action="rename"
          @click=${() => void this.#open(course.id, course.name)}
          >${t("kitchen.rename_course")}</wt-button
        >
        ${
          this.languages
            ? html`<wt-button
                icon="menu-translations"
                data-action="customer-names"
                @click=${() => {
                  this.editingNames = course;
                }}
                >${t("sections.customer_names")}</wt-button
              >`
            : nothing
        }
        ${rowActionTail(true, [
          html`<wt-button
            icon="menu-delete"
            variant="danger"
            data-action="delete"
            aria-label=${`${t("action.delete_dialog")}: ${course.name}`}
            data-test=${`remove-${course.id}`}
            @click=${(event: Event) => {
              const menu = (event.currentTarget as HTMLElement).closest("wt-row-actions");
              this.#remove(
                course,
                menu?.shadowRoot?.querySelector<HTMLElement>("button") ??
                  (event.currentTarget as HTMLElement),
              );
            }}
            >${t("action.delete_dialog")}</wt-button
          >`,
        ])}
      </wt-row-actions>
    </td>`;
  }

  // ── Rendering ──────────────────────────────────────────────────────────────────────────────────

  #row(course: Course): TemplateResult {
    const edit = this.edit?.id === course.id ? this.edit : null;
    return html`<tr data-course=${course.id}>
      <td class="handle-cell">${this.#reorder.handle(course.id)}</td>
      <td class="name-cell">
        ${
          edit
            ? this.#nameField(edit, t("kitchen.course_name"))
            : html`<button
                type="button"
                class="open-name"
                data-test=${`name-${course.id}`}
                aria-label=${`${t("kitchen.rename_course")}: ${course.name}`}
                @click=${() => void this.#open(course.id, course.name)}
              >
                ${course.name}
              </button>`
        }
      </td>
      ${
        this.showCourseSettings
          ? html`<td class="timing-cell">
                ${this.#timingSelect(
                  course.name,
                  this.timingPending.get(course.id) ?? timingValue(course),
                  course.warnMinutes,
                  this.timingPending.has(course.id),
                  (value) => this.#saveTiming(course, value),
                )}
              </td>
              <td class="product-count" data-test="course-product-count">
                ${course.productCount}
              </td>`
          : nothing
      }
      ${this.#actions(course)}
    </tr>`;
  }

  #deleteDialog(): TemplateResult | typeof nothing {
    const target = this.deleting;
    if (!target) return nothing;
    const generation = this.#deleteGeneration;
    const impact =
      target.impact !== null && !target.course.heldUntilFired
        ? {
            ...target.impact,
            removes: target.impact.removes.filter(({ key }) => key !== "course_products"),
          }
        : target.impact;
    return html`${keyed(
      generation,
      html`<wt-delete-dialog
        data-test="delete-course-dialog"
        .open=${true}
        .impact=${impact}
        .loading=${target.loading}
        .submitting=${target.busy}
        .readError=${target.readError}
        .actionError=${target.actionError}
        .copy=${courseDeleteCopy()}
        .opener=${target.opener}
        @wt-delete-confirm=${(event: CustomEvent<{ id: string }>) => {
          event.stopPropagation();
          this.#confirmDelete(event.detail.id, generation);
        }}
        @wt-delete-retry=${(event: Event) => {
          event.stopPropagation();
          if (generation === this.#deleteGeneration) this.#readImpact();
        }}
        @wt-close=${(event: Event) => {
          event.stopPropagation();
          if (generation === this.#deleteGeneration && !this.deleting?.busy)
            this.#setDeleting(null);
        }}
      ></wt-delete-dialog>`,
    )}`;
  }

  #timingHeading(): TemplateResult {
    return html`<th class="timing-heading" scope="col">
        <span class="heading-label">
          <span class="column-title">${t("courses.when_at_table")}</span>
          <wt-help-tooltip
            mode="help-mode"
            aria-label=${t("courses.help_label")}
            guide-href=${guideHref("products.course")}
            guide-label=${t("courses.help_guide")}
            >${t("courses.timing_help")}</wt-help-tooltip
          >
        </span>
      </th>
      <th scope="col" class="product-count">${t("courses.products")}</th>`;
  }

  #table(adding: Edit | null): TemplateResult {
    if (this.readOnly)
      return html`<ul>
        ${this.courses.map(
          (course) =>
            html`<li data-course=${course.id}>
              ${course.name}
              ${
                this.showCourseSettings
                  ? html` ·
                    ${
                      timingOptions(course.warnMinutes).find(
                        ({ value }) => value === timingValue(course),
                      )?.label
                    }
                    · ${course.productCount} ${t("courses.products")}`
                  : nothing
              }
            </li>`,
        )}
      </ul>`;
    return html`<div
      class="table-wrap"
      tabindex="0"
      role="region"
      aria-label=${t("kitchen.courses_title")}
    >
      <table class=${this.showCourseSettings ? "with-course-settings" : ""}>
        <thead>
          <tr>
            <th scope="col"><span class="visually-hidden">${t("kitchen.reorder_course")}</span></th>
            <th scope="col" class="name-heading">
              <span class="heading-label"
                ><span class="column-title">${t("kitchen.course_name")}</span>${
                  this.showCourseSettings
                    ? nothing
                    : html`<wt-help-tooltip
                        mode="help-mode"
                        aria-label=${t("courses.help_label")}
                        guide-href=${guideHref("products.course")}
                        guide-label=${t("courses.help_guide")}
                        >${t("courses.help")}</wt-help-tooltip
                      >`
                }</span
              >
            </th>
            ${this.showCourseSettings ? this.#timingHeading() : nothing}
            <th scope="col"><span class="visually-hidden">${t("kitchen.course_actions")}</span></th>
          </tr>
        </thead>
        <tbody>
          ${repeat(
            this.courses,
            (course) => course.id,
            (course) => this.#row(course),
          )}
        </tbody>
        ${
          adding
            ? html`<tfoot>
                <tr
                  data-course=${NEW}
                  @focusout=${
                    this.showCourseSettings
                      ? (event: FocusEvent) => this.#leaveAddRow(event, adding)
                      : nothing
                  }
                >
                  <td class="handle-cell"></td>
                  <td class="name-cell">${this.#nameField(adding, t("kitchen.new_course"))}</td>
                  ${
                    this.showCourseSettings
                      ? html`<td class="timing-cell">
                            ${this.#timingSelect(
                              adding.name.trim() || t("kitchen.new_course"),
                              adding.timing ?? FIRE_NOW,
                              null,
                              adding.saving,
                              (value) => {
                                adding.timing = value;
                                this.requestUpdate();
                              },
                            )}
                          </td>
                          <td></td>`
                      : html`<td></td>`
                  }
                  <td class="actions-cell"></td>
                </tr>
              </tfoot>`
            : nothing
        }
      </table>
    </div>`;
  }

  override render(): TemplateResult {
    const adding = this.edit?.id === NEW ? this.edit : null;
    return html`${this.readOnly ? nothing : this.#reorder.liveRegion()}
    ${
      this.courses.length === 0 && adding === null
        ? html`<p class="empty" data-test="empty">${t("kitchen.no_courses")}</p>`
        : this.#table(adding)
    }
    ${
      this.errorKey
        ? html`<p class="error" role="alert">${codeMessage(this.errorKey)}</p>`
        : nothing
    }
    ${
      this.readOnly || !this.showAddButton
        ? nothing
        : html`<div class="add">
            <wt-button variant="secondary" data-test="add-course" @click=${() => void this.#add()}
              >${t("kitchen.add_course")}</wt-button
            >
          </div>`
    }
    ${this.#deleteDialog()}
    ${
      this.editingNames && this.languages
        ? html`<dashboard-course-names-dialog
            .api=${this.api}
            .course=${this.editingNames}
            .languages=${this.languages}
            @course-names-closed=${(event: CustomEvent<{ saved: boolean }>) => {
              const id = this.editingNames!.id;
              this.editingNames = null;
              void this.#focusName(id);
              if (event.detail.saved) void this.#load();
            }}
          ></dashboard-course-names-dialog>`
        : nothing
    }`;
  }

  @property({ type: Boolean }) showAddButton = true;

  startAdding(): void {
    void this.#add();
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-course-list": CourseList;
  }
}
