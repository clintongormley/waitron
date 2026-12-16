import { afterEach, expect, it, vi } from "vitest";
import { SetupApi, type RecoveryPreparationRequest } from "../api/client.js";
import { localTime, setLocale, t } from "../i18n/t.js";
import {
  preparationRefusalOf,
  reviewRefusalOf,
  DRIVE_BACKUP,
  OLDER_DRIVE_BACKUP,
  REVIEWED_BUCKET,
  cleanupWidgets,
  driveChoice,
  mountWidget,
} from "../widgets/test-helpers.js";
import { SetupRecoveryCopy } from "./recovery-copy.js";
import type { SetupRecoveryAllocation } from "./recovery-allocation.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("en-GB");
});

const copy = {
  sourceId: "selected-copy",
  createdAt: "2026-10-01T08:00:00.000Z",
  environment: "preproduction",
  nodeId: "saved-node",
  nodeRecoveryKeyName: "Amber Hill",
  taxpayer: { legalName: "Saved venue", taxId: "89890001K" },
  venueName: "Saved venue",
};
const stagedIds = [
  "5c1d6c43-4f61-4c4a-9e0b-0a8f2f8d9a11",
  "6d2e7d54-5a72-4d5b-8f1c-1b9a3a9eab22",
  "7e3f8e65-6b83-4e6c-9a2d-2cab4b0fbc33",
];
const request = (eventId = "event-1"): RecoveryPreparationRequest => ({
  binding: {
    module: "fiscal-verifactu",
    action: "restore",
    eventId,
    sourceId: "selected-copy",
    targetNodeId: "saved-node",
  },
  context: { selectedSourceId: "selected-copy", oldBoxGone: true, soleRecovery: true },
  nodeRecoverySecret: "named key",
  proposal: { action: "clock-challenge" },
});

async function mounted(
  stage: (call: number) => Response | Promise<Response> | undefined = () => undefined,
  preparation: (stagedId: string) => Response | Promise<Response> | undefined = () => undefined,
  discard: () => Response | undefined = () => undefined,
) {
  const calls: { path: string; init: RequestInit }[] = [];
  let stages = 0;
  let attempts = 0;
  const api = new SetupApi("", async (input, init = {}) => {
    const path = String(input);
    calls.push({ path, init });
    if (path === "/setup-api/restore/preview") return new Response(JSON.stringify(copy));
    if (path === "/setup-api/recovery/stage")
      return (
        stage(attempts++) ??
        new Response(JSON.stringify({ stagedId: stagedIds[stages++] }), { status: 200 })
      );
    if (path === "/setup-api/recovery/stage/discard")
      return discard() ?? new Response(JSON.stringify({ discarded: true }));
    return (
      preparation(JSON.parse(init.body as string).source.stagedId) ??
      new Response(JSON.stringify({ id: "challenge" }))
    );
  });
  const { el } = await mountWidget<SetupRecoveryCopy>("setup-recovery-copy", { api });
  el.file = driveChoice(DRIVE_BACKUP);
  el.masterKey = "archive-key";
  await el.updateComplete;
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=preview]")!.click();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("setup-recovery-allocation")).not.toBeNull(),
  );
  const prepare = () =>
    el.shadowRoot!.querySelector<SetupRecoveryAllocation>("setup-recovery-allocation")!.prepare!;
  return { el, calls, prepare };
}
const at = (calls: { path: string; init: RequestInit }[], path: string) =>
  calls.filter((call) => call.path === path);

it("stages the backup once and sends every clock and selection request as small JSON", async () => {
  const { calls, prepare } = await mounted();
  await prepare()(request());
  await prepare()({ ...request(), proposal: { action: "compare-clocks", browser: {} } });
  await prepare()({ ...request(), proposal: { action: "select", comparisonId: "c" } });
  const staged = at(calls, "/setup-api/recovery/stage");
  expect(staged).toHaveLength(1);
  const body = JSON.parse(staged[0]!.init.body as string);
  expect(body.request).toEqual({
    eventId: "event-1",
    source: { kind: "archive", masterKey: "archive-key" },
  });
  expect(body.file).toEqual(driveChoice(DRIVE_BACKUP));
  const preparations = at(calls, "/setup-api/recovery/preparation");
  expect(preparations).toHaveLength(3);
  for (const { init } of preparations) {
    expect(typeof init.body).toBe("string");
    expect(new Blob([init.body as string]).size).toBeLessThan(2048);
    expect(JSON.parse(init.body as string).source).toEqual({
      kind: "staged",
      stagedId: stagedIds[0],
    });
  }
});

