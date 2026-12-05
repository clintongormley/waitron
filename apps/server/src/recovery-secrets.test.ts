import { appendFile, mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LOG_FILE_NAME } from "@waitron/db";
import { describe, expect, it, vi } from "vitest";
import { escapeHtml } from "./html-page.js";
import { RECOVERY_PAGE_WORDS } from "./i18n/recovery-page.js";
import { createRotatingFileSink } from "./log-file.js";
import { createLogger } from "./logger.js";
import { FRESH, afterFailure } from "./recovery-state.js";
import { recoveryApp, type RecoveryDeps } from "./recovery-surface.js";
import { boxSecrets, secretMask } from "./recovery-secrets.js";
import {
  MASKED_NOTES,
  PLANTED_SECRETS,
  VISIBLE_NODE_ID,
  plantSecrets,
  plantedSpellings,
  writeSecretLog,
} from "./testing/planted-secrets.js";

const state = afterFailure(FRESH, "unknown", new Date());
const NO_LOG = "(no log yet)";
// Fixed on purpose, and as escaped on the page: a table read here would pass the wrong row.
const LOG_HIDDEN =
  "The log, and why the last start failed, are hidden: a settings file on the box could not be read, or a secret value is too short to hide safely. Check that the box&#39;s settings files can be read and that every secret value is at least 8 characters long. Once that is fixed, they are shown when the box next starts: where this page offers “Retry a normal boot”, press it.";
// The Spanish page's lines are read from the table; `i18n/recovery-page.test.ts` pins their text.
const SPANISH = RECOVERY_PAGE_WORDS["es-ES"];

const tempDir = (prefix: string) => mkdtemp(join(tmpdir(), prefix));

async function page(
  logDir: string,
  knownSecrets: RecoveryDeps["knownSecrets"],
  acceptLanguage = "en-GB",
): Promise<{ status: number; body: string }> {
  const response = await recoveryApp({ state, logDir, onRetry: vi.fn(), knownSecrets }).request(
    "/",
    { headers: { "Accept-Language": acceptLanguage } },
  );
  return { status: response.status, body: await response.text() };
}

/** The page rendered, with its fixed heading, and the notice that the log is hidden in its place. */
function expectLogHidden({ status, body }: { status: number; body: string }) {
  expect(status).toBe(200);
  expect(body).toContain("Waitron did not start");
  expect(body).toContain(LOG_HIDDEN);
  expect(body).not.toContain(NO_LOG);
  expect(body).not.toContain("Why the last start failed");
  expect(body).not.toContain(VISIBLE_NODE_ID);
}

/** Replaces `file` the way an editor or a rotation does: a new file renamed over the old one. */
async function replaceAtomically(file: string, text: string): Promise<void> {
  await writeFile(`${file}.next`, text);
  await rename(`${file}.next`, file);
}

/** A `server.boot_started` then a `server.boot_failed` line carrying `detail`, as written in the file. */
function failedStart(detailJson: string): string {
  const at = "2026-12-05T09:00:00.000Z";
  return (
    `${JSON.stringify({ at, level: "info", event: "server.boot_started" })}\n` +
    `{"at":"${at}","level":"error","event":"server.boot_failed","errorCode":"unknown","detail":${detailJson}}\n`
  );
}

