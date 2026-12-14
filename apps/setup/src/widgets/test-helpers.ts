import axe from "axe-core";
import { LitElement, html } from "lit";
import { expect, vi, type Mock, type MockInstance } from "vitest";
import { LeaveController, applyTokens } from "@waitron/ui";
import { encodeMasterKeyCode } from "@waitron/shared";
import {
  SetupApi,
  type DriveBackupFile,
  type DriveBackupList,
  type DriveFileChoice,
} from "../api/client.js";

export type Theme = "light" | "dark";

const mounted: HTMLElement[] = [];

export interface Mounted<T extends HTMLElement> {
  el: T;
  host: HTMLElement;
}

/**
 * Assigns `props` before connecting, because the wizard screens take object properties that cannot
 * travel through markup. The host is painted `--wt-color-surface-raised`, the background of the page
 * column the screens render inside (`setup-app.ts`), so a contrast check sees the app's colours.
 */
export async function mountWidget<T extends HTMLElement>(
  tag: string,
  props: Partial<T>,
  theme?: Theme,
): Promise<Mounted<T>> {
  const host = document.createElement("div");
  document.body.appendChild(host);
  applyTokens(host);
  if (theme) host.setAttribute("data-theme", theme);
  host.style.background = "var(--wt-color-surface-raised)";
  mounted.push(host);

  const el = document.createElement(tag) as T;
  Object.assign(el, props);
  host.appendChild(el);
  await (el as T & { updateComplete: Promise<unknown> }).updateComplete;
  return { el, host };
}

class LeaveShell extends LitElement {
  readonly leave = new LeaveController(this);
  override render() {
    return html`<slot></slot>${this.leave.render({
        heading: "Discard unsaved changes?",
        message: "Your changes have not been saved.",
        keepLabel: "Keep editing",
        discardLabel: "Discard changes",
      })}`;
  }
}
customElements.define("setup-test-leave-shell", LeaveShell);

/**
 * Mounts `tag` inside an application that asks before leaving, as `mountWidget` does otherwise.
 * `discard()` leaves with the screen's changes discarded, as the person choosing Discard changes.
 */
export async function mountWithLeave<T extends HTMLElement>(
  tag: string,
  props: Partial<T>,
): Promise<Mounted<T> & { discard(): Promise<void> }> {
  const { el: shell, host } = await mountWidget<LeaveShell>("setup-test-leave-shell", {});
  const el = document.createElement(tag) as T;
  Object.assign(el, props);
  shell.appendChild(el);
  await (el as T & { updateComplete: Promise<unknown> }).updateComplete;
  return {
    el,
    host,
    async discard() {
      const left = shell.leave.coordinator.request({
        scopes: [el],
        reason: "navigation",
        proceed: () => {},
      });
      await shell.updateComplete;
      shell.shadowRoot!.querySelector("wt-unsaved-changes")!.dispatchEvent(
        new CustomEvent("wt-unsaved-choice", {
          detail: { decision: "discard" },
          bubbles: true,
          composed: true,
        }),
      );
      expect(await left).toBe("proceeded");
      await (el as T & { updateComplete: Promise<unknown> }).updateComplete;
    },
  };
}

/** Removes every host mounted since the last cleanup. Use as `afterEach(cleanupWidgets)`. */
export function cleanupWidgets(): void {
  for (const host of mounted.splice(0)) host.remove();
  for (const spy of driveListSpies.splice(0)) spy.mockRestore();
}

/** The newest backup file on the fake USB drive. */
export const DRIVE_BACKUP: DriveBackupFile = {
  drive: "sdb1",
  path: "backups/waitron-20261122T030000Z-newest.backup.enc",
  size: 3_400_000_000,
  takenAt: "2026-11-22T03:00:00.000Z",
};
/** An older backup file on the same drive. */
export const OLDER_DRIVE_BACKUP: DriveBackupFile = {
  drive: "sdb1",
  path: "backups/waitron-20261001T030000Z-older.backup.enc",
  size: 512_300_000,
  takenAt: "2026-10-01T03:00:00.000Z",
};

/** The `{drive, path}` a page keeps and sends for `file`, as a new object each call. */
export const driveChoice = ({ drive, path }: DriveFileChoice): DriveFileChoice => ({ drive, path });

/** The box's answer listing `files` on the fake USB drive, newest first, as the box sends them. */
export const driveListAnswer = (files: DriveBackupFile[]): DriveBackupList => ({
  drives: [{ drive: "sdb1", fileSystem: "exfat", readable: true }],
  files: files.map((file) => ({ ...file })),
});

/** A drive list call answering `files`; none by default. */
export function fakeDriveList(...files: DriveBackupFile[]): Mock<() => Promise<DriveBackupList>> {
  return vi.fn(async () => driveListAnswer(files));
}

const driveListSpies: MockInstance[] = [];

/** Every `SetupApi`'s Restore from backup list answers `files` until `cleanupWidgets`. */
export function stubRestoreDrives(...files: DriveBackupFile[]): MockInstance {
  const spy = vi
    .spyOn(SetupApi.prototype, "listRestoreDrives")
    .mockImplementation(fakeDriveList(...files));
  driveListSpies.push(spy);
  return spy;
}

