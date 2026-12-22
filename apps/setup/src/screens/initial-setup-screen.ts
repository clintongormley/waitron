import { LitElement, html, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import type { InitialSetupActions, SetupContribution } from "@waitron/module/src/setup-contract.js";
import type { FirstSetupSession } from "../first-setup-session.js";
import { initialSetupWords } from "../i18n/initial-setup-strings.js";

@customElement("setup-initial-setup-screen")
export class InitialSetupScreen extends LitElement {
  static override styles = baseStyles;
  @property({ attribute: false }) session!: FirstSetupSession;
  @property({ attribute: false }) contributions: readonly SetupContribution[] = [];
  @property({ attribute: false }) offerings: readonly { module: string; version: string }[] = [];
  @property({ attribute: false }) flow?: {
    cancelSelection?(): void;
    beforeSelection(): Promise<boolean>;
    selectionFailed(error: unknown, explain?: (locale: string) => string): void;
    ready(): void;
  };
  @property() locale = "en-GB";
  @state() private moduleScreens: HTMLElement[] = [];
  @state() private unavailable = true;
  #generation = 0;
  override disconnectedCallback(): void {
    ++this.#generation;
    super.disconnectedCallback();
  }
  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("session") || changed.has("contributions") || changed.has("offerings"))
      this.#mount();
    for (const child of this.moduleScreens) child.lang = this.locale;
  }
  #mount(): void {
    const generation = ++this.#generation;
    const state = this.session?.state;
    this.unavailable =
      !state ||
      this.offerings.length === 0 ||
      this.offerings.some(
        (offering) =>
          !state.modules.some(
            (module) => module.module === offering.module && module.version === offering.version,
          ) || !this.contributions.some((contribution) => contribution.module === offering.module),
      );
    if (this.unavailable)
      this.flow?.selectionFailed(undefined, (locale) => initialSetupWords(locale).unavailable);
    this.moduleScreens = this.unavailable
      ? []
      : this.offerings.map(({ module }) => {
          const contribution = this.contributions.find((entry) => entry.module === module)!;
          const current = () => {
            if (!this.isConnected || generation !== this.#generation)
              throw { code: "setup.attempt_conflict" };
          };
          const run = async <T>(body: () => Promise<T>): Promise<T> => {
            current();
            const value = await body();
            current();
            return value;
          };
          const request = async () => {
            const result = await this.session.request();
            current();
            const value = result.modules.find((entry) => entry.module === module);
            if (!value) throw { code: "setup.attempt_conflict" };
            return value.request;
          };
          const api: InitialSetupActions = {
            cancelSelection: this.flow?.cancelSelection,
            beforeSelection: this.flow?.beforeSelection,
            selectionFailed: this.flow?.selectionFailed,
            preparation: (proposal) => run(() => this.session.preparation(module, proposal)),
            candidates: (proposal, proof) =>
              run(async () => {
                if (proof !== "browser-owner") throw { code: "setup.attempt_conflict" };
                const pending = await this.session.candidates(module, proposal);
                current();
                return pending === undefined ? request() : pending;
              }),
            request: () => run(request),
            importInput: async (input) => {
              await run(() => this.session.importInput(module, input));
              this.flow?.ready();
            },
            enrol: (key, comparison) => run(() => this.session.enrol(module, key, comparison)),
            confirm: async () => {
              throw { code: "setup.attempt_conflict" };
            },
          };
          return contribution.create({ locale: this.locale, request: state, api });
        });
  }
  override render() {
    return this.unavailable
      ? html`<p role="alert">${initialSetupWords(this.locale).unavailable}</p>`
      : html`${this.moduleScreens}`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "setup-initial-setup-screen": InitialSetupScreen;
  }
}