it("discards the staged copy when the chosen file changes, and stages the new one", async () => {
  const { el, calls, prepare } = await mounted();
  await prepare()(request());
  el.file = driveChoice(OLDER_DRIVE_BACKUP);
  await el.updateComplete;
  await vi.waitFor(() => expect(at(calls, "/setup-api/recovery/stage/discard")).toHaveLength(1));
  expect(
    JSON.parse(at(calls, "/setup-api/recovery/stage/discard")[0]!.init.body as string),
  ).toEqual({ stagedId: stagedIds[0] });
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=preview]")!.click();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("setup-recovery-allocation")).not.toBeNull(),
  );
  await prepare()(request("event-2"));
  expect(at(calls, "/setup-api/recovery/stage")).toHaveLength(2);
  expect(
    JSON.parse(at(calls, "/setup-api/recovery/preparation")[1]!.init.body as string).source,
  ).toEqual({ kind: "staged", stagedId: stagedIds[1] });
});

it("keeps the review and the staged copy when the same file is named again as a new object", async () => {
  const { el, calls, prepare } = await mounted();
  await prepare()(request());
  el.file = driveChoice(DRIVE_BACKUP);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("setup-recovery-allocation")).not.toBeNull();
  await prepare()({ ...request(), proposal: { action: "select", comparisonId: "c" } });
  expect(at(calls, "/setup-api/recovery/stage")).toHaveLength(1);
  expect(at(calls, "/setup-api/recovery/stage/discard")).toHaveLength(0);
});

it.each(["en-GB", "es-ES"])(
  "shows the selected backup's date through the shared formatter (%s)",
  async (locale) => {
    setLocale(locale);
    const { el } = await mounted();
    const time = el.shadowRoot!.querySelector("[data-test=selected-copy] dl time")!;
    expect(time.getAttribute("datetime")).toBe(copy.createdAt);
    expect(time.textContent!.trim()).toBe(localTime(copy.createdAt, "absolute"));
    expect(time.textContent).not.toContain(copy.createdAt);
  },
);

it("shows a backup date the formatter cannot read as the box sent it", async () => {
  const api = new SetupApi("", async () => Response.json({ ...copy, createdAt: "not a date" }));
  const { el } = await mountWidget<SetupRecoveryCopy>("setup-recovery-copy", { api });
  sources.file(el);
  await el.updateComplete;
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=preview]")!.click();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-test=selected-copy]")).not.toBeNull(),
  );
  const date = [...el.shadowRoot!.querySelectorAll("[data-test=selected-copy] dt")].find(
    (term) => term.textContent!.trim() === t("restore.preview_date"),
  )!.nextElementSibling!;
  expect(date.textContent!.trim()).toBe("not a date");
  expect(date.querySelector("time")).toBeNull();
});

