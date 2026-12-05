import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { escapeHtml } from "./html-page.js";
import { createRotatingFileSink } from "./log-file.js";
import { createLogger } from "./logger.js";
import { FRESH, afterFailure } from "./recovery-state.js";
import { recoveryApp } from "./recovery-surface.js";
import { boxSecrets, maskKnownSecrets, secretValues } from "./recovery-secrets.js";

const state = afterFailure(FRESH, "unknown", new Date());

/** One secret of each shape the box holds, and the files and environment it comes from. */
const PLANTED = {
  // A base64 key: `+`, `/` and `=` are what a regex built from the value would trip on.
  credentialsKey: "q+Z/9vR2kL0xYb8=wT3/Ab+cD==",
  backupRecoveryKey: "rk_live/backup+recovery=key",
  // A double quote and a backslash: in a JSON log line these are written `\"` and `\\`.
  adminPassword: 'pa"ss\\word-42',
  googleClientSecret: "GOCSPX-token_9QzXyW",
} as const;

const VISIBLE_NODE_ID = "node-visible-5a7c";

/** A state folder holding the box files, and the process environment beside it. */
async function plantedBox(): Promise<{ stateDir: string; env: NodeJS.ProcessEnv }> {
  const stateDir = await mkdtemp(join(tmpdir(), "wt-secrets-state-"));
  await writeFile(
    join(stateDir, "secrets.env"),
    `WAITRON_CREDENTIALS_KEY=${PLANTED.credentialsKey}\n`,
  );
  await writeFile(
    join(stateDir, "backup.env"),
    `WAITRON_BACKUP_RECOVERY_KEY=${PLANTED.backupRecoveryKey}\n`,
  );
  await writeFile(join(stateDir, "trading.env"), `WAITRON_NODE_ID=${VISIBLE_NODE_ID}\n`);
  const env = {
    WAITRON_ADMIN_PASSWORD: PLANTED.adminPassword,
    WAITRON_GOOGLE_CLIENT_SECRET: PLANTED.googleClientSecret,
  };
  return { stateDir, env };
}

/** Each secret as written raw and as a JSON string body writes it, each as the page's HTML spells it. */
function spellings(): string[] {
  return Object.values(PLANTED)
    .flatMap((value) => [value, JSON.stringify(value).slice(1, -1)])
    .flatMap((spelling) => [spelling, escapeHtml(spelling)]);
}

describe("the recovery page never shows a value the box knows is secret", () => {
  it("masks every inventory secret from the environment and the box files in a logged line", async () => {
    const { stateDir, env } = await plantedBox();
    const logDir = await mkdtemp(join(tmpdir(), "wt-secrets-log-"));
    // Wired as `boot.ts` wires the process logger's file half: the real rotating sink.
    const log = createLogger(
      createRotatingFileSink({ dir: logDir, maxBytes: 1_000_000, maxFiles: 2 }),
      () => new Date(),
    );
    log("warn", "probe.credentials", { note: `ring key ${PLANTED.credentialsKey} end` });
    log("warn", "probe.backup", { note: `recovery ${PLANTED.backupRecoveryKey} end` });
    log("warn", "probe.admin", { note: `admin ${PLANTED.adminPassword} end` });
    log("warn", "probe.google", { note: `google ${PLANTED.googleClientSecret} end` });
    log("info", "probe.node", { note: `node ${VISIBLE_NODE_ID} end` });

    const body = await (
      await recoveryApp({
        state,
        logDir,
        onRetry: vi.fn(),
        knownSecrets: boxSecrets(env, stateDir),
      }).request("/")
    ).text();

    for (const spelling of spellings()) expect(body).not.toContain(spelling);
    // The control, in the other direction: each line IS on the page, masked.
    for (const words of [
      "ring key *** end",
      "recovery *** end",
      "admin *** end",
      "google *** end",
    ]) {
      expect(body).toContain(words);
    }
    // Not wrongly refused: a variable the inventory does not mark secret stays readable.
    expect(body).toContain(`node ${VISIBLE_NODE_ID} end`);
  });

  it("shows no log at all, rather than an unmasked one, when the secrets cannot be read", async () => {
    const logDir = await mkdtemp(join(tmpdir(), "wt-secrets-log-"));
    const log = createLogger(
      createRotatingFileSink({ dir: logDir, maxBytes: 1_000_000, maxFiles: 2 }),
      () => new Date(),
    );
    log("info", "server.boot_started");
    log("error", "server.boot_failed", {
      errorCode: "unknown",
      detail: "Error: probe-detail-words",
    });
    log("warn", "probe.line", { note: "probe-tail-words" });

    const body = await (
      await recoveryApp({
        state,
        logDir,
        onRetry: vi.fn(),
        knownSecrets: () => Promise.reject(new Error("unreadable")),
      }).request("/")
    ).text();

    expect(body).not.toContain("probe-tail-words");
    expect(body).not.toContain("probe-detail-words");
    // The page itself still renders: its fixed heading is there.
    expect(body).toContain("Waitron did not start");
  });
});

describe("secretValues", () => {
  it("takes the set values of the variables the inventory marks secret, and nothing else", () => {
    expect(
      [
        ...secretValues({
          WAITRON_MASTER_KEY: "master",
          WAITRON_ADMIN_PIN: "1234",
          WAITRON_CREDENTIALS_KEY: "",
          WAITRON_NODE_ID: "node",
          WAITRON_NOT_IN_THE_INVENTORY: "other",
        }),
      ].sort(),
    ).toEqual(["1234", "master"]);
  });
});

describe("maskKnownSecrets", () => {
  it("masks a secret that contains another as one whole", () => {
    expect(maskKnownSecrets("a abcdef b abc c", ["abc", "abcdef"])).toBe("a *** b *** c");
  });

  it("masks the JSON-escaped spelling as well as the raw one", () => {
    const secret = 'x"y\\z';
    const line = `${JSON.stringify({ note: secret })} then ${secret}`;
    expect(maskKnownSecrets(line, [secret])).toBe('{"note":"***"} then ***');
  });

  it("treats regular-expression characters in a secret as plain text", () => {
    expect(maskKnownSecrets("k=a.+*?b and aXXb", ["a.+*?b"])).toBe("k=*** and aXXb");
  });

  it("ignores an empty secret rather than masking between every character", () => {
    expect(maskKnownSecrets("words", [""])).toBe("words");
  });
});
