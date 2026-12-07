import {
  baseStyles,
  ContentLanguageController,
  currentContentLanguages,
  pageTitleStyles,
  UrlStateController,
} from "@waitron/ui";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-notice.js";
import type { DashboardApi } from "../api/client.js";
import { t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import "../widgets/course-list.js";
import type { CourseList } from "../widgets/course-list.js";
import { dashboardPath } from "../navigation.js";
import { CoursesAddress, type CourseAddressError, type CourseTarget } from "./courses-address.js";

@customElement("dashboard-courses-screen")
export class CoursesScreen extends LitElement {
  static override styles = [
    baseStyles,
    pageTitleStyles,
    css`
      :host {
        display: block;
        container-type: inline-size;
      }
      .heading {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto;
        align-items: center;
        column-gap: var(--wt-space-2);
        margin-block-end: var(--wt-space-4);
      }
      h1 {
        margin: 0;
      }
      .description {
        grid-column: 1 / -1;
        margin-block: var(--wt-space-1) 0;
        color: var(--wt-color-text-muted);
      }
      .header-actions {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-3);
        align-items: center;
      }
      /* Centres the one-line empty message; rows are taller than this. */
      .card {
        display: flex;
        flex-direction: column;
        justify-content: center;
        min-height: calc(var(--wt-tap-min) + 2 * var(--wt-space-2));
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface);
        overflow: hidden;
      }
      /* Tucks the last row's divider under the card's own border. */
      .card > dashboard-course-list {
        margin-block-end: -1px;
      }
      @container (width < 620px) {
        .card {
          border: 0;
          background: transparent;
          overflow: visible;
        }
        .card > dashboard-course-list {
          margin-block-end: 0;
        }
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  @property({ attribute: false }) readOnly = false;
  @query("dashboard-course-list") private list!: CourseList;
  @state() private addressError: CourseAddressError | null = null;
  readonly #addressChanged = () => {
    if (this.address.target) this.addressError = null;
    this.requestUpdate();
    this.list?.requestUpdate();
  };
  // Observe route changes on this screen while the dashboard keeps ownership of its history entries.
  readonly #url = new UrlStateController(this, this.#addressChanged, dashboardPath);
  @property({ attribute: false }) address = new CoursesAddress(this.#url, this.#addressChanged);

  async #unavailable({ detail }: CustomEvent<{ target: CourseTarget; code: CourseAddressError }>) {
    this.addressError = detail.code;
    await this.list.updateComplete;
    await this.address.clear(detail.target);
  }

  constructor() {
    super();
    new ContentLanguageController(this);
  }

  override render() {
    return html`
      <div class="heading">
        <h1>${t("kitchen.courses_title")}</h1>
        ${
          this.readOnly
            ? nothing
            : html`<div class="header-actions">
                <wt-button
                  data-test="add-course"
                  variant="primary"
                  @click=${() => this.list.startAdding()}
                  >${t("kitchen.add_course")}</wt-button
                >
              </div>`
        }
        <p class="description">${t("courses.description")}</p>
      </div>
      ${
        this.addressError
          ? html`<wt-notice duration="0"
              >${
                this.addressError === "course.not_found"
                  ? codeMessage(this.addressError)
                  : t(this.addressError)
              }</wt-notice
            >`
          : nothing
      }
      <div class="card">
        <dashboard-course-list
          .api=${this.api}
          .readOnly=${this.readOnly}
          .address=${this.address.onList ? this.address : undefined}
          @course-address-unavailable=${this.#unavailable}
          .languages=${currentContentLanguages()}
          .showAddButton=${false}
          show-course-settings
          @focus-add-course=${() =>
            this.shadowRoot!.querySelector<HTMLElement>("[data-test=add-course]")?.focus()}
        ></dashboard-course-list>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-courses-screen": CoursesScreen;
  }
}
