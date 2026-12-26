import type { ReactiveController, ReactiveControllerHost } from "lit";

const COPIED_MS = 2000;

/** Copies text, and says of each target that it was copied, for two seconds, or could not be. */
export class CopyFeedback implements ReactiveController {
  #result?: { target: string; copied: boolean };
  #timer?: number;
  #generation = 0;

  constructor(private readonly host: ReactiveControllerHost) {
    host.addController(this);
  }

  hostDisconnected(): void {
    this.clear();
  }

  /** Undefined while there is nothing to say of `target`. */
  copied(target = ""): boolean | undefined {
    return this.#result?.target === target ? this.#result.copied : undefined;
  }

  /** Answers undefined when `clear` was called first. */
  async copy(text: string, target = ""): Promise<boolean | undefined> {
    const generation = this.#generation;
    if (this.#result?.copied === false) {
      this.#result = undefined;
      this.host.requestUpdate();
    }
    let copied = true;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      copied = false;
    }
    if (generation !== this.#generation) return undefined;
    window.clearTimeout(this.#timer);
    this.#result = { target, copied };
    this.host.requestUpdate();
    if (copied)
      this.#timer = window.setTimeout(() => {
        this.#result = undefined;
        this.host.requestUpdate();
      }, COPIED_MS);
    return copied;
  }

  clear(): void {
    this.#generation++;
    this.#result = undefined;
    window.clearTimeout(this.#timer);
  }
}