/**
 * Picks `file` on the drive list drawn in `screen`'s shadow root, as its row's radio says it; none,
 * as Look again says a chosen file has gone.
 */
export function chooseDriveFile(screen: HTMLElement, file: DriveFileChoice | undefined): void {
  screen.shadowRoot!.querySelector("setup-drive-backups")!.dispatchEvent(
    new CustomEvent("drive-file-change", {
      detail: { file: file && driveChoice(file), automatic: false },
    }),
  );
}

export function formatViolations(violations: axe.Result[]): string {
  return violations
    .map((violation) => {
      const targets = violation.nodes.map((node) => node.target.join(" ")).join(", ");
      return `${violation.id} [${violation.impact}]: ${violation.help}\n  targets: ${targets}`;
    })
    .join("\n\n");
}

// The reasons in axe's colour-contrast messages (`locales/_template.json`) counted as being about
// the colours themselves. axe 4.14.0 never sets `fgAlpha`.
const UNDECIDED_COLOUR_READINGS = new Set(["equalRatio", "fgAlpha", "colorParse"]);

function undecidedColourReadings(incomplete: axe.Result[]): string[] {
  return incomplete
    .filter((result) => result.id === "color-contrast")
    .flatMap((result) =>
      result.nodes.flatMap((node) =>
        node.any
          .filter((check) =>
            UNDECIDED_COLOUR_READINGS.has(
              (check.data as { messageKey?: string } | null)?.messageKey ?? "",
            ),
          )
          .map(
            (check) =>
              `${result.id} [undecided]: ${check.message}\n  targets: ${node.target.join(" ")}`,
          ),
      ),
    );
}

/**
 * Runs the full default axe ruleset against `context` and fails the test on any violation, or on a
 * colour-contrast check axe left undecided for a reason about the colours themselves (`equalRatio`,
 * `fgAlpha`, `colorParse`).
 */
export async function expectNoA11yViolations(context: Element): Promise<void> {
  const results = await axe.run(context);
  expect(results.violations, formatViolations(results.violations)).toEqual([]);
  const colourReadings = undecidedColourReadings(results.incomplete);
  expect(colourReadings, colourReadings.join("\n\n")).toEqual([]);
}

/** What Review backup answers in `reviewBackup`, and the recovery details it then enters. */
export const REVIEWED_PREVIEW = {
  sourceId: "reviewed-copy",
  createdAt: "2026-10-01T08:00:00.000Z",
  environment: "production",
  nodeId: "00000000-0000-4000-8000-000000000001",
  nodeRecoveryKeyName: "Amber Hill",
  taxpayer: { legalName: "Saved venue", taxId: "89890001K" },
  venueName: "Saved venue",
} as const;
export const REVIEWED_BUCKET = {
  bucket: {
    endpoint: "https://storage.example.test",
    bucket: "my-backups",
    region: "local",
    prefix: "restaurant/box",
    accessKeyId: "backup-user",
    secretAccessKey: "private-bucket-key",
  },
  masterKey: encodeMasterKeyCode(new Uint8Array(16).fill(9)),
  selectedSourceId: REVIEWED_PREVIEW.sourceId,
};

export function enterBucket(screen: HTMLElement, bucket = REVIEWED_BUCKET.bucket): void {
  const root = screen.shadowRoot!;
  for (const [field, value] of Object.entries(bucket))
    root
      .querySelector(`[data-test=${field}]`)!
      .dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
  root
    .querySelector("wt-master-key-input")!
    .dispatchEvent(
      new CustomEvent("wt-change", { detail: { masterKey: REVIEWED_BUCKET.masterKey } }),
    );
}

export const REVIEWED_CREDENTIALS = {
  recoveryOperation: {
    binding: {
      module: "fiscal-verifactu",
      action: "restore",
      eventId: "reviewed-event",
      sourceId: REVIEWED_PREVIEW.sourceId,
      targetNodeId: REVIEWED_PREVIEW.nodeId,
    },
    input: { allocation: { receipt: "public-signed-reservation" } },
  },
  nodeRecoverySecret: encodeMasterKeyCode(new Uint8Array(16).fill(9)),
};

type Updating = HTMLElement & { updateComplete: Promise<unknown> };

/**
 * Presses the restore screen's Review backup, then enters the recovery details it asks for, so a
 * later Restore sends `REVIEWED_CREDENTIALS`. The screen's own fields must already let Review run.
 * Review is answered with `preview` by replacing the preview reads on the screen's `api`; its other
 * requests are left alone. The record entered names `preview`'s copy and node.
 */
