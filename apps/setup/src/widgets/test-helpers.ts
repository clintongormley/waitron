import axe from "axe-core";
import { LitElement, html } from "lit";
import { expect, onTestFinished, vi, type Mock, type MockInstance } from "vitest";
import { page } from "vitest/browser";
import { LeaveController, applyTokens } from "@waitron/ui";
import { encodeMasterKeyCode } from "@waitron/shared";
import {
  SetupApi,
  type BucketCopy,
  type RecoveryBackupPreview,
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

/** A sentence without the characters the check page adds to keep a master key's name on one line. */
export const plain = (sentence: string | undefined): string | undefined =>
  sentence?.replaceAll("\u2060", "").replaceAll("\u00a0", " ");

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

/** `REVIEWED_PREVIEW` with the invoicing settings the check page needs to offer Restore backup. */
export const RESTORABLE_PREVIEW = {
  ...REVIEWED_PREVIEW,
  fiscalSelection: {
    module: "fiscal-verifactu",
    country: "ES",
    fiscalTerritory: "ES-common",
    timeZone: "Europe/Madrid",
  },
} as const;

/** A reviewed live backup the check page can restore. */
export const checkPreview = (
  overrides: Partial<RecoveryBackupPreview> = {},
): RecoveryBackupPreview => ({
  fiscalSelection: RESTORABLE_PREVIEW.fiscalSelection,
  activationSourceId: "a1b2c3d4".repeat(8),
  sourceId: "a1b2c3d4".repeat(8),
  createdAt: new Date(2026, 11, 10, 7, 51).toISOString(),
  environment: "production",
  nodeId: "b00a1fa4-5e6f-4a1b-9c2d-0123456789ab",
  nodeRecoveryKeyName: "2026-11-20 · AZKV",
  taxpayer: { legalName: "Casa Delgado S.L.", taxId: "B12345674" },
  venueName: "Casa Delgado",
  ...overrides,
});

const BOX_INSTANT = Date.parse("2026-10-18T12:30:00Z");
const BOX_CLOCK = {
  usable: ["box", "browser", "internet"].map((source) => ({
    source,
    lowerMs: BOX_INSTANT,
    upperMs: BOX_INSTANT,
  })),
  unavailable: [],
  secondClock: true,
  disagreement: false,
  releaseBlocked: false,
  rangeBlocked: false,
};

/**
 * The box's clock steps for the fiscal module's entry: each `select` takes the next answer, a wait
 * of that many milliseconds or the chosen minute; the last answer is kept.
 */
export function fakeRecoveryBox(
  answers: Array<number | "selected"> = ["selected"],
): (request: { binding: unknown; proposal: unknown }) => Promise<unknown> {
  const queue = [...answers];
  return async (request) => {
    const action = (request.proposal as { action: string }).action;
    if (action === "clock-challenge")
      return { id: "challenge", boxInstantMs: BOX_INSTANT, expiresInMs: 5000 };
    if (action === "compare-clocks") return { id: "comparison", clock: BOX_CLOCK };
    const answer = queue.length > 1 ? queue.shift()! : queue[0]!;
    return answer === "selected"
      ? {
          status: "selected",
          binding: request.binding,
          identity: "0CRHE",
          input: {
            allocation: {
              installationIdentity: "0CRHE",
              series: [{ code: "A-0CRHE", purpose: "standard" }],
            },
          },
        }
      : { status: "waiting", targetMs: BOX_INSTANT + answer, remainingMs: answer };
  };
}

/**
 * A `SetupApi` whose backup-file and location restore requests answer as a box would: Review with `preview`,
 * staging with an id named after the event, a clear old-box check, and the clock steps of
 * `fakeRecoveryBox(answers)`.
 */
export function fakeFileRestoreApi(
  options: { preview?: object; answers?: Array<number | "selected"> } = {},
) {
  const box = fakeRecoveryBox(options.answers);
  const preview = options.preview ?? RESTORABLE_PREVIEW;
  const spies = {
    previewRestore: vi.fn<(file: DriveFileChoice, masterKey: string) => Promise<unknown>>(
      async () => structuredClone(preview),
    ),
    previewBucketRestore: vi.fn<(source: BucketCopy, oldBoxGone: boolean) => Promise<unknown>>(
      async () => structuredClone(preview),
    ),
    stageRecovery: vi.fn<
      (file: DriveFileChoice, masterKey: string, eventId: string) => Promise<{ stagedId: string }>
    >(async (...[, , eventId]) => ({ stagedId: `staged-${eventId}` })),
    checkRecoverySource: vi.fn<(source: unknown) => Promise<{ status: "clear" }>>(async () => ({
      status: "clear",
    })),
    prepareRecovery: vi.fn(
      async (...[, request]: [unknown, { binding: unknown; proposal: unknown }]) => box(request),
    ),
    discardStagedRecovery: vi.fn<(stagedId: string) => Promise<{ discarded: true }>>(async () => ({
      discarded: true,
    })),
  };
  const api = Object.assign(new SetupApi("", vi.fn()), spies);
  return { api, ...spies };
}

/**
 * On a screen holding `setup-recovery-copy` with its check step: presses Review backup, ticks the
 * check page's three ticks and presses Restore backup. The screen's api must answer the requests,
 * as `fakeFileRestoreApi` does.
 */
export async function confirmCheckPage(screen: HTMLElement): Promise<void> {
  screen.shadowRoot!.querySelector<HTMLElement>("[data-test=review]")!.click();
  const copy = screen.shadowRoot!.querySelector("setup-recovery-copy")!;
  const check = () => copy.shadowRoot!.querySelector<Updating>("setup-restore-check");
  await vi.waitFor(() => expect(check()).not.toBeNull());
  await check()!.updateComplete;
  for (const id of ["newer", "off", "alone"])
    check()!.shadowRoot!.querySelector<HTMLInputElement>(`#restore-before-${id}`)!.click();
  await check()!.updateComplete;
  check()!.shadowRoot!.querySelector<HTMLElement>("[data-test=restore]")!.click();
}

/** A phone-sized window, `height` px tall, until the test ends. */
export async function phoneScreen(height: number): Promise<void> {
  const previous = [window.innerWidth, window.innerHeight] as const;
  onTestFinished(() => page.viewport(...previous));
  await page.viewport(390, height);
}

/** Where `screen`'s button row, held at the foot of the window and showing a refusal, starts to cover the page. */
export function coveredFrom(screen: HTMLElement): number {
  const row = screen.shadowRoot!.querySelector("wt-form-actions")!;
  // The line and space the held row draws above its refusal.
  const band = getComputedStyle(row.shadowRoot!.querySelector(".bar")!, "::before").height;
  return row.getBoundingClientRect().top - parseFloat(band);
}

/** The button row moves a field it covers one frame after the field takes the focus. */
async function focusSettled(): Promise<void> {
  for (let frame = 0; frame < 2; frame += 1)
    await new Promise((resolve) => requestAnimationFrame(resolve));
}

/** Presses Restore, or `button`, and expects the cursor on `input` with its whole tick row in view. */
export async function expectRestoreReveals(
  screen: HTMLElement,
  input: HTMLElement,
  button = "restore",
): Promise<void> {
  screen.shadowRoot!.querySelector<HTMLElement>(`[data-test=${button}]`)!.click();
  await vi.waitFor(() => expect(screen.shadowRoot!.activeElement).toBe(input));
  await focusSettled();
  const row = input.closest("li")!;
  expect(row.querySelector(".error")).not.toBeNull();
  const { top, bottom } = row.getBoundingClientRect();
  expect(top).toBeGreaterThanOrEqual(0);
  expect(bottom - coveredFrom(screen)).toBeLessThanOrEqual(0);
}
