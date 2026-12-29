import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { signInInPlace, type DashboardPermissionContinuation } from "@waitron/dashboard-kit";
import type { MenuDeleteImpact } from "@waitron/shared";
import {
  baseStyles,
  draftScopeFor,
  type DraftScope,
  type LeaveReason,
  leaveCoordinatorFor,
} from "@waitron/ui";
import type { DashboardApi } from "../api/client.js";
import type { MenuSummary } from "../api/menu-api.js";
import { codeMessage, codeOf, refusedPermission } from "../i18n/codes.js";
import { fill, t } from "../i18n/t.js";
import { deletePreviewReadError } from "./dashboard-read-notice.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-delete-dialog.js";

type Choices = NonNullable<MenuDeleteImpact["defaultChoices"]>;

@customElement("dashboard-menu-delete-dialog")
export class MenuDeleteDialog extends LitElement {
  static override styles = [
    baseStyles,
    css`
      .body {
        display: grid;
        gap: var(--wt-space-3);
      }
      .body:has(> *) {
        margin-block-end: var(--wt-space-3);
      }
      p {
        margin: 0;
      }
    `,
  ];

  @property({ attribute: false }) menu!: Pick<MenuSummary, "id" | "name" | "kind">;
  @property({ attribute: false }) api!: Pick<DashboardApi, "getMenuDeleteImpact" | "deleteMenu">;
  @property({ attribute: false }) permissionContinuation?: DashboardPermissionContinuation;
  @state() private impact?: MenuDeleteImpact;
  @state() private draft: Record<string, string> = {};
  @state() private busy = false;
  @state() private problem = "";
  private readUnreachable = false;
  @state() private permission = "";
  private scope?: DraftScope<Record<string, string>>;

  override connectedCallback(): void {
    super.connectedCallback();
    const { scope } = draftScopeFor(this, {
      id: this,
      current: () => this.draft,
      snapshot: (value) => ({ ...value }),
      equal: (a, b) =>
        Object.keys(a).length === Object.keys(b).length &&
        Object.entries(a).every(([key, value]) => b[key] === value),
      restore: (value) => {
        this.draft = value;
      },
    });
    this.scope = scope;
    scope.commit({});
    void this.load();
  }

  override disconnectedCallback(): void {
    this.scope?.dispose();
    super.disconnectedCallback();
  }

  private refuse(error: unknown): void {
    this.permission = refusedPermission(error) ?? "";
    this.problem = this.permission ? t("menus.delete_permission") : codeMessage(codeOf(error));
  }

  private async load(): Promise<void> {
    this.impact = undefined;
    this.problem = "";
    this.readUnreachable = false;
    this.permission = "";
    try {
      const impact = await this.api.getMenuDeleteImpact(this.menu.id);
      if (!this.isConnected) return;
      const draft: Record<string, string> = {};
      for (const { id, choices, replacement } of impact.periods) {
        if (replacement !== null && choices.some((choice) => choice.id === this.draft[id]))
          draft[id] = this.draft[id]!;
      }
      if (impact.defaultChoices?.some(({ id }) => id === this.draft.default))
        draft.default = this.draft.default!;
      this.draft = draft;
      this.impact = impact;
    } catch (error) {
      if (!this.isConnected) return;
      this.refuse(error);
      if (!this.permission) {
        const failure = deletePreviewReadError(error);
        this.problem = failure.readError;
        this.readUnreachable = failure.readUnreachable;
      }
    }
  }

  private get ready(): boolean {
    const impact = this.impact;
    return (
      impact !== undefined &&
      (impact.defaultChoices === null ||
        impact.defaultChoices.some(({ id }) => id === this.draft.default)) &&
      impact.periods.every(
        (period) =>
          period.replacement === null ||
          period.choices.some(({ id }) => id === this.draft[period.id]),
      )
    );
  }

  private readonly beforeClose = async (reason: LeaveReason): Promise<boolean> => {
    if (this.busy) return false;
    const leave = leaveCoordinatorFor(this);
    return (
      !leave || (await leave.request({ scopes: [this], reason, proceed() {} })) === "proceeded"
    );
  };

  private signIn(): void {
    if (this.permissionContinuation)
      void signInInPlace(
        this.permissionContinuation,
        this.permission,
        "permission_sign_in.delete_menu",
      );
  }

  private async deleteMenu(): Promise<void> {
    if (!this.ready || this.busy || this.permission) return;
    this.busy = true;
    this.problem = "";
    const { default: defaultMenuId, ...replacements } = this.draft;
    try {
      await this.api.deleteMenu(this.menu.id, {
        replacements,
        ...(defaultMenuId ? { defaultMenuId } : {}),
      });
    } catch (error) {
      if (this.isConnected) this.refuse(error);
      return;
    } finally {
      this.busy = false;
    }
    if (!this.isConnected) return;
    this.scope?.commit(this.draft);
    this.renderRoot.querySelector("wt-delete-dialog")!.open = false;
    this.dispatchEvent(new CustomEvent("menu-deleted", { bubbles: true, composed: true }));
  }