it("draws Review backup as an outlined button on its own, never in a button row", async () => {
  const { el } = await mounted();
  const review = el.shadowRoot!.querySelector("[data-test=preview]")!;
  expect(review.getAttribute("variant")).toBe("secondary");
  expect(review.closest("wt-form-actions")).toBeNull();
  expect(el.shadowRoot!.querySelector("wt-form-actions")).toBeNull();
  const panel = el.shadowRoot!.querySelector("[data-test=selected-copy]")!;
  expect(review.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it("changing only the drive of the chosen file discards the review", async () => {
  const { el } = await mounted();
  el.file = { ...driveChoice(DRIVE_BACKUP), drive: "sdc1" };
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("setup-recovery-allocation")).toBeNull();
});

it.each([
  [{ code: "setup.request_invalid", params: { field: "file" } }, undefined],
  [{ code: "restore.drive_file_unreadable" }, "shell.restore.drive_file_unreadable"],
] as const)("names the file for a refused drive file %o at Review", async (refusal, words) => {
  const api = new SetupApi("", async () => Response.json({ error: refusal }, { status: 409 }));
  const { el } = await mountWidget<SetupRecoveryCopy>("setup-recovery-copy", { api });
  const fields: unknown[] = [];
  el.addEventListener("preview-refusal", (event) =>
    fields.push((event as CustomEvent<{ field?: string }>).detail.field),
  );
  el.file = driveChoice(DRIVE_BACKUP);
  el.masterKey = "key";
  await el.updateComplete;
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=preview]")!.click();
  // The page draws a file refusal under its file row; only words that differ show here too.
  await expect.poll(() => fields.at(-1)).toBe("file");
  await el.updateComplete;
  expect(reviewRefusalOf(el)).toBe(words === undefined ? "" : t(words));
});

it("stages again after a refused staging request", async () => {
  const { calls, prepare } = await mounted((attempt) =>
    attempt === 0
      ? new Response(JSON.stringify({ error: { code: "setup.restore_failed" } }), { status: 500 })
      : undefined,
  );
  await expect(prepare()(request())).rejects.toMatchObject({ code: "setup.restore_failed" });
  await prepare()(request());
  expect(at(calls, "/setup-api/recovery/stage")).toHaveLength(2);
  expect(at(calls, "/setup-api/recovery/preparation")).toHaveLength(1);
});

const refusedStaged = (code: string, params = {}, status = 409) =>
  new Response(JSON.stringify({ error: { code, params } }), { status });
const sentIds = (calls: { path: string; init: RequestInit }[]) =>
  at(calls, "/setup-api/recovery/preparation").map(
    ({ init }) => JSON.parse(init.body as string).source.stagedId as string,
  );

it("stages again under the same restore event when the box no longer holds the staged copy", async () => {
  const lost = new Set<string>();
  const { calls, prepare } = await mounted(undefined, (stagedId) =>
    lost.has(stagedId) ? refusedStaged("restore.staged_copy_missing") : undefined,
  );
  await prepare()(request());
  lost.add(stagedIds[0]!);
  await expect(prepare()(request())).resolves.toEqual({ id: "challenge" });
  await prepare()(request());
  const staged = at(calls, "/setup-api/recovery/stage");
  expect(staged).toHaveLength(2);
  expect(JSON.parse(staged[1]!.init.body as string).request.eventId).toBe("event-1");
  expect(sentIds(calls)).toEqual([stagedIds[0], stagedIds[0], stagedIds[1], stagedIds[1]]);
  expect(at(calls, "/setup-api/recovery/stage/discard")).toHaveLength(0);
});

it("stops, without staging again, once another restore page's staged copy replaced its copy", async () => {
  const replaced = new Set<string>();
  const { calls, prepare } = await mounted(undefined, (stagedId) =>
    replaced.has(stagedId)
      ? refusedStaged("setup.request_invalid", { field: "stagedId" }, 400)
      : undefined,
  );
  await prepare()(request());
  replaced.add(stagedIds[0]!);
  await expect(prepare()(request())).rejects.toMatchObject({ code: "setup.request_invalid" });
  await expect(prepare()(request())).rejects.toMatchObject({ code: "setup.request_invalid" });
  expect(at(calls, "/setup-api/recovery/stage")).toHaveLength(1);
});

it("asks once more at most when the copy it staged again is missing too", async () => {
  const { calls, prepare } = await mounted(undefined, () =>
    refusedStaged("restore.staged_copy_missing"),
  );
  await expect(prepare()(request())).rejects.toMatchObject({
    code: "restore.staged_copy_missing",
  });
  expect(at(calls, "/setup-api/recovery/stage")).toHaveLength(2);
  expect(sentIds(calls)).toEqual([stagedIds[0], stagedIds[1]]);
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
const changed = { message: "Selected recovery copy changed" };
const discarded = (calls: { path: string; init: RequestInit }[]) =>
  at(calls, "/setup-api/recovery/stage/discard").map(
    ({ init }) => (JSON.parse(init.body as string) as { stagedId: string }).stagedId,
  );

it("sends nothing once the chosen copy has changed before a clock request", async () => {
  const { el, calls, prepare } = await mounted();
  const send = prepare();
  el.masterKey = "another-key";
  await el.updateComplete;
  await expect(send(request())).rejects.toMatchObject(changed);
  expect(at(calls, "/setup-api/recovery/stage")).toHaveLength(0);
  expect(at(calls, "/setup-api/recovery/preparation")).toHaveLength(0);
});

it("sends no clock request for a copy whose staging finished after the choice changed, and removes it from the box", async () => {
  const upload = deferred<Response>();
  const { el, calls, prepare } = await mounted(() => upload.promise);
  const pending = prepare()(request());
  await vi.waitFor(() => expect(at(calls, "/setup-api/recovery/stage")).toHaveLength(1));
  el.masterKey = "another-key";
  await el.updateComplete;
  upload.resolve(new Response(JSON.stringify({ stagedId: stagedIds[0] })));
  await expect(pending).rejects.toMatchObject(changed);
  expect(at(calls, "/setup-api/recovery/preparation")).toHaveLength(0);
  await vi.waitFor(() => expect(discarded(calls)).toEqual([stagedIds[0]]));
});

it("drops a clock answer that arrives after the choice changed, and removes the copy from the box", async () => {
  const answer = deferred<Response>();
  const { el, calls, prepare } = await mounted(undefined, () => answer.promise);
  const pending = prepare()(request());
  await vi.waitFor(() => expect(at(calls, "/setup-api/recovery/preparation")).toHaveLength(1));
  el.masterKey = "another-key";
  await el.updateComplete;
  answer.resolve(new Response(JSON.stringify({ id: "challenge" })));
  await expect(pending).rejects.toMatchObject(changed);
  await vi.waitFor(() => expect(discarded(calls)).toEqual([stagedIds[0]]));
});

it("asks the box to remove nothing when a staging request abandoned by a changed choice is refused", async () => {
  const upload = deferred<Response>();
  const unhandled: unknown[] = [];
  const record = (event: PromiseRejectionEvent) => unhandled.push(event.reason);
  window.addEventListener("unhandledrejection", record);
  try {
    const { el, calls, prepare } = await mounted(() => upload.promise);
    const pending = prepare()(request());
    await vi.waitFor(() => expect(at(calls, "/setup-api/recovery/stage")).toHaveLength(1));
    el.masterKey = "another-key";
    await el.updateComplete;
    upload.resolve(refusedStaged("setup.restore_failed", {}, 500));
    await expect(pending).rejects.toMatchObject({ code: "setup.restore_failed" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(discarded(calls)).toEqual([]);
    expect(unhandled).toEqual([]);
  } finally {
    window.removeEventListener("unhandledrejection", record);
  }
});

it("carries on with the new file when the box refuses to remove the old copy", async () => {
  const unhandled: unknown[] = [];
  const record = (event: PromiseRejectionEvent) => unhandled.push(event.reason);
  window.addEventListener("unhandledrejection", record);
  try {
    const { el, calls, prepare } = await mounted(undefined, undefined, () =>
      refusedStaged("setup.restore_failed", {}, 500),
    );
    await prepare()(request());
    el.file = driveChoice(OLDER_DRIVE_BACKUP);
    await el.updateComplete;
    await vi.waitFor(() => expect(discarded(calls)).toEqual([stagedIds[0]]));
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=preview]")!.click();
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("setup-recovery-allocation")).not.toBeNull(),
    );
    await expect(prepare()(request("event-2"))).resolves.toEqual({ id: "challenge" });
    expect(sentIds(calls)).toEqual([stagedIds[0], stagedIds[1]]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(unhandled).toEqual([]);
  } finally {
    window.removeEventListener("unhandledrejection", record);
  }
});

it("still removes a newer event's copy when an older event's copy is reported missing", async () => {
  const lost = deferred<Response>();
  const { calls, prepare } = await mounted(undefined, (stagedId) =>
    stagedId === stagedIds[0] && sentIds(calls).length === 1 ? lost.promise : undefined,
  );
  const older = prepare()(request("event-1"));
  await vi.waitFor(() => expect(sentIds(calls)).toEqual([stagedIds[0]]));
  await expect(prepare()(request("event-2"))).resolves.toEqual({ id: "challenge" });
  lost.resolve(refusedStaged("restore.staged_copy_missing"));
  await expect(older).resolves.toEqual({ id: "challenge" });
  expect(sentIds(calls)).toEqual([stagedIds[0], stagedIds[1], stagedIds[2]]);
  await vi.waitFor(() => expect(discarded(calls)).toEqual([stagedIds[0], stagedIds[1]]));
});

it("keeps a newer event's copy when an older event's staging request is refused after it", async () => {
  const upload = deferred<Response>();
  const { calls, prepare } = await mounted((call) => (call === 0 ? upload.promise : undefined));
  const older = prepare()(request("event-1"));
  await vi.waitFor(() => expect(at(calls, "/setup-api/recovery/stage")).toHaveLength(1));
  const newer = prepare()(request("event-2"));
  upload.resolve(refusedStaged("setup.restore_failed", {}, 500));
  await expect(older).rejects.toMatchObject({ code: "setup.restore_failed" });
  await expect(newer).resolves.toEqual({ id: "challenge" });
  await prepare()(request("event-2"));
  expect(at(calls, "/setup-api/recovery/stage")).toHaveLength(2);
  expect(sentIds(calls)).toEqual([stagedIds[0], stagedIds[0]]);
});

it("drops a bucket copy's clock answer that arrives after the folder changed", async () => {
  const answer = deferred<Response>();
  const sent: string[] = [];
  const api = new SetupApi("", async (input) => {
    const path = String(input);
    sent.push(path);
    if (path === "/setup-api/restore-bucket/preview") return new Response(JSON.stringify(copy));
    return answer.promise;
  });
  const { el } = await mountWidget<SetupRecoveryCopy>("setup-recovery-copy", {
    api,
    bucket: REVIEWED_BUCKET.bucket,
    masterKey: REVIEWED_BUCKET.masterKey,
  });
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=preview]")!.click();
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("setup-recovery-allocation")).not.toBeNull(),
  );
  const pending = el.shadowRoot!.querySelector<SetupRecoveryAllocation>(
    "setup-recovery-allocation",
  )!.prepare!(request());
  await vi.waitFor(() => expect(sent).toContain("/setup-api/recovery/preparation"));
  el.bucket = { ...REVIEWED_BUCKET.bucket, prefix: "another-folder" };
  await el.updateComplete;
  answer.resolve(new Response(JSON.stringify({ id: "challenge" })));
  await expect(pending).rejects.toMatchObject(changed);
  expect(sent).not.toContain("/setup-api/recovery/stage");
});

