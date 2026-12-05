import { makeBrowserUuid } from "@waitron/shared";
import { navigationGuardFor, type UrlStateController } from "@waitron/ui";

const entryMarker = "__wtDialogEntry";

export class DialogEntryHistory {
  readonly #owner = makeBrowserUuid();
  #epoch: string | undefined;
  readonly #pushed = new Map<number, string>();

  constructor(
    private readonly url: UrlStateController,
    private readonly key: string,
  ) {}

  #changes(id: string | null, clear: readonly string[]): Record<string, string | null> {
    return { ...Object.fromEntries(clear.map((key) => [key, null])), [this.key]: id };
  }

  async push(id: string, clear: readonly string[] = [], replaceOwned = false): Promise<void> {
    const current = this.url.read(this.key);
    if (current === id) return;
    const replace = replaceOwned && current !== null && this.owns(current);
    const guard = navigationGuardFor(window);
    const before = guard?.position;
    const move = this.url.write(this.#changes(id, clear), replace);
    if (guard && before) {
      const outcome = await move;
      const { epoch, index } = guard.position;
      if (
        outcome !== "proceeded" ||
        epoch !== before.epoch ||
        index !== before.index + (replace ? 0 : 1) ||
        this.url.read(this.key) !== id
      )
        return;
      if (epoch !== this.#epoch) this.#pushed.clear();
      else for (const entry of this.#pushed.keys()) if (entry >= index) this.#pushed.delete(entry);
      this.#epoch = epoch;
      this.#pushed.set(index, id);
    } else {
      history.replaceState({ ...history.state, [entryMarker]: { owner: this.#owner, id } }, "");
    }
  }

  close(id: string, clear: readonly string[] = []) {
    if (this.url.read(this.key) !== id) return;
    if (this.owns(id)) history.back();
    else return this.url.write(this.#changes(null, clear), true);
  }

  owns(id: string): boolean {
    const position = navigationGuardFor(window)?.position;
    if (position) return position.epoch === this.#epoch && this.#pushed.get(position.index) === id;
    const entry = history.state?.[entryMarker];
    return entry?.owner === this.#owner && entry.id === id;
  }
}
