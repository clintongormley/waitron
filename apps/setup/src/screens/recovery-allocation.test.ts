import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { LitElement } from "lit";
import { SetupApi, type RecoveryRestoreCredentials } from "../api/client.js";
import {
  stubRestoreDrives,
  REVIEWED_CREDENTIALS,
  REVIEWED_PREVIEW,
  REVIEWED_BUCKET,
  RESTORABLE_PREVIEW,
  fakeFileRestoreApi,
  cleanupWidgets,
  confirmCheckPage,
  enterBucket,
  enterRecoveryDetails,
  mountWidget,
  typeMasterKey,
} from "../widgets/test-helpers.js";
import { SetupRestoreBucketScreen } from "./restore-bucket-screen.js";
import { SetupCloudRestoreScreen } from "./cloud-restore-screen.js";
import type { SetupRecoveryCopy } from "./recovery-copy.js";
import { setLocale } from "../i18n/t.js";
import { MAX_PACK_PDF } from "@waitron/recovery-pack/src/pack-file.js";
import { encodeMasterKeyCode } from "@waitron/shared";

const preview = REVIEWED_PREVIEW;
const operation: RecoveryRestoreCredentials["recoveryOperation"] =
  REVIEWED_CREDENTIALS.recoveryOperation;
const nodeKey = REVIEWED_CREDENTIALS.nodeRecoverySecret;
type Entry = LitElement & {
  readCredentials(): RecoveryRestoreCredentials | null;
};
beforeEach(() => {
  stubRestoreDrives();
});
afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});

const approved = {
  state: "approved" as const,
  requestId: "request",
  code: "12345678",
  expiresAt: "2026-10-14T23:00:00Z",
  openCloudUrl: "https://cloud.example.test/recover",
  point: { id: "point", venueId: "venue", capturedAt: preview.createdAt, modules: {} },
};

/** Reviews a copy that draws this form, which no screen does: each opens the check page. */
async function selected(extra: Record<string, unknown> = {}) {
  const api = new SetupApi("", async () => new Response(JSON.stringify({ ...preview, ...extra })));
  const { el: copy, host } = await mountWidget<SetupRecoveryCopy>("setup-recovery-copy", {
    api,
    cloudPointId: "point",
    selectionId: "request",
    masterKey: nodeKey,
  });
  // As a screen does once the person edits the field a refusal named.
  host.addEventListener("recovery-field-edited", () => (copy.errorMessage = undefined));
  copy.shadowRoot!.querySelector<HTMLElement>("[data-test=preview]")!.click();
  await vi.waitFor(() => expect(copy.shadowRoot!.textContent).toContain("Amber Hill"));
  const entry = copy.shadowRoot!.querySelector<Entry>("setup-recovery-allocation");
  expect(entry, "selected-copy preview offers recovery allocation input").not.toBeNull();
  await entry!.updateComplete;
  return { host, copy, entry: entry! };
}

async function selectedWithSeparateKey() {
  const selectedCopy = await selected();
  const { copy, entry } = selectedCopy;
  copy.refusedField = "nodeRecoverySecret";
  await copy.updateComplete;
  await entry.updateComplete;
  return selectedCopy;
}

function change(el: LitElement, field: string, value: string) {
  const input = el.shadowRoot!.querySelector(`[data-test=${field}]`)!;
  input.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
}
function tick(entry: LitElement, field: string) {
  const input = entry.shadowRoot!.querySelector<HTMLInputElement>(`[data-test=${field}]`)!;
  input.checked = true;
  input.dispatchEvent(new Event("change"));
}
const fill = (entry: Entry, record: object = operation) => enterRecoveryDetails(entry, record);
/** The master-key field's own text field, whose `error` is the line drawn under it. */
async function keyField(entry: LitElement) {
  await entry.updateComplete;
  const key = entry.shadowRoot!.querySelector<LitElement>("wt-master-key-input")!;
  await key.updateComplete;
  const field = key.shadowRoot!.querySelector<LitElement & { error: string; label: string }>(
    '[name="master-key"]',
  )!;
  await field.updateComplete;
  return field;
}

