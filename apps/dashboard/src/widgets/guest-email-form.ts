import { receiptLanguageName } from "./receipt-language.js";
import {
  isUnreachableReadError,
  type VenueConnectionFailure,
  invalidFieldsMessage,
} from "@waitron/dashboard-kit";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles, draftScopeFor, saveActionState, type DraftScope } from "@waitron/ui";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-disclosure.js";
import { guestEmailIssue, guestMenuWords } from "@waitron/shared";
import { optionalTextFields, formLanguageName } from "./form-fields.js";
import "@waitron/ui/src/components/wt-button.js";
import { dashboardReadNotice, dashboardReadNoticeStyles } from "./dashboard-read-notice.js";
import { FirstListRead } from "./first-list-read.js";
import type { DashboardApi } from "../api/client.js";
import type { GuestEmailDraft, GuestEmailView } from "../api/email-theme-api.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { t, fill } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";

const kinds = ["ready", "receipt"] as const;
type Kind = (typeof kinds)[number];

function details(kind: Kind) {
  return [
    { key: "number", label: t(kind === "ready" ? "email.guest.order" : "email.guest.invoice") },
    ...(kind === "receipt" ? [{ key: "amount", label: t("email.guest.amount") }] : []),
    { key: "venue", label: t("email.guest.venue") },
  ].map((item) => ({ ...item, token: "{" + item.label.toLowerCase() + "}" }));
}

function display(kind: Kind, text: string) {
  return text.replace(
    /\{([a-z]+)\}/g,
    (token, key) => details(kind).find((d) => d.key === key)?.token ?? token,
  );
}