describe("the recovery page never shows a value the box knows is secret", () => {
  it("masks every inventory secret from the environment and the box files in a logged line", async () => {
    const stateDir = await tempDir("wt-secrets-state-");
    const env = await plantSecrets(stateDir);
    const logDir = await tempDir("wt-secrets-log-");
    // Wired as `boot.ts` wires the process logger's file half: the real rotating sink.
    const log = createLogger(
      createRotatingFileSink({ dir: logDir, maxBytes: 1_000_000, maxFiles: 2 }),
      () => new Date(),
    );
    for (const [name, value] of Object.entries(PLANTED_SECRETS))
      log("warn", "probe.secret", { note: `${name} ${value} end` });
    log("info", "probe.node", { note: `node ${VISIBLE_NODE_ID} end` });

    const { body } = await page(logDir, await boxSecrets(env, stateDir));

    for (const spelling of plantedSpellings()) expect(body).not.toContain(spelling);
    // The control, in the other direction: each line IS on the page, masked.
    for (const words of MASKED_NOTES) expect(body).toContain(words);
    // Not wrongly refused: a variable the inventory does not mark secret stays readable.
    expect(body).toContain(`node ${VISIBLE_NODE_ID} end`);
  });

  it("hides the log, rather than showing it unmasked, when the secrets cannot be read", async () => {
    const logDir = await tempDir("wt-secrets-log-");
    await writeFile(
      join(logDir, LOG_FILE_NAME),
      failedStart(JSON.stringify("Error: probe-detail-words")) +
        `${JSON.stringify({ event: "probe.line", note: `node ${VISIBLE_NODE_ID} end` })}\n`,
    );

    const view = await page(logDir, () => Promise.reject(new Error("unreadable")));

    expectLogHidden(view);
    expect(view.body).not.toContain("probe-detail-words");
  });

  it("says in Spanish that the log is hidden, and still says there is no log when the file is missing", async () => {
    const logDir = await tempDir("wt-secrets-log-");
    await writeSecretLog(logDir);
    const hidden = await page(logDir, () => Promise.reject(new Error("unreadable")), "es-ES");
    expect(hidden.body).toContain(escapeHtml(SPANISH.logHidden));
    expect(hidden.body).not.toContain(escapeHtml(SPANISH.noLog));
    expect(hidden.body).not.toContain(VISIBLE_NODE_ID);

    const stateDir = await tempDir("wt-secrets-state-");
    const env = await plantSecrets(stateDir);
    const empty = await tempDir("wt-secrets-log-");
    const missing = await page(empty, await boxSecrets(env, stateDir));
    expect(missing.body).toContain(NO_LOG);
    expect(missing.body).not.toContain(LOG_HIDDEN);
    const missingEs = await page(empty, await boxSecrets(env, stateDir), "es-ES");
    expect(missingEs.body).toContain(escapeHtml(SPANISH.noLog));
    expect(missingEs.body).not.toContain(escapeHtml(SPANISH.logHidden));
  });

  it("hides the log when a box file exists but cannot be read, and shows it when the file is missing", async () => {
    const stateDir = await tempDir("wt-secrets-state-");
    const env = await plantSecrets(stateDir);
    const logDir = await tempDir("wt-secrets-log-");
    await writeSecretLog(logDir);
    await rm(join(stateDir, "backup.env"));
    // A folder where the file should be: reading it fails with EISDIR, not ENOENT.
    await mkdir(join(stateDir, "backup.env"));

    const unreadable = await page(logDir, await boxSecrets(env, stateDir));

    expectLogHidden(unreadable);
    for (const spelling of plantedSpellings()) expect(unreadable.body).not.toContain(spelling);

    // The control: with the file missing instead, the log is shown.
    await rm(join(stateDir, "backup.env"), { recursive: true });
    const missing = await page(logDir, await boxSecrets(env, stateDir));
    expect(missing.body).toContain(`node ${VISIBLE_NODE_ID} end`);
    expect(missing.body).toContain("credentialsKey *** end");
  });

  it("keeps masking a box file's key after the file is replaced while the process runs", async () => {
    const stateDir = await tempDir("wt-secrets-state-");
    const env = await plantSecrets(stateDir);
    const logDir = await tempDir("wt-secrets-log-");
    await writeSecretLog(logDir);
    const knownSecrets = await boxSecrets(env, stateDir);
    expect((await page(logDir, knownSecrets)).body).toContain("backupRecoveryKey *** end");

    const replacement = "rk_live/replaced+recovery=key2";
    await replaceAtomically(
      join(stateDir, "backup.env"),
      `WAITRON_BACKUP_RECOVERY_KEY=${replacement}\n`,
    );
    await appendFile(
      join(logDir, LOG_FILE_NAME),
      `${JSON.stringify({ event: "probe.secret", note: `replacement ${replacement} end` })}\n`,
    );

    const { body } = await page(logDir, knownSecrets);
    for (const spelling of plantedSpellings()) expect(body).not.toContain(spelling);
    expect(body).toContain("backupRecoveryKey *** end");
    expect(body).toContain("replacement *** end");
  });

  it("masks a box file's key replaced after the page is built and before its first request", async () => {
    const stateDir = await tempDir("wt-secrets-state-");
    const env = await plantSecrets(stateDir);
    const logDir = await tempDir("wt-secrets-log-");
    await writeSecretLog(logDir);
    const knownSecrets = await boxSecrets(env, stateDir);

    // Synchronous, so nothing is awaited between building it and the replacement.
    const replacement = join(stateDir, "backup.env.next");
    writeFileSync(replacement, "WAITRON_BACKUP_RECOVERY_KEY=rk_live/replaced+recovery=key2\n");
    renameSync(replacement, join(stateDir, "backup.env"));

    const { body } = await page(logDir, knownSecrets);
    for (const spelling of plantedSpellings()) expect(body).not.toContain(spelling);
    expect(body).toContain("backupRecoveryKey *** end");
  });

  it("is built, and the page served with the log hidden until the next start, when a box file cannot be read as it is built", async () => {
    const stateDir = await tempDir("wt-secrets-state-");
    const env = await plantSecrets(stateDir);
    const logDir = await tempDir("wt-secrets-log-");
    await writeSecretLog(logDir);
    const backup = join(stateDir, "backup.env");
    await rm(backup);
    await mkdir(backup);

    const knownSecrets = await boxSecrets(env, stateDir);
    expectLogHidden(await page(logDir, knownSecrets));

    // Readable again, but whatever the file held as the page was built was never read.
    await rm(backup, { recursive: true });
    await writeFile(backup, "WAITRON_BACKUP_RECOVERY_KEY=rk_live/replaced+recovery=key2\n");
    expectLogHidden(await page(logDir, knownSecrets));
  });

  it("masks a secret URL-encoded, inside JSON escaped twice, and spread over lines", async () => {
    const stateDir = await tempDir("wt-secrets-state-");
    const multiline = "first-half-AAAA\nsecond-half-BBBB";
    const env = {
      ...(await plantSecrets(stateDir)),
      WAITRON_GOOGLE_CLIENT_SECRET: multiline,
    };
    const password = PLANTED_SECRETS.adminPassword;
    const logDir = await tempDir("wt-secrets-log-");
    await writeFile(
      join(logDir, LOG_FILE_NAME),
      [
        JSON.stringify({ event: "probe.form", note: `password=${encodeURIComponent(password)}&x` }),
        JSON.stringify({ event: "probe.nested", note: `body ${JSON.stringify({ password })}` }),
        // Not every line in the file is the logger's: a crash dump writes the value as it is.
        `crash dump: ${multiline} end`,
        "",
      ].join("\n"),
    );

    const { body } = await page(logDir, await boxSecrets(env, stateDir));

    const twice = JSON.stringify(JSON.stringify(password).slice(1, -1)).slice(1, -1);
    for (const spelling of [
      encodeURIComponent(password),
      twice,
      escapeHtml(twice),
      "first-half-AAAA",
      "second-half-BBBB",
    ])
      expect(body).not.toContain(spelling);
    expect(body).toContain("password=***&amp;x");
    expect(body).toContain("crash dump: *** end");
  });

  it("masks a failed start's detail that the file escapes in another way, in the tail and under 'Why the last start failed'", async () => {
    const stateDir = await tempDir("wt-secrets-state-");
    const env = await plantSecrets(stateDir);
    const key = PLANTED_SECRETS.credentialsKey;
    const logDir = await tempDir("wt-secrets-log-");
    // `q` is "q": JSON.parse reads the key whole, though no spelling of it is in the file.
    await writeFile(
      join(logDir, LOG_FILE_NAME),
      failedStart(`"Error: ring \\u0071${key.slice(1)} end"`),
    );

    const { body } = await page(logDir, await boxSecrets(env, stateDir));

    expect(body).not.toContain(escapeHtml(key));
    expect(body).toContain("Why the last start failed");
    expect(body.split("Error: ring *** end")).toHaveLength(3);
  });

  it("hides the log when a secret is too short to mask without showing where it is", async () => {
    const stateDir = await tempDir("wt-secrets-state-");
    const env = await plantSecrets(stateDir);
    const logDir = await tempDir("wt-secrets-log-");
    await writeSecretLog(logDir);
    await appendFile(
      join(logDir, LOG_FILE_NAME),
      `${JSON.stringify({ event: "probe.id", note: "order 1234567 at 12:34:56.12345678" })}\n`,
    );

    for (const pin of ["1234", "1234567"])
      expectLogHidden(
        await page(logDir, await boxSecrets({ ...env, WAITRON_ADMIN_PIN: pin }, stateDir)),
      );

    // The boundary: eight characters are masked like any other secret.
    const eight = await page(
      logDir,
      await boxSecrets({ ...env, WAITRON_ADMIN_PIN: "12345678" }, stateDir),
    );
    expect(eight.body).toContain(`node ${VISIBLE_NODE_ID} end`);
    expect(eight.body).toContain("order 1234567 at 12:34:56.***");
  });
});

