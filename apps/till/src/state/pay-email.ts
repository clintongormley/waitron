import { isNetworkFailure, type TillApi } from "../api/client.js";

export class PayEmail {
  #pending?: { id: string; recipient: string; session: number };

  set(id: string, recipient: string, session: number) {
    this.#pending = { id, recipient, session };
  }

  clear(id: string) {
    if (this.#pending?.id === id) this.#pending = undefined;
  }

  send(api: TillApi, id: string, session: number): Promise<boolean> | undefined {
    const pending = this.#pending;
    if (pending?.id !== id) return;
    this.#pending = undefined;
    if (pending.session !== session) return;
    return sendReceiptEmail(api, id, pending.recipient).then(
      ({ status }) => status !== "failed" && status !== "unknown",
    );
  }
}

export function sendReceiptEmail(
  api: TillApi,
  id: string,
  recipient: string,
  onUnanswered?: () => void,
) {
  const key = crypto.randomUUID();
  const send = () => api.requestEmailDelivery(id, recipient, key);
  return send().catch((error: unknown) => {
    if (!isNetworkFailure(error)) throw error;
    onUnanswered?.();
    return send();
  });
}
