import { isBoxUnreachable, isNetworkFailure } from "../api/client.js";
import { limited } from "./draft-request.js";

export class FloorRead {
  #lastAnswer?: number;
  #offline = false;
  #poll?: AbortController;
  #retry?: object;

  constructor(private readonly redraw: () => void) {}

  get offlineAt(): number | undefined {
    return this.#offline ? this.#lastAnswer : undefined;
  }

  get retrying(): boolean {
    return this.#retry !== undefined;
  }

  async retry(refresh: () => Promise<void>): Promise<void> {
    if (this.#retry !== undefined) return;
    const pending = (this.#retry = {});
    this.redraw();
    try {
      await refresh();
    } finally {
      if (this.#retry === pending) {
        this.#retry = undefined;
        this.redraw();
      }
    }
  }

  answered(routerOffline: boolean): void {
    this.#lastAnswer = Date.now();
    this.#setOffline(routerOffline);
  }

  failed(error: unknown): void {
    if (isBoxUnreachable(error) || isNetworkFailure(error)) this.lostConnection();
  }

  lostConnection(): void {
    if (this.#lastAnswer !== undefined) this.#setOffline(true);
  }

  #setOffline(offline: boolean): void {
    if (offline === this.#offline) return;
    this.#offline = offline;
    this.redraw();
  }

  async poll(
    limitMs: number,
    refresh: (signal: AbortSignal, cancelled: AbortSignal) => Promise<boolean>,
  ): Promise<void> {
    if (this.#poll !== undefined) return;
    const poll = new AbortController();
    this.#poll = poll;
    const limit = limited(limitMs, poll.signal);
    try {
      await refresh(limit.signal, poll.signal);
    } finally {
      limit.done();
      if (this.#poll === poll) this.#poll = undefined;
    }
  }

  reset(): void {
    this.#poll?.abort();
    this.#poll = undefined;
    this.#retry = undefined;
    this.#lastAnswer = undefined;
    this.#setOffline(false);
  }
}
