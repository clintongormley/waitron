import {
  ListRefusalActions,
  MediaQueryController,
  rowActionTail,
  baseStyles,
  pageTitleStyles,
  draftScopeFor,
  saveActionState,
  submitOnEnter,
  EMPTY_REQUIRED,
  FormFeedback,
  itemEditLink,
  navigationGuardFor,
  UrlStateController,
} from "@waitron/ui";
import { holderNames, invalidFieldsMessage, tableNoMatches } from "@waitron/dashboard-kit";
import type { DraftScope, LeaveCoordinator, LeaveReason } from "@waitron/ui";
import type { DataTableColumn } from "@waitron/ui/src/components/wt-data-table.js";
import { LitElement, type PropertyValues, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-switch.js";
import "@waitron/ui/src/components/wt-data-table.js";
import "@waitron/ui/src/components/wt-lozenge.js";
import {
  phoneRowJoined,
  phoneRowLabelled,
} from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-delete-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import { AccessRoleAddress, accessRoleHref } from "./access-role-address.js";
import { dashboardPath } from "../navigation.js";
import { deepActiveElement } from "@waitron/ui/src/tabbable.js";
import { guideHref } from "../help-guide.js";
import { listNameBadgeStyles, listNameWithBadge } from "../widgets/list-name-badge.js";
import { titleRowStyles } from "../widgets/title-row.js";
import {
  dashboardReadError,
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import type { DashboardApi } from "../api/client.js";
import type { AccessRole } from "../api/staff-api.js";
import { DashboardQueries } from "../api/query-controller.js";
import { codeMessage } from "../i18n/codes.js";
import { accessRoleName, accessRoleNameParts } from "../i18n/domain.js";
import "@waitron/ui/src/components/wt-disclosure.js";
import { DRAWER_BREAKPOINT } from "../sidebar-fold.js";
import { switchHintStyles, switchWithHint } from "../widgets/switch-hint.js";
import { conjunctionList } from "../i18n/list.js";
import { PERMISSION_NEEDS, PERMISSION_TEXT, type PermissionArea } from "../i18n/permissions.js";
import { currentLocale, fill, t } from "../i18n/t.js";

type Draft = { name: string; permissions: string[] };
const same = (a: Draft, b: Draft) =>
  a.name === b.name && a.permissions.join("\n") === b.permissions.join("\n");
const areas: PermissionArea[] = ["sales", "reports", "people", "venue"];

function roleBadge(qualifier?: string) {
  return qualifier
    ? html`<wt-lozenge part="row-badge" tone="neutral">${qualifier}</wt-lozenge>`
    : nothing;
}

function peopleDetail(role: AccessRole, shown?: number) {
  if (role.holderNames?.length === 0) return holderNames(role.holderNames);
  return phoneRowLabelled(t("access_roles.people"), peopleCell(role, shown));
}

function peopleCell(role: AccessRole, shown?: number) {
  return role.holderNames ? holderNames(role.holderNames, shown) : String(role.holderCount);
}

@customElement("dashboard-access-roles-screen")
export class AccessRolesScreen extends LitElement {
  static override styles = [
    switchHintStyles,
    ListRefusalActions.styles,
    baseStyles,
    pageTitleStyles,
    titleRowStyles,
    dashboardReadNoticeStyles,
    listNameBadgeStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      .actions,
      .toolbar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-3);
      }
      .toolbar {
        margin-block: var(--wt-space-4);
      }
      h1 {
        margin: var(--wt-space-4) 0;
        overflow-wrap: anywhere;
      }
      h2 {
        font-size: var(--wt-font-size-lg);
        margin: 0 0 var(--wt-space-3);
      }
      .editor {
        max-width: var(--wt-form-max-width);
      }
      section {
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface);
        padding: var(--wt-space-4);
        margin-block: var(--wt-space-4);
      }
      .permission,
      .switch-label {
        position: relative;
        width: fit-content;
        max-width: 100%;
      }
      .permission {
        margin-block: var(--wt-space-2);
      }
      .permission.inset {
        margin-inline-start: calc(var(--wt-tap-min) + var(--wt-space-3));
      }
      .inset:has(.switch-hint):has([data-help-on]) {
        margin-block-end: calc(var(--wt-help-badge-target) / 2);
      }
      .folds {
        padding: 0;
      }
      wt-disclosure + wt-disclosure {
        border-block-start: 1px solid var(--wt-color-border);
      }
      wt-switch {
        display: block;
        overflow-wrap: anywhere;
      }
      .load-error {
        margin-block-end: var(--wt-space-3);
      }
      .note {
        color: var(--wt-color-text-muted);
      }
    `,
  ];
  @property({ attribute: false }) api!: DashboardApi;
  @property({ attribute: false }) viewerPermissions: readonly string[] = [];
  readonly #url = new UrlStateController(this, () => this.#restoreAddress(), dashboardPath);
  @property({ attribute: false }) address = new AccessRoleAddress(this.#url);
  @state() private linkUnavailable = false;
  readonly #listRefusals = new ListRefusalActions(
    this,
    'wt-data-table[viewKey="waitron.access-roles.table"]',
    () => {
      this.linkUnavailable = false;
      this.pageError = "";
    },
  );
  @state() private roles: AccessRole[] = [];
  @state() private loaded = false;
  @state() private readError: unknown;
  @state() private editing: AccessRole | "new" | null = null;
  @state() private name = "";
  @state() private permissions: string[] = [];
  @state() private busy = false;
  @state() private stale = false;
  readonly #feedback = new FormFeedback(this);
  @state() private nameRefusal = "";
  @state() private error = "";
  /** A refusal whose dialog and editor have both closed. */
  @state() private pageError = "";
  @state() private confirmation: "copy" | "delete" | null = null;
  /** The role as the delete question shows it, read from the list when Delete was pressed. */
  @state() private deleteAsked: AccessRole | null = null;
  @state() private copyName = "";
  @state() private copyError = "";
  @state() private copyAttempted = false;
  @state() private copyNameRefusal = "";
  readonly #copyOwner = {};
  #confirmationFromList = false;
  #addressId: string | null = null;
  #addressPending = false;
  #returnToMenu = false;
  #pendingSave?: Promise<boolean>;
  #scope?: DraftScope<Draft>;
  #copyScope?: DraftScope<Draft>;
  #leave?: LeaveCoordinator;
  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.readError = error;
    },
  );

  readonly #phone = new MediaQueryController(this, DRAWER_BREAKPOINT, () => void this.#resize());
  readonly #openSections = new Set<PermissionArea>();
  async #resize() {
    const focused = this.shadowRoot?.activeElement;
    const permission = focused?.matches("wt-switch") ? focused.getAttribute("name") : null;
    if (permission && this.#phone.matches)
      this.#openSections.add(PERMISSION_TEXT[permission]?.area ?? "venue");
    this.requestUpdate();
    if (permission) {
      await this.updateComplete;
      this.renderRoot
        .querySelector<HTMLElement>(`wt-switch[name="${CSS.escape(permission)}"]`)
        ?.focus();
    }
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.#load();
  }
  override disconnectedCallback(): void {
    this.#clearConfirmation();
    this.#clearEditor();
    this.#addressId = null;
    this.#addressPending = false;
    super.disconnectedCallback();
  }
  /** A delete question shows its role's saved name and holder count as they were when asked; a
   * list that shows either otherwise, or no such role, closes it unless its delete is being sent,
   * and a refusal the closed question held is said in the editor, or on the page when the editor
   * closes too. Delete is offered only while the editor's draft is unchanged, so refreshing the
   * editor from the list discards nothing the person typed. */
  override willUpdate(changed: PropertyValues): void {
    this.#keepRetryFocus();
    const asked = this.deleteAsked;
    if (!(changed.has("roles") || changed.has("busy"))) return;
    if (this.confirmation !== "delete" || asked === null || this.busy) return;
    const current = this.roles.find((role) => role.id === asked.id);
    if (current?.name === asked.name && current.holderCount === asked.holderCount) return;
    const refusal = this.copyError;
    const fromList = this.#confirmationFromList;
    this.#clearConfirmation();
    if (!fromList && current) {
      this.#open(current);
      this.error = refusal;
      return;
    }
    if (!fromList) this.#finishEditor();
    this.pageError = refusal;
  }
  /** Runs before the delete dialog updates, so a question that Cancel, a refresh or a delete closes
   * with the editor hands focus to Add rather than the first control on the screen. */
  override updated(changed: PropertyValues): void {
    if (changed.get("confirmation") === "delete")
      this.renderRoot.querySelector("wt-delete-dialog")!.opener =
        this.renderRoot.querySelector<HTMLElement>("[data-test=create]");
  }
  private get loadError(): boolean {
    return this.#queries.failing("listAccessRoles");
  }
  async #load(): Promise<void> {
    await this.#queries
      .watch("listAccessRoles", [], (roles) => {
        this.roles = roles;
        this.loaded = true;
        this.#restoreAddress();
      })
      .catch(() => {});
  }
  async #retry(): Promise<void> {
    await this.#queries.settled("listAccessRoles");
    if (this.loadError) await this.#load();
  }
  /** The list's Try again sits in the table's own shadow root. */
  #keepRetryFocus(): void {
    const active = this.shadowRoot?.activeElement;
    const retry = active?.localName === "wt-data-table" ? active.shadowRoot?.activeElement : active;
    if (!this.loadError && retry?.hasAttribute("data-first-read-retry"))
      this.renderRoot.querySelector("h1")?.focus();
  }
  #draft(): Draft {
    return { name: this.name.trim(), permissions: [...this.permissions].sort() };
  }
  #role(): AccessRole | null {
    return typeof this.editing === "object" ? this.editing : null;
  }
  #canChange(role: AccessRole): boolean {
    return role.permissions.every((permission) => this.viewerPermissions.includes(permission));
  }
  async #reloadEditor(): Promise<void> {
    const role = this.#role();
    if (!role || this.busy) return;
    if (
      this.#leave &&
      (await this.#leave.request({ scopes: [this], reason: "navigation", proceed() {} })) !==
        "proceeded"
    )
      return;
    if (this.editing !== role) return;
    this.busy = true;
    try {
      await this.#load();
      if (this.editing !== role || this.loadError) return;
      const current = this.roles.find((item) => item.id === role.id);
      if (current) {
        this.#open(current);
        await this.updateComplete;
        this.renderRoot.querySelector("h1")?.focus();
      } else if (this.address.id === role.id) this.#unavailable(role.id);
    } finally {
      this.busy = false;
    }
  }

  #restoreAddress(): void {
    if (!this.address.onList) {
      if (this.editing === null) this.#addressId = null;
      return;
    }
    const id = this.address.id;
    if (id !== this.#addressId) {
      const previous = this.#addressId;
      this.#addressId = id;
      this.#addressPending = id !== null;
      if (id !== null) this.linkUnavailable = false;
      this.#clearConfirmation();
      this.#clearEditor();
      if (id === null && previous !== null) {
        void this.#focusList(previous, this.#returnToMenu);
        this.#returnToMenu = false;
      }
    }
    if (id === null || !this.#addressPending || !this.loaded || this.loadError) return;
    this.#addressPending = false;
    const role = id === "new" ? "new" : this.roles.find((item) => item.id === id);
    if (!role) {
      this.#unavailable(id);
      return;
    }
    this.#open(role);
    void this.updateComplete.then(() => {
      if (this.address.id === id && this.isConnected)
        this.shadowRoot!.querySelector<HTMLElement>(id === "new" ? "wt-input" : "h1")?.focus();
    });
  }

  #unavailable(id: string): void {
    this.#clearEditor();
    this.linkUnavailable = true;
    void Promise.resolve(this.address.clear(id)).then(() => this.#restoreAddress());
  }

  async #openLinked(role: AccessRole | "new", fromMenu = false): Promise<void> {
    if (this.busy) return;
    if (!this.address.onList) {
      this.#open(role);
      return;
    }
    this.#returnToMenu = fromMenu;
    await this.address.open(role === "new" ? role : role.id);
    this.#restoreAddress();
  }

  async #focusList(id: string, fromMenu: boolean): Promise<void> {
    await this.updateComplete;
    const table = this.shadowRoot!.querySelector("wt-data-table");
    await table?.updateComplete;
    const row = table?.shadowRoot?.querySelector(`tr[data-row-key="${CSS.escape(id)}"]`);
    const menu = fromMenu ? row?.querySelector("wt-row-actions") : null;
    await menu?.updateComplete;
    if (!this.isConnected || this.editing !== null) return;
    const target = fromMenu
      ? menu?.shadowRoot?.querySelector("button")
      : row?.querySelector<HTMLElement>(".row-activate");
    (target?.isConnected ? target : this.shadowRoot!.querySelector("h1"))?.focus();
  }

  #open(role: AccessRole | "new"): void {
    this.linkUnavailable = false;
    this.pageError = "";
    this.editing = role === "new" ? "new" : structuredClone(role);
    this.name = role === "new" ? "" : (role.name ?? "");
    this.permissions = role === "new" ? [] : [...role.permissions];
    this.error = this.nameRefusal = "";
    this.stale = false;
    this.#feedback.reset();
    this.#scope?.dispose();
    const draft = draftScopeFor<Draft>(this, {
      id: this,
      current: () => this.#draft(),
      snapshot: (value) => structuredClone(value),
      equal: same,
      restore: (value) => {
        this.name = value.name;
        this.permissions = [...value.permissions];
      },
    });
    this.#scope = draft.scope;
    this.#leave = draft.coordinator;
  }
  #clearEditor(): void {
    this.#openSections.clear();
    this.editing = null;
    this.#scope?.dispose();
    this.#scope = undefined;
  }

  #finishEditor(): void {
    const id = this.editing === "new" ? "new" : this.editing?.id;
    this.#clearEditor();
    if (id !== undefined && !navigationGuardFor(window)?.hasPendingNavigation)
      void Promise.resolve(this.address.close(id)).then(() => this.#restoreAddress());
  }

  async #close(reason: LeaveReason = "navigation"): Promise<void> {
    if (this.busy) return;
    if (
      this.#leave &&
      (await this.#leave.request({ scopes: [this], reason, proceed() {} })) !== "proceeded"
    )
      return;
    this.#finishEditor();
  }

  blocksNavigation(): Promise<boolean> | true | undefined {
    return this.#pendingSave ?? (this.busy && this.confirmation ? true : undefined);
  }

  #changeName(value: string): void {
    this.name = value;
    this.nameRefusal = "";
    this.#scope?.changed();
  }
  #toggle(permission: string, checked: boolean): void {
    if (
      !this.viewerPermissions.includes(permission) ||
      (this.#role() !== null && !this.#canChange(this.#role()!)) ||
      this.#role()?.builtInKey === "admin" ||
      this.busy
    )
      return;
    this.permissions = checked
      ? [...new Set([...this.permissions, permission])]
      : this.permissions.filter((p) => p !== permission);
    this.#scope?.changed();
  }
  #failure(error: unknown): string {
    return codeMessage((error as { code?: string })?.code ?? "management.failed");
  }
  #isNameFailure(error: unknown): boolean {
    return ["role.name_taken", "role.name_required"].includes(
      (error as { code?: string })?.code ?? "",
    );
  }
  async #save(): Promise<void> {
    if (this.busy || !this.#scope?.isDirty()) return;
    const pending = this.#saveDraft(this.#scope);
    this.#pendingSave = pending;
    let saved: boolean;
    try {
      saved = await pending;
    } finally {
      this.#pendingSave = undefined;
    }
    if (saved) {
      this.#finishEditor();
      void this.#load();
    }
  }

  async #saveDraft(scope: DraftScope<Draft>): Promise<boolean> {
    this.#feedback.press();
    this.error = this.nameRefusal = "";
    const submitted = this.#draft();
    const role = this.#role();
    if ((!role || !role.builtInKey) && !submitted.name) {
      await this.#feedback.focus(this.shadowRoot!.querySelector("form")!);
      return false;
    }
    this.busy = true;
    try {
      if (!role) await this.api.createAccessRole(submitted);
      else {
        if (!role.builtInKey && submitted.name !== role.name) {
          await this.api.renameAccessRole(role.id, submitted.name, role.name!);
          if (this.isConnected && this.#scope === scope)
            this.roles = this.roles.map((item) =>
              item.id === role.id && item.name === role.name
                ? { ...item, name: submitted.name }
                : item,
            );
          role.name = submitted.name;
          scope.commit({ name: submitted.name, permissions: [...role.permissions].sort() });
        }
        if (submitted.permissions.join("\n") !== [...role.permissions].sort().join("\n")) {
          await this.api.setAccessRolePermissions(role.id, submitted.permissions, role.permissions);
          if (this.isConnected && this.#scope === scope)
            this.roles = this.roles.map((item) =>
              item.id === role.id ? { ...item, permissions: submitted.permissions } : item,
            );
        }
      }
      scope.commit(submitted);
      if (!this.isConnected || this.#scope !== scope) return false;
      return true;
    } catch (error) {
      this.stale ||= ["role.changed", "role.not_found"].includes(
        (error as { code?: string })?.code ?? "",
      );
      if (this.#isNameFailure(error)) this.nameRefusal = this.#failure(error);
      else this.error = this.#failure(error);
      return false;
    } finally {
      this.busy = false;
    }
  }
  #ask(kind: "copy" | "delete", fromList = false): void {
    this.#confirmationFromList = fromList;
    this.confirmation = kind;
    this.copyName = this.copyError = this.copyNameRefusal = "";
    this.copyAttempted = false;
    const role = this.#role();
    this.deleteAsked =
      kind === "delete" && role ? (this.roles.find((r) => r.id === role.id) ?? role) : null;
    if (kind === "copy") {
      this.#copyScope = draftScopeFor<Draft>(this, {
        id: this.#copyOwner,
        parent: this,
        current: () => ({ name: this.copyName.trim(), permissions: [] }),
        snapshot: (value) => ({ ...value }),
        equal: same,
        restore: (value) => {
          this.copyName = value.name;
        },
      }).scope;
    }
  }
  readonly #beforeConfirmationClose = async (reason: LeaveReason): Promise<boolean> => {
    if (!this.#copyScope || !this.#leave) return true;
    return (
      (await this.#leave.request({ scopes: [this.#copyOwner], reason, proceed() {} })) ===
      "proceeded"
    );
  };
  #clearConfirmation(): void {
    if (this.#confirmationFromList) this.#clearEditor();
    this.#confirmationFromList = false;
    this.confirmation = null;
    this.#copyScope?.dispose();
    this.#copyScope = undefined;
  }
  async #confirm(): Promise<void> {
    if (this.busy || this.confirmation === null) return;
    const role = this.#role();
    if (!role) return;
    this.copyAttempted = true;
    this.copyError = this.copyNameRefusal = "";
    if (this.confirmation === "copy" && !this.copyName.trim()) return;
    const deleting = this.confirmation === "delete";
    this.busy = true;
    try {
      if (this.confirmation === "copy") {
        await this.api.createAccessRole({
          name: this.copyName.trim(),
          permissions: role.permissions,
          copiedFrom: role.id,
        });
        this.#copyScope?.commit({ name: this.copyName.trim(), permissions: [] });
        this.shadowRoot!.querySelector("wt-dialog")!.closeAfter("saved");
      } else {
        await this.api.deleteAccessRole(role.id);
        this.roles = this.roles.filter((item) => item.id !== role.id);
      }
      this.#clearConfirmation();
    } catch (error) {
      if (this.confirmation === "copy" && this.#isNameFailure(error))
        this.copyNameRefusal = this.#failure(error);
      else this.copyError = this.#failure(error);
      return;
    } finally {
      this.busy = false;
    }
    if (deleting) this.#finishEditor();
    await this.#load();
  }
  #columns(): DataTableColumn<AccessRole>[] {
    return [
      {
        key: "name",
        label: t("access_roles.name"),
        cell: (role) => {
          const { name, qualifier } = accessRoleNameParts(role, this.roles);
          return listNameWithBadge(html`<span part="name">${name}</span>`, roleBadge(qualifier));
        },
        sortValue: (role) => accessRoleName(role, this.roles),
      },
      {
        key: "people",
        choosable: "shown",
        label: t("access_roles.people"),
        numeric: !this.roles.some((role) => role.holderNames),
        cell: (role) => peopleCell(role),
        sortValue: (role) => role.holderCount,
      },
      {
        key: "actions",
        label: t("access_roles.actions"),
        pinned: "end",
        cell: (role) =>
          html` <wt-row-actions
            label=${`${t("access_roles.actions")}: ${accessRoleName(role, this.roles)}`}
          >
            ${itemEditLink({
              test: `edit-${role.id}`,
              href: accessRoleHref(role.id),
              disabled: false,
              content: t("action.edit"),
              open: (link) => {
                link.closest("wt-row-actions")?.hide();
                void this.#openLinked(role, true);
              },
            })}
            <wt-button
              icon="menu-copy"
              ?disabled=${!this.#canChange(role)}
              @click=${() => {
                this.#open(role);
                this.#ask("copy", true);
              }}
              >${t("access_roles.copy_dialog")}</wt-button
            >
            ${
              !role.builtInKey
                ? html`${rowActionTail(true, [
                    html`<wt-button
                      icon="menu-delete"
                      variant="danger"
                      ?disabled=${!this.#canChange(role)}
                      @click=${() => {
                        this.#open(role);
                        this.#ask("delete", true);
                      }}
                      >${t("action.delete_dialog")}</wt-button
                    >`,
                  ])}`
                : nothing
            }
          </wt-row-actions>`,
      },
    ];
  }
  #permission(p: string, disabled: boolean) {
    const needs = PERMISSION_NEEDS[p];
    const missing = needs?.filter((key) => !this.permissions.includes(key));
    const hint = missing?.length
      ? fill("access_roles.needs", {
          permissions: conjunctionList(
            missing.map((key) => {
              const label = t(PERMISSION_TEXT[key].label);
              return ["ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"].includes(currentLocale())
                ? `«${label}»`
                : label;
            }),
          ),
        })
      : null;
    const control = html`<wt-switch
        data-test=${`permission-${p}`}
        name=${p}
        .description=${hint ?? ""}
        label=${PERMISSION_TEXT[p] ? t(PERMISSION_TEXT[p].label) : p}
        .checked=${this.permissions.includes(p)}
        ?disabled=${disabled || !this.viewerPermissions.includes(p)}
        @wt-change=${(e: CustomEvent<{ checked: boolean }>) => this.#toggle(p, e.detail.checked)}
      ></wt-switch
      >${
        PERMISSION_TEXT[p]?.help
          ? html`<wt-help-tooltip
              mode="help-mode"
              aria-label=${t(PERMISSION_TEXT[p].label)}
              guide-href=${guideHref("staff.access-roles")}
              guide-label=${t("access_roles.title")}
              >${t(PERMISSION_TEXT[p].help!)}</wt-help-tooltip
            >`
          : nothing
      }`;
    return html`<div class=${needs ? "permission inset" : "permission"}>
      ${needs ? switchWithHint(html`<div class="switch-label">${control}</div>`, hint) : control}
    </div>`;
  }

  #renderEditor() {
    const role = this.#role();
    const admin = role?.builtInKey === "admin";
    const save = saveActionState(this.#scope);
    const nameError =
      this.nameRefusal || (this.#feedback.attempted && !this.name.trim() ? EMPTY_REQUIRED : "");
    // Offer pay access when Contracts has a Pay editor (A2695 part 2b).
    const permissions = this.roles
      .find((r) => r.builtInKey === "admin")!
      .permissions.filter((p) => p !== "staff_pay.manage");
    const view = permissions.indexOf("report.view");
    const exportAt = permissions.indexOf("report.export");
    if (exportAt >= 0 && view > exportAt) {
      permissions[exportAt] = "report.view";
      permissions[view] = "report.export";
    }
    for (const [key, needs] of Object.entries(PERMISSION_NEEDS)) {
      const index = permissions.indexOf(key);
      if (index < 0 || !needs) continue;
      const last = Math.max(...needs.map((p) => permissions.indexOf(p)));
      if (last < 0) continue;
      permissions.splice(index, 1);
      permissions.splice(index < last ? last : last + 1, 0, key);
    }
    const holders = this.roles.find((item) => item.id === role?.id);
    const clash =
      role &&
      (this.stale ||
        !holders ||
        holders.name !== role.name ||
        holders.permissions.length !== role.permissions.length ||
        role.permissions.some((p) => !holders.permissions.includes(p)));
    const canChange = !role || this.#canChange(role);
    const groups = areas.map((area) => {
      const heading = t(area === "people" ? "access_roles.people_area" : `access_roles.${area}`);
      const keys = permissions.filter((p) => (PERMISSION_TEXT[p]?.area ?? "venue") === area);
      const rows = keys.map((p) => this.#permission(p, admin || this.busy || !canChange));
      if (!this.#phone.matches)
        return html`<section aria-label=${heading}>
          <h2>${heading}</h2>
          ${rows}
        </section>`;
      const summary = fill("access_roles.on_count", {
        count: String(keys.filter((p) => this.permissions.includes(p)).length),
        total: String(keys.length),
      });
      return html`<wt-disclosure
        heading=${heading}
        summary=${summary}
        .open=${this.#openSections.has(area)}
        @wt-toggle=${(event: CustomEvent<{ open: boolean }>) => {
          if (event.detail.open) this.#openSections.add(area);
          else this.#openSections.delete(area);
          this.requestUpdate();
        }}
        >${rows}</wt-disclosure
      >`;
    });
    return html`<div class="editor" data-test="editor">
      <h1 tabindex="-1">${role ? accessRoleName(role, this.roles) : t("access_roles.add")}</h1>
      ${this.loadError ? html`<div class="load-error" data-test="editor-load-error">${dashboardReadNotice(this.readError, () => this.#retry(), t("access_roles.load_error"))}</div>` : nothing}
      <div class="toolbar">
        <wt-button
          variant="secondary"
          data-test="back"
          ?disabled=${this.busy}
          @click=${() => void this.#close()}
          >${t("action.back")}</wt-button
        >
        ${
          role
            ? html`<wt-button
                  variant="secondary"
                  data-test="copy"
                  ?disabled=${this.busy || !canChange || this.#scope?.isDirty()}
                  @click=${() => this.#ask("copy")}
                  >${t("access_roles.copy")}</wt-button
                >
                ${!role.builtInKey ? html`<wt-button variant="danger" data-test="delete" ?disabled=${this.busy || !canChange || this.#scope?.isDirty()} @click=${() => this.#ask("delete")}>${t("access_roles.delete")}</wt-button>` : nothing}`
            : nothing
        }
      </div>
      ${holders ? html`<p class="note">${peopleDetail(holders, holders.holderCount)}</p>` : nothing}
      <form
        @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.shadowRoot!.querySelector("[data-test=save]"))}
        @submit=${(e: Event) => {
          e.preventDefault();
          void this.#save();
        }}
      >
        ${!role?.builtInKey ? html`<wt-input data-test="role-name" name="roleName" label=${t("access_roles.name")} required .value=${this.name} .error=${nameError} ?disabled=${this.busy || !canChange} @wt-change=${(e: CustomEvent<{ value: string }>) => this.#changeName(e.detail.value)}></wt-input>` : nothing}
        ${admin ? html`<p>${t("access_roles.admin_fixed")}</p>` : !canChange ? html`<p class="note">${t("access_roles.limited")}</p>` : nothing}
        ${this.#phone.matches ? html`<section class="folds">${groups}</section>` : groups}
        ${
          !admin
            ? html`<wt-form-actions
                data-test="form-actions"
                error=${this.#feedback.message({ request: this.error, name: nameError }, new Set(nameError ? ["name"] : []), invalidFieldsMessage)}
              >
                <wt-button
                  slot="cancel"
                  variant="secondary"
                  ?disabled=${this.busy}
                  @click=${() => void this.#close("cancel")}
                  >${t("action.cancel")}</wt-button
                >
                ${clash ? html`<wt-button slot="cancel" data-test="reload" variant="secondary" ?disabled=${this.busy} @click=${() => void this.#reloadEditor()}>${t("access_roles.reload")}</wt-button>` : nothing}
                <wt-button
                  data-test="save"
                  variant=${save.variant}
                  ?disabled=${save.unchanged || this.busy || !canChange || (this.#feedback.attempted && !role?.builtInKey && !this.name.trim())}
                  @click=${() => void this.#save()}
                  >${t("action.save")}</wt-button
                >
              </wt-form-actions>`
            : nothing
        }
      </form>
    </div>`;
  }
  #renderDeleteConfirmation() {
    const role = this.confirmation === "delete" ? this.deleteAsked : null;
    const name = role ? accessRoleName(role, this.roles) : "";
    const count = role?.holderCount ?? 0;
    return html`<wt-delete-dialog
      .open=${role !== null}
      .impact=${role ? { target: { id: role.id, name }, ends: [], removes: [], refusals: [] } : null}
      .copy=${{
        heading: fill("access_roles.delete_question", { role: name }),
        summary: () => ({
          sentence: fill(
            count === 1 ? "access_roles.delete_message_one" : "access_roles.delete_message",
            { count: String(count), role: name },
          ),
          ends: [],
          irreversible: t("action.delete_warning"),
        }),
        ends: "",
        refusals: "",
        cancel: t("action.cancel"),
        confirm: t("action.delete"),
        retry: "",
        loading: "",
        refusal: () => "",
      }}
      .dismissible=${!this.busy}
      .submitting=${this.busy}
      .actionError=${this.copyError}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.#clearConfirmation();
        // Escape hands focus back before the list re-renders, so updated() sets the opener too late.
        void this.updateComplete.then(() => {
          if (deepActiveElement() === document.body)
            this.renderRoot.querySelector<HTMLElement>("[data-test=create]")?.focus();
        });
      }}
      @wt-delete-confirm=${(event: Event) => {
        event.stopPropagation();
        void this.#confirm();
      }}
    ></wt-delete-dialog>`;
  }
  #renderConfirmation() {
    if (this.confirmation !== "copy") return nothing;
    const fieldError =
      this.copyNameRefusal || (this.copyAttempted && !this.copyName.trim() ? EMPTY_REQUIRED : "");
    const save = saveActionState(this.#copyScope);
    return html`<wt-dialog
      .open=${true}
      heading=${t("access_roles.copy")}
      .dismissible=${!this.busy}
      .beforeClose=${this.#beforeConfirmationClose}
      @wt-close=${(e: Event) => {
        if (e.target === e.currentTarget) this.#clearConfirmation();
      }}
    >
      <wt-input
        data-test="copy-name"
        @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.shadowRoot!.querySelector("[data-test=copy-confirm]"))}
        name="newRoleName"
        required
        label=${t("access_roles.copy_name")}
        .value=${this.copyName}
        .error=${fieldError}
        ?disabled=${this.busy}
        @wt-change=${(e: CustomEvent<{ value: string }>) => {
          this.copyName = e.detail.value;
          this.copyNameRefusal = "";
          this.#copyScope?.changed();
        }}
      ></wt-input>
      <wt-form-actions slot="footer" error=${this.copyError}>
        <wt-button
          slot="cancel"
          variant="secondary"
          ?disabled=${this.busy}
          @click=${() => void this.shadowRoot!.querySelector("wt-dialog")!.requestClose("cancel")}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          data-test="copy-confirm"
          variant=${save.variant}
          ?disabled=${this.busy || save.unchanged || (this.copyAttempted && !this.copyName.trim())}
          @click=${() => void this.#confirm()}
          >${t("action.save")}</wt-button
        >
      </wt-form-actions>
    </wt-dialog>`;
  }
  override render() {
    return html`${
      this.editing
        ? this.#renderEditor()
        : html` <div class="heading">
              <h1 tabindex="-1">${t("access_roles.title")}</h1>
              <div class="actions">
                <wt-button
                  data-test="create"
                  variant="primary"
                  ?disabled=${!this.loaded}
                  @click=${() => void this.#openLinked("new")}
                  >${t("access_roles.add")}</wt-button
                >
              </div>
            </div>
            <wt-data-table
              noMatchesMessage=${tableNoMatches()}
              viewKey="waitron.access-roles.table"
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
              aria-label=${t("access_roles.title")}
              .rows=${this.roles}
              .columns=${this.#columns()}
              .phoneRow=${(role: AccessRole) => {
                const { name, qualifier } = accessRoleNameParts(role, this.roles);
                return {
                  title: name,
                  detail: phoneRowJoined([roleBadge(qualifier), peopleDetail(role)], " · "),
                };
              }}
              .rowKey=${(role: AccessRole) => role.id}
              .rowHref=${(role: AccessRole) => accessRoleHref(role.id)}
              .rowClick=${(role: AccessRole) => void this.#openLinked(role)}
              .rowClickLabel=${(role: AccessRole) => `${t("action.edit")}: ${accessRoleName(role, this.roles)}`}
              .loading=${!this.loaded && !this.loadError}
              .readError=${this.loadError ? { ...dashboardReadError(this.readError, t("access_roles.load_error")), retry: () => void this.#retry() } : undefined}
              emptyMessage=${t("access_roles.empty")}
              >${this.#listRefusals.render(
                this.linkUnavailable ? codeMessage("role.not_found") : this.pageError,
                t("action.close"),
                "row-refusal",
              )}</wt-data-table
            >`
    }
    ${this.#renderDeleteConfirmation()} ${this.#renderConfirmation()}`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-access-roles-screen": AccessRolesScreen;
  }
}