describe("boxSecrets", () => {
  it("takes the set values of the variables the inventory marks secret, and nothing else", async () => {
    const stateDir = await tempDir("wt-secrets-state-");
    const read = await boxSecrets(
      {
        WAITRON_MASTER_KEY: "master-key-1",
        WAITRON_ADMIN_PIN: "1234",
        WAITRON_CREDENTIALS_KEY: "",
        WAITRON_NODE_ID: "node",
        WAITRON_NOT_A_THING: "other",
      },
      stateDir,
    );
    expect([...(await read())].sort()).toEqual(["1234", "master-key-1"]);
  });
});

describe("secretMask", () => {
  const mask = (text: string, secrets: readonly string[]) => secretMask(secrets)!(text);

  it("masks a secret that contains another as one whole", () => {
    expect(mask("a abcdefgh12 b abcdefgh c", ["abcdefgh", "abcdefgh12"])).toBe("a *** b *** c");
  });

  it("masks two secrets that overlap, or touch, as one span", () => {
    expect(mask("a abCDefgh12XYZW b", ["abCDefgh12", "efgh12XYZW"])).toBe("a *** b");
    expect(mask("a abCDefgh12efgh12XYZW b", ["abCDefgh12", "efgh12XYZW"])).toBe("a *** b");
  });

  it("masks the JSON-escaped spelling as well as the raw one", () => {
    const secret = 'x"y\\z-long';
    const line = `${JSON.stringify({ note: secret })} then ${secret}`;
    expect(mask(line, [secret])).toBe('{"note":"***"} then ***');
  });

  it("treats regular-expression characters in a secret as plain text", () => {
    expect(mask("k=a.+*?b[0] and aXXb[0]", ["a.+*?b[0]"])).toBe("k=*** and aXXb[0]");
  });

  it("refuses to mask a secret shorter than eight characters, the empty one included", () => {
    expect(secretMask(["long-enough", "1234567"])).toBeNull();
    expect(secretMask([""])).toBeNull();
    expect(secretMask(["12345678"])).not.toBeNull();
  });
});
