import { afterEach, expect, it, vi } from "vitest";
import type { RestoreCheckConfirmedDetail } from "./restore-check.js";
import type { LitElement } from "lit";
import { SetupApi, type DriveFileChoice, type RecoveryBackupPreview } from "../api/client.js";
import {
  DRIVE_BACKUP,
  REVIEWED_BUCKET,
  cleanupWidgets,
  confirmRestore,
  fakeRecoveryBox,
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
  nodeRecoveryKeyName: "Main box",
  taxpayer: { legalName: "Olive SL", taxId: "B12345674" },
  venueName: "Central",
  fiscalSelection: {
    module: "fiscal-verifactu",
    country: "ES",
    fiscalTerritory: "common",
    timeZone: "Europe/Madrid",
  },
};
const selectedInput = {
  allocation: { installationIdentity: "0CRHE", series: [{ code: "A-0CRHE", purpose: "standard" }] },
};
afterEach(() => {
  cleanupWidgets();
  vi.restoreAllMocks();
});
async function mounted(
  kind: "archive" | "bucket" | "cloud",
  mainFor?: string,
  successorNodeId?: string | null,
) {
  const requests: Array<{
    source: Record<string, unknown>;
    preparation: Record<string, unknown>;
    file?: DriveFileChoice;
  }> = [];
  const stages: Array<{ request: unknown; file: DriveFileChoice }> = [];
  const prepare = fakeRecoveryBox();
  const transport = vi.fn<typeof fetch>(async (url, init) => {
    if (String(url).endsWith("/source-check")) return Response.json({ status: "clear" });
    if (String(url).endsWith("/preview")) return Response.json({ ...preview, successorNodeId });
    if (String(url).endsWith("/recovery/stage")) {
      const { request, file } = JSON.parse(String(init!.body));
      stages.push({ request, file });
      return Response.json({ stagedId: "5c1d6c43-4f61-4c4a-9e0b-0a8f2f8d9a11" });
    }
    if (String(url).endsWith("/recovery/stage/discard")) return Response.json({ discarded: true });
    if (String(url).endsWith("/recovery/preparation")) {
      const body = JSON.parse(String(init!.body));
      requests.push(body);
      return Response.json(await prepare(body.preparation));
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
    mainFor,
  });
  await el.review();
  await el.updateComplete;
  const check = el.shadowRoot!.querySelector<LitElement>("setup-restore-check")!;
  await check.updateComplete;
  return { el, check, requests, file, stages };
}
it.each(["archive", "bucket", "cloud"] as const)(
  "prepares %s recovery through the real client and forwards bound credentials",
  async (kind) => {
    const { el, check, requests, file, stages } = await mounted(kind);
    const confirmed: RestoreCheckConfirmedDetail[] = [];
    el.addEventListener("restore-check-confirmed", (event) =>
      confirmed.push((event as CustomEvent<RestoreCheckConfirmedDetail>).detail),
    );
    await confirmRestore(check);
    await vi.waitFor(() => expect(confirmed).toHaveLength(1));
    const { credentials } = confirmed[0]!;
    expect(credentials.recoveryOperation.input).toEqual(selectedInput);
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

    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("setup-restore-check")).toBeNull();
  },
);
it("shows a filing backup's mode once in the facts on the check page", async () => {
  const { check } = await mounted("archive", replacement);
  const rows = [...check.shadowRoot!.querySelectorAll("dl.details > div > dt")].filter(
    (term) => term.textContent!.trim() === "Mode",
  );
  expect(rows).toHaveLength(1);
  expect(rows[0]!.nextElementSibling!.textContent!.trim()).toBe("Live");
});

const replacement = "b1111111-0000-4000-8000-000000000002";
it.each([
  ["archive", replacement],
  ["cloud", null],
] as const)(
  "carries Main through %s when the preview names no different replacement",
  async (kind, successor) => {
    const { el, check } = await mounted(kind, replacement, successor);
    expect(check.shadowRoot!.querySelector("[data-test=successor-heading]")).toBeNull();
    vi.spyOn(el.api, "checkRecoverySource").mockRejectedValue({
      code: "restore.stream_source_unchecked",
    });
    const confirmed = vi.fn();
    el.addEventListener("restore-check-confirmed", confirmed);
    await confirmRestore(check);
    await vi.waitFor(() => expect(confirmed).toHaveBeenCalledOnce());
    expect(confirmed.mock.calls[0]![0].detail).toMatchObject({
      oldBoxGone: true,
      credentials: {
        recoveryContext: { successorGone: true, soleRecovery: true, oldBoxGone: true },
      },
    });
  },
);
it("asks again for another replacement with the same displayed number", async () => {
  const { el, check } = await mounted("archive", replacement, replacement.slice(0, -1) + "3");
  expect(check.shadowRoot!.querySelector("[data-test=successor-heading]")).not.toBeNull();
  const root = check.shadowRoot!;
  expect(root.querySelector("[data-test=restore]")).toBeNull();
  expect(root.querySelector("[data-test=spare]")).not.toBeNull();
  const confirmed = vi.fn();
  el.addEventListener("restore-check-confirmed", confirmed);
  root.querySelector("[data-test=main]")!.shadowRoot!.querySelector("button")!.click();
  await check.updateComplete;
  expect(root.querySelector("[data-test=successor-gone]")).toBeNull();
  await confirmRestore(check);
  await vi.waitFor(() => expect(confirmed).toHaveBeenCalledOnce());
  expect(confirmed.mock.calls[0]![0].detail).toMatchObject({
    oldBoxGone: true,
    credentials: { recoveryContext: { successorGone: true } },
  });
});
