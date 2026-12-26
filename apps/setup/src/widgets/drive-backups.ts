import { emptyReadMessage } from "@waitron/ui/src/empty-read-message.js";
import { readStyles, loadingRead, failedRead } from "./read-state.js";
import { LitElement, type PropertyValues, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { live } from "lit/directives/live.js";
import { baseStyles, uniqueId } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import { formatBytes } from "@waitron/shared";
import {
  type BackupFileChoice,
  type DriveBackupFile,
  type DriveBackupList,
  type DriveFileChoice,
  sameBackupFile,
  uploadedId,
} from "../api/client.js";
import { backupChoiceStyles, errorStyles } from "../form-styles.js";
import { LocaleChangeController } from "../i18n/locale-controller.js";
import type { StringKey } from "../i18n/strings.js";
import { currentLocale, localTime, t } from "../i18n/t.js";
import { BackupUpload, type BackupUploads, backupUploadStyles } from "./backup-upload.js";

export interface DriveFileChange {
  file: BackupFileChoice | undefined;
  /** The list changed the choice itself, on its first answer: the uploaded file, else the newest,
   * because nothing was chosen, or none because the file passed in is not listed. */
  automatic: boolean;
  /** Another upload took the place of the uploaded file that was chosen, and is now the choice. */
  replaced?: true;
}

const REFUSAL_WORDS: Record<string, StringKey> = {
  "box_host.busy": "restore.drive.busy",
  "box_host.unavailable": "restore.drive.unavailable",
  "box_host.failed": "restore.drive.failed",
  "setup.not_ready": "restore.drive.unavailable",
  "setup.drive_list_failed": "restore.drive.load_failed",
  "setup.owner_required": "shell.setup_not_accepted",
};

function location(file: DriveFileChoice): string {
  const folder = file.path.split("/").slice(0, -1).join("/");
  return folder === "" ? file.drive : `${file.drive}/${folder}`;
}

interface Row {
  choice: BackupFileChoice;
  name: string;
  size: number;
  /** Absent for an uploaded file whose name gives no date. */
  takenAt?: string;
  /** Where the file is, for a drive's row whose name another row shares. */
  where?: string;
}

function rowsOf(files: readonly DriveBackupFile[]): Row[] {
  const rows = files.map(({ drive, path, size, takenAt }) => {
    const name = path.split("/").at(-1)!;
    return { choice: { drive, path }, name, size, takenAt };
  });
  const counts = new Map<string, number>();
  for (const { name } of rows) counts.set(name, (counts.get(name) ?? 0) + 1);
  return rows.map((row) =>
    counts.get(row.name)! > 1 ? { ...row, where: location(row.choice) } : row,
  );
}

/**
 * The backup file uploaded to the box, where the page passes `uploads`, then those on the USB drives
 * the box reads, newest first as the box sends them, to choose one from. Says each choice in a `drive-file-change`, including none when a read no longer finds
 * the chosen file. The page owns the choice: it sets `file` from the event.
 */
@customElement("setup-drive-backups")
export class SetupDriveBackups extends LitElement {
  readonly #loading = loadingRead(this, () => this.looking);
  static override styles = [
    readStyles,
    baseStyles,
    errorStyles,
    backupChoiceStyles,
    backupUploadStyles,
    css`
      :host {
        display: block;
      }
      fieldset:focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: var(--wt-focus-offset);
      }
      .required {
        color: var(--wt-color-danger);
      }
      fieldset[aria-invalid="true"] ul {
        border-color: var(--wt-color-danger);
      }
      .first,
      .name,
      .where {
        grid-column: 2;
        min-inline-size: 0;
      }
      .first > :first-child {
        min-inline-size: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .first > :last-child {
        flex: none;
      }
      .first {
        display: flex;
        justify-content: space-between;
        gap: var(--wt-space-2);
      }
      .name,
      .where {
        color: var(--wt-color-text-muted);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .name {
        font-family: var(--wt-font-family-mono);
      }
      p {
        margin: 0 0 var(--wt-space-2);
      }
      .error {
        margin: 0 0 var(--wt-space-2);
        font-size: var(--wt-font-size-sm);
      }
    `,
  ];

  /**
   * Reads the drives; the switch passes a call wrapped in its sign-in step. `signal` aborts when the
   * list drops the read, after which its outcome changes nothing here.
   */
  @property({ attribute: false }) list?: (signal: AbortSignal) => Promise<DriveBackupList>;
  @property({ attribute: false }) file?: BackupFileChoice;
  /** Offers Upload a file; without it, as on the switch, the list is the drives' alone. */
  @property({ attribute: false }) uploads?: BackupUploads;
  /** The page is reading the chosen file, and opens another page when it has: no upload starts. */
  @property({ type: Boolean }) reviewing = false;
  /** The emergency switch: nothing found says "this spare" and leaves out Waitron Cloud. */
  @property({ type: Boolean }) spare = false;
  @property({ type: Boolean }) required = false;
  /** Locked, the list never changes the choice: a read under way is dropped, keeping its rows. */
  @property({ type: Boolean }) disabled = false;
  /** The page's sentence for this field: a missing choice, or a refusal that names it. */
  @property() error = "";
  /** A sentence about the list that marks nothing invalid. */
  @property() notice = "";

  @state() private rows?: Row[];
  @state() private looking = false;
  @state() private refusal?: unknown;

  #reading?: AbortController;
  /** Whether the read under way is the first, which may choose for the page. */
  #readingFirst = false;
  /** The first read has not been answered because the list was locked; it runs once unlocked. */
  #firstWaiting = false;
  readonly #errorId = uniqueId("drive-file-error");
  readonly #upload = new BackupUpload(this, (from) => this.#uploadHeld(from));

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  /** A reply that arrives after the list leaves the page is dropped. */
  override disconnectedCallback(): void {
    this.#drop();
    super.disconnectedCallback();
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (!changed.has("disabled")) return;
    if (this.disabled) {
      if (this.looking && this.#readingFirst) this.#firstWaiting = true;
      this.#drop();
    } else if (this.#firstWaiting) {
      this.#firstWaiting = false;
      void this.#look(true);
    }
  }

  #drop(): void {
    if (!this.looking) return;
    this.#reading?.abort();
    this.#reading = undefined;
    this.looking = false;
  }

  override focus(options?: FocusOptions): void {
    const root = this.renderRoot;
    (
      root.querySelector<HTMLElement>("input:checked") ??
      root.querySelector<HTMLElement>("input") ??
      root.querySelector<HTMLElement>("fieldset")
    )?.focus(options);
  }

  protected override firstUpdated(): void {
    if (this.disabled) this.#firstWaiting = true;
    else void this.#look(true);
  }

  async #look(first: boolean): Promise<void> {
    const reading = new AbortController();
    this.#reading = reading;
    this.#readingFirst = first;
    this.looking = true;
    const uploadRead = this.#upload.read(first, reading.signal);
    try {
      const answer = await this.list!(reading.signal);
      if (reading !== this.#reading) return;
      this.rows = rowsOf(answer.files);
      this.refusal = undefined;
      if (this.file === undefined) {
        const newest = first ? answer.files[0] : undefined;
        if (newest === undefined) return;
        // An uploaded file is chosen before a drive's, so its answer comes first.
        await uploadRead;
        if (reading !== this.#reading || this.file !== undefined) return;
        this.#choose({ drive: newest.drive, path: newest.path }, true);
      } else if (
        uploadedId(this.file) === undefined &&
        !answer.files.some((f) => sameBackupFile(this.file, f))
      ) {
        this.#choose(undefined, first);
      }
    } catch (error) {
      if (reading !== this.#reading) return;
      this.refusal = error;
    } finally {
      if (reading === this.#reading) {
        this.#reading = undefined;
        this.looking = false;
      }
    }
  }

  #uploadHeld(from: "arrived" | "first-read" | "read"): void {
    const held = this.#upload.file;
    const file = held === null ? undefined : { uploaded: held.id };
    const first = from === "first-read";
    if (from === "arrived") this.#choose(file, false);
    else if (this.file === undefined) {
      if (first && file !== undefined) this.#choose(file, true);
    } else if (uploadedId(this.file) !== undefined && !sameBackupFile(this.file, file))
      this.#choose(file, first, file === undefined ? undefined : true);
  }

  /** Reads again which uploaded file the box holds, after it refused the one chosen. */
  readUploaded(): void {
    void this.#upload.read(false, new AbortController().signal);
  }

  #choose(file: BackupFileChoice | undefined, automatic: boolean, replaced?: true): void {
    this.dispatchEvent(
      new CustomEvent<DriveFileChange>("drive-file-change", {
        detail: { file, automatic, ...(replaced && { replaced }) },
      }),
    );
  }

  #refusalText(): string {
    const code = (this.refusal as { code?: unknown } | null)?.code;
    const key = typeof code === "string" ? REFUSAL_WORDS[code] : undefined;
    return t(key ?? "restore.drive.load_failed");
  }

  #row({ choice, name, size, takenAt, where }: Row): TemplateResult {
    const uploaded = uploadedId(choice) !== undefined;
    const when = takenAt === undefined ? undefined : (localTime(takenAt) ?? takenAt);
    const bytes = formatBytes(size, currentLocale());
    const under = uploaded ? t("restore.upload.uploaded") : where;
    return html`<li>
      <label data-test="drive-file" title=${name}>
        <input
          type="radio"
          name="drive-file"
          aria-label=${[name, under, when, bytes].filter((part) => part !== undefined).join(", ")}
          ?required=${this.required}
          ?disabled=${this.disabled}
          .checked=${live(sameBackupFile(this.file, choice))}
          @change=${() => {
            this.#upload.dropRefusal();
            this.#choose(choice, false);
          }}
        />
        <span class="first">
          ${
            when === undefined
              ? html`<span data-test="name">${name}</span>`
              : html`<time datetime=${takenAt!}>${when}</time>`
          }
          <span data-test="size">${bytes}</span>
        </span>
        ${when === undefined ? nothing : html`<span class="name" data-test="name">${name}</span>`}
        ${
          under === undefined
            ? nothing
            : html`<span class="where" data-test=${uploaded ? "uploaded" : "location"}
                >${under}</span
              >`
        }
      </label>
    </li>`;
  }

  override render(): TemplateResult {
    const uploaded = this.#upload.file;
    const rows: Row[] = [
      ...(uploaded === null ? [] : [{ ...uploaded, choice: { uploaded: uploaded.id } }]),
      ...(this.rows ?? []),
    ];
    return html`<fieldset
      class="backup-choices"
      tabindex="-1"
      aria-invalid=${this.error === "" ? "false" : "true"}
      aria-describedby=${this.error === "" ? nothing : this.#errorId}
    >
      <legend data-test="label">
        <span>${t("restore.backup_file")}</span>${
          this.required
            ? html`<span class="required" data-required aria-hidden="true">*</span>`
            : nothing
        }<slot name="help"></slot>
      </legend>
      ${
        rows.length === 0
          ? nothing
          : html`<ul
              data-test=${this.looking ? "looking" : nothing}
              aria-busy=${String(this.looking)}
            >
              ${rows.map((row) => this.#row(row))}
            </ul>`
      }
      ${
        this.looking
          ? rows.length
            ? nothing
            : this.#loading.render("looking")
          : this.refusal !== undefined || this.#upload.readFailure
            ? html`<div data-test="refusal">
                ${failedRead(
                  this.#refusalText(),
                  this.disabled
                    ? undefined
                    : () => {
                        if (!this.looking && !this.disabled) return this.#look(false);
                      },
                  this.refusal instanceof TypeError || this.#upload.readFailure === "unreachable",
                )}
              </div>`
            : this.rows !== undefined && rows.length === 0
              ? html`<div data-test="none-found">
                  ${emptyReadMessage(t(this.spare ? "restore.drive.none_found_spare" : "restore.drive.none_found"))}
                </div>`
              : nothing
      }
      ${this.error === "" ? nothing : html`<p class="error" id=${this.#errorId} data-test="error">${this.error}</p>`}
      ${
        this.notice === ""
          ? nothing
          : html`<p class="error" role="alert" data-test="notice">${this.notice}</p>`
      }
      ${this.#upload.lines()}
      <div class="actions">
        <wt-button
          variant="secondary"
          data-test="look-again"
          ?disabled=${this.disabled}
          ?loading=${this.looking}
          @click=${() => {
            if (this.looking || this.disabled) return;
            this.#upload.dropRefusal();
            void this.#look(false);
          }}
          >${t("restore.drive.look_again")}</wt-button
        >
        ${this.#upload.button(this.disabled || this.reviewing)}
      </div>
    </fieldset>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "setup-drive-backups": SetupDriveBackups;
  }
}