it("pairs the public recovery record with the selected copy's separate master key", async () => {
  const { entry } = await selectedWithSeparateKey();
  expect(entry.readCredentials()).toBeNull();
  await fill(entry);
  expect(entry.readCredentials()).toEqual({
    recoveryOperation: operation,
    nodeRecoverySecret: nodeKey,
  });
  expect(entry.shadowRoot!.textContent).not.toContain(nodeKey);
  expect(entry.outerHTML).not.toContain(nodeKey);
  const native = (await keyField(entry)).shadowRoot!.querySelector<HTMLInputElement>("input")!;
  expect(native.type).toBe("password");
  expect(native.value).toBe(nodeKey);
});
it.each(["source", "node", "action", "extra", "malformed", "too-large"])(
  "refuses a %s recovery record rather than sending an unrelated activation",
  async (fault) => {
    const { entry } = await selected();
    const record = structuredClone(operation);
    if (fault === "source") record.binding.sourceId = "different-backup";
    if (fault === "node") record.binding.targetNodeId = "00000000-0000-4000-8000-000000000002";
    if (fault === "action") record.binding.action = "promote";
    await fill(entry, record);
    if (fault === "extra")
      change(entry, "record", JSON.stringify({ ...record, authority: "untrusted" }));
    if (fault === "malformed") change(entry, "record", "broken receipt");
    if (fault === "too-large")
      change(entry, "record", JSON.stringify({ ...record, input: "é".repeat(66000) }));
    expect(entry.readCredentials()).toBeNull();
    await entry.updateComplete;
    expect(
      entry.shadowRoot!.querySelector<HTMLElement & { error: string }>("[data-test=record]")!.error,
    ).toBe("The recovery record for the selected backup was not accepted.");
  },
);
it("uses the prepared stream digest rather than the generation's display locator", async () => {
  const { entry } = await selected({
    sourceId: "stream:venue:generation",
    activationSourceId: "actual-copy-digest",
  });
  await fill(entry, {
    ...operation,
    binding: { ...operation.binding, sourceId: "actual-copy-digest" },
  });
  expect(entry.readCredentials()?.recoveryOperation.binding.sourceId).toBe("actual-copy-digest");
  await fill(entry, {
    ...operation,
    binding: { ...operation.binding, sourceId: "stream:venue:generation" },
  });
  expect(entry.readCredentials()).toBeNull();
});
it("requires the master key and both operator confirmations after entering a record", async () => {
  const { entry } = await selectedWithSeparateKey();
  change(entry, "record", JSON.stringify(operation));
  expect(entry.readCredentials()).toBeNull();
  await entry.updateComplete;
  expect((await keyField(entry)).error).not.toBe("");
  await typeMasterKey(entry, nodeKey);
  tick(entry, "isolated");
  expect(entry.readCredentials()).toBeNull();
  tick(entry, "retained");
  expect(entry.readCredentials()).toEqual({
    recoveryOperation: operation,
    nodeRecoverySecret: nodeKey,
  });
});
it("clears the key and public record when leaving or changing the selected copy", async () => {
  const { copy, entry, host } = await selected();
  await fill(entry);
  copy.masterKey = encodeMasterKeyCode(new Uint8Array(16).fill(4));
  await copy.updateComplete;
  await vi.waitFor(() => expect(entry.isConnected).toBe(false));
  expect(entry.readCredentials()).toBeNull();
  host.remove();
});

it("refuses an old allocation even when Restore follows a new recovery point before rendering", async () => {
  const { copy, entry } = await selected();
  await fill(entry);
  expect(copy.readCredentials({ cloudPointId: "point" })).not.toBeNull();
  expect(copy.readCredentials({ cloudPointId: "other-point" })).toBeNull();
});

it("announces an invalid record once asked for, and its end after the fields are fixed", async () => {
  const { copy, host, entry } = await selected();
  const invalid: boolean[] = [];
  host.addEventListener("recovery-invalid", (event) =>
    invalid.push((event as CustomEvent<{ invalid: boolean }>).detail.invalid),
  );
  change(entry, "record", "broken");
  expect(copy.readCredentials()).toBeNull();
  await entry.updateComplete;
  expect(invalid.at(-1)).toBe(true);
  await fill(entry);
  expect(invalid.at(-1)).toBe(false);
});

it("shows a request's master-key refusal beside that field and clears it when edited", async () => {
  const { copy, entry } = await selected();
  Object.assign(copy, {
    refusedField: "nodeRecoverySecret",
    errorMessage: "Check the selected backup's master key.",
  });
  await copy.updateComplete;
  await entry.updateComplete;
  const field = await keyField(entry);
  await vi.waitFor(() => expect(field.error).toBe("Check the selected backup's master key."));
  await typeMasterKey(entry, "q");
  await entry.updateComplete;
  await field.updateComplete;
  expect(field.error).toBe("");
});

