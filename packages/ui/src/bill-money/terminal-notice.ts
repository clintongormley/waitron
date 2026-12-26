import { formatMoney } from "@waitron/shared";
import { html, noChange, nothing } from "lit";
import { AsyncDirective, directive } from "lit/async-directive.js";
import { billMoneyWords } from "../i18n/bill-money-strings.js";

export type TerminalReply = { notice: { name: string; amount: string } | null };
type Api = {
  terminalRefund(
    id: string,
    amount: string | null | undefined,
    sale: boolean,
  ): Promise<TerminalReply>;
};

class TerminalNotice extends AsyncDirective {
  #key?: string;
  #clear?: () => void;

  override render(api: Api, id: string, locale: string, amount?: string, sale = false) {
    const key = JSON.stringify([id, amount, sale]);
    if (key === this.#key) return noChange;
    this.disconnected();
    this.#key = key;
    const send = async (value?: string | null) => api.terminalRefund(id, value, sale);
    if (amount) this.#clear = () => void send(null).catch(() => {});
    void send(amount)
      .then(({ notice }) => {
        if (this.#key !== key || !notice) return;
        const words = billMoneyWords(locale)
          ["give_back.terminal_busy"].replace("{amount}", () => formatMoney(notice.amount, locale))
          .replace("{name}", () => notice.name);
        this.setValue(html`<p role="status" data-terminal-notice>${words}</p>`);
      })
      .catch(() => {});
    return nothing;
  }

  protected override disconnected() {
    this.#clear?.();
    this.#clear = undefined;
    this.#key = undefined;
  }
}

export const terminalNotice = directive(TerminalNotice);
