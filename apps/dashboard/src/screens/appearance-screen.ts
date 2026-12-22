import { FirstListRead } from "../widgets/first-list-read.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { ItemAddress } from "@waitron/ui/src/item-address.js";
import {
  DialogEntryHistory,
  ListRefusalActions,
  UrlStateController,
  baseStyles,
  navigationGuardFor,
  pageTitleStyles,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import { QueryController } from "@waitron/dashboard-kit";
import { themeNameKey } from "@waitron/ui-core/theme";
import type { DashboardApi } from "../api/client.js";
import type { ThemeList, ThemeView } from "../api/email-theme-api.js";
import { dashboardQuery } from "../api/live-queries.js";
import { t } from "../i18n/t.js";
import { dashboardPath } from "../navigation.js";
import type { ThemeNameDialog } from "../widgets/theme-name-dialog.js";
import { readAfterSave } from "../widgets/read-after-save.js";
import { childNavigationScopes } from "./child-editor-address.js";
import "./look-card.js";
import "./themes-card.js";
import type { LookCard, LookEditing } from "./look-card.js";
import type { ThemeEdit, ThemesCard, ThemesChanged } from "./themes-card.js";

/** Placed by name key, as the server orders the list, until the next read. */
function placed(themes: readonly ThemeView[], view: ThemeView): ThemeView[] {
  const rest = themes.filter((theme) => theme.id !== view.id);
  const key = themeNameKey(view.name);
  const at = rest.findIndex((theme) => themeNameKey(theme.name) > key);
  return at === -1 ? [...rest, view] : [...rest.slice(0, at), view, ...rest.slice(at)];
}

function applied(list: ThemeList, change: ThemesChanged): ThemeList {
  switch (change.kind) {
    case "saved":
    case "renamed":
      return { ...list, themes: placed(list.themes, change.theme) };
    case "created":
      return {
        themes: placed(list.themes, change.theme),
        inUse: change.inUse ? change.theme.id : list.inUse,
      };
    case "deleted":
      return { themes: list.themes.filter((theme) => theme.id !== change.id), inUse: change.inUse };
    case "switched":
      return { ...list, inUse: change.inUse };
  }
}

@customElement("dashboard-appearance-screen")
export class AppearanceScreen extends LitElement {
  static override styles = [
    FirstListRead.styles,
    dashboardReadNoticeStyles,
    ListRefusalActions.styles,
    baseStyles,
    pageTitleStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      .cards {
        display: grid;
        gap: var(--wt-space-5);
        min-width: 0;
      }
      .cards > :is(dashboard-look-card, .list-refusal) {
        grid-area: 1 / 1;
      }
      .cards > .list-refusal {
        align-self: start;
      }
    `,
  ];
  @property({ attribute: false }) api!: DashboardApi;
  @property({ attribute: false }) canEdit = false;
  @property({ attribute: false }) legalName = "";
  @property({ attribute: false }) canOpen: (screen: string) => boolean = () => false;
  @state() private list?: ThemeList;
  @state() private readError: { error: unknown } | null = null;
  @state() private editingId: string | null = null;
  @state() private themeLinkProblem?: "appearance.link_unavailable" | "appearance.link_refused";
  readonly #themeLinkRefusal = new ListRefusalActions(this, "dashboard-themes-card", () => {
    this.themeLinkProblem = undefined;
  });
  readonly #url = new UrlStateController(this, () => this.#restoreAddress(), dashboardPath);
  readonly #themeEntry = new DialogEntryHistory(this.#url, "theme");
  readonly #rename = new ItemAddress(this.#url, "appearance", "theme-rename");
  #linkedTheme: string | null = null;
  /** Kept after its window closes, until the address leaves it, so a re-read opens nothing. */
  #linkedRename: string | null = null;
  /** The logo's open image library; one removed from the page never says it closed. */
  #library?: Element;
  #generation = 0;
  #writes = 0;
  #places = 0;
  #shownPlace = 0;
  #loadedBefore = false;
  #reads = new AbortController();
  readonly #queries = new QueryController(
    this,
    () => this.api.liveData,
    (error) => {
      this.readError = { error };
    },
  );

  override connectedCallback(): void {
    super.connectedCallback();
    this.#generation++;
    this.#reads = new AbortController();
    void this.#load();
  }
  override disconnectedCallback(): void {
    this.#generation++;
    this.#reads.abort();
    // The name window closes with the page, and must not take the address with it.
    this.#linkedRename = null;
    super.disconnectedCallback();
  }
  override updated(changed: PropertyValues): void {
    if (changed.has("list") || changed.has("readError") || changed.has("canEdit")) {
      this.#restoreAddress();
    }
  }

  get #look(): LookCard | null {
    return this.renderRoot.querySelector<LookCard>("dashboard-look-card");
  }

  get #themes(): ThemesCard | null {
    return this.renderRoot.querySelector<ThemesCard>("dashboard-themes-card");
  }

  /** Null while the card's one name window is making a copy. */
  get #renameWindow(): ThemeNameDialog | null | undefined {
    return this.#linkedRename === null ? null : this.#themes?.nameDialog;
  }

  navigationScopes(destination: URL): readonly object[] | undefined {
    return childNavigationScopes(destination, "rename", () => this.#renameWindow);
  }

  blocksNavigation(): true | undefined {
    return this.#renameWindow?.saving || undefined;
  }

  readonly #editTheme = (id: string) => this.#edit({ id });

  #edit(target: ThemeEdit): void {
    if ("kind" in target) {
      this.#themeLinkRefusal.clear();
      this.#look?.edit(target);
      return;
    }
    this.#look?.edit(target, () => {
      this.#linkedTheme = target.id;
      this.themeLinkProblem = undefined;
      const previous = this.#url.read("theme");
      if (previous !== target.id) {
        void this.#themeEntry.writeStep(
          target.id,
          { dashboard: "appearance" },
          {
            start: true,
            replace: previous !== null,
          },
        );
      }
    });
  }

  #restoreAddress(): void {
    if (this.#url.read("dashboard") !== "appearance") return;
    this.#restoreTheme();
    this.#restoreRename();
  }

  #restoreTheme(): void {
    const id = this.#url.read("theme");
    if (id === null) {
      if (this.#linkedTheme !== null) {
        this.#linkedTheme = null;
        this.#look?.closeFromAddress();
      }
      return;
    }
    if (!this.list || this.readError || (this.canEdit && this.#linkedTheme === id)) return;
    if (!this.canEdit || !this.list.themes.some((theme) => theme.id === id)) {
      this.#linkedTheme = null;
      this.#look?.closeFromAddress();
      this.themeLinkProblem = this.canEdit
        ? "appearance.link_unavailable"
        : "appearance.link_refused";
      void this.#url.write({ theme: null }, true);
      return;
    }
    this.#look?.edit({ id }, () => {
      this.#linkedTheme = id;
      this.themeLinkProblem = undefined;
    });
  }

  #restoreRename(): void {
    const id = this.#rename.id;
    if (id === this.#linkedRename && (id === null || this.canEdit)) return;
    if (this.#linkedRename !== null) {
      this.#linkedRename = null;
      this.#themes?.nameDialog?.dismiss();
    }
    if (id === null || !this.list || this.readError) return;
    const view = this.list.themes.find((theme) => theme.id === id);
    if (!this.canEdit || !view) {
      this.themeLinkProblem = this.canEdit
        ? "appearance.link_unavailable"
        : "appearance.link_refused";
      void this.#rename.clear(id);
      return;
    }
    this.#linkedRename = id;
    void this.#openRename(view);
  }

  async #openRename(view: ThemeView): Promise<void> {
    await this.updateComplete;
    await this.#themes?.updateComplete;
    if (this.#linkedRename !== view.id) return;
    const lookWindows = this.#look?.shadowRoot?.querySelectorAll<HTMLElement & { open: boolean }>(
      "dashboard-theme-name-dialog, dashboard-hard-to-read-dialog",
    );
    if (
      this.#library?.isConnected ||
      [...(lookWindows ?? [])].some(({ open }) => open) ||
      !this.#themes?.rename(view)
    ) {
      this.#linkedRename = null;
      void this.#rename.clear(view.id);
    }
  }

  #themeRenaming(id: string | null): void {
    if (id !== null) {
      // Opened from the address, it keeps a notice the same address raised.
      if (this.#linkedRename !== id) this.themeLinkProblem = undefined;
      this.#linkedRename = id;
      void this.#rename.open(id);
      return;
    }
    // A Back the guard is holding leaves this address itself; closing it asks for a second Back.
    if (this.#linkedRename !== null && !navigationGuardFor(window)?.hasPendingNavigation)
      void this.#rename.close(this.#linkedRename);
  }

  #lookEditing({ id, saved }: LookEditing): void {
    this.editingId = id;
    if (this.#look?.editing) this.themeLinkProblem = undefined;
    // Discard can close the old draft and open its replacement in the same turn.
    queueMicrotask(() => {
      const linked = this.#linkedTheme;
      if (
        linked === null ||
        linked === this.editingId ||
        (!saved && navigationGuardFor(window)?.hasPendingNavigation) ||
        this.#url.read("theme") !== linked
      )
        return;
      if (this.#look?.editing) {
        this.#linkedTheme = null;
        void this.#url.write({ theme: null }, true);
      } else {
        void this.#themeEntry.close(linked);
      }
    });
  }

  async #load(): Promise<void> {
    const generation = this.#generation;
    const query = dashboardQuery(
      this.#loadedBefore ? (this.api.background ?? this.api) : this.api,
      "listThemes",
      [],
    );
    this.#loadedBefore = true;
    await this.#queries
      .watch(
        "listThemes",
        {
          ...query,
          key: `${query.key}:appearance-screen`,
          read: async () => {
            const writes = this.#writes,
              place = ++this.#places;
            try {
              return { writes, place, value: await query.read() };
            } catch (error) {
              if (writes !== this.#writes || place <= this.#shownPlace)
                return { writes, place, value: this.list! };
              throw error;
            }
          },
        },
        ({ writes, place, value }) => {
          if (generation !== this.#generation || writes !== this.#writes) return;
          this.#show(place, value);
        },
      )
      .catch(() => {});
  }
  #changed(change: ThemesChanged): void {
    this.#writes++;
    if (this.list !== undefined) this.list = applied(this.list, change);
    const generation = this.#generation,
      writes = this.#writes;
    const wanted = () => generation === this.#generation && writes === this.#writes;
    void readAfterSave(
      async () => {
        const place = ++this.#places;
        try {
          const list = await this.api.background.listThemes();
          if (wanted()) this.#show(place, list);
          return true;
        } catch (error) {
          if (wanted() && place > this.#shownPlace) this.readError = { error };
          return false;
        }
      },
      wanted,
      this.#reads.signal,
    );
  }
  #show(place: number, list: ThemeList): void {
    if (place <= this.#shownPlace) return;
    this.#shownPlace = place;
    this.list = list;
    this.readError = null;
  }
  readonly #firstRead = new FirstListRead(this, () => !this.list && !this.readError);
  override render() {
    return html`<h1>${t("appearance.title")}</h1>
      ${this.readError ? dashboardReadNotice(this.readError.error, () => this.#load()) : nothing}
      ${
        this.list
          ? html`<div class="cards">
              ${this.#themeLinkRefusal.render(
                this.themeLinkProblem ? t(this.themeLinkProblem) : null,
                t("action.close"),
              )}
              <dashboard-look-card
                .editTheme=${this.#editTheme}
                .api=${this.api}
                .list=${this.list}
                .canEdit=${this.canEdit}
                .legalName=${this.legalName}
                .canOpen=${this.canOpen}
                @themes-changed=${(event: CustomEvent<ThemesChanged>) => this.#changed(event.detail)}
                @image-picker-state=${(event: CustomEvent<{ open: boolean }>) => {
                  this.#library = event.detail.open
                    ? (event.composedPath()[0] as Element)
                    : undefined;
                }}
                @look-editing=${(event: CustomEvent<LookEditing>) =>
                  this.#lookEditing(event.detail)}
              ></dashboard-look-card>
              <dashboard-themes-card
                .api=${this.api}
                .list=${this.list}
                .canEdit=${this.canEdit}
                .editingId=${this.editingId}
                @theme-renaming=${(event: CustomEvent<string | null>) =>
                  this.#themeRenaming(event.detail)}
                @theme-edit=${(event: CustomEvent<ThemeEdit>) => this.#edit(event.detail)}
                @themes-changed=${(event: CustomEvent<ThemesChanged>) => this.#changed(event.detail)}
              ></dashboard-themes-card>
            </div>`
          : this.readError
            ? nothing
            : this.#firstRead.render()
      }`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-appearance-screen": AppearanceScreen;
  }
}