it("Edit these details from the restore page goes back to choosing the backup and sends nothing", async () => {
  const { el, calls } = await mounted();
  const sent = calls.length;
  el.shadowRoot!.querySelector("setup-recovery-allocation")!.dispatchEvent(
    new CustomEvent("recovery-edit-details", { bubbles: true, composed: true }),
  );
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-test=selected-copy]")).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-test=preview]")).not.toBeNull();
  expect(calls).toHaveLength(sent);
});
it.each([
  [{ code: "setup.request_invalid", params: { field: "file" } }, undefined],
  [{ code: "restore.drive_file_unreadable", params: {} }, "shell.restore.drive_file_unreadable"],
] as const)(
  "names the file for a drive file %o refused while it is copied, and clears it on retry",
  async ({ code, params }, words) => {
    const { el, prepare } = await mounted((attempt) =>
      attempt === 0 ? refusedStaged(code, params) : undefined,
    );
    const fields: unknown[] = [];
    el.addEventListener("preview-refusal", (event) =>
      fields.push((event as CustomEvent<{ field?: string }>).detail.field),
    );
    await expect(prepare()(request())).rejects.toMatchObject({ code });
    await el.updateComplete;
    expect(preparationRefusalOf(el)).toBe(words === undefined ? "" : t(words));
    expect(reviewRefusalOf(el)).toBe("");
    expect(fields).toEqual(["file"]);
    await prepare()(request());
    await el.updateComplete;
    expect(preparationRefusalOf(el)).toBe("");
    expect(fields).toEqual(["file", undefined]);
  },
);

