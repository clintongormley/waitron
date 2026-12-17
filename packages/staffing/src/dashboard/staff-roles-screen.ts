import { LitElement, css, html, nothing, unsafeCSS } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { keyed } from "lit/directives/keyed.js";
import {
  QueryController,
  readFailure,
  codeMessage,
  codeOf,
  currentLocale,
  isUnreachableReadError,
  t as tableText,
  tableNoMatches,
} from "@waitron/dashboard-kit";
import { compareNamedLabels, type DeleteImpact } from "@waitron/shared";
import {
  CALENDAR_COLOUR_TOKENS,
  DialogEntryHistory,
  ListRefusalActions,
  UrlStateController,
  itemEditLink,
  navigationGuardFor,
  rowActionTail,
  baseStyles,
  pageTitleStyles,
  type DataTableColumn,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-data-table.js";
import {
  phoneRowJoined,
  phoneRowLabelled,
} from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import "@waitron/ui/src/components/wt-delete-dialog.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { areaKey } from "../slots.js";
import type { StaffRolesList } from "../staffing-types.js";
import type { ListedStaffRole, StaffingArea, StaffRole, StaffingApi } from "./client.js";
import { staffRoleHref, staffRolesPath } from "./staff-role-address.js";
import { staffRoleDeleteCopy } from "./staff-role-delete-copy.js";
import { holderNames, t, tf } from "./strings.js";
import "./staff-role-dialog.js";

/** How many holders' names the People column shows before "plus N more". */
export const HOLDER_NAMES_SHOWN = 5;

const NO_STAFF_ROLES: readonly ListedStaffRole[] = [];

function placeLabels(places: readonly StaffingArea[]) {
  const names = new Map<string, number>();
  for (const { name } of places) names.set(name, (names.get(name) ?? 0) + 1);
  return places.map(({ area, name }) =>
    (names.get(name) ?? 0) > 1 ? tf(`staffing.role.place_${area.kind}`, { name }) : name,
  );
}

function worksInCell(role: ListedStaffRole) {
  if (role.worksIn === null)
    return html`<span part="everywhere">${t("staffing.role.everywhere")}</span>`;
  if (role.places.length === 0) return t("staffing.role.no_places");
  const names = placeLabels(role.places).slice(0, 3).join(", ");
  return role.places.length <= 3
    ? names
    : tf("staffing.role.holders_more", { names, count: String(role.places.length - 3) });
}

function nameCell(role: ListedStaffRole) {
  return html`<span part="name"
    ><span part=${`swatch swatch-${role.colour}`}></span><span>${role.name}</span></span
  >`;
}

const peopleCell = (role: ListedStaffRole) => holderNames(role.holderNames, HOLDER_NAMES_SHOWN);

function phoneRow(role: ListedStaffRole) {
  return {
    title: nameCell(role),
    detail: phoneRowJoined(
      [
        phoneRowLabelled(t("staffing.role.works_in"), worksInCell(role)),
        role.holderNames.length === 0
          ? peopleCell(role)
          : phoneRowLabelled(t("staffing.role.column.people"), peopleCell(role)),
      ],
      " · ",
    ),
  };
}

const swatchColours = unsafeCSS(
  Object.entries(CALENDAR_COLOUR_TOKENS)
    .map(([colour, { fill }]) => `wt-data-table::part(swatch-${colour}) { background: ${fill}; }`)
    .join("\n"),
);

type Deletion = {
  staffRoleId: string;
  impact: DeleteImpact;
  holderCount: number;
  profiles: { id: string; name: string }[];
  reading: boolean;
  readError: string;
  readUnreachable?: boolean;
  actionError: string;
  busy: boolean;
};

@customElement("dashboard-staff-roles-screen")
export class StaffRolesScreen extends LitElement {
  static override styles = [
    baseStyles,
    pageTitleStyles,
    firstReadNoticeStyles,
    ListRefusalActions.styles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      .heading {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--wt-space-3);
      }
      a {
        color: var(--wt-color-primary-text);
      }
      h1 {
        margin: 0;
      }
      .intro {
        color: var(--wt-color-text-muted);
      }
      .load-alert {
        margin-block-end: var(--wt-space-3);
      }
      .alert {
        color: var(--wt-color-danger);
      }
      /* Cell markup lives in the table's shadow root, so only a part reaches it. */
      /* Baseline-aligned so the name sits on the row's text line; the swatch centres on it. */
      wt-data-table::part(name) {
        display: inline-flex;
        align-items: baseline;
        gap: var(--wt-space-2);
      }
      wt-data-table::part(everywhere) {
        color: var(--wt-color-text-muted);
      }
      wt-data-table::part(swatch) {
        align-self: center;
        flex: none;
        inline-size: var(--wt-space-4);
        block-size: var(--wt-space-4);
        border-radius: var(--wt-radius-sm);
      }
    `,
    swatchColours,
  ];

  @property({ attribute: false }) api!: StaffingApi;
  @property({ type: Boolean }) readOnly = false;
  @property({ type: Boolean }) canOpenAccessRoles = false;
  readonly roleUrl = new UrlStateController(this, () => this.#restoreAddress(), staffRolesPath);
  @property({ attribute: false }) editHistory = new DialogEntryHistory(this.roleUrl, "role");
  @state() private list?: StaffRolesList;
  @state() private loadError?: ReturnType<typeof readFailure>;
  /** A role that vanished during deletion is reported even after the list refreshes. */
  @state() private actionError?: string;
  @state() private savedLinkProblem: string | null = null;
  readonly #savedLinkRefusal = new ListRefusalActions(this, '[data-test="staff-roles"]', () => {
    this.savedLinkProblem = null;
  });
  /** The dialog's subject while it is open: `null` for a new staff role. */
  @state() private editing?: StaffRole | null;
  @state() private deleting?: Deletion;
  /** Replaced each time the delete question opens or closes, so a late answer finds it changed. */
  #deletion?: object;
  #editorOpener?: HTMLElement;
  // The list can refresh before Back removes the address of the editor that closed.
  #closingRole?: string;
  blocksNavigation(): boolean | Promise<void> {
    if (this.deleting?.busy) return true;
    return this.renderRoot.querySelector("staff-role-dialog")?.pendingSave ?? false;
  }

  readonly #queries = new QueryController(
    this,
    () => this.api.liveData,
    (error) => {
      this.loadError = readFailure(error, t("staffing.painter.roles_error"));
    },
    () => {
      this.loadError = undefined;
    },
  );
  override connectedCallback(): void {
    super.connectedCallback();
    void this.#load();
  }

  override disconnectedCallback(): void {
    this.editing = undefined;
    this.#editorOpener = undefined;
    this.#closingRole = undefined;
    this.#closeDelete();
    super.disconnectedCallback();
  }

  async #load(): Promise<void> {
    try {
      await this.api.watchStaffRoles(this.#queries, (list) => {
        this.list = { ...list, staffRoles: [...list.staffRoles].sort(compareNamedLabels) };
        this.loadError = undefined;
        this.#restoreAddress();
      });
    } catch {
      // The controller's error callback has already said why.
    }
  }

  /** With no live updates nothing else reports a write, so the list is read again. */
  async #afterWrite(): Promise<void> {
    if (this.api.liveData === undefined) await this.#load();
  }

  #openDelete(staffRole: StaffRole): void {
    this.actionError = undefined;
    this.#closeDelete();
    this.#deletion = {};
    this.deleting = {
      staffRoleId: staffRole.id,
      impact: {
        target: { id: staffRole.id, name: staffRole.name },
        refusals: [],
        ends: [],
        removes: [],
      },
      holderCount: staffRole.holderIds.length,
      profiles: [],
      reading: true,
      readError: "",
      actionError: "",
      busy: false,
    };
    void this.#readEmptyDevices();
  }

  async #readEmptyDevices(): Promise<void> {
    const current = this.#deletion;
    this.deleting = { ...this.deleting!, reading: true, readError: "" };
    try {
      const profiles = await this.api.profilesLeftEmptyBy(this.deleting.staffRoleId);
      if (current !== this.#deletion) return;
      this.deleting = { ...this.deleting!, profiles, reading: false };
    } catch (error) {
      if (current !== this.#deletion) return;
      if (codeOf(error) === "staff_role.not_found") {
        this.#staffRoleGone();
        return;
      }
      const readUnreachable = isUnreachableReadError(error);
      this.deleting = {
        ...this.deleting!,
        reading: false,
        readUnreachable,
        readError: readUnreachable
          ? readStateCopy(currentLocale()).unreachable
          : tf("staffing.role.load_error", { reason: codeMessage(codeOf(error)) }),
      };
    }
  }

  #closeDelete(): void {
    this.#deletion = undefined;
    this.deleting = undefined;
  }

  /** The role was deleted elsewhere: the question closes, the page says so and the list is read again. */
  #staffRoleGone(): void {
    this.#closeDelete();
    this.actionError = codeMessage("staff_role.not_found");
    void this.#load();
  }

  async #delete(staffRoleId: string): Promise<void> {
    const deletion = this.deleting!;
    if (deletion.busy || deletion.reading || deletion.readError) return;
    const current = this.#deletion;
    this.deleting = { ...deletion, busy: true, actionError: "" };
    try {
      await this.api.deleteStaffRole(staffRoleId);
    } catch (error) {
      if (current !== this.#deletion) return;
      if (codeOf(error) === "staff_role.not_found") {
        this.#staffRoleGone();
        return;
      }
      this.deleting = {
        ...this.deleting,
        busy: false,
        actionError: tf("staffing.role.delete_error", { reason: codeMessage(codeOf(error)) }),
      };
      return;
    }
    if (current !== this.#deletion) return;
    this.#closeDelete();
    await this.#afterWrite();
  }

  #restoreAddress(): void {
    if (this.roleUrl.read("dashboard") !== "staff-roles" || this.deleting?.busy) return;
    const id = this.roleUrl.read("role");
    if (id === this.#closingRole) return;
    this.#closingRole = undefined;
    if (id === null) {
      if (this.editing) this.#clearEditor();
      return;
    }
    if (!this.readOnly && this.editing?.id === id) return;
    this.editing = undefined;
    this.#editorOpener = undefined;
    this.#closeDelete();
    if (!this.list) return;

    const role = this.list.staffRoles.find((row) => row.id === id);
    if (role && !this.readOnly) {
      this.#savedLinkRefusal.clear();
      this.actionError = undefined;
      this.editing = role;
      return;
    }
    if (this.loadError) return;
    this.savedLinkProblem = this.readOnly
      ? role
        ? tf("staffing.role.edit_forbidden_named", { name: role.name })
        : t("staffing.role.edit_forbidden")
      : t("staffing.role.link_unavailable");
    void this.roleUrl.write({ role: null }, true);
  }

  async #openEdit(staffRole: StaffRole, opener: HTMLElement): Promise<void> {
    this.#savedLinkRefusal.clear();
    if (this.roleUrl.read("dashboard") === "staff-roles") {
      await this.editHistory.push(staffRole.id);
      if (!this.isConnected || this.roleUrl.read("role") !== staffRole.id) return;
      this.#restoreAddress();
    } else {
      this.actionError = undefined;
      this.editing = staffRole;
    }
    if (this.editing?.id === staffRole.id) this.#editorOpener = opener;
  }

  #clearEditor(): void {
    const opener = this.#editorOpener;
    this.#editorOpener = undefined;
    this.editing = undefined;
    void this.updateComplete.then(() => {
      if (!this.isConnected || this.editing !== undefined) return;
      const target = opener?.isConnected ? opener : this.renderRoot.querySelector("h1");
      target?.focus();
    });
  }

  #closeEditor(wrote: boolean): void {
    const id = this.editing?.id;
    if (id !== undefined) this.#clearEditor();
    else this.editing = undefined;
    if (id !== undefined && this.roleUrl.read("role") === id) {
      this.#closingRole = id;
      if (!navigationGuardFor(window)?.hasPendingNavigation)
        void Promise.resolve(this.editHistory.close(id)).then(() => this.#restoreAddress());
    }
    if (wrote) void this.#afterWrite();
  }

  #rowMenu(staffRole: StaffRole) {
    return html`<wt-row-actions label=${tf("staffing.role.actions", { name: staffRole.name })}>
      ${itemEditLink({
        test: `edit-${staffRole.id}`,
        href: staffRoleHref(staffRole.id),
        disabled: false,
        content: t("staffing.role.edit_dialog"),
        open: (link) => {
          const menu = link.closest("wt-row-actions")!;
          menu.hide();
          void this.#openEdit(staffRole, menu);
        },
      })}
      ${rowActionTail(true, [
        html`<wt-button
          icon="menu-delete"
          variant="danger"
          data-test=${`delete-${staffRole.id}`}
          @click=${() => this.#openDelete(staffRole)}
          >${t("staffing.role.delete_dialog")}</wt-button
        >`,
      ])}
    </wt-row-actions>`;
  }

  #columns(): DataTableColumn<ListedStaffRole>[] {
    const areas = this.list?.areas ?? [];
    const labels = placeLabels(areas);
    const options = areas.map(({ area }, index) => ({
      value: areaKey(area),
      label: labels[index]!,
    }));
    const allPlaces = options.map(({ value }) => value);
    const columns: DataTableColumn<ListedStaffRole>[] = [
      {
        key: "name",
        label: t("staffing.role.column.name"),
        cell: nameCell,
      },
      {
        key: "works-in",
        label: t("staffing.role.works_in"),
        choosable: "shown",
        cell: worksInCell,
        filter: {
          label: t("staffing.role.works_in"),
          allLabel: t("staffing.role.any_place"),
          preserveOrder: true,
          multiple: true,
          value: (role) => role.worksIn?.map(areaKey) ?? allPlaces,
          options,
        },
      },
      {
        key: "people",
        choosable: "shown",
        label: t("staffing.role.column.people"),
        cell: peopleCell,
      },
    ];
    if (this.readOnly) return columns;
    return [
      ...columns,
      {
        key: "actions",
        label: t("staffing.role.column.actions"),
        pinned: "end",
        cell: (staffRole) => this.#rowMenu(staffRole),
      },
    ];
  }

  #deleteDialog() {
    const deletion = this.deleting;
    if (!deletion) return nothing;
    return keyed(
      this.#deletion,
      html`<wt-delete-dialog
        data-test="delete-staff-role"
        .open=${true}
        .impact=${deletion.impact}
        .submitting=${deletion.busy}
        .actionError=${deletion.actionError}
        .loading=${deletion.reading}
        .readError=${deletion.readError}
        .readUnreachable=${deletion.readUnreachable === true}
        .copy=${staffRoleDeleteCopy(deletion.impact.target.name, deletion.holderCount, deletion.profiles)}
        @wt-delete-retry=${(event: Event) => {
          event.stopPropagation();
          void this.#readEmptyDevices();
        }}
        @wt-delete-confirm=${(event: CustomEvent<{ id: string }>) => {
          event.stopPropagation();
          void this.#delete(event.detail.id);
        }}
        @wt-close=${(event: Event) => {
          event.stopPropagation();
          if (!this.deleting?.busy) this.#closeDelete();
        }}
      ></wt-delete-dialog>`,
    );
  }

  override render() {
    const staffRoles = this.list?.staffRoles;
    const failure = this.loadError && { ...this.loadError, retry: () => this.#load() };
    const visible = this.editing === undefined ? failure : undefined;
    return html`<div class="heading">
        <h1 tabindex="-1">${t("staffing.role.title")}</h1>
        ${
          this.readOnly
            ? nothing
            : html`<wt-button
                data-test="new-staff-role"
                @click=${() => {
                  this.#savedLinkRefusal.clear();
                  this.actionError = undefined;
                  this.editing = null;
                }}
                >${t("staffing.role.new")}</wt-button
              >`
        }
      </div>
      <p class="intro">${t("staffing.role.intro")}</p>
      ${this.canOpenAccessRoles ? html`<p><a href="/access-roles">${t("staffing.role.access_roles")}</a></p>` : nothing}
      ${
        staffRoles && visible
          ? html`<div class="load-alert" data-test="load-alert">
              ${firstReadNotice(visible.unreachable ? "unreachable" : { failed: visible.message }, readStateCopy(currentLocale()), visible.retry, true)}
            </div>`
          : nothing
      }
      ${
        this.actionError
          ? html`<p class="alert" role="alert" data-test="action-alert">${this.actionError}</p>`
          : nothing
      }
      <wt-data-table
        data-test="staff-roles"
        ?hidden=${!staffRoles && failure && !visible}
        wrap-to-fit
        viewKey="waitron.staff-roles.table"
        customiseColumnsLabel=${tableText("table.customise_columns")}
        customiseLabel=${tableText("table.customise")}
        restoreColumnsLabel=${tableText("table.restore_columns")}
        doneLabel=${tableText("table.done")}
        moveColumnLabel=${tableText("table.move_column")}
        showColumnLabel=${tableText("table.show_column")}
        hideColumnLabel=${tableText("table.hide_column")}
        alwaysShownColumnLabel=${tableText("table.column_always_shown")}
        lastShownColumnLabel=${tableText("table.column_last_shown")}
        columnPositionLabel=${tableText("table.column_position")}
        filtersLabel=${tableText("table.filters")}
        filteredColumnLabel=${tableText("table.filtered_column")}
        filtersClearAllLabel=${tableText("table.filters_clear_all")}
        filtersCloseLabel=${tableText("table.filters_close")}
        filterSearchPlaceholder=${t("staffing.role.search")}
        filterNoResultsLabel=${t("staffing.role.no_results")}
        noMatchesMessage=${tableNoMatches()}
        aria-label=${t("staffing.role.title")}
        .rows=${staffRoles ?? NO_STAFF_ROLES}
        .columns=${this.#columns()}
        .phoneRow=${phoneRow}
        .rowKey=${(staffRole: ListedStaffRole) => staffRole.id}
        .rowClick=${this.readOnly ? undefined : (role: ListedStaffRole, opener: HTMLElement) => void this.#openEdit(role, opener)}
        .rowHref=${(role: ListedStaffRole) => staffRoleHref(role.id)}
        .rowClickLabel=${(role: ListedStaffRole) => tf("staffing.role.edit_named", { name: role.name })}
        .loading=${staffRoles === undefined && this.loadError === undefined}
        .loadingMessage=${t("staffing.role.loading")}
        .readError=${staffRoles === undefined ? visible : undefined}
        .emptyMessage=${staffRoles ? t("staffing.role.empty") : ""}
        >${this.#savedLinkRefusal.render(
          this.savedLinkProblem,
          t("staffing.role.close_notice"),
          "row-refusal",
        )}</wt-data-table
      >
      ${
        this.readOnly
          ? nothing
          : html`<staff-role-dialog
              .api=${this.api}
              .staffRole=${this.editing ?? undefined}
              .parentError=${failure}
              .open=${this.editing !== undefined}
              .staffRoles=${staffRoles ?? NO_STAFF_ROLES}
              @staff-role-close=${(event: CustomEvent<{ wrote: boolean }>) => this.#closeEditor(event.detail.wrote)}
            ></staff-role-dialog>`
      }
      ${this.#deleteDialog()}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-staff-roles-screen": StaffRolesScreen;
  }
}