export async function reviewBackup(
  screen: HTMLElement,
  preview: { sourceId: string; nodeId: string } = REVIEWED_PREVIEW,
): Promise<void> {
  const copy = () => screen.shadowRoot!.querySelector("setup-recovery-copy")!;
  if (screen.localName === "setup-cloud-restore-screen" && copy().masterKey === "") {
    await typeMasterKey(screen, REVIEWED_CREDENTIALS.nodeRecoverySecret);
    await (screen as Updating).updateComplete;
  }
  const answer = async () => structuredClone(preview);
  Object.assign((copy() as Updating & { api: object }).api, {
    previewRestore: answer,
    previewBucketRestore: answer,
    previewCloudRestore: answer,
  });
  await copy().updateComplete;
  const answered = new Promise<void>((resolve) => {
    const seen = (event: Event) => {
      if (!(event as CustomEvent<{ preview?: unknown }>).detail.preview) return;
      copy().removeEventListener("recovery-preview", seen);
      resolve();
    };
    copy().addEventListener("recovery-preview", seen);
  });
  copy().shadowRoot!.querySelector<HTMLElement>("[data-test=preview]")!.click();
  await answered;
  await copy().updateComplete;
  const entry = copy().shadowRoot!.querySelector<Updating>("setup-recovery-allocation")!;
  await entry.updateComplete;
  const { binding, input } = REVIEWED_CREDENTIALS.recoveryOperation;
  await enterRecoveryDetails(entry, {
    binding: { ...binding, sourceId: preview.sourceId, targetNodeId: preview.nodeId },
    input,
  });
  await (screen as Updating).updateComplete;
}

/** Types `text` into the master-key field drawn in `host`'s shadow root, as a person would. */
export async function typeMasterKey(host: HTMLElement, text: string): Promise<void> {
  const key = host.shadowRoot!.querySelector<Updating>("wt-master-key-input")!;
  await key.updateComplete;
  const field = key.shadowRoot!.querySelector<Updating>('[name="master-key"]')!;
  await field.updateComplete;
  const input = field.shadowRoot!.querySelector<HTMLInputElement>("input")!;
  input.value = text;
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
}

/**
 * Enters `record`, and `nodeKey` where the allocation asks for it, on a `setup-recovery-allocation`
 * and ticks both of its confirmations.
 */
export async function enterRecoveryDetails(
  entry: HTMLElement,
  record: object = REVIEWED_CREDENTIALS.recoveryOperation,
  nodeKey: string = REVIEWED_CREDENTIALS.nodeRecoverySecret,
): Promise<void> {
  const change = (field: string, value: string) =>
    entry
      .shadowRoot!.querySelector(`[data-test=${field}]`)!
      .dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
  const tick = (field: string) => {
    const input = entry.shadowRoot!.querySelector<HTMLInputElement>(`[data-test=${field}]`)!;
    input.checked = true;
    input.dispatchEvent(new Event("change"));
  };
  change("record", JSON.stringify(record));
  // A file's master key normally also authorises, so no field asks for it there; a refusal for
  // the authorisation brings the field back.
  if (entry.shadowRoot!.querySelector("wt-master-key-input")) await typeMasterKey(entry, nodeKey);
  tick("isolated");
  tick("retained");
  await (entry as Updating).updateComplete;
}

/**
 * The restore page's confirmation part in page order: the Review backup copy, the "Before you
 * restore" heading, the I confirm tick, the old-box heading, its reason and tick, the button row.
 */
export function confirmationOrder(root: ShadowRoot): string[] {
  return [
    ...root.querySelectorAll(
      "setup-recovery-copy, [data-test=before-restore], [data-test=acknowledge], [data-test=old-box-heading], [data-test=old-box-reason], [data-test=old-box-gone], wt-form-actions",
    ),
  ].map((node) => node.getAttribute("data-test") ?? node.localName);
}

/** The order `confirmationOrder` reads while the old-box question shows. */
export const CONFIRMATION_ORDER = [
  "setup-recovery-copy",
  "before-restore",
  "acknowledge",
  "old-box-heading",
  "old-box-reason",
  "old-box-gone",
  "wt-form-actions",
];

/** How many times `sentence` appears in the text drawn under `root`, shadow roots included. */
export function timesShown(root: Node, sentence: string): number {
  const text = (node: Node): string =>
    node.nodeType === Node.TEXT_NODE
      ? node.textContent!
      : node.nodeName === "STYLE"
        ? ""
        : [
            ...(node instanceof Element && node.shadowRoot ? [text(node.shadowRoot)] : []),
            ...[...node.childNodes].map(text),
          ].join("\n");
  return text(root).split(sentence).length - 1;
}

/** The red line directly above Review backup, which holds only Review's own refusals; "" when none. */
export function reviewRefusalOf(copy: HTMLElement): string {
  const line = copy.shadowRoot!.querySelector("[data-test=preview]")!.previousElementSibling;
  return line?.matches(".form-message[data-error]") ? line.textContent!.trim() : "";
}

/**
 * The red line directly under the review panel, which holds failures from preparing the restore;
 * "" when none or no panel shows.
 */
export function preparationRefusalOf(copy: HTMLElement): string {
  const line = copy.shadowRoot!.querySelector("[data-test=selected-copy]")?.nextElementSibling;
  return line?.matches(".form-message[data-error]") ? line.textContent!.trim() : "";
}
