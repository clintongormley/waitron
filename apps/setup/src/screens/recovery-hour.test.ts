import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { LitElement } from "lit";
import { SetupApi, type DriveFileChoice, type RecoveryBackupPreview } from "../api/client.js";
import {
  DRIVE_BACKUP,
  REVIEWED_BUCKET,
  cleanupWidgets,
  driveChoice,
  mountWidget,
} from "../widgets/test-helpers.js";
import { SetupRecoveryCopy } from "./recovery-copy.js";
import { encodeMasterKeyCode } from "@waitron/shared";

const MASTER_KEY = encodeMasterKeyCode(new Uint8Array(16).fill(7));
const preview: RecoveryBackupPreview = {
  sourceId: "selected-copy",
  activationSourceId: "archive-digest",
  createdAt: "2026-10-17T12:30:00Z",
  environment: "production",
  nodeId: "node-1",
  nodeRecoveryKeyName: "Caja principal",
  taxpayer: { legalName: "Olivo SL", taxId: "B12345674" },
  venueName: "Centro",
  fiscalSelection: {
    module: "fiscal-verifactu",
    country: "ES",
    fiscalTerritory: "common",
    timeZone: "Europe/Madrid",
  },
};
const instant = Date.parse("2026-10-18T12:30:00Z");
const selectedInput = {
  allocation: { installationIdentity: "0CRHE", series: [{ code: "A-0CRHE", purpose: "standard" }] },
};
const clock = {
  usable: ["box", "browser", "internet"].map((source) => ({
    source,
    lowerMs: instant,
    upperMs: instant,
  })),
  unavailable: [],
  secondClock: true,
  disagreement: false,
  releaseBlocked: false,
  rangeBlocked: false,
};
afterEach(() => {
  cleanupWidgets();
  vi.restoreAllMocks();
});
async function mounted(kind: "archive" | "bucket" | "cloud") {
  const requests: Array<{
    source: Record<string, unknown>;
    preparation: Record<string, unknown>;
    file?: DriveFileChoice;
  }> = [];
  const stages: Array<{ request: unknown; file: DriveFileChoice }> = [];
  const transport = vi.fn<typeof fetch>(async (url, init) => {
    if (String(url).endsWith("/preview")) return Response.json(preview);
    if (String(url).endsWith("/recovery/stage")) {
      const { request, file } = JSON.parse(String(init!.body));
      stages.push({ request, file });
      return Response.json({ stagedId: "5c1d6c43-4f61-4c4a-9e0b-0a8f2f8d9a11" });
    }
    if (String(url).endsWith("/recovery/stage/discard")) return Response.json({ discarded: true });
    if (String(url).endsWith("/recovery/preparation")) {
      const body = JSON.parse(String(init!.body));
      requests.push(body);
      const proposal = body.preparation.proposal;
      if (proposal.action === "clock-challenge")
        return Response.json({ id: "challenge", boxInstantMs: instant, expiresInMs: 5000 });
      if (proposal.action === "compare-clocks") return Response.json({ id: "comparison", clock });
      if (proposal.action === "select")
        return Response.json({
          status: "selected",
          binding: body.preparation.binding,
          identity: "0CRHE",
          input: selectedInput,
        });
    }
    throw new Error("unexpected URL " + url);
  });
  const file = driveChoice(DRIVE_BACKUP);
  const source =
    kind === "archive"
      ? { file, masterKey: MASTER_KEY }
      : kind === "bucket"
        ? {
            bucket: REVIEWED_BUCKET.bucket,
            masterKey: MASTER_KEY,
            oldBoxGone: true,
          }
        : {
            cloudPointId: "selected-cloud-point",
            selectionId: "approval-1",
            masterKey: MASTER_KEY,
          };
  const { el } = await mountWidget<SetupRecoveryCopy>("setup-recovery-copy", {
    api: new SetupApi("", transport),
    ...source,
  });
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=preview]")!.click();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("setup-recovery-allocation")).not.toBeNull(),
  );
  const allocation = el.shadowRoot!.querySelector<LitElement>("setup-recovery-allocation")!;
  await allocation.updateComplete;
  const entry = allocation.shadowRoot!.querySelector<LitElement>("vf-recovery-hour");
  expect(entry, "the selected source offers the module's hour form").not.toBeNull();
  await entry!.updateComplete;
  return { el, entry: entry!, requests, file, stages };
}
/** A backup file's master key was typed on the screen around the form, which then asks for none. */
async function fill(entry: LitElement) {
  const key = entry.shadowRoot!.querySelector<LitElement>("wt-master-key-input");
  if (key) {
    await key.updateComplete;
    const field = key.shadowRoot!.querySelector<LitElement>('[name="master-key"]')!;
    await field.updateComplete;
    const input = field.shadowRoot!.querySelector<HTMLInputElement>("input")!;
    input.value = MASTER_KEY.replaceAll(" ", "").toLowerCase();
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  }
  for (const name of [
    "recovery-old-box-stopped",
    "recovery-sole-operation",
    "recovery-details-confirmed",
  ]) {
    const field = entry.shadowRoot!.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
    field.checked = true;
    field.dispatchEvent(new Event("change"));
  }
  const proceed = () =>
    entry.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("[data-test=compare]")!;
  await vi.waitFor(() => expect(proceed().disabled).toBe(false));
  await userEvent.click(proceed());
  await vi.waitFor(() =>
    expect(entry.shadowRoot!.querySelector("[data-clock=read]")).not.toBeNull(),
  );
}
it.each(["archive", "bucket", "cloud"] as const)(
  "prepares %s recovery through the real client and forwards bound credentials",
  async (kind) => {
    const { el, entry, requests, file, stages } = await mounted(kind);
    await fill(entry);
    await vi.waitFor(() =>
      expect(el.readCredentials()?.recoveryOperation.input).toEqual(selectedInput),
    );
    const credentials = el.readCredentials()!;
    expect(credentials.recoveryContext).toEqual({
      selectedSourceId: "selected-copy",
      oldBoxGone: true,
      soleRecovery: true,
    });
    expect(credentials.nodeRecoverySecret).toBe(MASTER_KEY);
    expect(credentials.recoveryOperation.binding).toEqual({
      module: "fiscal-verifactu",
      action: "restore",
      eventId: expect.any(String),
      sourceId: "archive-digest",
      targetNodeId: "node-1",
    });
    expect(requests.map((r) => (r.preparation.proposal as { action: string }).action)).toEqual([
      "clock-challenge",
      "compare-clocks",
      "select",
    ]);
    for (const request of requests) {
      expect(request.preparation).toMatchObject({
        binding: credentials.recoveryOperation.binding,
        context: credentials.recoveryContext,
        nodeRecoverySecret: credentials.nodeRecoverySecret,
      });
      expect(request.source).toEqual(
        kind === "archive"
          ? { kind: "staged", stagedId: "5c1d6c43-4f61-4c4a-9e0b-0a8f2f8d9a11" }
          : kind === "bucket"
            ? { kind, bucket: REVIEWED_BUCKET.bucket, masterKey: MASTER_KEY }
            : { kind, pointId: "selected-cloud-point", masterKey: MASTER_KEY },
      );
      expect(request.file).toBeUndefined();
    }
    expect(stages).toHaveLength(kind === "archive" ? 1 : 0);
    if (kind === "archive") {
      expect(stages[0]!.request).toEqual({
        eventId: credentials.recoveryOperation.binding.eventId,
        source: { kind, masterKey: MASTER_KEY },
      });
      expect(stages[0]!.file).toEqual(file);
    }
    if (kind === "bucket") el.bucket = { ...REVIEWED_BUCKET.bucket, prefix: "replacement" };
    else if (kind === "cloud") el.selectionId = "approval-2";
    else el.masterKey = "different password";
    expect(el.readCredentials()).toBeNull();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("setup-recovery-allocation")).toBeNull();
  },
);
it("keeps a filing backup's environment under Selected backup once the series are chosen", async () => {
  const { el, entry } = await mounted("archive");
  await fill(entry);
  await vi.waitFor(() => expect(el.readCredentials()).not.toBeNull());
  await entry.updateComplete;
  expect(entry.shadowRoot!.querySelector<HTMLElement>("[data-test=check-venue]")!.hidden).toBe(
    true,
  );
  const rows = [...el.shadowRoot!.querySelectorAll("[data-test=selected-copy] > dl > dt")].filter(
    (term) => term.textContent!.trim() === "Environment",
  );
  expect(rows).toHaveLength(1);
  expect(rows[0]!.nextElementSibling!.textContent!.trim()).toBe("Production");
});
