import { DialogEntryHistory, encodePathSegment, type UrlStateController } from "@waitron/ui";

export function accessRoleHref(id: string): string {
  return `/access-roles/role/${encodePathSegment(id)}`;
}

export class AccessRoleAddress {
  readonly #entry: DialogEntryHistory;

  constructor(private readonly url: UrlStateController) {
    this.#entry = new DialogEntryHistory(url, "role");
  }

  get onList(): boolean {
    return this.url.read("dashboard") === "access-roles";
  }

  get role(): string | null {
    return this.onList ? this.url.read("role") : null;
  }

  open(id: string): Promise<void> {
    return this.#entry.push(id, [], true);
  }

  close(id: string) {
    if (this.role === id) return this.#entry.close(id);
  }

  clear(id: string) {
    if (this.role === id) return this.url.write({ role: null }, true);
  }
}