it("explains an interrupted staging request and clears the message after retry", async () => {
  const { el, prepare } = await mounted((attempt) =>
    attempt === 0 ? new Response("Request Timeout", { status: 408 }) : undefined,
  );
  await expect(prepare()(request())).rejects.toMatchObject({
    code: "restore.connection_interrupted",
  });
  await el.updateComplete;
  expect(preparationRefusalOf(el)).toBe(t("shell.restore.connection_interrupted"));
  expect(reviewRefusalOf(el)).toBe("");
  await prepare()(request());
  await el.updateComplete;
  expect(preparationRefusalOf(el)).toBe("");
});

it("draws a timed-out preparation request's message directly under the review panel", async () => {
  const { el, prepare } = await mounted(() => new Response("Request Timeout", { status: 408 }));
  await expect(prepare()(request())).rejects.toMatchObject({
    code: "restore.connection_interrupted",
  });
  await el.updateComplete;
  const root = el.shadowRoot!;
  const panel = root.querySelector("[data-test=selected-copy]")!.getBoundingClientRect();
  const lines = [...root.querySelectorAll(".form-message[data-error]")].filter(
    (line) => line.textContent!.trim() !== "",
  );
  expect(lines.map((line) => line.textContent!.trim())).toEqual([
    t("shell.restore.connection_interrupted"),
  ]);
  const line = lines[0]!.getBoundingClientRect();
  expect(line.height).toBeGreaterThan(0);
  expect(line.top).toBeGreaterThan(panel.bottom);
  expect(line.top - panel.bottom).toBeLessThan(40);
});

