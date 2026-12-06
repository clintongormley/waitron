import type { ReactiveController, ReactiveControllerHost } from "lit";

export class TickingClock implements ReactiveController {
  now = Date.now();
  #host: ReactiveControllerHost;
  #intervalMs: number;
  #connected = false;
  #startOnConnect: boolean;
  #onTick?: () => void;
  #timer?: ReturnType<typeof setInterval>;

  constructor(
    host: ReactiveControllerHost,
    intervalMs = 20_000,
    private readonly shouldUpdate = () => true,
    { startOnConnect = true, onTick }: { startOnConnect?: boolean; onTick?: () => void } = {},
  ) {
    this.#host = host;
    this.#intervalMs = intervalMs;
    this.#startOnConnect = startOnConnect;
    this.#onTick = onTick;
    host.addController(this);
  }

  hostConnected(): void {
    this.#connected = true;
    if (this.#startOnConnect) this.start();
  }

  hostDisconnected(): void {
    this.#connected = false;
    this.stop();
  }

  start(): void {
    if (!this.#connected || this.#timer !== undefined) return;
    this.#timer = setInterval(() => {
      this.now = Date.now();
      if (this.#onTick) this.#onTick();
      else if (this.shouldUpdate()) this.#host.requestUpdate();
    }, this.#intervalMs);
  }

  schedule(run: () => void, delayMs = this.#intervalMs): void {
    if (!this.#connected) return;
    this.stop();
    this.#timer = setInterval(() => {
      this.stop();
      run();
    }, delayMs);
  }

  stop(): void {
    if (this.#timer !== undefined) clearInterval(this.#timer);
    this.#timer = undefined;
  }
}
