import { isNetworkFailure, type TillApi } from "../api/client.js";
import { emailTicketInvoice } from "../screens/ticket-delivery.js";

export class PayEmail {
  #pending?: { id: string; recipient: string; session: number };

  set(id: string, recipient: string, session: number) {
    this.#pending = { id, recipient, session };
  }

  send(api: TillApi, id: string, session: number): Promise<void> | undefined {
    const pending = this.#pending;
    if (pending?.id !== id) return;
    this.#pending = undefined;
    if (pending.session !== session) return;
    const key = crypto.randomUUID();
    const send = () => emailTicketInvoice(api, { id, transaction: false }, pending.recipient, key);
    return send()
      .catch((error: unknown) => {
        if (isNetworkFailure(error)) return send();
        throw error;
      })
      .then(() => undefined);
  }
}
