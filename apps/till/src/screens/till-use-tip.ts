import type { TipUseRequest } from "@waitron/ui";
import { html, nothing } from "lit";
import type { TillApi } from "../api/client.js";
import type { BillBalance } from "../api/payments-api.js";
import { codeMessage } from "../i18n/codes.js";
import { t } from "../i18n/t.js";
import { mayHaveSaved } from "../state/bill-payment.js";
import "../widgets/bill-use-tip-dialog.js";

export class TillUseTip {
  #open = false;
  #busy = false;
  #error = "";
  #pending?: TipUseRequest;

  constructor(
    private readonly api: TillApi,
    private readonly update: () => void,
    private readonly apply: (bill: BillBalance) => void,
    private readonly report: (code: string) => void,
  ) {}

  #turn = 0;
  async refresh(bill: BillBalance) {
    if (!this.#open || this.#busy) return;
    const turn = ++this.#turn;
    const latest = await this.api.getBillBalance(bill.workingOrderId).catch(() => undefined);
    if (latest && this.#open && turn === this.#turn) {
      this.#received(latest);
      this.update();
    }
  }

  #received(latest: BillBalance, code = "bill.changed") {
    this.#follow(latest, code);
    this.apply(latest);
  }

  async #send(bill: BillBalance, amount: string) {
    if (this.#busy) return;
    ++this.#turn;
    this.#busy = true;
    this.#error = "";
    this.update();
    const id = bill.workingOrderId;
    const outstanding = bill.outstanding;
    const previous = this.#pending;
    const request =
      previous?.amount === amount && previous.outstanding === outstanding
        ? previous
        : { submissionId: crypto.randomUUID(), amount, outstanding };
    try {
      if (previous && previous !== request) {
        const latest = await this.api.getBillBalance(id);
        if (latest.tipsUsed?.some((use) => use.id === previous.submissionId)) {
          this.#done(latest);
          return;
        }
      }
      this.#pending = request;
      this.#done(await this.api.useTip(id, request));
    } catch (error) {
      const lost = mayHaveSaved(error, !!previous);
      const code = (error as { code?: string } | null)?.code ?? "server.internal";
      this.#error = lost ? t("use_tip.unconfirmed") : codeMessage(code);
      const latest = await this.api.getBillBalance(id).catch(() => undefined);
      if (!lost) this.#pending = undefined;
      if (latest) this.#received(latest, code);
    } finally {
      this.#busy = false;
      this.update();
    }
  }

  #done(bill: BillBalance) {
    this.#pending = undefined;
    this.#open = false;
    this.#error = "";
    this.apply(bill);
  }

  #follow(bill: BillBalance, code = "bill.changed") {
    if (!this.#open) return;
    if (bill.tipsUsed?.some((use) => use.id === this.#pending?.submissionId)) {
      this.#pending = undefined;
      this.#open = false;
    } else if (!bill.tipToUse) {
      this.#open = false;
      this.report(this.#pending ? "use_tip.unconfirmed" : code);
    }
  }

  renderOrder(bill: BillBalance, busy: boolean) {
    const action = this.render(bill, busy);
    return action === nothing ? nothing : html`<div class="bill-money-actions">${action}</div>`;
  }

  render(bill: BillBalance, busy = false) {
    if (!this.#busy) this.#follow(bill);
    if (!bill.tipToUse) return nothing;
    return html`<wt-button
        data-use-tip
        ?disabled=${busy}
        variant="secondary"
        size="md"
        @click=${() => {
          this.#open = true;
          this.#error = "";
          this.update();
        }}
        >${t("use_tip.title")}</wt-button
      >
      ${
        this.#open
          ? html`<till-bill-use-tip-dialog
              .limit=${bill.tipToUse}
              .outstanding=${bill.outstanding}
              .busy=${this.#busy}
              .error=${this.#error}
              @use-tip-close=${() => {
                this.#open = false;
                this.update();
              }}
              @use-tip=${(event: CustomEvent<string>) => void this.#send(bill, event.detail)}
            ></till-bill-use-tip-dialog>`
          : nothing
      }`;
  }
}

export class OrderTip {
  #current?: { id: string; step: TillUseTip };

  render(
    host: HTMLElement & { api?: TillApi; requestUpdate(): void },
    bill: BillBalance,
    busy: boolean,
  ) {
    const id = bill.workingOrderId;
    if (!host.api) return nothing;
    if (this.#current?.id !== id) {
      const notify = (detail: { balance?: BillBalance; code?: string }) => {
        if (this.#current?.step === step)
          host.dispatchEvent(
            new CustomEvent("order-tip", {
              bubbles: true,
              composed: true,
              detail: { id, ...detail },
            }),
          );
      };
      const step = new TillUseTip(
        host.api,
        () => host.requestUpdate(),
        (balance) => notify({ balance }),
        (code) => notify({ code }),
      );
      this.#current = { id, step };
    }
    const { step } = this.#current;

    return step.renderOrder(bill, busy);
  }
}
