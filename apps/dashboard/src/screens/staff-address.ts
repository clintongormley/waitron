import { DialogEntryHistory, encodePathSegment, type UrlStateController } from "@waitron/ui";

export function staffPersonHref(id: string): string {
  return `/staff/person/${encodePathSegment(id)}`;
}

export class StaffAddress {
  readonly #entry: DialogEntryHistory;

  constructor(private readonly url: UrlStateController) {
    this.#entry = new DialogEntryHistory(url, "person");
  }

  get onList(): boolean {
    return this.url.read("dashboard") === "staff";
  }

  get person(): string | null {
    return this.onList ? this.url.read("person") : null;
  }

  open(id: string): Promise<void> {
    return this.#entry.push(id, [], true);
  }

  close(id: string) {
    if (this.person === id) return this.#entry.close(id);
  }

  clear(id: string) {
    if (this.person === id) return this.url.write({ person: null }, true);
  }
}
