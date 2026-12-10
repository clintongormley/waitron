import {
  DialogEntryHistory,
  encodePathSegment,
  navigationGuardFor,
  UrlStateController,
} from "@waitron/ui";
import type { LitElement } from "lit";
import { dashboardPath } from "../navigation.js";

interface ProfileAddressEditor {
  editedId(): string | null;
  showPurpose(): void;
  openLinkedProfile(): void;
  closeEditor(): void;
}

const editWords = ["editor", "view"];

export class DeviceProfilesAddress {
  readonly #url: UrlStateController;
  readonly #addHistory: DialogEntryHistory;
  readonly #editHistory: DialogEntryHistory;
  #linkedProfile: string | null = null;
  #addressProfile: string | null = null;
  #addressNew = false;
  #writingView = false;

  constructor(
    host: LitElement,
    private readonly editor: ProfileAddressEditor,
  ) {
    this.#url = new UrlStateController(host, () => this.#restore(), dashboardPath);
    this.#addHistory = new DialogEntryHistory(this.#url, "editor");
    this.#editHistory = new DialogEntryHistory(this.#url, "profile");
  }

  get profile(): string | null {
    return this.#url.read("profile");
  }

  get view(): string | null {
    return this.#url.read("view");
  }

  takeLinkedProfile(): string | null {
    const id = this.#linkedProfile;
    this.#linkedProfile = null;
    return id;
  }

  reset(): void {
    this.#addressNew = false;
  }

  #restore(): void {
    if (this.#writingView || this.#url.read("dashboard") !== "device-profiles") return;
    const before = this.#addressProfile;
    const wasNew = this.#addressNew;
    const editingId = this.editor.editedId();
    this.#linkedProfile = this.#addressProfile = this.profile;
    this.#addressNew = this.#addressProfile === null && this.#url.read("editor") === "new";
    if (this.#addressNew) {
      if (wasNew && editingId !== null) this.nameKeptProfile(editingId);
      else if (!wasNew) this.editor.showPurpose();
    } else if (this.#linkedProfile !== null) {
      this.editor.openLinkedProfile();
    } else if (before !== null || (wasNew && editingId === null)) {
      this.editor.closeEditor();
    } else if (editingId !== null) {
      this.nameKeptProfile(editingId);
    }
  }

  async openAdd(): Promise<void> {
    if (this.#url.read("dashboard") !== "device-profiles") {
      this.editor.showPurpose();
      return;
    }
    await this.#addHistory.push("new");
    this.#restore();
  }

  async openEdit(id: string, pending: boolean): Promise<void> {
    await this.#editHistory.push(id, editWords, pending);
    this.#restore();
  }

  get onList(): boolean {
    return this.#url.read("dashboard") === "device-profiles";
  }

  changeTab(id: string, tab: string): void {
    const guard = navigationGuardFor(window);
    if (!guard) {
      void this.#url.write({ view: tab }, true);
      return;
    }
    const url = new URL(guard.href);
    url.pathname = `${dashboardPath.basePath}/device-profiles/profile/${encodePathSegment(id)}/view/${tab}`;
    // The editor already selected this section before changing its address.
    this.#writingView = true;
    try {
      guard.rewrite(url);
    } finally {
      this.#writingView = false;
    }
  }

  /** A guarded write would ask the leave question whenever unsaved input is held. */
  nameKeptProfile(id: string): void {
    if (this.#url.read("dashboard") !== "device-profiles" || this.profile === id) return;
    const guard = navigationGuardFor(window);
    if (guard === undefined) {
      this.#url.write({ profile: id, editor: null, view: this.view }, true);
      this.#addressProfile = this.profile;
      return;
    }
    const url = new URL(guard.href);
    url.pathname = `${dashboardPath.basePath}/device-profiles/profile/${encodePathSegment(id)}`;
    guard.rewrite(url);
  }

  close(): void {
    const id = this.profile;
    if (id !== null) this.#editHistory.close(id, editWords);
    else this.#addHistory.close("new");
  }
}
