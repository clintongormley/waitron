import { isUnreachableReadError, type VenueConnectionFailure } from "@waitron/dashboard-kit";
import { dashboardReadNotice } from "./dashboard-read-notice.js";
import { LitElement, nothing } from "lit";
import { property, state } from "lit/decorators.js";
import { draftScopeFor, type DraftScope } from "@waitron/ui";
import { FirstListRead } from "./first-list-read.js";
import type { DashboardApi } from "../api/client.js";
import { codeOf } from "../i18n/codes.js";
import { LocaleChangeController } from "../state/locale-controller.js";

export abstract class EmailSettingsBase<View, Draft extends object> extends LitElement {
  @property({ attribute: false }) api!: DashboardApi;
  @property({ attribute: false }) onConnectionFailure?: VenueConnectionFailure;
  @state() protected draft?: Draft;
  @state() protected error?: string;
  @state() protected saving = false;
  protected scope?: DraftScope<Draft>;
  #generation = 0;
  @state() private readError?: { error: unknown };
  readonly #read = new FirstListRead(this, () => !this.draft && !this.readError);

  protected abstract fetchSettings(): Promise<View>;
  protected abstract draftFrom(view: View): Draft;
  protected abstract equal(a: Draft, b: Draft): boolean;
  protected abstract saveSettings(draft: Draft): Promise<Draft>;

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.#load();
  }

  override disconnectedCallback(): void {
    this.onConnectionFailure?.(false, () => this.#load());
    ++this.#generation;
    this.scope?.dispose();
    this.scope = undefined;
    this.resetDraft();
    this.readError = undefined;
    this.saving = false;
    super.disconnectedCallback();
  }

  async #load(): Promise<void> {
    this.error = undefined;
    const generation = ++this.#generation;
    try {
      const view = await this.fetchSettings();
      if (generation !== this.#generation) return;
      this.readError = undefined;
      this.draft = this.draftFrom(view);
      this.scope = draftScopeFor(this, {
        id: this,
        current: () => this.draft!,
        snapshot: (value) => value,
        equal: (a, b) => this.equal(a, b),
        restore: (value) => this.resetDraft(value),
      }).scope;
    } catch (error) {
      if (generation !== this.#generation) return;
      this.readError = { error };
    }
    this.onConnectionFailure?.(isUnreachableReadError(this.readError?.error), () => this.#load());
  }

  protected readNotice(message: string) {
    if (!this.readError) return this.#read.view === "quiet" ? nothing : this.#read.render();
    return this.onConnectionFailure && isUnreachableReadError(this.readError.error)
      ? nothing
      : dashboardReadNotice(this.readError.error, () => this.#load(), message);
  }

  protected edit(change: Partial<Draft>): void {
    if (!this.draft || this.saving) return;
    this.draft = { ...this.draft, ...change };
    this.scope?.changed();
    this.error = undefined;
  }

  protected resetDraft(value?: Draft): void {
    this.draft = value;
    this.error = undefined;
  }

  protected async saveDraft(draft: Draft): Promise<void> {
    const generation = this.#generation;
    this.saving = true;
    this.error = undefined;
    try {
      const saved = await this.saveSettings(draft);
      if (generation !== this.#generation) return;
      this.resetDraft(saved);
      this.scope?.commit(saved);
    } catch (error) {
      if (generation === this.#generation) this.error = codeOf(error);
    } finally {
      if (generation === this.#generation) this.saving = false;
    }
  }
}
