import { guideHref } from "../help-guide.js";
import {
  rowActionTail,
  ReorderController,
  ListRefusalActions,
  baseStyles,
  belongsToComposition,
  reorder,
  rowActivate,
  rowActivateStyles,
  type ReorderModel,
} from "@waitron/ui";
import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { keyed } from "lit/directives/keyed.js";
import { ref } from "lit/directives/ref.js";
import { live } from "lit/directives/live.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-delete-dialog.js";
import type { ContentLanguages, DeleteImpact } from "@waitron/shared";
import { ANY_TIME, timingOptions, timingPatch, timingValue } from "./course-timing.js";
import { courseDeleteCopy } from "./course-delete-copy.js";
import {
  dashboardReadError,
  dashboardReadNotice,
  dashboardReadNoticeStyles,
  deletePreviewReadError,
} from "./dashboard-read-notice.js";
import { firstReadNotice } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { FirstListRead } from "./first-list-read.js";
import { courseSettingsStyles } from "./course-settings.styles.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import { DashboardQueries } from "../api/query-controller.js";
import type { DashboardApi } from "../api/client.js";
import type { Course } from "../api/kitchen-api.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { currentLocale, t } from "../i18n/t.js";
import { countOf } from "./count-text.js";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import { ListWriteQueue } from "./section-writes.js";
import "./course-names-dialog.js";
import {
  courseAddress,
  courseMenuLink,
  type CourseAddressError,
  type CoursesAddress,
} from "../screens/courses-address.js";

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
  readUnreachable?: boolean;
  actionError: string;
  loading: boolean;
  busy: boolean;
  opener: HTMLElement | null;
}

function namesTheName(error: unknown): boolean {
  const field = (error as { params?: { field?: unknown } } | null)?.params?.field;
  return codeOf(error) === "course.name_taken" || field === "name";
}

