import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  DeleteObjectCommand,
  GetBucketEncryptionCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutBucketEncryptionCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import { bucketKey } from "./names.js";
import { generationPrefix } from "./generations.js";
import type { StoreCall } from "./object-store.js";
import { PROBE_PREFIX, type ProbeResult } from "./probe.js";
import {
  createBucketClient,
  nameOf,
  requestFailed,
  statusOf,
  type BucketConfig,
} from "./s3-client.js";

export async function verifyStreamKey(
  bucket: BucketConfig,
  generation: string,
  streamKey: string,
  call?: StoreCall & { readSize?: boolean },
): Promise<number | void> {
  const client = createBucketClient(bucket);
  const sent = { abortSignal: call?.signal };
  const prefix = bucketKey(bucket, generationPrefix(generation));
  try {
    let token: string | undefined;
    let key: string | undefined;
    let lastTransaction = "";
    do {
      const page = await client.send(
        new ListObjectsV2Command({
          Bucket: bucket.bucket,
          Prefix: prefix,
          ContinuationToken: token,
        }),
        sent,
      );
      for (const { Key } of page.Contents ?? []) {
        if (!Key?.startsWith(prefix)) continue;
        // Compaction levels sort before transaction numbers in the object name.
        const end = /^[0-9a-f]{4}\/[0-9a-f]{16}-([0-9a-f]{16})\.ltx$/.exec(
          Key.slice(prefix.length),
        )?.[1];
        if (end && end > lastTransaction) {
          key = Key;
          lastTransaction = end;
          if (!call?.readSize) break;
        }
      }
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token !== undefined && (!key || call?.readSize));
    if (!key) throw new Error("NoDatabaseObject");
    const response = await client.send(
      new GetObjectCommand({
        Bucket: bucket.bucket,
        Key: key,
        Range: call?.readSize ? "bytes=0-15" : "bytes=0-0",
        SSECustomerAlgorithm: "AES256",
        SSECustomerKey: streamKey,
        SSECustomerKeyMD5: createHash("md5")
          .update(Buffer.from(streamKey, "base64"))
          .digest("base64"),
      }),
      sent,
    );
    if (response.Body === undefined) throw new Error("IncompleteResponse");
    const bytes = await response.Body.transformToByteArray();
    if (!call?.readSize) return;
    const header = Buffer.from(bytes);
    if (header.length !== 16 || header.toString("latin1", 0, 4) !== "LTX1")
      throw new Error("InvalidHeader");
    const pageSize = header.readUInt32BE(8);
    const pages = header.readUInt32BE(12);
    if (pageSize < 512 || pageSize > 65536 || (pageSize & (pageSize - 1)) !== 0 || !pages)
      throw new Error("InvalidSize");
    return pageSize * pages;
  } catch (error) {
    throw requestFailed("get", prefix, statusOf(error), nameOf(error));
  } finally {
    client.destroy();
  }
}

/** A failed settings read must never be followed by replacing unknown bucket rules. */
export async function prepareBucketEncryption(
  bucket: BucketConfig,
  clientFor: typeof createBucketClient = createBucketClient,
  call?: StoreCall & { mode?: "test" | "save" },
): Promise<ProbeResult> {
  const client = clientFor(bucket);
  const sent = { abortSignal: call?.signal };
  const key = bucketKey(bucket, `${PROBE_PREFIX}encryption-${randomUUID()}`);
  const bytes = randomBytes(32);
  const headers = (secret: Buffer) => ({
    SSECustomerAlgorithm: "AES256",
    SSECustomerKey: secret.toString("base64"),
    SSECustomerKeyMD5: createHash("md5").update(secret).digest("base64"),
  });
  const secret = randomBytes(32);
  let wrote = false;
  let operation: "get" | "put" = "get";
  let requestedKey = bucket.bucket;
  const unavailable = (): ProbeResult => ({
    ok: false,
    reason: "encryption_unavailable",
    detail: "customer-key storage could not be verified",
  });
  try {
    try {
      const { ServerSideEncryptionConfiguration: settings } = await client.send(
        new GetBucketEncryptionCommand({ Bucket: bucket.bucket }),
        sent,
      );
      if (
        settings?.Rules?.some((rule) =>
          rule.BlockedEncryptionTypes?.EncryptionType?.includes("SSE-C"),
        )
      ) {
        if (call?.mode === "test")
          return {
            ok: false,
            reason: "encryption_blocked",
            detail: "customer keys are blocked by storage settings",
          };
        operation = "put";
        await client.send(
          new PutBucketEncryptionCommand({
            Bucket: bucket.bucket,
            ServerSideEncryptionConfiguration: {
              ...settings,
              Rules: settings.Rules.map((rule) => ({
                ...rule,
                ...(rule.BlockedEncryptionTypes?.EncryptionType?.includes("SSE-C")
                  ? { BlockedEncryptionTypes: { EncryptionType: ["NONE"] } }
                  : {}),
              })),
            },
          }),
          sent,
        );
      }
    } catch (error) {
      if (statusOf(error) === null) throw error;
      // A provider may already honour keys without offering this settings API or Put permission.
    }
    requestedKey = key;
    operation = "put";
    wrote = true;
    await client.send(
      new PutObjectCommand({
        Bucket: bucket.bucket,
        Key: key,
        Body: bytes,
        IfNoneMatch: "*",
        ...headers(secret),
      }),
      sent,
    );
    operation = "get";
    const correct = await client.send(
      new GetObjectCommand({ Bucket: bucket.bucket, Key: key, ...headers(secret) }),
      sent,
    );
    if (
      !correct.Body ||
      Buffer.compare(Buffer.from(await correct.Body.transformToByteArray()), bytes) !== 0
    ) {
      return unavailable();
    }
    for (const control of [headers(randomBytes(32)), {}]) {
      try {
        const readable = await client.send(
          new GetObjectCommand({ Bucket: bucket.bucket, Key: key, ...control }),
          sent,
        );
        await readable.Body?.transformToByteArray();
        return {
          ok: false,
          reason: "encryption_ignored",
          detail: "the object was readable without the matching key",
        };
      } catch (error) {
        const status = statusOf(error);
        if (status === null) throw error;
        if (status !== 400 && status !== 403) return unavailable();
      }
    }
    return { ok: true };
  } catch (error) {
    if (statusOf(error) === null) throw requestFailed(operation, requestedKey, null, nameOf(error));
    return unavailable();
  } finally {
    // Under `call`'s signal too, so a cancelled check can leave its object behind.
    try {
      if (wrote) {
        await client.send(new DeleteObjectCommand({ Bucket: bucket.bucket, Key: key }), sent);
      }
    } catch {
      // A unique probe name prevents a failed cleanup from replacing another check's object.
    }
    client.destroy();
  }
}
