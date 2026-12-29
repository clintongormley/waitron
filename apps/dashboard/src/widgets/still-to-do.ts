import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, ListRefusalActions } from "@waitron/ui";
import "@waitron/ui/src/components/wt-card.js";
import "@waitron/ui/src/components/wt-button.js";
import type { DashboardApi } from "../api/client.js";
import type { OpenTask, DismissibleTask } from "../api/backup-api.js";
import { repeat } from "lit/directives/repeat.js";
import { fill, t } from "../i18n/t.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { pageToastStyles } from "./page-toast.js";

const titles = {
  pack: "master_key_shown.heading",
  tills: "todo.tills_title",
  cards: "alerts.area.payments",
  stripe: "alerts.area.payments",
  email: "nav.email",
  backups: "nav.backup",
} as const;
const destinations = {
  tills: "devices",
  cards: "payments",
  stripe: "payments",
  email: "email",
  backups: "backup",
} as const;

@customElement("dashboard-still-to-do")
export class StillToDo extends LitElement {
  static override styles = [
    baseStyles,
    ListRefusalActions.styles,
    pageToastStyles,
    css`
      :host {
        display: block;
      }
      wt-card {
        container-type: inline-size;
        margin-block-end: var(--wt-space-4);
      }
      h2 {
        margin: 0 0 var(--wt-space-2);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-md);
      }
      section,
      .actions {
        gap: var(--wt-space-2);
        align-items: center;
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
      }
      section {
        display: grid;
        row-gap: var(--wt-space-1);
        padding-block: var(--wt-space-3);
      }
      section + section {
        border-block-start: 1px solid var(--wt-color-border);
      }
      section:first-of-type {
        padding-block-start: 0;
      }
      section:last-of-type {
        padding-block-end: 0;
      }
      p {
        margin: 0;
      }
      @container (width < 46rem) {
        .actions {
          margin-block-start: var(--wt-space-1);
        }
      }
      @container (min-width: 46rem) {
        .rows {
          display: grid;
          grid-template-columns: 1fr 2fr fit-content(50%);
          column-gap: var(--wt-space-2);
        }
        section {
          grid-column: 1 / -1;
          grid-template-columns: subgrid;
        }
      }
    `,
  ];
  @property({ attribute: false }) api!: DashboardApi;
  @property({ attribute: false }) downloadPack!: () => void;
  @property({ attribute: false }) navigate!: (
    screen: (typeof destinations)[keyof typeof destinations],
  ) => void;
  @state() private rows: OpenTask[] = [];
  @state() private removed?: OpenTask;
  @state() private busy = false;
  @state() private failure = "";
  readonly #refusal = new ListRefusalActions(this, "wt-card", () => {
    this.failure = "";
    if (!this.rows.length) this.#focus();
  });
  #read = 0;
  #lastDismiss = -Infinity;
  #dismiss(event: MouseEvent, row: OpenTask) {
    // After a fast reply the next row can move under the second click.
    if (event.detail && event.timeStamp - this.#lastDismiss < 400) return;
    this.#lastDismiss = event.timeStamp;
    void this.#change(row, true);
  }

  override connectedCallback() {
    super.connectedCallback();
    void this.refresh();
  }
  #focus(target?: HTMLElement | null) {
    if (target) target.focus();
    else this.closest("dashboard-overview-screen")?.focusTitle();
  }

  async refresh() {
    const read = ++this.#read;
    try {
      const rows = await this.api.getStillToDo();
      if (read !== this.#read) return;
      const lostPack =
        this.shadowRoot?.activeElement?.matches("[data-test=pack]") && !rows.includes("pack");
      this.rows = rows;
      if (lostPack) {
        await this.updateComplete;
        this.#focus(this.renderRoot.querySelector("section wt-button"));
      }
    } catch {
      if (read === this.#read) this.rows = [];
    }
  }
  async #change(task: OpenTask, dismissed: boolean) {
    if (this.busy || task === "pack" || task === "tills") return;
    const row: DismissibleTask = task === "stripe" ? "cards" : task;
    this.busy = true;
    this.failure = "";
    try {
      await this.api.dismissTask(row, dismissed);
      this.removed = dismissed ? task : undefined;
      if (dismissed) {
        this.#read++;
        const index = this.rows.indexOf(task);
        this.rows = this.rows.filter((r) => r !== task);
        await this.updateComplete;
        const next = this.renderRoot.querySelectorAll<HTMLElement>("section wt-button:first-child")[
          index
        ];
        this.#focus(next);
      } else {
        await this.refresh();
        await this.updateComplete;
        this.#focus(this.renderRoot.querySelector(`[data-task="${task}"] wt-button`));
      }
    } catch (error) {
      this.failure = codeMessage(codeOf(error, "server.internal"));
    } finally {
      this.busy = false;
      if (this.failure) {
        await this.updateComplete;
        this.#focus(
          this.renderRoot.querySelector(
            dismissed ? `[data-task="${task}"] [data-test=dismiss]` : "button[slot=action]",
          ),
        );
      }
    }
  }
  override render() {
    const removed = this.removed;
    const refusal = this.#refusal.render(this.failure, t("action.close"));
    return html`
      ${
        this.rows.length
          ? html`<wt-card>
              <h2 slot="header">${t("todo.title")}</h2>
              ${refusal}
              <div class="rows">
                ${repeat(
                  this.rows,
                  (row) => row,
                  (row) =>
                    html`<section data-task=${row}>
                      <strong>${t(titles[row])}</strong>
                      <p>${t(`todo.${row}`)}</p>
                      <div class="actions">
                        <wt-button
                          variant="secondary"
                          data-test=${row}
                          @click=${() => (row === "pack" ? this.downloadPack() : this.navigate(destinations[row]))}
                          >${t(`todo.${row}_action`)}</wt-button
                        >
                        ${row === "pack" || row === "tills" ? nothing : html`<wt-button variant="ghost" data-test="dismiss" aria-label=${t("servers.join_dismiss") + ": " + t(titles[row])} ?disabled=${this.busy} @click=${(event: MouseEvent) => this.#dismiss(event, row)}>${t("servers.join_dismiss")}</wt-button>`}
                      </div>
                    </section>`,
                )}
              </div>
            </wt-card>`
          : refusal
      }
      ${
        removed
          ? html`<wt-toast
              class="page-toast"
              variant="bar"
              .open=${true}
              .message=${fill("todo.dismissed", { name: t(titles[removed]) })}
              @wt-close=${() => {
                this.removed = undefined;
              }}
            >
              <button
                slot="action"
                type="button"
                ?disabled=${this.busy}
                @click=${() => void this.#change(removed, false)}
              >
                ${t("menus.undo_removal")}
              </button>
            </wt-toast>`
          : nothing
      }
    `;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-still-to-do": StillToDo;
  }
}