@customElement("dashboard-course-list")
export class CourseList extends LitElement {
  static override styles = [
    ListRefusalActions.styles,
    baseStyles,
    ReorderController.styles,
    ReorderController.tableStyles,
    rowActivateStyles,
    FirstListRead.styles,
    dashboardReadNoticeStyles,
    emptyReadMessageStyles,
    css`
      :host {
        display: block;
        --wt-floating-refusal-offset: 0px;
      }
      thead th {
        padding: var(--wt-space-3) var(--wt-space-1);
        border: 0;
      }
      /* Top-aligned, not the shared baseline: the name pads its first line to the centre of a tap
         target, where the top-aligned grip and menu have theirs. */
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
        display: block;
        min-height: var(--wt-tap-min);
        padding: calc((var(--wt-tap-min) - 1lh) / 2) 0;
        overflow-wrap: anywhere;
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
      .add,
      .table-read > .first-read-notice.inline + * {
        margin-top: var(--wt-space-3);
      }
      .table-read {
        position: relative;
      }
      /* Inside the Courses screen's frame, which it draws from 620 px with no padding of its own. */
      @container courses-screen (width >= 620px) {
        ${FirstListRead.insideCardStyles}
        .first-content-read > .read-list-shapes {
          padding: var(--wt-space-4);
        }
      }
      .table-read > [data-first-read-failed]:not(.inline) {
        inset-block-start: var(--wt-floating-refusal-offset);
      }
      .table-read:has(> [data-first-read-failed]:not(.inline)) > .table-wrap {
        isolation: isolate;
      }
      .table-read:has(> [data-first-read-failed]:not(.inline)) tbody {
        opacity: var(--wt-opacity-disabled);
      }
    `,
    courseSettingsStyles,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  @property({ attribute: false }) readOnly = false;
  @property({ attribute: false }) address?: CoursesAddress;
  #coursesRead = false;
  @property({ type: Boolean, reflect: true, attribute: "show-course-settings" })
  showCourseSettings = false;
  @state() private timingPending = new Map<string, string>();
  @property({ attribute: false }) languages?: ContentLanguages;
  @state() private editingNames: Course | null = null;
  /** The active courses, in firing order: the only ones a move reorders. */
  @state() private courses: Course[] = [];
  @state() private edit: Edit | null = null;
  /** An action's refusal; a read's failure is `readFailure`, and the two never show together. */
  @state() private errorKey: string | null = null;
  @state() private readFailure: { error: unknown } | null = null;
  /** A Delete waiting for its confirmation; a refused one stays open with its refusal. */
  @state() private deleting: Deleting | null = null;
  /** Woken whenever `deleting` changes. */
  #deletingWaiters: (() => void)[] = [];
  readonly #firstRead = new FirstListRead(this, () => !this.#coursesRead && !this.readFailure);
  @state() private addressRefusal: CourseAddressError | null = null;
  readonly #listRefusals = new ListRefusalActions(this, ".table-wrap", () => {
    this.addressRefusal = null;
    if (this.errorKey) this.#showError(null);
  });

  readonly #headingSize = new ResizeObserver(([entry]) => this.#setHeadingOffset(entry?.target));

  #setHeadingOffset(heading?: Element): void {
    this.style.setProperty(
      "--wt-floating-refusal-offset",
      `${heading?.getBoundingClientRect().height ?? 0}px`,
    );
  }

  readonly #observeHeading = (heading?: Element): void => {
    this.#headingSize.disconnect();
    this.#setHeadingOffset(heading);
    if (heading) this.#headingSize.observe(heading);
  };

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
      this.readFailure = null;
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
    if (this.address) this.#restoreAddress();
    this.toggleAttribute("data-read-notice-inline", this.#readNoticeInline);
  }

  /** Floats only over table rows it can keep greyed below their headings. */
  get #readNoticeInline(): boolean {
    return this.readFailure !== null && (this.readOnly || !this.courses.length);
  }

  #restoreAddress(): void {
    const target = this.address?.target;
    const course = this.courses.find(({ id }) => id === target?.id);
    const allowed = this.readOnly ? undefined : course;
    if (
      this.edit &&
      this.edit.id !== NEW &&
      (target?.window !== "course" || allowed?.id !== this.edit.id)
    ) {
      this.edit.done = true;
      this.edit = null;
    }
    if (this.editingNames && (target?.window !== "names" || allowed?.id !== this.editingNames.id)) {
      const id = this.editingNames.id;
      this.editingNames = null;
      if (!target && !this.readOnly) void this.#focusNamesMenu(id);
    }
    if (!target) return;
    if (allowed) {
      this.addressRefusal = null;
      if (target.window === "course" && this.edit?.id !== allowed.id)
        void this.#open(allowed.id, allowed.name);
      if (target.window === "names" && !this.editingNames) this.editingNames = allowed;
    } else if (this.readOnly || this.#coursesRead) {
      const code: CourseAddressError = this.readOnly
        ? "courses.address_forbidden"
        : "course.not_found";
      this.addressRefusal = code;
      this.dispatchEvent(new CustomEvent("course-address-unavailable", { detail: { target } }));
    }
  }

  async #focusNamesMenu(id: string): Promise<void> {
    await this.updateComplete;
    if (this.address?.target || this.edit || this.editingNames) return;
    this.shadowRoot!.querySelector(`tr[data-course="${CSS.escape(id)}"] wt-row-actions`)
      ?.shadowRoot?.querySelector("button")
      ?.focus();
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

  #showError(code: string | null): void {
    this.errorKey = code;
    this.readFailure = null;
  }

  /** A read's failure never replaces an action's message. */
  #showReadError(error: unknown): void {
    if (this.errorKey === null) this.readFailure = { error };
  }

  #readNotice({ error }: { error: unknown }) {
    const retry = () => this.#load();
    const subject = t("courses.load_error");
    if (this.#readNoticeInline) return dashboardReadNotice(error, retry, subject);
    const { message, unreachable } = dashboardReadError(error, subject);
    const view = unreachable ? "unreachable" : { failed: message };
    return firstReadNotice(view, readStateCopy(currentLocale()), retry);
  }

  #show(rows: Course[]): void {
    this.#readDropped = this.#movesOut > 0 || this.#reorder.dragging;
    if (this.#readDropped) return;
    this.#coursesRead = true;
    this.courses = rows.filter((course) => course.active);
    const edit = this.edit;
    if (
      !this.address &&
      edit !== null &&
      edit.id !== NEW &&
      !this.courses.some((course) => course.id === edit.id)
    )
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

  async #focusRow(id: string): Promise<void> {
    if (id === NEW && !this.showAddButton) {
      await this.updateComplete;
      this.dispatchEvent(new Event("focus-add-course", { bubbles: true, composed: true }));
      return;
    }
    return this.#focus(id === NEW ? '[data-test="add-course"]' : `[data-test="open-${id}"]`);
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
    this.addressRefusal = null;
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
    this.#listRefusals.clear();
    this.edit = { id, name, error: "", saving: false, done: false };
    await this.#focus('wt-input[name="course-name"]');
  }

  /** Reads `edit` when clicked: leaving a blank new row to press this has already dropped it. */
  async #add(): Promise<void> {
    this.#listRefusals.clear();
    const target = this.address?.target;
    if (target?.window === "course") await this.address?.clear(target);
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
    if (edit.id !== NEW) void this.address?.clear({ window: "course", id: edit.id });
    if (refocus) void this.#focusRow(edit.id);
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
    this.addressRefusal = null;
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
          this.#impactFailed(undefined);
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
    this.#setDeleting({ ...target, loading: false, ...deletePreviewReadError(error) });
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
      await this.#focusRow(focusId);
      await this.#load();
      if (!this.courses.some((row) => row.id === focusId)) await this.#focusRow(NEW);
    });
  }

  #actions(course: Course): TemplateResult {
    return html`<td class="actions-cell">
      <wt-row-actions align="end" label=${`${t("kitchen.course_actions")}: ${course.name}`}>
        ${
          this.address
            ? courseMenuLink("course", course.id, () => void this.address?.rename(course.id))
            : html`<wt-button
                icon="menu-rename"
                data-action="rename"
                @click=${() => void this.#open(course.id, course.name)}
                >${t("kitchen.rename_course")}</wt-button
              >`
        }
        ${
          this.languages
            ? this.address
              ? courseMenuLink("names", course.id, () => void this.address?.openNames(course.id))
              : html`<wt-button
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
            : html`${this.#rowOpener(course)}<span
                  class="open-name"
                  data-test=${`name-${course.id}`}
                  >${course.name}</span
                >`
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

  #rowOpener(course: Course): TemplateResult {
    const label = `${t("kitchen.rename_course")}: ${course.name}`;
    const test = `open-${course.id}`;
    return this.address
      ? rowActivate({
          label,
          test,
          href: courseAddress("course", course.id),
          draggable: false,
          onClick: () => void this.address?.rename(course.id),
        })
      : rowActivate({ label, test, onClick: () => void this.#open(course.id, course.name) });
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
        .readUnreachable=${target.readUnreachable === true}
        .actionError=${target.actionError}
        .copy=${courseDeleteCopy(impact?.target.name ?? target.course.name)}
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
                    · ${countOf("courses.product_count", course.productCount)}`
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
        <thead ${ref(this.#observeHeading)}>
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
            <th scope="col" class="actions-heading">
              <span class="visually-hidden">${t("kitchen.course_actions")}</span>
              ${
                this.showCourseSettings
                  ? html`<wt-icon name="kebab" size="sm" aria-hidden="true"></wt-icon>`
                  : nothing
              }
            </th>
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
                              adding.timing ?? ANY_TIME,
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
    const names = this.editingNames;
    return html`${this.readOnly ? nothing : this.#reorder.liveRegion()}
    ${this.#listRefusals.render(
      this.addressRefusal
        ? t(
            this.addressRefusal === "course.not_found"
              ? "courses.address_unavailable"
              : this.addressRefusal,
          )
        : this.errorKey && codeMessage(this.errorKey),
      t("action.close"),
    )}
    ${
      this.courses.length > 0 || adding !== null
        ? html`<div class="table-read">
            ${this.readFailure ? this.#readNotice(this.readFailure) : nothing}
            ${this.#table(adding)}
          </div>`
        : this.readFailure
          ? this.#readNotice(this.readFailure)
          : this.#coursesRead
            ? emptyReadMessage(t("kitchen.no_courses"))
            : this.#firstRead.render()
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
      names && this.languages
        ? keyed(
            names.id,
            html`<dashboard-course-names-dialog
              .api=${this.api}
              .course=${names}
              .languages=${this.languages}
              @course-names-closed=${(event: CustomEvent<{ saved: boolean }>) => {
                if (this.address) void this.address.closeNames(names.id);
                else {
                  this.editingNames = null;
                  void this.#focusRow(names.id);
                }
                if (event.detail.saved) void this.#load();
              }}
            ></dashboard-course-names-dialog>`,
          )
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
