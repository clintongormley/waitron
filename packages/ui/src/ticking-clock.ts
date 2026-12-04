import type { ReactiveController, ReactiveControllerHost } from "lit";

/** Re-renders the host on a fixed interval, so time-based UI advances without a server push. */
export class TickingClock implements ReactiveController {
  now = Date.now();
  #host: ReactiveControllerHost;
  #intervalMs: number;
  #connected = false;
  #startOnConnect: boolean;
  #timer?: ReturnType<typeof setInterval>;

  constructor(
    host: ReactiveControllerHost,
    intervalMs = 20_000,
    private readonly shouldUpdate = () => true,
    { startOnConnect = true }: { startOnConnect?: boolean } = {},
  ) {
    this.#host = host;
    this.#intervalMs = intervalMs;
    this.#startOnConnect = startOnConnect;
    host.addController(this);
  }

  hostConnected(): void {
    this.#connected = true;
    if (this.#startOnConnect) {
      this.stop();
      this.start();
    }
  }

  hostDisconnected(): void {
    this.#connected = false;
    this.stop();
  }

  start(): void {
    if (!this.#connected || this.#timer !== undefined) return;
    this.#timer = setInterval(() => {
      this.now = Date.now();
      if (this.shouldUpdate()) this.#host.requestUpdate();
    }, this.#intervalMs);
  }

  stop(): void {
    if (this.#timer !== undefined) clearInterval(this.#timer);
    this.#timer = undefined;
  }
}
