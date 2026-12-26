import {
  ChangeObserver,
  baseStyles,
  formMessage,
  formMessageStyles,
  pageTitleStyles,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-disclosure.js";
import "@waitron/ui/src/components/wt-lozenge.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import { formatRecentMinute, subscribeLocalDay } from "@waitron/shared";
import { LitElement, html, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { WtMenuRow } from "@waitron/ui";
import type { DashboardApi } from "../api/client.js";
import { DashboardQueries } from "../api/query-controller.js";
import { guideHref } from "../help-guide.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import type { StringKey } from "../i18n/strings.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { openHere } from "../navigation.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { goToLabel } from "../widgets/alert-format.js";
import "../widgets/backup-download.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { FirstListRead } from "../widgets/first-list-read.js";
import { packDate } from "../widgets/recovery-pack-words.js";
import "../widgets/status-dot.js";
import {
  backupFaults,
  packRow,
  type BackupAction,
  type BackupAnswers,
  type BackupFront,
  type CopyRow,
} from "./backup-faults.js";
import { backupFrontStyles } from "./backup-front-styles.js";
import { backupPage, type BackupPage } from "./backup-pages.js";

/** Sent as `backup-open`. `ask` opens the page's window or form as well. */
export interface BackupOpen {
  page: BackupPage;
  ask: boolean;
}

interface Opens {
  /** Null names the screen, as in "Go to Box status". */
  label: StringKey | null;
  /** A page of Backups, or another screen; neither for a request made here. */
  page?: BackupPage;
  ask?: boolean;
  screen?: string;
}
const OPENS: Record<Exclude<BackupAction, "run_now">, Opens> = {
  turn_on: { label: "backup.apply", page: "scheduled" },
  change_destination: { label: "backup.front.change_destination", page: "scheduled" },
  change_location: { label: "backup.front.change_location", page: "continuous", ask: true },
  print_pack: { label: "backup.front.print", page: "pack", ask: true },
  make_master_key: { label: "recovery_pack.make_master_key", page: "pack", ask: true },
  open_keys: { label: "backup.page.keys", page: "keys" },
  connect_cloud: { label: "cloud.connect_again", screen: "cloud" },
  restart_copy: { label: "stream.restart" },
  open_box_status: { label: null, screen: "box-status" },
  open_alerts: { label: null, screen: "alerts" },
};
/** Each read, and the answer it gives. */
const READS = {
  getBackupStatus: "status",
  getStreamSettings: "stream",
  getRecoveryPackStatus: "pack",
  listAlerts: "alerts",
} as const;
type Read = keyof typeof READS;
const ALL_READS = Object.keys(READS) as Read[];
const PLACES: Record<string, StringKey> = {
  bucket: "backup.destination.bucket",
  cloud: "backup.destination.choice_cloud",
  primary: "backup.destination.local",
};
const DENIED = "authorization.not_permitted";

/** The front of the Backups page: whether backups are all right, the one button that mends the worst
 * fault, and a row for each page behind it. */
@customElement("dashboard-backup-front")
export class BackupFrontPage extends LitElement {
  static override styles = [
    baseStyles,
    pageTitleStyles,
    formMessageStyles,
    FirstListRead.styles,
    dashboardReadNoticeStyles,
    backupFrontStyles,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  @property({ type: Boolean }) canManage = false;
  @property({ type: Boolean }) canDownload = false;
  @property({ attribute: false }) onboardingIntent?: "demo" | "prepare" | "live";
  /** The page just left, whose row takes the focus; the title does while there is no such row. */
  @property({ attribute: false }) returnedFrom: BackupPage | null = null;
  #focus: "due" | "on_title" | "done" = "due";
  @state() private answers: Omit<BackupAnswers, "demo"> = {};
  @state() private pressed: "run" | "restart" | null = null;
  /** Why the last press was refused. */
  @state() private refusal = "";
  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    () => this.requestUpdate(),
  );
  readonly #read = new FirstListRead(this, () => !this.#failure && !this.#denied && !this.#front());

  constructor() {
    super();
    new LocaleChangeController(this);
    new ChangeObserver(this, subscribeLocalDay);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    for (const read of ALL_READS) void this.#watch(read);
  }

  protected override async updated(): Promise<void> {
    if (this.returnedFrom === null || this.#focus === "done") return;
    const title = this.renderRoot.querySelector("h1")!;
    // Someone who has moved on while the page loaded is left where they are.
    const free = this.#focus === "due" || this.shadowRoot!.activeElement === title;
    const row = this.renderRoot.querySelector<WtMenuRow>(`[data-test=row-${this.returnedFrom}]`);
    this.#focus = row || !free ? "done" : "on_title";
    if (!free) return;
    await row?.updateComplete;
    (row?.shadowRoot!.querySelector<HTMLElement>("a") ?? title).focus();
  }

  #watch(read: Read): Promise<void> {
    return this.#queries
      .watch(read, [], (answer) => {
        this.answers = { ...this.answers, [READS[read]]: answer };
      })
      .catch(() => undefined);
  }

  get #failure(): { error: unknown } | undefined {
    return this.#queries.anyFailure;
  }

  get #denied(): boolean {
    return (
      !this.canManage ||
      this.answers.alerts?.visible === false ||
      ALL_READS.some((read) => {
        const failure = this.#queries.failure(read);
        return failure !== undefined && codeOf(failure.error) === DENIED;
      })
    );
  }

  #front(): BackupFront | undefined {
    return backupFaults({ ...this.answers, demo: this.onboardingIntent === "demo" });
  }

  #retry(): Promise<unknown> {
    return Promise.all(
      ALL_READS.filter((read) => this.#queries.failing(read)).map((read) => this.#watch(read)),
    );
  }

  async #press(pressed: "run" | "restart", request: () => Promise<unknown>): Promise<void> {
    if (this.pressed !== null) return;
    this.pressed = pressed;
    this.refusal = "";
    try {
      await request();
    } catch (error) {
      this.refusal = codeOf(error);
    }
    this.api.liveData.invalidate([{ type: "backup_status" }]);
    await Promise.all(ALL_READS.map((read) => this.#queries.settled(read)));
    this.pressed = null;
  }

  #open(page: BackupPage, ask = false): void {
    this.dispatchEvent(new CustomEvent<BackupOpen>("backup-open", { detail: { page, ask } }));
  }

  #send(name: string, detail?: object): void {
    this.dispatchEvent(new CustomEvent(name, { bubbles: true, composed: true, detail }));
  }

  #value({ time, word }: Pick<CopyRow, "time" | "word">): string {
    if (time !== null) return formatRecentMinute(time, currentLocale());
    if (word === "starting") return t("stream.state.opening");
    return word === null ? "" : t(`backup.front.${word}`);
  }

  #fault(badge: TemplateResult | null, reason: string | null): TemplateResult | typeof nothing {
    return badge === null && reason === null
      ? nothing
      : html`<span class="fault"
          >${badge}${reason === null ? nothing : html`<span>${reason}</span>`}</span
        >`;
  }

  #lineFault({ badge, reason }: CopyRow): TemplateResult | typeof nothing {
    return this.#fault(
      badge && html`<wt-lozenge tone="danger">${t(`backup.front.${badge}`)}</wt-lozenge>`,
      reason,
    );
  }

  #row(
    page: BackupPage,
    label: string,
    value = "",
    { look = "", still = false, below = nothing as unknown } = {},
  ): TemplateResult {
    return html`<div class="entry">
      <wt-menu-row
        class=${still ? `${look} still` : look}
        data-test="row-${page}"
        .href=${still ? undefined : `/backup/view/${page}`}
        ?chevron=${!still}
        data-own-click
        .label=${label}
        .value=${value}
        @click=${still ? nothing : openHere(() => this.#open(page))}
        >${below === nothing ? nothing : html`<div slot="below" class="under">${below}</div>`}</wt-menu-row
      >
    </div>`;
  }

  #copyRow(page: "continuous" | "scheduled", label: string, line: CopyRow, more = {}) {
    const fault = this.#lineFault(line);
    return this.#row(page, label, this.#value(line), {
      look: line.time === null ? "quiet" : "",
      below: fault,
      ...more,
    });
  }

  #rows({ continuous, scheduled }: BackupFront): TemplateResult {
    const places = scheduled?.places ?? [];
    return html`<nav class="rows" aria-label=${t("backup.title")}>
      ${
        continuous
          ? this.#copyRow(
              "continuous",
              t(continuous.toSpare ? "backup.front.copy_on_spare" : "stream.status.state"),
              continuous,
              { still: continuous.toSpare },
            )
          : nothing
      }
      ${
        scheduled
          ? this.#copyRow(
              "scheduled",
              t("backup.page.scheduled"),
              scheduled,
              places.length === 0
                ? {}
                : {
                    look: "strong",
                    below: html`${this.#lineFault(scheduled)}${places.map(
                      (place) =>
                        html`<span>${t(PLACES[place.id] ?? "backup.destination.local")}</span
                          ><span class="value ${place.time === null ? "quiet" : ""}"
                            >${this.#value(place)}</span
                          >${this.#lineFault(place)}${this.#fault(null, place.oldBackups)}`,
                    )}`,
                  },
            )
          : nothing
      }
    </nav>`;
  }

  #mend(front: BackupFront, alone: boolean): TemplateResult | typeof nothing {
    const { button } = front;
    if (button === null || button.action === "run_now") return nothing;
    const { label, page, ask = false, screen } = OPENS[button.action];
    const query = page === "pack" && ask ? "?recovery-pack=make" : "";
    const address = page ? `/backup/view/${page}${query}` : screen && `/${screen}`;
    const go = openHere(() =>
      page ? this.#open(page, ask) : this.#send("wt-alert-go-to", { screen }),
    );
    const restart = () => void this.#press("restart", () => this.api.restartStream());
    return html`<wt-button
      class=${alone ? "" : "own-line"}
      data-test="mend"
      variant=${button.filled ? "primary" : "secondary"}
      href=${address ?? nothing}
      data-own-click
      ?loading=${this.pressed === "restart"}
      @click=${address ? go : restart}
      >${label ? t(label) : screen === "alerts" ? fill("alerts.go_to", { screen: t("alerts.title") }) : goToLabel(screen!)}</wt-button
    >`;
  }

  #buttons(front: BackupFront): TemplateResult | typeof nothing {
    const { status } = this.answers;
    if (!status?.isPrimary) return nothing;
    const since = status.activeRun?.startedAt;
    const running = since !== undefined || this.pressed === "run";
    const buttons = html`${this.#mend(front, !status.enabled)}${
      status.enabled
        ? html`<wt-button
            data-test="run-now"
            variant=${front.button?.action === "run_now" ? "primary" : "secondary"}
            ?loading=${running}
            @click=${() => void this.#press("run", () => this.api.runBackupNow())}
            >${t(running ? "backup.front.running" : "backup.run_now")}</wt-button
          >`
        : nothing
    }`;
    const started =
      since === undefined
        ? nothing
        : html`<p class="started" slot="below" data-test="backup-started">
            ${fill("backup.front.started", {
              time: formatRecentMinute(since, currentLocale()).replace(/^./u, (first) =>
                first.toLocaleLowerCase(currentLocale()),
              ),
            })}
          </p>`;
    return this.canDownload && front.canDownload
      ? html`<dashboard-backup-download class="act" .api=${this.api}
          >${buttons}${started}</dashboard-backup-download
        >`
      : html`<div class="act">
          <div class="buttons">${buttons}</div>
          ${started}
        </div>`;
  }

  #card(front: BackupFront): TemplateResult {
    // A word with a hyphen, as in "off-box", is never cut at it.
    const line = front.line
      .split(" ")
      .map((word, index) => html`${index ? " " : ""}<span class="whole">${word}</span>`);
    return html`<section class="card">
      <p class="first" role="status" data-test="backup-first-line">
        <dashboard-status-dot tone=${front.tone}></dashboard-status-dot><span>${line}</span>
      </p>
      ${this.refusal === "" ? nothing : formMessage(codeMessage(this.refusal))}
      ${this.refusal === DENIED ? this.#signIn() : nothing} ${this.#buttons(front)}
      ${front.scheduled ? this.#rows(front) : nothing}
    </section>`;
  }

  #signIn(): TemplateResult {
    return html`<wt-button
      variant="secondary"
      data-test="backup-admin-sign-in"
      @click=${() => this.#send("admin-sign-in")}
      >${t("staff.sign_in_as_admin")}</wt-button
    >`;
  }

  #pack(): TemplateResult | typeof nothing {
    const { pack } = this.answers;
    if (!pack) return nothing;
    const { madeAt, badge, reason, keepBefore } = packRow(pack);
    const on = (iso: string) => ({ date: packDate(iso, pack.timeZone) });
    const faults = [
      this.#fault(
        badge && html`<wt-lozenge tone="warning">${t(`backup.front.pack_${badge}`)}</wt-lozenge>`,
        reason,
      ),
      this.#fault(null, keepBefore && fill("backup.front.pack_keep", on(keepBefore))),
    ].filter((fault) => fault !== nothing);
    return html`<section class="card lone">
      ${this.#row(
        "pack",
        t("recovery_pack.title"),
        madeAt === null
          ? t("backup.front.pack_not_made")
          : fill("backup.front.pack_made", on(madeAt)),
        { below: faults.length > 0 ? faults : nothing },
      )}
    </section>`;
  }

  #more(): TemplateResult {
    const { status } = this.answers;
    const exported = backupPage("export", this) !== null;
    return html`<section class="card more">
      <wt-disclosure
        heading=${t("backup.front.more")}
        ?open=${this.returnedFrom === "keys" || this.returnedFrom === "export"}
      >
        <nav class="rows" aria-label=${t("backup.front.more")}>
          ${this.canManage ? this.#row("keys", t("backup.page.keys")) : nothing}
          ${exported && status?.isPrimary !== false ? this.#row("export", t("backup.configuration.title")) : nothing}
          <div class="entry">
            <wt-menu-row
              data-test="row-guide"
              href=${guideHref("backups.overview")}
              chevron
              label=${t("backup.guide")}
            ></wt-menu-row>
          </div>
        </nav>
      </wt-disclosure>
    </section>`;
  }

  #body(): TemplateResult {
    const failure = this.#failure;
    const front = this.#front();
    if (!this.#denied && !failure && !front) return html`${this.#read.render()}`;
    return html`
      ${
        this.#denied
          ? html`<div>${formMessage(codeMessage(DENIED))}${this.#signIn()}</div>`
          : failure
            ? html`<div>
                ${dashboardReadNotice(failure.error, () => this.#retry(), t("backup.status_load_error"))}
              </div>`
            : this.#card(front!)
      }
      ${this.canManage ? this.#pack() : nothing} ${this.#more()}
    `;
  }

  override render(): TemplateResult {
    // Drawn here alone, so that it keeps the focus when the page has loaded.
    const title = html`<h1 tabindex="-1">${t("backup.title")}</h1>`;
    return html`<div class="page">${title}${this.#body()}</div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-backup-front": BackupFrontPage;
  }
}
