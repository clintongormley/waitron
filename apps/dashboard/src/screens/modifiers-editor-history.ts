import { encodePathSegment, navigationGuardFor, type UrlStateController } from "@waitron/ui";
import { dashboardPath } from "../navigation.js";

const entryMarker = "__wtModifiersEditor";

export function modifierListPath(kind: "extras" | "options", id?: string): string {
  const base = `${dashboardPath.basePath}/${kind}`;
  return id === undefined ? base : `${base}/list/${encodePathSegment(id)}`;
}

export class ModifiersEditorHistory {
  readonly #owner = crypto.randomUUID();
  #epoch: string | undefined;
  readonly #pushed = new Map<number, string>();

  constructor(private readonly url: UrlStateController) {}

  push(id: string): void {
    if (this.url.read("list") === id) return;
    const guard = navigationGuardFor(window);
    const before = guard?.position;
    const move = this.url.write({ list: id });
    if (guard && before) {
      void move?.then((outcome) => {
        const { epoch, index } = guard.position;
        if (
          outcome !== "proceeded" ||
          epoch !== before.epoch ||
          index !== before.index + 1 ||
          this.url.read("list") !== id
        )
          return;
        if (epoch !== this.#epoch) this.#pushed.clear();
        else
          for (const entry of this.#pushed.keys()) if (entry >= index) this.#pushed.delete(entry);
        this.#epoch = epoch;
        this.#pushed.set(index, id);
      });
    } else {
      history.replaceState({ ...history.state, [entryMarker]: { owner: this.#owner, id } }, "");
    }
  }

  close(kind: "extras" | "options", id: string): void {
    if (this.#owns(id)) history.back();
    else this.replaceWithList(kind);
  }

  replaceWithList(kind: "extras" | "options"): void {
    const guard = navigationGuardFor(window);
    if (guard) {
      const address = new URL(guard.href);
      address.pathname = modifierListPath(kind);
      guard.rewrite(address);
    } else this.url.write({ list: null }, true);
  }

  #owns(id: string): boolean {
    const position = navigationGuardFor(window)?.position;
    if (position) return position.epoch === this.#epoch && this.#pushed.get(position.index) === id;
    const entry = history.state?.[entryMarker];
    return entry?.owner === this.#owner && entry.id === id;
  }
}
