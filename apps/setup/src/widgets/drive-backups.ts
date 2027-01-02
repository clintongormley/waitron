import { emptyReadMessage } from "@waitron/ui/src/empty-read-message.js";
import { readStyles, loadingRead, failedRead } from "./read-state.js";
import { LitElement, type PropertyValues, type TemplateResult, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { live } from "lit/directives/live.js";
import { EMPTY_REQUIRED, baseStyles, uniqueId } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import { formatBytes, shortNodeId } from "@waitron/shared";
import {
  type BackupFileChoice,
  type DriveBackupFile,
  type DriveBackupList,
  type DriveFileChoice,
  sameBackupFile,
  uploadedId,
} from "../api/client.js";
import type { StorageBackup } from "../api/restore-storage.js";
import { backupChoiceStyles, errorStyles } from "../form-styles.js";
import { LocaleChangeController } from "../i18n/locale-controller.js";
import { recoveryTransportWords } from "../restore-refusal.js";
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
  ...recoveryTransportWords,
};

function location(file: DriveFileChoice): string {
  const folder = file.path.split("/").slice(0, -1).join("/");
  return folder === "" ? file.drive : `${file.drive}/${folder}`;
}

const pageSize = 5;

export function backupLimit(selected: number, limit = pageSize): number {
  return Math.max(limit, Math.ceil((selected + 1) / pageSize) * pageSize);
}

export function moreBackups(
  host: LitElement,
  total: number,
  visible: number,
  disabled: boolean,
  reveal: (limit: number) => void,
): TemplateResult | typeof nothing {
  if (total <= visible) return nothing;
  return html`<wt-button
    class="more"
    data-test="show-more"
    variant="ghost"
    size="sm"
    ?disabled=${disabled}
    @click=${async () => {
      reveal(visible + pageSize);
      host.requestUpdate();
      await host.updateComplete;
      host.renderRoot.querySelectorAll<HTMLInputElement>("input[type=radio]")[visible]?.focus();
    }}
    >${t("restore.show_more")}</wt-button
  >`;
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
      fieldset[aria-invalid="true"] legend,
      .required {
        color: var(--wt-color-danger);
      }
      fieldset[aria-invalid="true"] ul,
      fieldset[aria-invalid="true"] li + li {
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
  @property({ attribute: false }) storage?: {
    backups: readonly StorageBackup[];
    selected?: StorageBackup;
    choose: (backup: StorageBackup) => void;
  };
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

  #limit = pageSize;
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
    if (this.storage) return;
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

  #checked(row: Row | StorageBackup): boolean {
    return "choice" in row ? sameBackupFile(this.file, row.choice) : this.storage?.selected === row;
  }

  #row(row: Row | StorageBackup, showBox: boolean): TemplateResult {
    const { takenAt } = row;
    const name = "name" in row ? row.name : undefined;
    const uploaded = "choice" in row && uploadedId(row.choice) !== undefined;
    const when =
      takenAt === null
        ? t("restore.facts.date_unknown")
        : takenAt === undefined
          ? undefined
          : (localTime(takenAt) ?? takenAt);
    const bytes = "size" in row ? formatBytes(row.size, currentLocale()) : undefined;
    const under =
      "choice" in row
        ? uploaded
          ? t("restore.upload.uploaded")
          : row.where
        : [
            row.kind === "live" && t("restore.facts.live_backup"),
            showBox && `${t("restore.preview_node")} ${shortNodeId(row.nodeId)}`,
          ]
            .filter(Boolean)
            .join(" · ") || undefined;
    return html`<li>
      <label data-test="drive-file" title=${name ?? nothing}>
        <input
          type="radio"
          name="drive-file"
          aria-label=${[name, under, when, bytes].filter((part) => part !== undefined).join(", ")}
          aria-invalid=${this.error === "" ? nothing : "true"}
          ?required=${this.required}
          ?disabled=${this.disabled}
          .checked=${live(this.#checked(row))}
          @change=${() => {
            if ("choice" in row) {
              this.#upload.dropRefusal();
              this.#choose(row.choice, false);
            } else this.storage!.choose(row);
          }}
        />
        <span class="first">
          ${
            takenAt === null
              ? html`<span>${when}</span>`
              : when === undefined
                ? html`<span data-test="name">${name}</span>`
                : html`<time datetime=${takenAt!}>${when}</time>`
          }
          ${bytes === undefined ? nothing : html`<span data-test="size">${bytes}</span>`}
        </span>
        ${name === undefined || when === undefined ? nothing : html`<span class="name" data-test="name">${name}</span>`}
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
    const showBox = new Set(this.storage?.backups.map((b) => b.nodeId)).size > 1;
    const rows = this.storage?.backups ?? [
      ...(uploaded === null ? [] : [{ ...uploaded, choice: { uploaded: uploaded.id } }]),
      ...(this.rows ?? []),
    ];
    const selected = rows.findIndex((row) => this.#checked(row));
    this.#limit = backupLimit(selected, this.#limit);
    const visible = this.spare ? rows.length : this.#limit;
    // Removing tabindex while the list loads would drop focus from the group to the page.
    const groupFocused = this.shadowRoot?.activeElement?.localName === "fieldset";
    const hasMessage = this.error !== "" && this.error !== EMPTY_REQUIRED;
    const choices = html`<fieldset
      class="backup-choices"
      role="radiogroup"
      aria-required=${String(this.required)}
      tabindex=${this.error === EMPTY_REQUIRED && rows.length && !groupFocused ? nothing : "-1"}
      aria-invalid=${this.error === "" ? "false" : "true"}
      aria-describedby=${hasMessage ? this.#errorId : nothing}
    >
      <legend data-test="label">
        <span>${t(this.storage ? "restore.backup" : "restore.backup_file")}</span>${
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
              ${rows.slice(0, visible).map((row) => this.#row(row, showBox))}
            </ul>`
      }
      ${moreBackups(this, rows.length, visible, this.disabled, (limit) => {
        this.#limit = limit;
      })}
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
      ${!hasMessage ? nothing : html`<p class="error" id=${this.#errorId} data-test="error">${this.error}</p>`}
      ${
        this.notice === ""
          ? nothing
          : html`<p class="error" role="alert" data-test="notice">${this.notice}</p>`
      }
    </fieldset>`;
    return html`${choices}
    ${
      this.storage
        ? nothing
        : html`${this.#upload.lines()}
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
            </div>`
    }`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "setup-drive-backups": SetupDriveBackups;
  }
}
