import { makeBrowserUuid } from "@waitron/shared";
import { navigationGuardFor } from "./navigation-guard.js";
import type { UrlStateController } from "./url-state.js";

const entryMarker = "__wtDialogEntry";
type Entry = { id: string; steps: number };

export class DialogEntryHistory {
  readonly #owner = makeBrowserUuid();
  #epoch: string | undefined;
  readonly #pushed = new Map<number, Entry>();

  constructor(
    private readonly controller: UrlStateController | (() => UrlStateController),
    private readonly key: string,
  ) {}

  get #url(): UrlStateController {
    return typeof this.controller === "function" ? this.controller() : this.controller;
  }

  #changes(id: string | null, clear: readonly string[]): Record<string, string | null> {
    return { ...Object.fromEntries(clear.map((key) => [key, null])), [this.key]: id };
  }

  async push(id: string, clear: readonly string[] = [], replaceOwned = false): Promise<void> {
    const current = this.#url.read(this.key);
    if (current === id) return;
    const replace = replaceOwned && current !== null && this.owns(current);
    await this.writeStep(id, this.#changes(id, clear), { start: true, replace });
  }

  async writeStep(
    id: string,
    changes: Record<string, string | null>,
    { start = false, replace = false } = {},
  ): Promise<void> {
    const url = this.#url;
    const guard = navigationGuardFor(window);
    const before = guard?.position;
    const href = guard?.href ?? location.href;
    const prior = this.#entry(url.read(this.key));
    const steps = replace ? (prior?.steps ?? 0) : start ? 1 : (prior?.steps ?? 0) + 1;
    const owned = prior !== undefined || (start && !replace);
    const values = { ...changes, [this.key]: id };
    const move = url.write(values, replace);
    // Standalone hosts write synchronously. Guarded writes may wait for a draft decision.
    const outcome = guard ? await move : undefined;
    if (
      (guard && outcome !== "proceeded") ||
      (guard?.href ?? location.href) === href ||
      Object.entries(values).some(([key, value]) => url.read(key) !== value)
    )
      return;

    if (guard && before) {
      const { epoch, index } = guard.position;
      if (epoch !== before.epoch || index !== before.index + (replace ? 0 : 1)) return;
      if (epoch !== this.#epoch) this.#pushed.clear();
      else for (const entry of this.#pushed.keys()) if (entry >= index) this.#pushed.delete(entry);
      this.#epoch = epoch;
      if (owned) this.#pushed.set(index, { id, steps });
    } else if (owned) {
      history.replaceState(
        { ...history.state, [entryMarker]: { owner: this.#owner, id, steps } },
        "",
      );
    }
  }

  close(id: string, clear: readonly string[] = []) {
    if (this.#url.read(this.key) !== id) return;
    const entry = this.#entry(id);
    if (entry?.steps === 1) history.back();
    else if (entry) history.go(-entry.steps);
    else return this.#url.write(this.#changes(null, clear), true);
  }

  owns(id: string): boolean {
    return this.#entry(id) !== undefined;
  }

  #entry(id: string | null): Entry | undefined {
    const position = navigationGuardFor(window)?.position;
    const entry: Entry | undefined = position
      ? position.epoch === this.#epoch
        ? this.#pushed.get(position.index)
        : undefined
      : history.state?.[entryMarker]?.owner === this.#owner
        ? history.state[entryMarker]
        : undefined;
    return entry?.id === id ? entry : undefined;
  }
}
