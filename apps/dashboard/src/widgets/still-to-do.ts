import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, formMessageStyles, formMessage } from "@waitron/ui";
import "@waitron/ui/src/components/wt-card.js";
import "@waitron/ui/src/components/wt-button.js";
import type { DashboardApi } from "../api/client.js";
import type { OpenTask, DismissibleTask } from "../api/backup-api.js";
import { t } from "../i18n/t.js";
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
    formMessageStyles,
    pageToastStyles,
    css`
      :host {
        display: block;
      }
      wt-card {
        margin-block-end: var(--wt-space-4);
      }
      h2 {
        margin: 0;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-md);
      }
      section,
      .actions {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
        flex-wrap: wrap;
      }
      section {
        justify-content: space-between;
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
        flex: 1 1 20rem;
      }
      strong {
        display: block;
        margin-block-end: var(--wt-space-1);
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
  #read = 0;

  override connectedCallback() {
    super.connectedCallback();
    void this.refresh();
  }
  async refresh() {
    const read = ++this.#read;
    try {
      const rows = await this.api.getStillToDo();
      if (read === this.#read) this.rows = rows;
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
        if (next) next.focus();
        else this.parentElement?.shadowRoot?.querySelector("h1")?.focus();
      } else await this.refresh();
    } catch (error) {
      this.failure = codeMessage(codeOf(error, "server.internal"));
    } finally {
      this.busy = false;
    }
  }
  override render() {
    const removed = this.removed;
    return html`
      ${
        this.rows.length
          ? html`<wt-card>
              <h2 slot="header">${t("todo.title")}</h2>
              ${this.rows.map(
                (row) =>
                  html`<section>
                    <p><strong>${t(titles[row])}</strong>${t(`todo.${row}`)}</p>
                    <div class="actions">
                      <wt-button
                        variant="secondary"
                        data-test=${row}
                        @click=${() => (row === "pack" ? this.downloadPack() : this.navigate(destinations[row]))}
                        >${t(`todo.${row}_action`)}</wt-button
                      >
                      ${row === "pack" || row === "tills" ? nothing : html`<wt-button variant="ghost" data-test="dismiss" aria-label=${t("servers.join_dismiss") + ": " + t(titles[row])} ?disabled=${this.busy} @click=${() => void this.#change(row, true)}>${t("servers.join_dismiss")}</wt-button>`}
                    </div>
                  </section>`,
              )}
            </wt-card>`
          : nothing
      }
      ${this.failure ? formMessage(this.failure) : nothing}
      ${
        removed
          ? html`<wt-toast
              class="page-toast"
              variant="bar"
              .open=${true}
              .message=${t(titles[removed])}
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
