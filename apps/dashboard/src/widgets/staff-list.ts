import { LitElement, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { contractHref } from "@waitron/dashboard-modules";
import { tableNoMatches } from "@waitron/dashboard-kit";
import { itemEditLink, rowActionTail, type DataTableColumn } from "@waitron/ui";
import type { TableReadError } from "@waitron/ui/src/components/wt-data-table-message.js";
import {
  phoneRowJoined,
  phoneRowLabelled,
  type TablePhoneRow,
} from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-data-table.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import { currentLocale, pageRangeLabel, t } from "../i18n/t.js";
import { accessRoleName, statusName } from "../i18n/domain.js";
import type { AccessRole, PersonSummary } from "../api/staff-api.js";
import "./status-dot.js";

import { staffPersonHref } from "../screens/staff-address.js";

const personKey = (person: PersonSummary): string => person.personId;
const personHref = (person: PersonSummary): string => staffPersonHref(person.personId);

const personStatus = (person: PersonSummary) =>
  html`<dashboard-status-dot
      tone=${person.status === "active" ? "success" : person.status === "pending" ? "warning" : "muted"}
    ></dashboard-status-dot
    >${statusName(person.status)}`;

export interface EditPersonDetail {
  personId: string;
  opener?: HTMLElement;
}

@customElement("dashboard-staff-list")
export class StaffList extends LitElement {
  @property({ type: Boolean }) staffingEnabled = false;
  @property({ type: Boolean }) loading = false;
  @property({ attribute: false }) readError?: TableReadError;
  @property({ attribute: false }) accessRoles: AccessRole[] = [];
  @property({ attribute: false }) people: PersonSummary[] = [];
  @property({ attribute: false }) serverPaging?: { page: number; pageSize: number; total: number };

  @property({ attribute: false }) currentPersonId: string | null = null;
  @property({ type: Boolean }) canOpenContracts = false;
  @property({ type: Boolean }) canAdminister = false;
  @property({ type: Boolean }) canExportPersonalData = false;
  @property({ attribute: false }) downloadingPersonId: string | null = null;
  @property() searchTerm = "";
  @property() emptyMessage?: string;

  #emitEdit(detail: EditPersonDetail): void {
    this.dispatchEvent(
      new CustomEvent<EditPersonDetail>("edit-person", { detail, bubbles: true, composed: true }),
    );
  }

  #tableViewMemo?: {
    inputs: readonly unknown[];
    columns: DataTableColumn<PersonSummary>[];
    phoneRow: (person: PersonSummary) => TablePhoneRow;
  };

  #tableView() {
    const inputs = [
      this.staffingEnabled,
      currentLocale(),
      this.accessRoles,
      this.currentPersonId,
      this.canOpenContracts,
      this.canAdminister,
      this.canExportPersonalData,
      this.downloadingPersonId,
    ];
    if (this.#tableViewMemo?.inputs.every((input, index) => input === inputs[index]))
      return this.#tableViewMemo;
    const rolesById = new Map(
      this.accessRoles.map((role) => [role.id, accessRoleName(role, this.accessRoles)]),
    );
    const roleNames = (person: PersonSummary) =>
      person.roleIds
        .map((id) => rolesById.get(id))
        .filter(Boolean)
        .join(", ");
    const heldRoleNames = (person: PersonSummary) =>
      roleNames(person) || t("person.no_access_role");
    const staffRoleNames = (person: PersonSummary) => person.staffRoleNames?.join(", ") ?? "";
    const staffRoles: DataTableColumn<PersonSummary> = {
      key: "staffRoles",
      choosable: "shown",
      label: t("person.job_roles"),
      cell: (person) => staffRoleNames(person) || "—",
      sortValue: staffRoleNames,
    };
    const columns: DataTableColumn<PersonSummary>[] = [
      {
        key: "displayName",
        label: t("staff.field_display_name"),
        cell: (person) => person.displayName,
        sortValue: (person) => person.displayName,
        searchValue: (person) =>
          [person.displayName, person.firstNames, person.lastNames].filter(Boolean).join(" "),
      },
      {
        key: "legalName",
        choosable: "hidden",
        label: t("staff.field_legal_name"),
        cell: (person) =>
          person.lastNames || person.firstNames
            ? [person.lastNames, person.firstNames].filter(Boolean).join(", ")
            : "—",
        sortValue: (person) => `${person.lastNames ?? ""}, ${person.firstNames ?? ""}`,
      },
      {
        key: "role",
        choosable: "shown",
        label: t("staff.field_role"),
        cell: heldRoleNames,
        sortValue: heldRoleNames,
        filter: {
          label: t("staff.filter_role"),
          allLabel: t("staff.filter_all_roles"),
          multiple: true,
          value: (person) => person.roleIds,
          options: [...rolesById]
            .sort(([, a], [, b]) => a.localeCompare(b, currentLocale()))
            .map(([value, label]) => ({ value, label })),
        },
      },
      ...(this.staffingEnabled ? [staffRoles] : []),
      {
        key: "email",
        choosable: "shown",
        label: t("staff.field_email"),
        cell: (person) => person.email ?? "—",
        sortValue: (person) => person.email ?? "",
        searchValue: (person) => person.email ?? "",
      },
      {
        key: "telephone",
        choosable: "shown",
        label: t("staff.field_telephone"),
        cell: (person) => person.telephone ?? "—",
        sortValue: (person) => person.telephone ?? "",
        searchValue: (person) => person.telephone ?? "",
      },
      {
        key: "status",
        choosable: "shown",
        label: t("staff.field_status"),
        cell: personStatus,
        sortValue: (person) => statusName(person.status),
        filter: {
          label: t("staff.filter_status"),
          allLabel: t("staff.filter_all_statuses"),
          preserveOrder: true,
          help: {
            label: t("staff.filter_current_help_label"),
            text: t("staff.filter_current_help"),
          },
          value: ({ status }) => (status === "suspended" ? status : [status, "current"]),
          options: [
            { value: "current", label: t("staff.filter_current") },
            ...(["active", "pending", "suspended"] as const).map((value) => ({
              value,
              label: statusName(value),
            })),
          ],
        },
      },
      {
        key: "actions",
        label: t("staff.actions"),
        align: "end",
        pinned: "end",
        cell: (person) => html`
          <wt-row-actions label=${`${t("staff.actions")}: ${person.displayName}`}>
            ${itemEditLink({
              href: personHref(person),
              test: `edit-${person.personId}`,
              disabled: false,
              content: t("action.edit_dialog"),
              open: (link) => {
                const menu = link.closest("wt-row-actions")!;
                menu.hide();
                this.#emitEdit({ personId: person.personId, opener: menu });
              },
            })}
            ${
              this.canOpenContracts && person.status !== "suspended"
                ? html`<a
                    href=${contractHref(person.personId)}
                    data-test=${`contract-${person.personId}`}
                    ><wt-icon name="menu-contract" size="lg"></wt-icon
                    >${t("person.open_contract")}</a
                  >`
                : nothing
            }
            ${this.#action(person, "reset-login", "menu-reset-login", t("person.reset_login"))}
            ${this.#action(person, "reset-pin", "menu-reset-pin", t("person.reset_pin"))}
            ${
              person.status === "suspended"
                ? this.#action(person, "reactivate", "menu-invite", t("person.enable_and_invite"))
                : nothing
            }
            ${person.status === "pending" ? this.#action(person, "resend-invitation", "menu-resend", t("person.resend_invitation")) : nothing}
            ${this.#downloadData(person)}
            ${
              person.status === "suspended"
                ? nothing
                : rowActionTail(true, [
                    this.#action(person, "disable", "menu-disable", t("person.disable")),
                  ])
            }
          </wt-row-actions>
        `,
      },
    ];
    return (this.#tableViewMemo = {
      inputs,
      columns,
      phoneRow: (person) => ({
        title: person.displayName,
        end: personStatus(person),
        detail: phoneRowJoined(
          [
            roleNames(person),
            person.staffRoleNames?.length
              ? phoneRowLabelled(t("person.job_roles"), staffRoleNames(person))
              : nothing,
            person.email ?? "",
          ],
          " · ",
        ),
      }),
    });
  }

  #action(person: PersonSummary, action: string, icon: string, label: string) {
    if (!this.canAdminister) return nothing;
    return this.#menuItem(
      `${action}-${person.personId}`,
      action === "disable" && person.personId === this.currentPersonId,
      icon,
      `${label}…`,
      "person-action",
      { personId: person.personId, action },
    );
  }

  #downloadData(person: PersonSummary) {
    if (!this.canExportPersonalData) return nothing;
    return this.#menuItem(
      `download-data-${person.personId}`,
      this.downloadingPersonId !== null,
      "menu-download",
      t("person.download_data"),
      "download-person-data",
      { personId: person.personId },
    );
  }

  #menuItem(
    test: string,
    disabled: boolean,
    icon: string,
    label: string,
    name: string,
    detail: object,
  ) {
    return html`<wt-button
      icon=${icon}
      data-test=${test}
      ?disabled=${disabled}
      @click=${(event: Event) => {
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
      }}
      >${label}</wt-button
    >`;
  }

  override render() {
    const { columns, phoneRow } = this.#tableView();
    return html`
      <wt-data-table
        .loading=${this.loading}
        .readError=${this.readError}
        loadingMessage=${t("staff.loading")}
        noMatchesMessage=${tableNoMatches()}
        filterSearchPlaceholder=${t("categories.combobox_search")}
        filterNoResultsLabel=${t("categories.combobox_no_results")}
        aria-label=${t("staff.title")}
        viewKey="waitron.staff.table"
        customiseColumnsLabel=${t("table.customise_columns")}
        customiseLabel=${t("table.customise")}
        restoreColumnsLabel=${t("table.restore_columns")}
        doneLabel=${t("table.done")}
        moveColumnLabel=${t("table.move_column")}
        showColumnLabel=${t("table.show_column")}
        hideColumnLabel=${t("table.hide_column")}
        alwaysShownColumnLabel=${t("table.column_always_shown")}
        lastShownColumnLabel=${t("table.column_last_shown")}
        columnPositionLabel=${t("table.column_position")}
        .serverPaging=${this.serverPaging}
        filtersLabel=${t("table.filters")}
        filteredColumnLabel=${t("table.filtered_column")}
        filtersClearAllLabel=${t("table.filters_clear_all")}
        filtersCloseLabel=${t("table.filters_close")}
        previousPageLabel=${t("table.previous_page")}
        nextPageLabel=${t("table.next_page")}
        .pageRangeLabel=${pageRangeLabel}
        .rows=${this.people}
        .searchTerm=${this.searchTerm}
        .columns=${columns}
        .phoneRow=${phoneRow}
        .rowKey=${personKey}
        .rowHref=${personHref}
        .rowClick=${(person: PersonSummary, opener: HTMLElement) =>
          this.#emitEdit({ personId: person.personId, opener })}
        .rowClickLabel=${(person: PersonSummary) => `${t("action.edit")}: ${person.displayName}`}
        .emptyMessage=${this.emptyMessage ?? t("staff.empty")}
        ><slot name="toolbar-search" slot="toolbar-search"></slot
        ><slot name="toolbar-bottom" slot="toolbar-bottom"></slot
        ><slot name="row-refusal" slot="row-refusal"></slot
        ><slot name="empty-action" slot="empty-action"></slot
      ></wt-data-table>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-staff-list": StaffList;
  }
}