@customElement("dashboard-guest-email-form")
export class GuestEmailForm extends LitElement {
  static override styles = [
    baseStyles,
    dashboardReadNoticeStyles,
    FirstListRead.styles,
    css`
      :host {
        display: block;
      }
      wt-disclosure {
        display: block;
        border-top: 1px solid var(--wt-color-border);
      }
      wt-disclosure::part(header),
      wt-disclosure::part(body) {
        padding-inline: 0;
      }
      .insert {
        margin-block: calc(-1 * var(--wt-space-1)) var(--wt-space-2);
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        column-gap: var(--wt-space-4);
        font-size: var(--wt-font-size-sm);
        color: var(--wt-color-text-muted);
      }
      wt-button[variant="link"]::part(button) {
        min-width: 0;
        border-inline: 0;
        padding-inline: 0;
        font-size: var(--wt-font-size-sm);
      }
    `,
  ];
  @property({ attribute: false }) api!: DashboardApi;
  @property({ attribute: false }) onConnectionFailure?: VenueConnectionFailure;
  #view?: GuestEmailView;
  @state() private draft?: GuestEmailDraft;
  @state() private error?: string;
  @state() private saving = false;
  #scope?: DraftScope<GuestEmailDraft>;
  #generation = 0;
  @state() private readError?: { error: unknown };
  readonly #read = new FirstListRead(this, () => !this.draft && !this.readError);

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
    this.#scope?.dispose();
    this.#scope = undefined;
    this.draft = undefined;
    this.readError = undefined;
    this.saving = false;
    super.disconnectedCallback();
  }

  async #load(): Promise<void> {
    this.error = undefined;
    const generation = ++this.#generation;
    try {
      const view = await (this.api.background ?? this.api).getGuestEmailSettings();
      if (generation !== this.#generation) return;
      this.readError = undefined;
      this.#view = view;
      const { ready, receipt, revision } = view;
      this.draft = { ready, receipt, revision };
      this.#scope = draftScopeFor(this, {
        id: this,
        current: () => this.draft!,
        snapshot: (value) => value,
        equal: (a, b) =>
          kinds.every((kind) =>
            this.#languages(kind).every((lang) => (a[kind][lang] ?? "") === (b[kind][lang] ?? "")),
          ),
        restore: (value) => {
          this.draft = value;
          this.error = undefined;
        },
      }).scope;
    } catch (error) {
      if (generation !== this.#generation) return;
      this.readError = { error };
    }
    this.onConnectionFailure?.(isUnreachableReadError(this.readError?.error), () => this.#load());
  }

  #edit(change: Partial<GuestEmailDraft>): void {
    if (!this.draft || this.saving) return;
    this.draft = { ...this.draft, ...change };
    this.#scope?.changed();
    this.error = undefined;
  }

  async #save(): Promise<void> {
    const draft = this.draft;
    if (!draft || this.saving || saveActionState(this.#scope).unchanged || this.#errors().size)
      return;
    const generation = this.#generation;
    this.saving = true;
    this.error = undefined;
    try {
      const saved = await this.api.saveGuestEmailSettings(draft);
      if (generation !== this.#generation) return;
      this.draft = saved;
      this.#scope?.commit(saved);
    } catch (error) {
      if (generation === this.#generation) this.error = codeOf(error);
    } finally {
      if (generation === this.#generation) this.saving = false;
    }
  }

  #languages(kind: Kind) {
    return kind === "ready" ? this.#view!.content.languages : this.#view!.receiptLocales;
  }

  #errors() {
    const errors = new Map<string, string>();
    for (const kind of kinds)
      for (const lang of this.#languages(kind)) {
        const text = this.draft![kind][lang] ?? "";
        const name = kind + "-" + lang;
        const issue = guestEmailIssue(text, kind === "ready");
        if (issue) {
          errors.set(name, t(`email.guest.${issue}`));
          continue;
        }
        const used = new Set<string>();
        for (const token of text.match(/\{[^{}]*\}|[{}]/g) ?? []) {
          const item = details(kind).find((d) => "{" + d.key + "}" === token);
          if (!item) errors.set(name, fill("email.guest.unknown", { name: token }));
          else if (used.has(token))
            errors.set(name, fill("email.guest.duplicate", { name: item.label }));
          used.add(token);
        }
      }
    return errors;
  }

  #input(kind: Kind, lang: string) {
    return this.shadowRoot!.querySelector(
      `wt-textarea[name="${kind}-${lang}"]`,
    )!.shadowRoot!.querySelector("textarea")!;
  }

  #section(kind: Kind, errors: Map<string, string>) {
    const heading = t(kind === "ready" ? "email.guest.ready" : "email.guest.receipt");
    const languages = this.#languages(kind);
    const items = details(kind);
    const languageName = kind === "ready" ? formLanguageName : receiptLanguageName;
    return html`<wt-disclosure
      .heading=${heading}
      .hasError=${languages.some((lang) => errors.has(kind + "-" + lang))}
    >
      <div role="group" aria-label=${heading}>
        ${languages.map((lang) => {
          const text = display(kind, this.draft![kind][lang] ?? "");
          const fallback =
            kind === "ready"
              ? display(
                  kind,
                  guestMenuWords(lang, this.#view!.content.defaultLanguage).text.collectionReady!,
                )
              : "";
          return html`<div>
            ${optionalTextFields(
              { locales: [lang], busy: this.saving, error: (name) => errors.get(name) ?? "" },
              kind,
              t("email.guest.message"),
              { [lang]: text },
              (value) => {
                const encode = (raw: string) =>
                  raw.replace(/\{[^{}]*\}/g, (token) => {
                    const item = items.find((d) => d.token === token.toLowerCase());
                    return item ? "{" + item.key + "}" : token;
                  });
                const raw = value[lang]!;
                const next = encode(raw);
                this.#edit({ [kind]: { ...this.draft![kind], [lang]: next } });
                if (display(kind, next) !== raw) {
                  const input = this.#input(kind, lang);
                  const offset = (n: number) => display(kind, encode(raw.slice(0, n))).length;
                  const start = offset(input.selectionStart),
                    end = offset(input.selectionEnd);
                  void this.updateComplete.then(() => input.setSelectionRange(start, end));
                }
              },
              () => fallback,
              undefined,
              { languageName, textarea: { readValue: () => ({ [lang]: text }) } },
            )}
            <div class="insert">
              ${t("email.guest.insert")}
              ${items.map(
                ({ label, token }) =>
                  html`<wt-button
                    variant="link"
                    aria-label=${[label, heading, languageName(lang)].join(" · ")}
                    .disabled=${this.saving || text.includes(token)}
                    @click=${() => {
                      const input = this.#input(kind, lang);
                      input.setRangeText(token, input.selectionStart, input.selectionEnd, "end");
                      input.dispatchEvent(new Event("input", { bubbles: true }));
                      input.focus();
                    }}
                    >${label}</wt-button
                  >`,
              )}
            </div>
          </div>`;
        })}
      </div>
    </wt-disclosure>`;
  }

  override render() {
    if (!this.draft)
      return this.onConnectionFailure && isUnreachableReadError(this.readError?.error)
        ? nothing
        : this.readError
          ? dashboardReadNotice(this.readError.error, () => this.#load(), t("email.guest.load"))
          : this.#read.view === "quiet"
            ? nothing
            : this.#read.render();
    const errors = this.#errors();
    const save = saveActionState(this.#scope);
    const message = errors.size
      ? invalidFieldsMessage(errors.size)
      : this.error === "settings.out_of_date"
        ? t("email.daily_report.stale")
        : this.error
          ? codeMessage(this.error)
          : "";
    return html`${kinds.map((kind) => this.#section(kind, errors))}
      <wt-form-actions .error=${message}>
        <wt-button
          variant=${errors.size ? "secondary" : save.variant}
          .disabled=${save.unchanged || this.saving || !!errors.size}
          @click=${() => void this.#save()}
          >${t("action.save")}</wt-button
        >
      </wt-form-actions>`;
  }
}
