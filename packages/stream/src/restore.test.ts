import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { hasCode, isAppError } from "@waitron/shared";
import { generationPrefix } from "./generations.js";
import { verifyStreamKey } from "./sse-c.js";
import { replicaUrl } from "./litestream.js";
import { restoreGeneration } from "./restore.js";

const { writeFileMock } = vi.hoisted(() => ({ writeFileMock: vi.fn() }));
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  writeFileMock.mockImplementation(actual.writeFile);
  return { ...actual, writeFile: writeFileMock };
});

vi.mock("./sse-c.js", () => ({ verifyStreamKey: vi.fn(async () => {}) }));
const STREAM_KEY = Buffer.alloc(32, 7).toString("base64");

let dir: string;
let bin: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "waitron-stream-restore-"));
  bin = join(dir, "litestream");
  // The child receives no parent variables beyond PATH and HOME; each case uses a control file.
  await writeFile(
    bin,
    [
      "#!/bin/sh",
      `. ${JSON.stringify(join(dir, "control"))}`,
      'printf "%s\\n" "$@" > "$STUB_OUT/argv"',
      'printf "%s %s" "$WAITRON_STREAM_ACCESS_KEY_ID" "$WAITRON_STREAM_SECRET_ACCESS_KEY" > "$STUB_OUT/creds"',
      'env > "$STUB_OUT/env"',
      'out=""; prev=""; for a in "$@"; do [ "$prev" = "-o" ] && out="$a"; prev="$a"; done',
      'case "$STUB_MODE" in',
      '  renew) node "$STUB_OUT/read.mjs" > "$out" || exit 1 ;;',
      '  ok) printf "db" > "$out"; exit 0 ;;',
      '  fail) echo "Error: no matching backup files available" >&2; exit 1 ;;',
      '  full) printf "par" > "$out.tmp"; echo "write $out.tmp: no space left on device" >&2; exit 1 ;;',
      // Keeps growing its output, slowly, then finishes: must NOT be abandoned.
      '  slow) i=0; while [ $i -lt 10 ]; do printf x >> "$out.tmp"; sleep 0.1; i=$((i+1)); done; mv "$out.tmp" "$out"; exit 0 ;;',
      // Keeps growing for ever: only the absolute ceiling stops it.
      '  endless) while :; do printf x >> "$out.tmp"; sleep 0.05; done ;;',
      // Writes once, then goes quiet: must be abandoned once the output stops growing.
      '  stall) printf x > "$out.tmp"; exec sleep 30 ;;',
      // Stalls like `stall`, but answers the polite kill by exiting with the code its name ends in.
      '  trap*) trap "exit ${STUB_MODE#trap}" TERM; printf x > "$out.tmp"; while :; do sleep 0.05; done ;;',
      // Leaves a larger leftover `.tmp` alone for a moment, then empties and refills it slowly.
      '  refill) sleep 0.2; : > "$out.tmp"; i=0; while [ $i -lt 10 ]; do printf x >> "$out.tmp"; sleep 0.1; i=$((i+1)); done; mv "$out.tmp" "$out"; exit 0 ;;',
      "esac",
      "",
    ].join("\n"),
  );
  await chmod(bin, 0o755);
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

const BUCKET = {
  endpoint: "http://127.0.0.1:9000",
  region: "us-east-1",
  bucket: "venue-copy",
  prefix: "",
  accessKeyId: "AKIAEXAMPLE",
  secretAccessKey: "not-a-real-secret-0123456789",
};

const GENERATION = "gen-3-n1-20260923T101500Z";

type Bounds = {
  reviewFreeBytes?: number;
  stallMs?: number;
  ceilingMs?: number;
  pollMs?: number;
  onFailure?: (details: { exitCode: number | null; output: string; abandoned: boolean }) => void;
};

