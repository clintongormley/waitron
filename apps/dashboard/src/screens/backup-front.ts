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
import { formatElapsedAgo, formatRecentMinute, subscribeLocalDay } from "@waitron/shared";
import { holdRetryFocus } from "@waitron/ui/src/first-read-notice.js";
import { LitElement, html, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { WtButton, WtMenuRow } from "@waitron/ui";
import type { DashboardApi } from "../api/client.js";
import { DashboardQueries } from "../api/query-controller.js";
import { guideHref } from "../help-guide.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import type { StringKey } from "../i18n/strings.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { boxStatusAddress, openHere } from "../navigation.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { goToLabel } from "../widgets/alert-format.js";
import "../widgets/backup-download.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { FirstListRead } from "../widgets/first-list-read.js";
import { packFullDate } from "../widgets/recovery-pack-words.js";
import "../widgets/status-dot.js";
import {
  backupFaults,
  packRow,
  type BackupAction,
  type BackupAnswers,
  type BackupButton,
  type BackupFront,
  type BlockSays,
  type ContinuousRow,
  type CopyRow,
  type ScheduledRow,
} from "./backup-faults.js";
import {
  confirmedAge,
  copyFault,
  copyRowStyles,
  copyValue,
  faultLine,
  nextBackup,
  placeName,
} from "./backup-copy-rows.js";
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
  open_cloud: { label: null, screen: "cloud" },
  connect_cloud: { label: "cloud.connect_again", screen: "cloud" },
  restart_copy: { label: "stream.restart" },
  set_up_copy: { label: "action.setup", page: "continuous" },
  check_again: { label: "payments.check_again" },
  open_disk: { label: null, screen: "box-status" },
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
const DENIED = "authorization.not_permitted";

/** The parts whose button can make a request here, and so show why it was refused. */
type Block = "copy" | "backups";

/** The front of the Backups page: a block each for the continuous copy, the backups and the recovery
 * pack, with the button that mends its worst fault, and a row for each page behind it. */
@customElement("dashboard-backup-front")
export class BackupFrontPage extends LitElement {
  static override styles = [
    baseStyles,
    pageTitleStyles,
    formMessageStyles,
    FirstListRead.styles,
    dashboardReadNoticeStyles,
    copyRowStyles,
    backupFrontStyles,
  ];

  @property({ type: Boolean }) safeMode = false;
  @property({ attribute: false }) api!: DashboardApi;
  @property({ type: Boolean }) canManage = false;
  @property({ type: Boolean }) canDownload = false;
  @property({ attribute: false }) onboardingIntent?: "demo" | "prepare" | "live";
  /** The page just left. Its row takes the focus, else the button that opens it, else the title. */
  @property({ attribute: false }) returnedFrom: BackupPage | null = null;
  #focus: "due" | "on_title" | "done" = "due";
  @state() private answers: Omit<BackupAnswers, "demo"> = {};
  @state() private pressed: "run" | "restart" | null = null;
  /** Why the last press was refused, and the block its button is in. */
  @state() private refusal: { block: Block; code: string } | null = null;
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
    // Two reads, since a button can stand before the row.
    const opener =
      this.renderRoot.querySelector<WtMenuRow>(`[data-test=row-${this.returnedFrom}]`) ??
      this.renderRoot.querySelector<WtButton>(
        `wt-button[href="/backup/view/${this.returnedFrom}"]`,
      );
    this.#focus = opener || !free ? "done" : "on_title";
    if (!free) return;
    await opener?.updateComplete;
    (opener?.shadowRoot!.querySelector<HTMLElement>("a") ?? title).focus();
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
    const demo = this.onboardingIntent === "demo";
    return backupFaults({ ...this.answers, safeMode: this.safeMode, demo });
  }

  #retry(): Promise<unknown> {
    return Promise.all(
      ALL_READS.filter((read) => this.#queries.failing(read)).map((read) => this.#watch(read)),
    );
  }

  async #press(
    block: Block,
    pressed: "run" | "restart",
    request: () => Promise<unknown>,
  ): Promise<void> {
    if (this.pressed !== null) return;
    this.pressed = pressed;
    this.refusal = null;
    try {
      await request();
    } catch (error) {
      this.refusal = { block, code: codeOf(error) };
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

  #row(
    page: BackupPage,
    label: string,
    value: string | TemplateResult = "",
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
        .value=${typeof value === "string" ? value : ""}
        @click=${still ? nothing : openHere(() => this.#open(page))}
        >${typeof value === "string" ? nothing : value}${below === nothing ? nothing : html`<div slot="below" class="under">${below}</div>`}</wt-menu-row
      >
    </div>`;
  }

  #copyRow(page: "continuous" | "scheduled", label: string, line: CopyRow, more = {}) {
    const fault = copyFault(line);
    const value =
      page === "continuous" && line.time
        ? "toSpare" in line && line.toSpare
          ? confirmedAge(line.time)
          : formatElapsedAgo(Date.parse(line.time), Date.now(), currentLocale())
        : copyValue(line);
    return this.#row(page, label, value, {
      look: line.time === null ? "quiet" : "",
      below: fault,
      ...more,
    });
  }

  /** A box paired with a spare has no page for its copy, so its row is no navigation. */
  #continuousRow(continuous: ContinuousRow): TemplateResult {
    const row = this.#copyRow(
      "continuous",
      t(
        continuous.time === null && !continuous.toSpare
          ? "stream.status.state"
          : "stream.status.last",
      ),
      continuous,
      { still: continuous.toSpare },
    );
    return continuous.toSpare
      ? html`<div class="rows">${row}</div>`
      : html`<nav class="rows" aria-label=${t("stream.status.state")}>${row}</nav>`;
  }

  #scheduledRow(scheduled: ScheduledRow, action?: BackupAction): TemplateResult {
    const { places } = scheduled;
    const placeFault = (place: ScheduledRow["places"][number]) => {
      if (!place.keyAction || place.keyAction !== action) return copyFault(place);
      if (action === "run_now" && (this.pressed === "run" || this.answers.status?.activeRun))
        return copyFault(place);
      const help = t(
        action === "run_now" ? "backup.fault.key_retry.reason" : "backup.fault.key_change.reason",
      );
      return copyFault({ ...place, reason: `${place.reason} ${help}` });
    };
    const lines = [scheduled, ...places];
    const latest =
      lines.some(({ time }) => time !== null) && lines.every(({ badge }) => badge !== "failed");
    return html`<nav class="rows" aria-label=${t("backup.title")}>
      ${this.#copyRow(
        "scheduled",
        t(latest ? "backup.front.last_backup" : "backup.page.scheduled"),
        scheduled,
        places.length === 0
          ? {}
          : {
              look: "strong",
              below: html`${copyFault(scheduled)}${places.map(
                (place) =>
                  html`<span>${placeName(place.id, place.weekly)}</span
                    ><span class="value ${place.time === null ? "quiet" : ""}"
                      >${copyValue(place)}</span
                    >${placeFault(place)}${nextBackup(place.dueAt)}${faultLine(null, place.oldBackups)}`,
              )}`,
            },
      )}
    </nav>`;
  }

  #mend(
    button: BackupButton | null,
    { block = "copy" as Block, alone = true } = {},
  ): TemplateResult | typeof nothing {
    if (button === null || button.action === "run_now") return nothing;
    const opens = OPENS[button.action];
    // Where the box has a master key, the pack's page only prints: a new key is made on the keys page.
    const onKeysPage = button.action === "make_master_key" && this.answers.pack?.masterKey;
    const {
      label,
      page,
      ask = false,
      screen,
    } = onKeysPage ? { ...opens, page: "keys" as const, ask: false } : opens;
    const query = page === "pack" && ask ? "?recovery-pack=make" : "";
    const path =
      screen === "box-status"
        ? boxStatusAddress(button.action === "open_disk" ? "disk" : undefined)
        : undefined;
    const address = path ?? (page ? `/backup/view/${page}${query}` : screen && `/${screen}`);
    const go = openHere(() =>
      page
        ? this.#open(page, ask)
        : this.#send("wt-alert-go-to", path ? { screen, path } : { screen }),
    );
    const request = async (event: Event) => {
      if (button.action !== "check_again")
        return this.#press(block, "restart", () => this.api.restartStream());
      const check = event.currentTarget as WtButton;
      const keepFocus = holdRetryFocus(check);
      check.loading = true;
      try {
        this.api.liveData.invalidate([{ type: "backup_status" }]);
        await this.#queries.settled("getBackupStatus");
      } finally {
        check.loading = false;
        keepFocus?.();
      }
    };
    return html`<wt-button
      class=${alone ? "" : "own-line"}
      data-test="mend"
      variant=${button.filled ? "primary" : "secondary"}
      href=${address ?? nothing}
      data-own-click
      ?loading=${button.action === "restart_copy" && this.pressed === "restart"}
      @click=${address ? go : request}
      >${label ? t(label) : screen === "alerts" ? fill("alerts.go_to", { screen: t("alerts.title") }) : goToLabel(screen!)}</wt-button
    >`;
  }

  /** The row of a button that stands alone. */
  #lone(button: BackupButton | null): TemplateResult | typeof nothing {
    return button === null
      ? nothing
      : html`<div class="act"><div class="buttons">${this.#mend(button)}</div></div>`;
  }

  #buttons(front: BackupFront): TemplateResult | typeof nothing {
    const { status } = this.answers;
    if (!status?.isPrimary) return nothing;
    const since = status.activeRun?.startedAt;
    const running = since !== undefined || this.pressed === "run";
    const places = front.scheduled?.places ?? [];
    const paused = places.length === 1 && places[0]?.word === "safe";
    const buttons = html`${this.#mend(front.button, { block: "backups", alone: !status.enabled })}${
      status.enabled && !paused
        ? html`<wt-button
            data-test="run-now"
            variant=${front.button?.action === "run_now" && front.button.filled ? "primary" : "secondary"}
            ?loading=${running}
            @click=${() => void this.#press("backups", "run", () => this.api.runBackupNow())}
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
    if (this.canDownload && front.canDownload)
      return html`<dashboard-backup-download class="act" .api=${this.api}
        >${buttons}${started}</dashboard-backup-download
      >`;
    if ((!status.enabled || paused) && front.button === null && started === nothing) return nothing;
    return html`<div class="act">
      <div class="buttons">${buttons}</div>
      ${started}
    </div>`;
  }

  /** A block's first line, and under it why its button was refused. */
  #says(block: Block, { line, tone }: BlockSays): TemplateResult {
    // A word with a hyphen, as in "off-box", is never cut at it.
    const words = line
      .split(" ")
      .map((word, index) => html`${index ? " " : ""}<span class="whole">${word}</span>`);
    const code = this.refusal?.block === block ? this.refusal.code : null;
    return html`<p
        class="first"
        role="status"
        data-test=${block === "copy" ? "copy-first-line" : "backup-first-line"}
      >
        <dashboard-status-dot tone=${tone}></dashboard-status-dot><span>${words}</span>
      </p>
      ${code === null ? nothing : formMessage(codeMessage(code))}
      ${code === DENIED ? this.#signIn() : nothing}`;
  }

  #copyCard({ copy, continuous }: BackupFront): TemplateResult | typeof nothing {
    if (!copy || !continuous) return nothing;
    return html`<section class="card">
      ${this.#says("copy", copy)} ${this.#lone(copy.button)}
      ${continuous.word === "not_configured" ? nothing : this.#continuousRow(continuous)}
    </section>`;
  }

  #backupsCard(front: BackupFront): TemplateResult {
    return html`<section class="card">
      ${this.#says("backups", front)} ${this.#buttons(front)}
      ${front.scheduled ? this.#scheduledRow(front.scheduled, front.button?.action) : nothing}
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

  #pack(button: BackupButton | null, row?: BackupFront["pack"]): TemplateResult | typeof nothing {
    const { pack } = this.answers;
    if (!pack) return nothing;
    const { madeAt, badge, reason, keepBefore } = row ?? packRow(pack);
    const date = (iso: string) => packFullDate(iso, pack.timeZone);
    const amber = (words: StringKey) => html`<wt-lozenge tone="warning">${t(words)}</wt-lozenge>`;
    const faults = [
      faultLine(badge && amber(`backup.front.pack_${badge}`), reason),
      faultLine(madeAt === null ? amber("backup.front.pack_not_made") : null, null),
      faultLine(pack.masterKey === null ? amber("backup.fault.no_master_key.first") : null, null),
      faultLine(null, keepBefore && fill("backup.front.pack_keep", { date: date(keepBefore) })),
    ].filter((fault) => fault !== nothing);
    return html`<section class="card lone">
      ${this.#row(
        "pack",
        t("recovery_pack.title"),
        madeAt === null
          ? ""
          : fill("backup.front.pack_made", { date: date(madeAt).replaceAll(" ", "\u00a0") }),
        { below: faults.length > 0 ? faults : nothing },
      )}
      ${this.#lone(button)}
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
            : html`${this.#copyCard(front!)} ${this.#backupsCard(front!)}`
      }
      ${this.canManage ? this.#pack(this.#denied || failure ? null : front!.packButton, front?.pack) : nothing}
      ${this.#more()}
    `;
  }

  override render(): TemplateResult {
    // Drawn here alone, so that it keeps the focus when the page has loaded.
    return html`<h1 tabindex="-1">${t("backup.title")}</h1>
      <div class="page">${this.#body()}</div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-backup-front": BackupFrontPage;
  }
}
