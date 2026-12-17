import { DialogEntryHistory } from "./dialog-entry-history.js";
import type { UrlStateController } from "./url-state.js";

export class ItemAddress {
  readonly #entry: DialogEntryHistory;

  constructor(
    private readonly url: UrlStateController,
    private readonly screen: string,
    private readonly key: string,
  ) {
    this.#entry = new DialogEntryHistory(url, key);
  }

  get onList(): boolean {
    return this.url.read("dashboard") === this.screen;
  }

  get id(): string | null {
    return this.onList ? this.url.read(this.key) : null;
  }

  open(id: string): Promise<void> {
    return this.#entry.push(id, [], true);
  }

  close(id: string) {
    if (this.id === id) return this.#entry.close(id);
  }

  clear(id: string) {
    if (this.id === id) return this.url.write({ [this.key]: null }, true);
  }
}
