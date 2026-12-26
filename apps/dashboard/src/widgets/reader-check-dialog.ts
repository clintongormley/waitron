import { LitElement, html, nothing, css } from "lit";
import { customElement, property, state, query } from "lit/decorators.js";
import { formatMoney } from "@waitron/shared";
import { isUnreachableReadError } from "@waitron/dashboard-kit";
import { baseStyles, type WtDialog } from "@waitron/ui";
import { TickingClock } from "@waitron/ui/src/ticking-clock.js";
import { detailRow, detailListStyles } from "@waitron/ui/src/detail-list.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import type { PaymentsApi, ReaderCheck, ReaderRow } from "../api/payments-api.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { formatRecentMinute } from "../date-utils.js";
import { dashboardReadNotice, dashboardReadNoticeStyles } from "./dashboard-read-notice.js";
import { FirstListRead } from "./first-list-read.js";
import "./status-dot.js";

@customElement("dashboard-reader-check-dialog")
export class ReaderCheckDialog extends LitElement {
  static override styles = [
    baseStyles,
    FirstListRead.styles,
    FirstListRead.insideCardStyles,
    dashboardReadNoticeStyles,
    detailListStyles,
    css`
      p {
        margin: 0;
      }
      .status {
        display: flex;
        align-items: center;
      }
      .status dashboard-status-dot:not([tone="busy"]) {
        align-self: flex-start;
        margin-block-start: calc((1lh - var(--wt-space-2)) / 2);
      }
      .first-content-read > .read-list-shapes {
        background: transparent;
      }
      dl.details {
        column-gap: var(--wt-space-6);
        margin-block-end: 0;
      }
    `,
  ];
  @property({ type: Boolean }) offline = false;
  @property({ attribute: false }) api!: PaymentsApi;
  @property({ attribute: false }) reader!: Pick<ReaderRow, "id" | "name">;
  @property({ attribute: false }) opener: HTMLElement | null = null;
  @query("wt-dialog") private dialog!: WtDialog;
  @query('[data-test="close"]') private closeButton!: HTMLElement;
  @state() private check?: ReaderCheck;
  @state() private refusal = "";
  @state() private sending = false;
  @state() private failure?: unknown;
  #previousStart?: string;
  #lostReply = false;
  readonly #loading = new FirstListRead(this, () => !this.check && !this.failure);
  readonly #clock = new TickingClock(this, 1000, () => false, { startOnConnect: false });
  override firstUpdated() {
    void this.#read();
  }

  async #read() {
    this.#clock.stop();
    const previous = this.check;
    if (!previous) this.failure = undefined;
    try {
      const check = await this.api.readerCheck(
        this.reader.id,
        previous?.state === "running" || this.sending,
      );
      if (!this.isConnected) return;
      this.failure = undefined;
      if (this.#lostReply) {
        this.#lostReply = false;
        if (check.state === "idle" || check.startedAt === this.#previousStart) {
          this.check = { state: "idle" };
          this.refusal = codeMessage("server.internal");
          return;
        }
      }
      if (previous?.state === "running" && check.state === "idle") {
        const startedAt = previous.startedAt;
        this.check = previous.charged
          ? { state: "finished", startedAt, charge: "confirmed", refund: "not_confirmed" }
          : { state: "finished", startedAt, charge: "not_confirmed" };
        return;
      }
      this.#show(check);
    } catch (error) {
      this.failure = error;
      if (
        previous?.state === "running" &&
        (isUnreachableReadError(error) || codeOf(error) === "server.internal")
      )
        this.#follow();
    }
  }
  #follow() {
    this.#clock.schedule(() => void this.#read());
  }
  #show(check: ReaderCheck) {
    this.check = check;
    if (check.state === "running") this.#follow();
  }
  async #charge() {
    if (this.offline || this.sending || this.check?.state !== "idle") return;
    this.closeButton.focus();
    this.sending = true;
    this.refusal = "";
    try {
      this.#show(await this.api.startReaderCheck(this.reader.id));
    } catch (error) {
      if (!this.isConnected) return;
      if (isUnreachableReadError(error) || codeOf(error) === "server.internal") {
        this.#lostReply = true;
        this.check = undefined;
        await this.#read();
      } else this.refusal = codeMessage(codeOf(error));
    } finally {
      this.sending = false;
    }
  }
  #result(check: Extract<ReaderCheck, { state: "finished" }>, reader: string, amount: string) {
    const charged = check.charge === "confirmed";
    const success = charged && check.refund === "confirmed";
    const message = success
      ? fill("payments.test_works", { reader })
      : charged
        ? t("payments.test_no_refund")
        : check.charge === "not_confirmed"
          ? fill("payments.test_unknown", { amount })
          : [
              t("payments.test_refused"),
              check.cause === "unreachable" ? t("payments.test_unreachable") : "",
            ]
              .join(" ")
              .trim();
    return html`<p class="status">
        <dashboard-status-dot
          tone=${success ? "success" : check.charge === "refused" ? "danger" : "warning"}
        ></dashboard-status-dot
        ><span>${message}</span>
      </p>
      <dl class="details">
        ${charged ? detailRow(t("payments.test_charged"), amount) : nothing}
        ${success ? detailRow(t("payments.test_refunded"), amount) : charged && check.transactionCode ? detailRow(t("payments.test_number"), check.transactionCode) : nothing}
        ${detailRow(t("payments.test_time"), formatRecentMinute(check.startedAt))}
      </dl>`;
  }
  override render() {
    const reader = this.reader.name;
    const amount = formatMoney("1.00", currentLocale());
    const check = this.check;
    const ask = check?.state === "idle";
    const body = () => {
      if (this.failure)
        return dashboardReadNotice(this.failure, () => this.#read(), t("payments.test_failed"));
      if (!check) return this.#loading.render();
      if (check.state === "idle") return fill("payments.test_warning", { reader, amount });
      if (check.state === "finished") return this.#result(check, reader, amount);
      return html`<p class="status">
        <dashboard-status-dot tone="busy"></dashboard-status-dot
        >${check.charged ? fill("payments.test_refunding", { amount }) : fill("payments.test_tap", { reader })}
      </p>`;
    };
    return html`<wt-dialog
      form-width
      .open=${true}
      .opener=${this.opener}
      heading=${fill(ask ? "payments.test_ask" : check?.state === "running" ? "payments.test_running" : "payments.test_title", { reader })}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.#clock.stop();
        this.dispatchEvent(new CustomEvent("reader-check-close"));
      }}
    >
      <div aria-live="polite">${body()}</div>
      <wt-form-actions slot="footer" .error=${this.refusal}>
        <wt-button
          slot="cancel"
          variant="secondary"
          data-test="close"
          @click=${() => void this.dialog.requestClose("cancel")}
          >${t(ask ? "action.cancel" : "action.close")}</wt-button
        >
        ${
          ask
            ? html`<wt-button
                variant="primary"
                data-test="charge"
                ?disabled=${this.sending || this.offline}
                @click=${() => void this.#charge()}
                >${fill("payments.test_confirm", { amount })}</wt-button
              >`
            : !this.offline && check?.state === "finished"
              ? html`<wt-button
                  variant=${check.charge === "refused" ? "primary" : "secondary"}
                  data-test="again"
                  @click=${() => {
                    this.closeButton.focus();
                    this.#previousStart = check.startedAt;
                    this.check = { state: "idle" };
                  }}
                  >${t("payments.test_again")}</wt-button
                >`
              : nothing
        }
      </wt-form-actions>
    </wt-dialog>`;
  }
}
