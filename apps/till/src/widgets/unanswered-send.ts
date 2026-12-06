/** Whether a sheet shows its payment as sent with no answer. What the person sent from stays up
 * through the first send; once a send ends with no answer the sheet shows the payment as sent, and
 * a send again from there stays on it. */
export class UnansweredSend {
  #shown = false;

  get shown(): boolean {
    return this.#shown;
  }

  /** Reads the app's flags before each draw: a payment out, and one sent with no answer yet. */
  update(busy: boolean, unanswered: boolean): boolean {
    this.#shown = unanswered && (this.#shown || !busy);
    return this.#shown;
  }
}