it("draws Review backup's own refusal directly above the button, with no panel under it", async () => {
  const api = new SetupApi("", async () =>
    Response.json({ error: { code: "restore.connection_interrupted" } }, { status: 409 }),
  );
  const { el } = await mountWidget<SetupRecoveryCopy>("setup-recovery-copy", { api });
  el.file = driveChoice(DRIVE_BACKUP);
  el.masterKey = "key";
  await el.updateComplete;
  const review = el.shadowRoot!.querySelector<HTMLElement>("[data-test=preview]")!;
  review.click();
  await expect.poll(() => reviewRefusalOf(el)).toBe(t("shell.restore.connection_interrupted"));
  const line = review.previousElementSibling!.getBoundingClientRect();
  expect(line.height).toBeGreaterThan(0);
  expect(line.bottom).toBeLessThanOrEqual(review.getBoundingClientRect().top);
  expect(el.shadowRoot!.querySelector("[data-test=selected-copy]")).toBeNull();
});

it.each(["invalid", "unsupported"])(
  "explains a %s manifest before offering recovery",
  async (reason) => {
    const api = new SetupApi("", async () =>
      Response.json(
        { error: { code: "restore.manifest_invalid", params: { reason } } },
        { status: 422 },
      ),
    );
    const { el } = await mountWidget<SetupRecoveryCopy>("setup-recovery-copy", { api });
    el.file = driveChoice(DRIVE_BACKUP);
    el.masterKey = "key";
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=preview]")!.click();
    await expect
      .poll(() => reviewRefusalOf(el))
      .toBe(
        reason === "unsupported"
          ? "This backup uses an unsupported format."
          : "The backup manifest is damaged or incomplete.",
      );
    expect(el.shadowRoot!.querySelector("setup-recovery-allocation")).toBeNull();
  },
);

it.each([
  [
    "file",
    "en-GB",
    "restore.schema_too_new",
    (el: SetupRecoveryCopy) => {
      el.file = driveChoice(DRIVE_BACKUP);
      el.masterKey = "key";
    },
    "This backup file was made by a different version of Waitron. This box's version cannot restore it.",
  ],
  [
    "file",
    "en-GB",
    "provisioning.database_ahead",
    (el: SetupRecoveryCopy) => {
      el.file = driveChoice(DRIVE_BACKUP);
      el.masterKey = "key";
    },
    "This backup file was made by a different version of Waitron. This box's version cannot restore it.",
  ],
  [
    "bucket",
    "es-ES",
    "provisioning.database_ahead",
    (el: SetupRecoveryCopy) => {
      el.bucket = REVIEWED_BUCKET.bucket;
      el.masterKey = REVIEWED_BUCKET.masterKey;
    },
    t("shell.bucket.other_version", "es-ES"),
  ],
  [
    "Cloud",
    "en-GB",
    "provisioning.database_ahead",
    (el: SetupRecoveryCopy) => {
      el.cloudPointId = "point";
      el.masterKey = REVIEWED_BUCKET.masterKey;
    },
    "The snapshot was made by a different version of Waitron. This box's version cannot restore it.",
  ],
])(
  "says a %s copy is from another Waitron version (%s) when its review is refused %s",
  async (_, locale, code, choose, words) => {
    setLocale(locale);
    const api = new SetupApi("", async () =>
      Response.json({ error: { code, params: {} } }, { status: 409 }),
    );
    const { el } = await mountWidget<SetupRecoveryCopy>("setup-recovery-copy", { api });
    choose(el);
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=preview]")!.click();
    await expect.poll(() => reviewRefusalOf(el)).toBe(words);
    expect(el.shadowRoot!.querySelector("setup-recovery-allocation")).toBeNull();
  },
);

