import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { WtButton, WtDialog } from "@waitron/ui";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { setLocale } from "../i18n/t.js";
import { en, es, type StringKey } from "../i18n/strings.js";
import type { DashboardApi } from "../api/client.js";
import type { BackupLoadFailure, BackupSettingsEvidence } from "../api/backup-api.js";
import {
  apiAnswering,
  deferred,
  evidence,
  failure,
} from "../testing/backup-settings-evidence-fixture.js";
import type { BackupSettingsEvidenceDialog } from "./backup-settings-evidence.js";

const modules = import.meta.glob<typeof import("./backup-settings-evidence.js")>(
  "./backup-settings-evidence.ts",
);
beforeEach(() => vi.setSystemTime(new Date("2026-11-03T12:00:00Z")));
afterEach(() => {
  vi.useRealTimers();
  cleanupWidgets();
  vi.restoreAllMocks();
  setLocale("en-GB");
});

type Menu = Record<StringKey, string>;
type Api = Pick<DashboardApi, "getBackupSettingsEvidence">;

function words(menu: Menu, key: StringKey, values: Record<string, string> = {}) {
  return menu[key].replace(/\{(\w+)\}/g, (whole, name: string) => values[name] ?? whole);
}
async function mount(api: Api, locale = "en-GB") {
  setLocale(locale);
  const load = modules["./backup-settings-evidence.ts"];
  expect(load, "evidence dialog exists").toBeTypeOf("function");
  await load!();
  const { el } = await mountWidget<BackupSettingsEvidenceDialog>(
    "dashboard-backup-settings-evidence",
    { api: api as DashboardApi, open: true },
  );
  return el;
}
const q = (el: HTMLElement, selector: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(selector);
const qa = (el: HTMLElement, selector: string) => [
  ...el.shadowRoot!.querySelectorAll<HTMLElement>(selector),
];
const text = (el: HTMLElement | null) => el?.textContent?.replace(/\s+/g, " ").trim() ?? "";
const button = (el: HTMLElement, name: string) => q(el, `[data-test=${name}]`) as WtButton | null;

const CAUSES: {
  name: string;
  failure: Pick<BackupLoadFailure, "code" | "detail"> & Partial<BackupLoadFailure>;
  boxKeyNumbers?: BackupSettingsEvidence["boxKeyNumbers"];
  expected: (c: Menu) => string;
}[] = [
  {
    name: "an unknown key number, one box key",
    failure: { code: "credentials.key_version_unknown", detail: { keyVersion: 7 } },
    boxKeyNumbers: { current: 3 },
    expected: (c) => words(c, "backup_evidence.cause.key_version_unknown", { n: "7", m: "3" }),
  },
  {
    name: "an unknown key number, two box keys",
    failure: { code: "credentials.key_version_unknown", detail: { keyVersion: 7 } },
    boxKeyNumbers: { current: 3, previous: 2 },
    expected: (c) =>
      words(c, "backup_evidence.cause.key_version_unknown_two", { n: "7", m: "3", p: "2" }),
  },
  {
    name: "a key that does not open the record",
    failure: { code: "credentials.decrypt_failed", detail: null, recordDigest: "digest-a" },
    expected: (c) => words(c, "backup_evidence.cause.decrypt_failed", { n: "2" }),
  },
  {
    name: "a key that does not open a record since rewritten",
    failure: { code: "credentials.decrypt_failed", detail: null, recordDigest: "digest-old" },
    expected: (c) => words(c, "backup_evidence.cause.decrypt_failed_plain"),
  },
  {
    name: "a malformed payload",
    failure: { code: "credentials.malformed_payload", detail: null },
    expected: (c) => words(c, "backup_evidence.cause.malformed"),
  },
  {
    name: "an unusable credential",
    failure: { code: "credentials.unusable", detail: null },
    expected: (c) => words(c, "backup_evidence.cause.malformed"),
  },
  {
    name: "settings whose schedule is invalid",
    failure: { code: "backup.archive_settings_invalid", detail: { reason: "schedule" } },
    expected: (c) =>
      words(c, "backup_evidence.cause.settings_invalid", {
        part: c["backup_evidence.part.schedule"],
      }),
  },
  {
    name: "settings invalid for no named reason",
    failure: { code: "backup.archive_settings_invalid", detail: null },
    expected: (c) =>
      words(c, "backup_evidence.cause.settings_invalid", {
        part: c["backup_evidence.part.contents"],
      }),
  },
  {
    name: "a missing recovery key",
    failure: { code: "backup.recovery_key_missing", detail: null },
    expected: (c) => words(c, "backup_evidence.cause.recovery_key_missing"),
  },
  {
    name: "a short recovery key",
    failure: { code: "backup.recovery_key_too_short", detail: { min: 20 } },
    expected: (c) => words(c, "backup_evidence.cause.recovery_key_too_short", { min: "20" }),
  },
  {
    name: "the unknown code",
    failure: { code: "unknown", detail: null },
    expected: (c) => words(c, "backup_evidence.cause.unknown", { code: "unknown" }),
  },
  {
    name: "any other code",
    failure: { code: "backup.something_new", detail: null },
    expected: (c) => words(c, "backup_evidence.cause.unknown", { code: "backup.something_new" }),
  },
];

for (const [locale, menu] of [
  ["en-GB", en],
  ["es-ES", es],
] as const)
  for (const cause of CAUSES)
    it(`words ${cause.name} from the strings file (${locale})`, async () => {
      const el = await mount(
        apiAnswering(async () =>
          evidence({
            failures: [failure(cause.failure)],
            ...(cause.boxKeyNumbers ? { boxKeyNumbers: cause.boxKeyNumbers } : {}),
          }),
        ),
        locale,
      );
      await expect.poll(() => text(q(el, "[data-test=failure-cause]"))).not.toBe("");
      expect(text(q(el, "[data-test=failure-cause]"))).toBe(cause.expected(menu));
      expect(el.shadowRoot!.querySelector<WtDialog>("wt-dialog")!.heading).toBe(
        menu["backup_evidence.heading"],
      );
    });

it("reads once on open, as an ordinary request, and lists each failure newest first", async () => {
  const api = apiAnswering(async () =>
    evidence({
      failures: [
        failure({ at: "2026-10-29T10:00:00.000Z", code: "credentials.malformed_payload" }),
        failure({ at: "2026-10-29T08:00:00.000Z", code: "backup.recovery_key_missing" }),
      ],
    }),
  );
  const el = await mount(api);
  await expect.poll(() => qa(el, "[data-test=failure-cause]").length).toBe(2);
  expect(api.getBackupSettingsEvidence).toHaveBeenCalledTimes(1);
  expect(api.getBackupSettingsEvidence).toHaveBeenCalledWith();
  expect(qa(el, "[data-test=failure-cause]").map(text)).toEqual([
    words(en, "backup_evidence.cause.malformed"),
    words(en, "backup_evidence.cause.recovery_key_missing"),
  ]);
});

it("says a failure happened again after a rewrite when two failures' records differ", async () => {
  const el = await mount(
    apiAnswering(async () =>
      evidence({
        failures: [
          failure({ recordDigest: "digest-b", recordWrittenAt: "2026-10-29T09:30:00.000Z" }),
          failure({ recordDigest: "digest-a", recordWrittenAt: "2026-10-29T07:00:00.000Z" }),
          failure({ recordDigest: "digest-a", recordWrittenAt: "2026-10-29T07:00:00.000Z" }),
        ],
      }),
    ),
  );
  await expect.poll(() => qa(el, "[data-test=failure]").length).toBe(3);
  const [newest, middle, oldest] = qa(el, "[data-test=failure]");
  expect(text(newest!.querySelector<HTMLElement>("[data-test=failure-again]"))).toBe(
    words(en, "backup_evidence.again_rewritten", {
      time: "29 Oct 09:30",
    }),
  );
  expect(middle!.querySelector("[data-test=failure-again]")).toBeNull();
  expect(oldest!.querySelector("[data-test=failure-again]")).toBeNull();
});

it.each([
  ["en-GB", 2, en, "backup_evidence.written", ": Today 09:00,"],
  ["en-GB", null, en, "backup_evidence.written_then", "(Today 09:00)."],
  ["es-ES", 2, es, "backup_evidence.written", ": Hoy 09:00,"],
  ["es-ES", null, es, "backup_evidence.written_then", "(Hoy 09:00)."],
] as const)(
  "says the record was rewritten ahead of its facts (%s, key %s)",
  async (locale, keyVersion, menu, writtenKey, dateInSentence) => {
    vi.setSystemTime(new Date("2026-10-29T12:00:00Z"));
    const writtenAt = "2026-10-29T09:00:00.000Z";
    const el = await mount(
      apiAnswering(async () =>
        evidence({
          rewrittenSinceLastFailure: true,
          record: { keyVersion, writtenAt, digest: "digest-a" },
          ...(keyVersion === null ? { now: READABLE } : {}),
        }),
      ),
      locale,
    );
    await expect.poll(() => text(q(el, "[data-test=record-changed]"))).not.toBe("");
    expect(text(q(el, "[data-test=record-changed]"))).toBe(
      words(menu, "backup_evidence.rewritten"),
    );
    const now = q(el, "[data-test=record-now]")!;
    expect(now.firstElementChild?.getAttribute("data-test")).toBe("record-changed");
    const sentence = text(now.children[1] as HTMLElement);
    expect(sentence).toBe(
      words(menu, writtenKey, { time: locale === "en-GB" ? "Today 09:00" : "Hoy 09:00", n: "2" }),
    );
    expect(sentence).toContain(dateInSentence);
  },
);

it("says a deleted record is no longer the record that failed, not that it was rewritten", async () => {
  const el = await mount(
    apiAnswering(async () =>
      evidence({ rewrittenSinceLastFailure: true, record: null, now: { state: "absent" } }),
    ),
  );
  await expect.poll(() => text(q(el, "[data-test=record-changed]"))).not.toBe("");
  expect(text(q(el, "[data-test=record-changed]"))).toBe(words(en, "backup_evidence.removed"));
  expect(text(q(el, "[data-test=record-now]"))).toContain(words(en, "backup_evidence.absent"));
});

it("shows a readable record's destinations, the folder's look and the bucket's access key ID", async () => {
  const el = await mount(
    apiAnswering(async () =>
      evidence({
        now: {
          state: "readable",
          destinations: [
            { kind: "folder", dir: "/mnt/usb", look: "missing" },
            {
              kind: "bucket",
              endpoint: "https://s3.example.test",
              region: "eu-west-1",
              bucket: "venue-backups",
              accessKeyId: "AKIAEXAMPLE",
              archiveFolder: "archives/venue-1",
            },
          ],
        },
      }),
    ),
  );
  await expect.poll(() => qa(el, "[data-test=destination]").length).toBe(2);
  const [folder, bucket] = qa(el, "[data-test=destination]").map(text);
  expect(folder).toContain("/mnt/usb");
  expect(folder).toContain(en["backup_evidence.look.missing"]);
  for (const value of [
    "https://s3.example.test",
    "eu-west-1",
    "venue-backups",
    "AKIAEXAMPLE",
    "archives/venue-1",
  ])
    expect(bucket).toContain(value);
});

it("says an unreadable record's destinations cannot be told, and shows none", async () => {
  const el = await mount(apiAnswering(async () => evidence()));
  await expect.poll(() => text(q(el, "[data-test=record-now]"))).not.toBe("");
  expect(text(q(el, "[data-test=record-now]"))).toContain(words(en, "backup_evidence.cannot_tell"));
  expect(qa(el, "[data-test=destination]")).toEqual([]);
});

const READABLE: BackupSettingsEvidence["now"] = {
  state: "readable",
  destinations: [{ kind: "folder", dir: "/mnt/usb", look: "folder" }],
};
it("words a record that does not open now with the saved record's key number", async () => {
  const el = await mount(
    apiAnswering(async () =>
      evidence({
        record: { keyVersion: 5, writtenAt: "2026-10-29T09:00:00.000Z", digest: "digest-z" },
        boxKeyNumbers: { current: 5 },
      }),
    ),
  );
  await expect.poll(() => text(q(el, "[data-test=now-cause]"))).not.toBe("");
  expect(text(q(el, "[data-test=now-cause]"))).toBe(
    words(en, "backup_evidence.cause.decrypt_failed", { n: "5" }),
  );
});

const READS_NOW_CASES: [string, Partial<BackupSettingsEvidence>, boolean][] = [
  ["a readable record and a usable key", { now: READABLE }, true],
  ["a short key", { now: READABLE, recoveryKey: { held: true, tooShort: true } }, false],
  ["no key", { now: READABLE, recoveryKey: { held: false, tooShort: false } }, false],
  ["an unreadable record", {}, false],
  ["no record", { now: { state: "absent" }, record: null }, false],
  ["no failure recorded", { now: READABLE, failures: [], latestLoadFailed: false }, false],
  [
    "a clean load after the last failure",
    { now: READABLE, lastCleanLoadAt: "2026-10-29T10:30:00.000Z", latestLoadFailed: false },
    false,
  ],
  [
    "a failure after the last clean load",
    { now: READABLE, lastCleanLoadAt: "2026-10-29T09:30:00.000Z", latestLoadFailed: true },
    true,
  ],
  [
    "a clean load after the last failure, stamped before it by a clock that moved back",
    { now: READABLE, lastCleanLoadAt: "2026-10-29T09:30:00.000Z", latestLoadFailed: false },
    false,
  ],
  [
    "a failure after the last clean load, stamped before it by a clock that moved back",
    { now: READABLE, lastCleanLoadAt: "2026-10-29T10:30:00.000Z", latestLoadFailed: true },
    true,
  ],
];
for (const [name, overrides, shown] of READS_NOW_CASES)
  it(`${shown ? "says" : "does not say"} the settings read correctly now with ${name}`, async () => {
    const el = await mount(apiAnswering(async () => evidence(overrides)));
    await expect.poll(() => text(q(el, "[data-test=record-now]"))).not.toBe("");
    expect(text(q(el, "[data-test=reads-now]"))).toBe(
      shown ? words(en, "backup_evidence.reads_now") : "",
    );
  });

it("Read again replaces the facts, shows it is reading and keeps Stop available", async () => {
  const second = deferred<BackupSettingsEvidence>();
  const api = apiAnswering(
    async () => evidence({ failures: [failure({ code: "credentials.malformed_payload" })] }),
    () => second.promise,
  );
  const el = await mount(api);
  await expect
    .poll(() => text(q(el, "[data-test=failure-cause]")))
    .toBe(words(en, "backup_evidence.cause.malformed"));
  button(el, "evidence-read-again")!.click();
  await expect.poll(() => button(el, "evidence-read-again")!.loading).toBe(true);
  expect(button(el, "evidence-stop")!.disabled).toBe(false);
  expect(button(el, "evidence-stop")!.loading).toBe(false);
  second.resolve(
    evidence({ failures: [failure({ code: "backup.recovery_key_missing", detail: null })] }),
  );
  await expect
    .poll(() => qa(el, "[data-test=failure-cause]").map(text))
    .toEqual([words(en, "backup_evidence.cause.recovery_key_missing")]);
  expect(button(el, "evidence-read-again")!.loading).toBe(false);
  expect(api.getBackupSettingsEvidence).toHaveBeenCalledTimes(2);
});

it("a late answer after Stop does not redraw, even once the panel is open again", async () => {
  const first = deferred<BackupSettingsEvidence>();
  const second = deferred<BackupSettingsEvidence>();
  const api = apiAnswering(
    () => first.promise,
    () => second.promise,
  );
  const el = await mount(api);
  const closes: Event[] = [];
  el.addEventListener("evidence-close", (event) => closes.push(event));
  button(el, "evidence-stop")!.click();
  await expect.poll(() => el.open).toBe(false);
  expect(closes).toHaveLength(1);
  el.open = true;
  await el.updateComplete;
  expect(api.getBackupSettingsEvidence).toHaveBeenCalledTimes(2);
  first.resolve(evidence({ failures: [failure({ code: "credentials.malformed_payload" })] }));
  await new Promise((resolve) => setTimeout(resolve, 50));
  await el.updateComplete;
  expect(qa(el, "[data-test=failure-cause]")).toEqual([]);
  expect(q(el, "[data-test=loading]")).not.toBeNull();
  expect(button(el, "evidence-read-again")).toBeNull();
  second.resolve(
    evidence({ failures: [failure({ code: "backup.recovery_key_missing", detail: null })] }),
  );
  await expect
    .poll(() => qa(el, "[data-test=failure-cause]").map(text))
    .toEqual([words(en, "backup_evidence.cause.recovery_key_missing")]);
});

it("a refused read shows why, offers administrator sign-in and Stop, and shows no facts", async () => {
  const el = await mount(
    apiAnswering(() => Promise.reject({ code: "authorization.not_permitted", status: 403 })),
  );
  await expect.poll(() => button(el, "admin-sign-in")).not.toBeNull();
  expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe(
    words(en, "backup_evidence.not_permitted"),
  );
  expect(text(button(el, "admin-sign-in"))).toBe(en["staff.sign_in_as_admin"]);
  expect(button(el, "evidence-stop")).not.toBeNull();
  expect(button(el, "evidence-read-again")).toBeNull();
  expect(q(el, "[data-test=record-now]")).toBeNull();
  expect(qa(el, "[data-test=failure]")).toEqual([]);
  const closes: Event[] = [];
  el.addEventListener("evidence-close", (event) => closes.push(event));
  const raised: Event[] = [];
  const listen = (event: Event) => raised.push(event);
  document.addEventListener("admin-sign-in", listen);
  try {
    button(el, "admin-sign-in")!.click();
    await expect.poll(() => raised.length).toBe(1);
  } finally {
    document.removeEventListener("admin-sign-in", listen);
  }
  expect(raised[0]!.bubbles).toBe(true);
  expect(raised[0]!.composed).toBe(true);
  await expect.poll(() => el.open).toBe(false);
  expect(closes).toHaveLength(1);
});

it("a failed read says the facts could not be loaded and offers Try again and Stop", async () => {
  const api = apiAnswering(
    () => Promise.reject({ code: "server.internal", status: 500 }),
    async () => evidence(),
  );
  const el = await mount(api);
  await expect.poll(() => text(q(el, "[data-first-read-failed] [role=alert]"))).not.toBe("");
  expect(text(q(el, "[data-first-read-failed] [role=alert]"))).toBe(
    words(en, "backup_evidence.failed"),
  );
  expect(button(el, "evidence-read-again")).toBeNull();
  expect(button(el, "evidence-stop")!.disabled).toBe(false);
  expect(button(el, "admin-sign-in")).toBeNull();
  q(el, "[data-first-read-retry]")!.click();
  await expect.poll(() => qa(el, "[data-test=failure]").length).toBe(1);
  expect(q(el, "[data-first-read-failed]")).toBeNull();
  expect(button(el, "evidence-read-again")).not.toBeNull();
  expect(api.getBackupSettingsEvidence).toHaveBeenCalledTimes(2);
});

it("moves focus from Try again to the window's heading once the facts load", async () => {
  const second = deferred<BackupSettingsEvidence>();
  const el = await mount(
    apiAnswering(
      () => Promise.reject({ code: "server.internal", status: 500 }),
      () => second.promise,
    ),
  );
  await expect.poll(() => q(el, "[data-first-read-retry]")).not.toBeNull();
  q(el, "[data-first-read-retry]")!.focus();
  await userEvent.keyboard("{Enter}");
  second.resolve(evidence());
  await expect.poll(() => qa(el, "[data-test=failure]").length).toBe(1);
  const dialog = q(el, "wt-dialog")!;
  await expect.poll(() => dialog.shadowRoot!.activeElement?.localName).toBe("h2");
});

it("shows the shared shapes, not words, while the first read is out", async () => {
  const first = deferred<BackupSettingsEvidence>();
  const el = await mount(apiAnswering(() => first.promise));
  expect(q(el, "[data-test=loading]")).not.toBeNull();
  expect(q(el, ".body [role=status]")?.textContent?.trim() ?? "").toBe("");
  await expect.poll(() => q(el, "[data-test=loading] wt-placeholder")).not.toBeNull();
  // The shapes are the one loading signal: no busy Read again beside them.
  expect(button(el, "evidence-read-again")).toBeNull();
  expect(qa(el, "wt-button[loading]")).toEqual([]);
  expect(button(el, "evidence-stop")).not.toBeNull();
  first.resolve(evidence());
  await expect.poll(() => q(el, "[data-test=loading]")).toBeNull();
  expect(button(el, "evidence-read-again")!.loading).toBe(false);
});

it("says when no failure has been recorded with the shared empty sentence", async () => {
  const el = await mount(
    apiAnswering(async () => evidence({ now: READABLE, failures: [], latestLoadFailed: false })),
  );
  await expect
    .poll(() => text(q(el, ".empty-read-message")))
    .toBe(words(en, "backup_evidence.no_failures"));
});

it("says what Turn on backups, Read again and Stop each do", async () => {
  const el = await mount(apiAnswering(async () => evidence()));
  await expect.poll(() => text(q(el, "[data-test=record-now]"))).not.toBe("");
  expect(text(q(el, "[data-test=evidence-choices]"))).toBe(
    `${words(en, "backup_evidence.turn_on", { apply: en["backup.apply"] })} ${words(
      en,
      "backup_evidence.choices",
      { read_again: en["backup_evidence.read_again"], stop: en["backup_evidence.stop"] },
    )}`,
  );
});

it("with no saved record, says Turn on backups saves new settings rather than replacing one", async () => {
  const el = await mount(
    apiAnswering(async () =>
      evidence({ rewrittenSinceLastFailure: true, record: null, now: { state: "absent" } }),
    ),
  );
  await expect.poll(() => text(q(el, "[data-test=record-now]"))).not.toBe("");
  expect(text(q(el, "[data-test=evidence-choices]"))).toBe(
    `${words(en, "backup_evidence.turn_on_new", { apply: en["backup.apply"] })} ${words(
      en,
      "backup_evidence.choices",
      { read_again: en["backup_evidence.read_again"], stop: en["backup_evidence.stop"] },
    )}`,
  );
});

it("a failed Read again clears the facts it had drawn", async () => {
  const el = await mount(
    apiAnswering(
      async () => evidence(),
      () => Promise.reject({ code: "server.internal", status: 500 }),
    ),
  );
  await expect.poll(() => qa(el, "[data-test=failure]").length).toBe(1);
  button(el, "evidence-read-again")!.click();
  await expect.poll(() => q(el, "[data-first-read-failed]")).not.toBeNull();
  expect(q(el, "[data-test=record-now]")).toBeNull();
  expect(qa(el, "[data-test=failure]")).toEqual([]);
});
