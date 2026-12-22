import { dashboardReadNotice, dashboardReadNoticeStyles } from "./dashboard-read-notice.js";
import { FirstListRead } from "./first-list-read.js";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, ContentLanguageController, currentContentLanguages } from "@waitron/ui";
import type { DashboardApi, SetMenuDetails } from "../api/client.js";
import { type SetMenuProblem } from "@waitron/shared";
import { fill, t } from "../i18n/t.js";
import { leftToBrowser, productAddress, setMenuVariantsPath } from "../navigation.js";
import type { ChildEditorAddress } from "../screens/child-editor-address.js";
import "./set-menu-terms-form.js";
import "./set-menu-lines-form.js";
import type { SetMenuDishesSaved } from "./set-menu-dishes.js";
import "./set-menu-dishes.js";

@customElement("dashboard-set-menu-editor")
export class SetMenuEditor extends LitElement {
  static override styles = [
    FirstListRead.styles,
    dashboardReadNoticeStyles,
    baseStyles,
    css`
      :host {
        display: block;
      }
      ul {
        padding-inline-start: var(--wt-space-5);
      }
      a {
        color: var(--wt-color-primary-text);
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  @property() menuId = "";
  @property({ attribute: false }) variantsAddress?: ChildEditorAddress;
  @property({ attribute: false }) variantsId: string | null = null;
  @state() private details: SetMenuDetails | null = null;
  @state() private readError: { error: unknown } | null = null;
  readonly #firstRead = new FirstListRead(this, () => this.details === null && !this.readError);
  @state() private lineNotices: string[] = [];
  // A fresh read of inclusion lines must not reset a separate edit to the terms.
  #terms: SetMenuDetails | null = null;
  #read = 0;

  constructor() {
    super();
    new ContentLanguageController(this);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.#load();
  }

  async #load(): Promise<void> {
    const generation = ++this.#read;
    const api = this.details ? (this.api.background ?? this.api) : this.api;
    try {
      const details = await api.readSetMenu(this.menuId);
      if (generation !== this.#read) return;
      this.#terms ??= details;
      this.details = details;
      this.readError = null;
    } catch (error) {
      if (generation === this.#read) this.readError = { error };
    }
  }

  #dishesSaved(event: CustomEvent<SetMenuDishesSaved>): void {
    const { details, addedLines = [] } = event.detail;
    this.renderRoot
      .querySelector("dashboard-set-menu-lines-form")
      ?.applyDishLineChanges(details.lines, addedLines);
    this.#read++;
    this.details = details;
    this.readError = null;
    this.lineNotices = addedLines.map((line) =>
      fill("menus.set_menu_line_added", {
        count: String(line.count),
        courses: details.courses
          .filter(({ id }) => line.courseIds.includes(id))
          .map(({ name }) => name)
          .join(` ${t("menus.set_menu_or")} `),
      }),
    );
  }

  #problem(problem: SetMenuProblem, details: SetMenuDetails) {
    switch (problem.kind) {
      case "no_dishes":
        return t("menus.set_menu_no_dishes");
      case "no_lines":
        return t("menus.set_menu_no_lines");
      case "line_without_course":
      case "line_unfillable": {
        const number = String(details.lines.findIndex(({ id }) => id === problem.lineId) + 1);
        return fill(
          problem.kind === "line_without_course"
            ? "menus.set_menu_line_without_course"
            : "menus.set_menu_line_unfillable",
          { number },
        );
      }
      case "dish_without_course":
      case "dish_not_included":
      case "dish_sold_by_measure": {
        const product = details.dishes.find(
          (dish) =>
            dish.productId === problem.productId ||
            dish.variants.some(({ id }) => id === problem.productId),
        );
        const name =
          "parentName" in problem && problem.parentName !== null
            ? `${problem.name} (${problem.parentName})`
            : problem.name;
        const key =
          problem.kind === "dish_not_included"
            ? "menus.set_menu_dish_not_included"
            : problem.kind === "dish_without_course"
              ? "menus.set_menu_dish_without_course"
              : "menus.set_menu_dish_by_measure";
        const subject = product
          ? html`<a href=${productAddress(product.productId)}>${name}</a>`
          : name;
        const params = {
          "{name}": subject,
          "{course}": problem.kind === "dish_not_included" ? problem.courseName : "",
        };
        const message = t(key)
          .split(/(\{name\}|\{course\})/)
          .map((part) => (part === "{name}" || part === "{course}" ? params[part] : part));
        return html`${message}
        ${
          product?.variants.length && problem.kind === "dish_not_included"
            ? html`<wt-button
                variant="secondary"
                data-own-click
                .href=${setMenuVariantsPath(details.id, product.menuItemId)}
                @click=${(event: MouseEvent) => {
                  if (leftToBrowser(event)) return;
                  event.preventDefault();
                  this.renderRoot.querySelector("dashboard-set-menu-dishes")!.showVariants(product);
                }}
                >${fill("menus.set_menu_edit_variants", { name: product.name })}</wt-button
              >`
            : nothing
        }`;
      }
    }
  }

  override render() {
    const details = this.details;
    const notice = this.readError
      ? dashboardReadNotice(
          this.readError.error,
          () => this.#load(),
          t("menus.set_menu_load_error"),
        )
      : nothing;
    if (details === null) return this.readError ? notice : this.#firstRead.render();
    return html`
      ${notice}
      <h2>${t("menus.set_menu_terms")}</h2>
      ${
        details.heldBy.length
          ? html`<p>${t("menus.set_menu_published_by")}</p>
              <ul>
                ${details.heldBy.map(({ id, name }) => html`<li><a href=${`/menus/menu/${encodeURIComponent(id)}/view/preview`}>${name}</a></li>`)}
              </ul>`
          : html`<p>${t("menus.set_menu_place_to_sell")}</p>`
      }
      <dashboard-set-menu-terms-form
        .api=${this.api}
        .value=${this.#terms}
        .languages=${currentContentLanguages()}
      ></dashboard-set-menu-terms-form>
      <dashboard-set-menu-dishes
        .api=${this.api}
        .details=${details}
        .variantsAddress=${this.variantsAddress}
        .variantsId=${this.variantsId}
        @set-menu-dishes-saved=${(event: CustomEvent<SetMenuDishesSaved>) => this.#dishesSaved(event)}
      ></dashboard-set-menu-dishes>
      <h2>${t("menus.set_menu_inclusions")}</h2>
      <div role="status">${this.lineNotices.map((notice) => html`<p>${notice}</p>`)}</div>
      <dashboard-set-menu-lines-form
        .api=${this.api}
        .menuId=${this.menuId}
        .lines=${details.lines}
        .courses=${details.courses}
        @set-menu-lines-saved=${() => {
          this.lineNotices = [];
          void this.#load();
        }}
      ></dashboard-set-menu-lines-form>
      ${
        !this.readError && details.problems.length
          ? html` <h2>${t("menus.set_menu_fix_before_publishing")}</h2>
              <ul>
                ${details.problems.map((problem) => html`<li>${this.#problem(problem, details)}</li>`)}
              </ul>`
          : nothing
      }
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-set-menu-editor": SetMenuEditor;
  }
}