async function run(
  mode: string,
  bounds: Bounds = {},
  bucket = BUCKET,
  prepare?: (outPath: string) => Promise<void>,
) {
  const out = await mkdtemp(join(dir, "case-"));
  await writeFile(join(dir, "control"), `STUB_OUT=${JSON.stringify(out)}\nSTUB_MODE=${mode}\n`);
  const outPath = join(out, "venue.db");
  await prepare?.(outPath);
  const promise = restoreGeneration({
    litestreamBin: bin,
    bucket,
    streamKey: STREAM_KEY,
    streamId: "v1",
    generation: GENERATION,
    outPath,
    configDir: join(out, "litestream"),
    ...bounds,
  });
  return { out, outPath, promise };
}

describe("restoreGeneration", () => {
  it("renews access during a restore and retires it when the child exits", async () => {
    let calls = 0;
    const bucket = {
      ...BUCKET,
      credentials: async () => ({
        accessKeyId: "temporary",
        secretAccessKey: "temporary-secret",
        sessionToken: String(++calls),
        expiration: new Date(Date.now() + 60_000),
      }),
    };
    const { out, outPath, promise } = await run("renew", {}, bucket, async (file) => {
      await writeFile(
        join(dirname(file), "read.mjs"),
        `
        const { AWS_CONTAINER_CREDENTIALS_FULL_URI: url, AWS_CONTAINER_AUTHORIZATION_TOKEN: Authorization } = process.env;
        for (let i=0;i<2;i++) console.log((await (await fetch(url,{headers:{Authorization}})).json()).Token);
      `,
      );
    });
    await promise;
    expect(await readFile(outPath, "utf8")).toBe("1\n2\n");
    expect(await readFile(join(out, "litestream", "restore.yml"), "utf8")).not.toContain(
      "access-key",
    );
    const url = /^AWS_CONTAINER_CREDENTIALS_FULL_URI=(.+)$/m.exec(
      await readFile(join(out, "env"), "utf8"),
    )![1]!;
    await expect(fetch(url)).rejects.toThrow();
  });

  it.each([
    "ok",
    "refused",
    "paged",
    "empty",
    "one copy",
    "two copies",
    "short",
    "bad marker",
    "bad page",
    "zero pages",
  ])(
    "checks a real database object with a ranged keyed read before starting restore: %s",
    async (mode) => {
      const objectKey = `waitron/${generationPrefix(GENERATION)}0000/0000000000000001-0000000000000001.ltx`;
      const review = !["ok", "refused", "paged", "empty"].includes(mode);
      const latest = objectKey.replace("0001-0000000000000001", "0002-0000000000000002");
      const requests: { key: string | undefined; range: string | undefined; path: string }[] = [];
      const tokens: (string | null)[] = [];
      const server = createServer((req, res) => {
        const url = new URL(req.url!, "http://local");
        if (url.searchParams.has("list-type")) {
          res.setHeader("content-type", "application/xml");
          const token = url.searchParams.get("continuation-token");
          tokens.push(token);
          if (mode === "empty")
            res.end("<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>");
          else if ((mode === "paged" || review) && token === null)
            res.end(
              `<ListBucketResult><IsTruncated>true</IsTruncated><NextContinuationToken>next</NextContinuationToken><Contents><Key>${review ? objectKey : objectKey.replace(/0000\/.*$/, "marker.json")}</Key></Contents></ListBucketResult>`,
            );
          else
            res.end(
              `<ListBucketResult><IsTruncated>false</IsTruncated><Contents><Key>${review ? latest : objectKey}</Key></Contents></ListBucketResult>`,
            );
          return;
        }
        requests.push({
          key: req.headers["x-amz-server-side-encryption-customer-key"] as string | undefined,
          range: req.headers.range,
          path: url.pathname,
        });
        if (mode === "refused") {
          res.writeHead(403, { "content-type": "application/xml" });
          res.end("<Error><Code>AccessDenied</Code></Error>");
        } else {
          res.writeHead(206);
          if (review && mode !== "short") {
            const header = Buffer.alloc(16);
            header.write(mode === "bad marker" ? "XXXX" : "LTX1");
            header.writeUInt32BE(mode === "bad page" ? 3000 : 4096, 8);
            header.writeUInt32BE(mode === "zero pages" ? 0 : 261, 12);
            res.end(header);
          } else res.end("x");
        }
      });
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const real = await vi.importActual<typeof import("./sse-c.js")>("./sse-c.js");
      vi.mocked(verifyStreamKey).mockImplementation(real.verifyStreamKey);
      try {
        const { out, outPath, promise } = await run(
          "ok",
          review ? { reviewFreeBytes: 4096 * 261 * (mode === "one copy" ? 1 : 2) } : {},
          {
            ...BUCKET,
            prefix: "waitron/",
            endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
          },
        );
        if (mode === "one copy") {
          await expect(promise).rejects.toMatchObject({
            code: "backup.stream_restore_failed",
            params: { diskFull: true },
          });
          await expect(stat(join(out, "argv"))).rejects.toMatchObject({ code: "ENOENT" });
        } else if (mode === "refused" || mode === "empty" || (review && mode !== "two copies")) {
          await expect(promise).rejects.toMatchObject({ code: "backup.stream_request_failed" });
          await expect(stat(join(out, "argv"))).rejects.toMatchObject({ code: "ENOENT" });
        } else {
          await promise;
          expect(await readFile(outPath, "utf8")).toBe("db");
        }
        expect(requests).toEqual(
          mode === "empty"
            ? []
            : [
                {
                  key: STREAM_KEY,
                  range: review ? "bytes=0-15" : "bytes=0-0",
                  path: `/venue-copy/${review ? latest : objectKey}`,
                },
              ],
        );
        expect(tokens).toEqual(mode === "paged" || review ? [null, "next"] : [null]);
      } finally {
        vi.mocked(verifyStreamKey).mockImplementation(async () => {});
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    },
  );

  it("restores the named generation into the output file, credentials through the environment only", async () => {
    const { out, outPath, promise } = await run("ok");
    await promise;
    expect(await readFile(outPath, "utf8")).toBe("db");
    const argv = (await readFile(join(out, "argv"), "utf8")).trim().split("\n");
    expect(argv.slice(0, 5)).toEqual([
      "restore",
      "-config",
      join(out, "litestream", "restore.yml"),
      "-o",
      outPath,
    ]);
    expect(await readFile(join(out, "creds"), "utf8")).toBe(
      `${BUCKET.accessKeyId} ${BUCKET.secretAccessKey}`,
    );
    const config = await readFile(join(out, "litestream", "restore.yml"), "utf8");
    expect(config).toContain(JSON.stringify(replicaUrl(BUCKET, GENERATION)));
    expect(config).not.toContain(BUCKET.secretAccessKey);
    expect(config).not.toContain(STREAM_KEY);
    expect(config).toContain("sse-customer-key: '${WAITRON_STREAM_ENCRYPTION_KEY}'");
    expect((await stat(join(out, "litestream", "restore.yml"))).mode & 0o777).toBe(0o600);
  });

  it("gives the child only the bucket credentials and derived encryption key", async () => {
    process.env.WAITRON_BACKUP_RECOVERY_KEY = "must-not-reach-the-child";
    try {
      const { out, promise } = await run("ok");
      await promise;
      const names = (await readFile(join(out, "env"), "utf8"))
        .split("\n")
        .map((line) => line.split("=")[0])
        .filter((name) => name?.startsWith("WAITRON_"))
        .sort();
      expect(names).toEqual([
        "WAITRON_STREAM_ACCESS_KEY_ID",
        "WAITRON_STREAM_ENCRYPTION_KEY",
        "WAITRON_STREAM_SECRET_ACCESS_KEY",
      ]);
      expect(await readFile(join(out, "env"), "utf8")).toContain(
        `WAITRON_STREAM_ENCRYPTION_KEY=${STREAM_KEY}`,
      );
    } finally {
      delete process.env.WAITRON_BACKUP_RECOVERY_KEY;
    }
  });

  // Litestream expands `${VAR}` over the whole configuration before parsing it. An endpoint is
  // percent-encoded into the address's query, so a `$` there reaches the file as `%24`.
  it("refuses a bucket name holding a variable reference, and never writes one from the endpoint", async () => {
    const hostile = "${WAITRON_BACKUP_RECOVERY_KEY}";
    const { out, promise } = await run("ok", {}, { ...BUCKET, bucket: `copy-${hostile}` });
    let refusal: unknown;
    try {
      await promise;
    } catch (error) {
      refusal = error;
    }
    expect(isAppError(refusal) && hasCode(refusal, "backup.stream_config_unsafe")).toBe(true);
    await expect(stat(join(out, "argv"))).rejects.toMatchObject({ code: "ENOENT" });

    const second = await run("ok", {}, { ...BUCKET, endpoint: `http://127.0.0.1:9000/${hostile}` });
    await second.promise;
    const config = await readFile(join(second.out, "litestream", "restore.yml"), "utf8");
    expect(config).not.toContain("WAITRON_BACKUP_RECOVERY_KEY}");
  });

  it("refuses a bucket key a quoted configuration value cannot hold, before any child starts", async () => {
    const { out, promise } = await run("ok", {}, { ...BUCKET, secretAccessKey: "it's" });
    await expect(promise).rejects.toMatchObject({
      code: "backup.stream_config_unsafe",
      params: { field: "secretAccessKey" },
    });
    await expect(stat(join(out, "argv"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("reports a refused restore by its exit code", async () => {
    const { promise } = await run("fail");
    await expect(promise).rejects.toMatchObject({
      code: "backup.stream_restore_failed",
      params: { exitCode: 1, diskFull: false },
    });
  });

  it("reports the child's exit and output to a caller collecting failure diagnostics", async () => {
    const onFailure = vi.fn();
    const { promise } = await run("fail", { onFailure });

    await expect(promise).rejects.toMatchObject({ code: "backup.stream_restore_failed" });
    expect(onFailure).toHaveBeenCalledWith({
      exitCode: 1,
      output: expect.stringContaining("no matching backup files available"),
      abandoned: false,
    });
  });

  it("keeps the restore refusal when failure diagnostics throw", async () => {
    const { promise } = await run("fail", {
      onFailure: () => {
        throw new Error("diagnostic output is unavailable");
      },
    });

    await expect(promise).rejects.toMatchObject({
      code: "backup.stream_restore_failed",
      params: { exitCode: 1, diskFull: false },
    });
  });

  it("says the disk filled when Litestream's error is the system's 'no space left on device'", async () => {
    const { promise } = await run("full");
    await expect(promise).rejects.toMatchObject({
      code: "backup.stream_restore_failed",
      params: { exitCode: 1, diskFull: true },
    });
  });

  it("reports a binary that is not there as a failure with no exit code", async () => {
    const out = await mkdtemp(join(dir, "case-"));
    await expect(
      restoreGeneration({
        litestreamBin: join(dir, "missing"),
        bucket: BUCKET,
        streamKey: STREAM_KEY,
        streamId: "v1",
        generation: GENERATION,
        outPath: join(out, "venue.db"),
      }),
    ).rejects.toMatchObject({
      code: "backup.stream_restore_failed",
      params: { exitCode: null, diskFull: false },
    });
  });

  it("writes its configuration beside the output when no folder is named", async () => {
    const out = await mkdtemp(join(dir, "case-"));
    await writeFile(join(dir, "control"), `STUB_OUT=${JSON.stringify(out)}\nSTUB_MODE=ok\n`);
    const outPath = join(out, "venue.db");
    await restoreGeneration({
      litestreamBin: bin,
      bucket: BUCKET,
      streamKey: STREAM_KEY,
      streamId: "v1",
      generation: GENERATION,
      outPath,
    });
    const argv = (await readFile(join(out, "argv"), "utf8")).trim().split("\n");
    expect(argv[2]).toBe(join(out, ".litestream-restore", "restore.yml"));
  });

  it("leaves a restore alone while its output keeps growing, however long it takes", async () => {
    const { outPath, promise } = await run("slow", { stallMs: 400, pollMs: 50 });
    await promise; // about a second in all, more than twice the stall period
    expect((await readFile(outPath, "utf8")).length).toBe(10);
  }, 10_000);

  it("abandons a restore whose output has stopped growing", async () => {
    const started = performance.now();
    const { promise } = await run("stall", { stallMs: 300, pollMs: 50 });
    await expect(promise).rejects.toMatchObject({
      code: "backup.stream_restore_failed",
      params: { exitCode: null, diskFull: false },
    });
    // The stub's `sleep 30` was ended, not waited out.
    expect(performance.now() - started).toBeLessThan(5_000);
  }, 10_000);

  // Litestream's own exit code after the kill says nothing about the restore: whatever it answers
  // with, the restore was abandoned and did not produce the database.
  it.each(["trap0", "trap3"])(
    "reports an abandoned restore with no exit code, even when the killed child exits %s",
    async (mode) => {
      const { promise } = await run(mode, { stallMs: 300, pollMs: 50 });
      await expect(promise).rejects.toMatchObject({
        code: "backup.stream_restore_failed",
        params: { exitCode: null, diskFull: false },
      });
    },
    10_000,
  );

  it("counts a shrinking output as progress, not only a growing one", async () => {
    // A larger `.tmp` left by an earlier attempt is what the first check sees; the restore then
    // empties it and never writes as much again.
    const { outPath, promise } = await run("refill", { stallMs: 600, pollMs: 50 }, BUCKET, (path) =>
      writeFile(`${path}.tmp`, "x".repeat(100)),
    );
    await promise;
    expect((await readFile(outPath, "utf8")).length).toBe(10);
  }, 10_000);

  it("narrows a configuration file left by an earlier attempt to its owner", async () => {
    const { out, promise } = await run("ok", {}, BUCKET, async (outPath) => {
      const configDir = join(dirname(outPath), "litestream");
      await mkdir(configDir, { recursive: true });
      await writeFile(join(configDir, "restore.yml"), "left by an earlier attempt", {
        mode: 0o644,
      });
    });
    await promise;
    const configPath = join(out, "litestream", "restore.yml");
    expect((await stat(configPath)).mode & 0o777).toBe(0o600);
    expect(await readFile(configPath, "utf8")).not.toContain("earlier attempt");
  });

  it("reports a disk too full to hold the restore's configuration as a full disk", async () => {
    const passthrough = writeFileMock.getMockImplementation()!;
    writeFileMock.mockImplementation(async (path: string, ...rest: unknown[]) => {
      if (String(path).endsWith("restore.yml")) {
        throw Object.assign(new Error("injected: no space left on device"), { code: "ENOSPC" });
      }
      return passthrough(path, ...rest);
    });
    try {
      const { out, promise } = await run("ok");
      await expect(promise).rejects.toMatchObject({
        code: "backup.stream_restore_failed",
        params: { exitCode: null, diskFull: true },
      });
      await expect(stat(join(out, "argv"))).rejects.toMatchObject({ code: "ENOENT" });
    } finally {
      writeFileMock.mockImplementation(passthrough);
    }
  });

  it("reports any other failure to write the configuration as a failed restore, naming no path", async () => {
    const out = await mkdtemp(join(dir, "case-"));
    // A file where the configuration's folder goes: the folder cannot be made.
    await writeFile(join(out, "litestream"), "not a folder");
    const error = await restoreGeneration({
      litestreamBin: bin,
      bucket: BUCKET,
      streamKey: STREAM_KEY,
      streamId: "v1",
      generation: GENERATION,
      outPath: join(out, "venue.db"),
      configDir: join(out, "litestream"),
    }).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: "backup.stream_restore_failed" });
    expect((error as { params: unknown }).params).toEqual({ exitCode: null, diskFull: false });
    expect((error as Error).message).not.toContain(out);
    await expect(stat(join(out, "argv"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("abandons a restore that outlives the absolute ceiling even while it grows", async () => {
    const { promise } = await run("endless", { stallMs: 60_000, ceilingMs: 500, pollMs: 50 });
    await expect(promise).rejects.toMatchObject({
      code: "backup.stream_restore_failed",
      params: { exitCode: null, diskFull: false },
    });
  }, 10_000);
});
