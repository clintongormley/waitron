import type { ReactiveControllerHost } from "lit";
import { TickingClock } from "@waitron/ui";
import { FOOT_PRESS_GUARD_MS, holdPressesWhileBusy } from "@waitron/ui/src/busy-press.js";

export class OrderBar<T> {
  #down = new Set<number>();
  #until = 0;
  #waiting = false;
  #frame = 0;
  #alerts: string[] = [];
  readonly #repeat: TickingClock;
  rows: readonly T[] = [];

  constructor(
    private host: HTMLElement & ReactiveControllerHost,
    private key: (row: T) => string,
  ) {
    this.#repeat = new TickingClock(host, 20_000, undefined, { startOnConnect: false });
    host.addController(this);
    holdPressesWhileBusy(
      host,
      (event) =>
        performance.now() < this.#until &&
        !event
          .composedPath()
          .some(
            (node) =>
              node instanceof HTMLElement &&
              node.matches(
                "dialog, wt-dialog, till-numeric-pad:not([mode=pin]), input, textarea, [contenteditable=true]",
              ),
          ),
    );
  }

  #press = (event: PointerEvent) => {
    this.#down.add(event.pointerId);
  };
  #release = (event: PointerEvent) => {
    this.#down.delete(event.pointerId);
    if (!this.#down.size && this.#waiting && !this.#frame) {
      // Let the click following pointerup reach the original control.
      this.#frame = requestAnimationFrame(() => {
        this.#frame = 0;
        this.host.requestUpdate();
      });
    }
  };

  hostConnected() {
    this.host.addEventListener("pointerdown", this.#press, true);
    window.addEventListener("pointerup", this.#release, true);
    window.addEventListener("pointercancel", this.#release, true);
  }

  hostDisconnected() {
    this.host.removeEventListener("pointerdown", this.#press, true);
    window.removeEventListener("pointerup", this.#release, true);
    window.removeEventListener("pointercancel", this.#release, true);
    cancelAnimationFrame(this.#frame);
    this.#frame = 0;
    this.#down.clear();
    this.#notify([]);
    this.rows = [];
  }

  #notify(rows: readonly T[]) {
    const keys = rows.map(this.key);
    const arrived =
      keys.length > this.#alerts.length || keys.some((key) => !this.#alerts.includes(key));
    this.#alerts = keys;
    if (keys.length && !arrived) return;
    this.#repeat.stop();
    if (arrived) {
      const beep = new Audio(new URL("./guest-order-alert.mp3", import.meta.url).href);
      const remind = () => {
        this.#repeat.schedule(remind);
        navigator.vibrate?.(200);
        // The browser may block playback until the first tap.
        void beep.play().catch(() => undefined);
      };
      remind();
    }
  }

  update(rows: readonly T[], typing = false) {
    if (!this.host.isConnected) return;
    this.#notify(rows);
    if (typing) return;
    const moved =
      rows.length !== this.rows.length ||
      rows.some((row, i) => this.key(row) !== this.key(this.rows[i]!));
    this.#waiting = moved && (this.#down.size > 0 || !!this.#frame);
    if (this.#waiting) return;
    if (moved) this.#until = performance.now() + FOOT_PRESS_GUARD_MS;
    this.rows = rows;
  }
}