const sources = {
  file: (el: SetupRecoveryCopy) => {
    el.file = driveChoice(DRIVE_BACKUP);
    el.masterKey = "key";
  },
  bucket: (el: SetupRecoveryCopy) => {
    el.bucket = REVIEWED_BUCKET.bucket;
    el.masterKey = REVIEWED_BUCKET.masterKey;
  },
  Cloud: (el: SetupRecoveryCopy) => {
    el.cloudPointId = "point";
    el.masterKey = REVIEWED_BUCKET.masterKey;
  },
};
it.each([
  ["file", "backup.archive_invalid", "file", ""],
  ["bucket", "backup.archive_invalid", "file", "The backup file was not accepted."],
  ["Cloud", "backup.archive_invalid", "file", "The backup file was not accepted."],
  ["file", "promotion.break_glass_invalid", "masterKey", ""],
  ["bucket", "promotion.break_glass_invalid", "masterKey", ""],
  ["Cloud", "promotion.break_glass_invalid", "masterKey", ""],
] as const)(
  "a %s copy refused %s at Review names the %s field, drawing only what its page does not",
  async (source, code, field, line) => {
    const api = new SetupApi("", async () =>
      Response.json({ error: { code, params: {} } }, { status: 422 }),
    );
    const { el } = await mountWidget<SetupRecoveryCopy>("setup-recovery-copy", { api });
    const fields: unknown[] = [];
    el.addEventListener("preview-refusal", (event) =>
      fields.push((event as CustomEvent<{ field?: string }>).detail.field),
    );
    sources[source](el);
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=preview]")!.click();
    await expect.poll(() => fields.at(-1)).toBe(field);
    await el.updateComplete;
    expect(reviewRefusalOf(el)).toBe(line);
  },
);

it("a Cloud review refused for its environment shows Cloud's sentence", async () => {
  const api = new SetupApi("", async () =>
    Response.json(
      {
        error: {
          code: "restore.environment_mismatch",
          params: { backup: "production", target: "preproduction" },
        },
      },
      { status: 409 },
    ),
  );
  const { el } = await mountWidget<SetupRecoveryCopy>("setup-recovery-copy", { api });
  el.cloudPointId = "point";
  el.masterKey = REVIEWED_BUCKET.masterKey;
  await el.updateComplete;
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=preview]")!.click();
  await expect
    .poll(() => reviewRefusalOf(el))
    .toBe(
      "This snapshot is not from a preparation or demo venue, and Cloud recovery restores only those.",
    );
});

it.each([
  ["bucket", "2026-10-02T09:30:00.000Z", true],
  ["bucket", undefined, false],
  ["bucket", "", false],
  ["Cloud", undefined, true],
] as const)(
  "a %s copy last written at %s says what will be missing only beside the date of its last sale",
  async (source, locationWrittenAt, shown) => {
    const api = new SetupApi("", async () =>
      Response.json({ ...copy, ...(locationWrittenAt === undefined ? {} : { locationWrittenAt }) }),
    );
    const { el } = await mountWidget<SetupRecoveryCopy>("setup-recovery-copy", { api });
    sources[source](el);
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=preview]")!.click();
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=selected-copy]")).not.toBeNull(),
    );
    const panel = el.shadowRoot!.querySelector("[data-test=selected-copy]")!;
    expect(panel.querySelector("dl time")!.getAttribute("datetime")).toBe(
      locationWrittenAt || copy.createdAt,
    );
    expect(panel.textContent!.includes("Sales and changes made after this will be missing.")).toBe(
      shown,
    );
  },
);