it("forwards the selected cloud copy's credentials", async () => {
  const { api } = fakeFileRestoreApi({
    preview: {
      ...RESTORABLE_PREVIEW,
      sourceId: "stream:generation",
      activationSourceId: preview.sourceId,
    },
  });
  const { el } = await mountWidget<SetupCloudRestoreScreen>("setup-cloud-restore-screen", {
    api,
    view: approved,
  });
  await typeMasterKey(el, nodeKey);
  await el.updateComplete;
  const listener = vi.fn();
  el.addEventListener("cloud-restore-action", listener);
  await confirmCheckPage(el);
  await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce());
  expect(listener.mock.calls[0]![0].detail).toMatchObject({
    action: "restore",
    pointId: approved.point.id,
    recoveryOperation: {
      binding: {
        module: "fiscal-verifactu",
        action: "restore",
        sourceId: preview.sourceId,
        targetNodeId: preview.nodeId,
      },
    },
    nodeRecoverySecret: nodeKey,
    masterKey: nodeKey,
    recoveryContext: { selectedSourceId: "stream:generation" },
  });
});

it("forwards the selected bucket copy's credentials", async () => {
  const { api } = fakeFileRestoreApi({
    preview: {
      ...RESTORABLE_PREVIEW,
      sourceId: "stream:generation",
      activationSourceId: preview.sourceId,
    },
  });
  const { el } = await mountWidget<SetupRestoreBucketScreen>("setup-restore-bucket-screen", {
    api,
  });
  enterBucket(el);
  await el.updateComplete;
  const listener = vi.fn();
  el.addEventListener("bucket-restore-requested", listener);
  await confirmCheckPage(el);
  await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce());
  expect(listener.mock.calls[0]![0].detail.request).toMatchObject({
    recoveryOperation: {
      binding: {
        module: "fiscal-verifactu",
        action: "restore",
        sourceId: preview.sourceId,
        targetNodeId: preview.nodeId,
      },
    },
    nodeRecoverySecret: nodeKey,
    bucket: REVIEWED_BUCKET.bucket,
    masterKey: REVIEWED_BUCKET.masterKey,
    selectedSourceId: "stream:generation",
  });
});

it("allocation draws the master-key field labelled Master key with no hint, and sends its printed key", async () => {
  const { entry } = await selectedWithSeparateKey();
  const key = entry.shadowRoot!.querySelector<
    LitElement & { keyName?: string; maxPdfBytes?: number }
  >("wt-master-key-input");
  expect(key, "allocation draws the master-key field").not.toBeNull();
  expect(key!.keyName).toBe(preview.nodeRecoveryKeyName);
  expect(key!.maxPdfBytes).toBe(MAX_PACK_PDF);
  const field = await keyField(entry);
  expect(field.label).toBe("Master key");
  expect(field.shadowRoot!.querySelector("input")!.placeholder).toBe("");
  expect(key!.shadowRoot!.textContent).toContain("Choose the recovery pack PDF");
  change(entry, "record", JSON.stringify(operation));
  tick(entry, "isolated");
  tick(entry, "retained");
  await typeMasterKey(entry, nodeKey.replaceAll(" ", "-").toLowerCase());
  expect(entry.readCredentials()).toEqual({
    recoveryOperation: operation,
    nodeRecoverySecret: nodeKey,
  });
});
const WRONG_KEY = "Wrong master key. Use the one dated 2026-11-02 · QZJV.";
it("a refused key shows the refusal's line under the field until the key changes", async () => {
  const { copy, entry } = await selected();
  await fill(entry);
  Object.assign(copy, { refusedField: "nodeRecoverySecret", errorMessage: WRONG_KEY });
  await copy.updateComplete;
  const field = await keyField(entry);
  await vi.waitFor(() => expect(field.error).toBe(WRONG_KEY));
  await typeMasterKey(entry, "q");
  await field.updateComplete;
  expect(field.error).toBe("");
});
it("a key refused twice shows the refusal's line both times", async () => {
  const { copy, entry } = await selected();
  await fill(entry);
  const refuse = async () => {
    Object.assign(copy, { refusedField: "nodeRecoverySecret", errorMessage: WRONG_KEY });
    await copy.updateComplete;
  };
  await refuse();
  const field = await keyField(entry);
  await vi.waitFor(() => expect(field.error).toBe(WRONG_KEY));
  await typeMasterKey(entry, nodeKey);
  await field.updateComplete;
  expect(field.error).toBe("");
  copy.refusedField = undefined;
  await copy.updateComplete;
  await refuse();
  await vi.waitFor(async () => expect((await keyField(entry)).error).toBe(WRONG_KEY));
});