  private choice(key: string, label: string, choices: Choices) {
    return html`<wt-combobox
      name=${key === "default" ? "default-menu" : "period-menu"}
      label=${label}
      placeholder=${t("menus.choose_menu")}
      variant="boxed"
      label-above
      ?wrap-label=${key !== "default"}
      search="auto"
      required
      ?disabled=${this.busy}
      .value=${this.draft[key] ?? ""}
      .options=${choices.map(({ id, name }) => ({ value: id, label: name }))}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        if (this.busy) return;
        this.draft = { ...this.draft, [key]: event.detail.value };
        this.scope?.changed();
      }}
    ></wt-combobox>`;
  }

  override render() {
    const impact = this.impact;
    const setMenu = this.menu.kind === "set_menu";
    const needsSignIn = !!this.permission && !!this.permissionContinuation;
    const readError = !impact && !needsSignIn ? this.problem : "";
    return html`<wt-delete-dialog
      open
      .impact=${impact ? { target: this.menu, refusals: [], ends: [], removes: [] } : null}
      .copy=${{
        heading: fill("menus.delete_heading", { name: this.menu.name }),
        summary: () => ({
          sentence: !impact
            ? ""
            : impact.productCount === 1
              ? t(
                  setMenu
                    ? "menus.set_menu_delete_product_count_one"
                    : "menus.delete_product_count_one",
                )
              : fill(
                  setMenu ? "menus.set_menu_delete_product_count" : "menus.delete_product_count",
                  {
                    count: String(impact.productCount),
                  },
                ),
          ends:
            impact?.dependants.map(({ name }) =>
              fill(setMenu ? "menus.delete_set_menu_dependant" : "menus.delete_dependant", {
                name,
              }),
            ) ?? [],
          irreversible: t("action.delete_warning"),
        }),
        ends: t("action.delete_changes"),
        refusals: "",
        cancel: t("action.cancel"),
        confirm: t("action.delete"),
        retry: t("menus.retry"),
        loading: t(setMenu ? "menus.set_menu_loading" : "menus.loading"),
        refusal: () => "",
        secondary: needsSignIn ? t("permission_sign_in.heading") : undefined,
      }}
      .beforeClose=${this.beforeClose}
      .confirmDisabled=${!this.ready || !!this.permission}
      .loading=${!impact && !this.problem}
      .submitting=${this.busy}
      .readError=${readError}
      .readUnreachable=${this.readUnreachable}
      .actionError=${readError ? "" : this.problem}
      @wt-delete-confirm=${() => void this.deleteMenu()}
      @wt-delete-retry=${() => void this.load()}
      @wt-delete-secondary=${() => void this.signIn()}
      @wt-close=${(event: Event) => {
        if (event.target !== event.currentTarget) return;
        event.stopPropagation();
        this.dispatchEvent(new CustomEvent("menu-delete-close", { bubbles: true, composed: true }));
      }}
    >
      <div class="body">
        ${impact?.periods.map((period) => {
          const name = `${period.departmentName} · ${period.name}`;
          const warning = html`
            ${period.zones?.map((zone) => html`<p>${fill("menus.delete_zone_menu", { name, zone: zone.name })}</p>`)}
            ${
              period.removesStaffMenu
                ? html`<p>${fill("menus.delete_remove_staff", { name })}</p>`
                : nothing
            }
          `;
          if (period.replacement === null) return warning;
          if (period.choices.length === 0)
            return html`${warning}
              <p>
                ${fill(
                  period.requiresSellable
                    ? "menus.delete_period_publish"
                    : "menus.delete_period_blocked",
                  { name },
                )}
              </p>`;
          return html`${warning}${this.choice(
            period.id,
            fill(
              (
                {
                  starting: "menus.delete_starting",
                  staff: "menus.delete_staff",
                  online: "menus.delete_online",
                  starting_online: "menus.delete_starting_online",
                  staff_online: "menus.delete_staff_online",
                } as const
              )[period.replacement],
              { name },
            ),
            period.choices,
          )}`;
        })}
        ${
          impact?.defaultChoices != null
            ? html`
                ${
                  impact.defaultChoices.length === 0
                    ? html`<p>${t("menus.delete_default_blocked")}</p>`
                    : this.choice(
                        "default",
                        t("menus.delete_default_choice"),
                        impact.defaultChoices,
                      )
                }
                <p>${t("menus.delete_default_reason")}</p>
              `
            : nothing
        }
      </div>
    </wt-delete-dialog>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-menu-delete-dialog": MenuDeleteDialog;
  }
}
