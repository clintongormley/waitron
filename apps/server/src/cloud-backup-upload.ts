import { constants } from "node:fs";
import { open } from "node:fs/promises";
import type { Readable } from "node:stream";
import { Agent, request } from "node:https";
import { createHash } from "node:crypto";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { AppError } from "@waitron/shared";
import {
  CLOUD_GRANT_MARGIN_MS,
  MAX_CLOUD_ARCHIVE_BYTES,
  watchCloudTransfer,
} from "./cloud-backup-limits.js";
import { signedUploadAddress, type CloudCaptureGrant } from "./cloud-backup.js";
import "./errors.js";

const MAX_BUFFERED_ARCHIVE_BYTES = 512 * 1024 ** 2;

function putSigned(
  url: URL,
  body: Uint8Array | Readable,
  size: number,
  ca: string | undefined,
  signal: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const put = request(
      url,
      {
        method: "PUT",
        headers: { "Content-Length": size, "If-None-Match": "*" },
        ca,
        rejectUnauthorized: true,
        signal,
      },
      (response) => {
        const status = response.statusCode ?? 0;
        // Cloud publication checks the digest and size of an existing object.
        if ((status >= 200 && status < 300) || status === 412) resolve();
        else if (status === 413) reject(tooLarge());
        else reject(Error());
        // The status is the whole reply. A refusal can arrive while the file is still streaming.
        response.destroy();
        put.destroy();
      },
    );
    put.once("error", reject);
    if (body instanceof Uint8Array) put.end(body);
    else {
      body.once("error", (error) => put.destroy(error));
      body.pipe(put);
    }
  });
}

function tooLarge() {
  return new AppError("cloud.unavailable", {}, { reason: "archive_too_large" });
}

function uploadFailure(error: unknown) {
  return error instanceof AppError && error.reason === "archive_too_large"
    ? error
    : new AppError("cloud.unavailable", {});
}

async function upload(
  grant: CloudCaptureGrant,
  body: Uint8Array | Readable,
  size: number,
  options: { ca?: string; signal?: AbortSignal },
): Promise<void> {
  let client: S3Client | undefined;
  const transfer = body instanceof Uint8Array ? undefined : watchCloudTransfer(options.signal);
  try {
    const url = new URL(grant.location.endpoint);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash ||
      grant.incomingKey !== "incoming/" + grant.id ||
      !Number.isFinite(Date.parse(grant.expiresAt)) ||
      Date.parse(grant.expiresAt) <= Date.now() ||
      size === 0 ||
      size > (body instanceof Uint8Array ? MAX_BUFFERED_ARCHIVE_BYTES : MAX_CLOUD_ARCHIVE_BYTES)
    )
      throw Error();
    if (!(body instanceof Uint8Array)) {
      // Attaching a data listener before the HTTP client pipes the file must not start it flowing.
      body.pause().on("data", transfer!.progress);
    }
    const timeout = transfer?.signal ?? AbortSignal.timeout(30_000);
    const signal =
      !transfer && options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
    if (grant.uploadUrl !== undefined) {
      const address = signedUploadAddress(
        grant.uploadUrl,
        url,
        grant.location.bucket,
        grant.incomingKey,
      );
      await putSigned(address, body, size, options.ca, signal);
      return;
    }
    client = new S3Client({
      endpoint: grant.location.endpoint,
      region: grant.location.region,
      credentials: grant.credentials,
      forcePathStyle: true,
      maxAttempts: 1,
      requestChecksumCalculation: "WHEN_REQUIRED",
      // Explicit so NODE_TLS_REJECT_UNAUTHORIZED=0 cannot switch it off.
      requestHandler: { httpsAgent: new Agent({ ca: options.ca, rejectUnauthorized: true }) },
    });
    try {
      await client.send(
        new PutObjectCommand({
          Bucket: grant.location.bucket,
          Key: grant.incomingKey,
          Body: body,
          ContentLength: size,
          IfNoneMatch: "*",
        }),
        { abortSignal: signal },
      );
    } catch (error) {
      const httpStatus =
        error && typeof error === "object" && "$metadata" in error
          ? (error.$metadata as { httpStatusCode?: number } | undefined)?.httpStatusCode
          : undefined;
      if (httpStatus === 413) throw tooLarge();
      // Upload authority cannot read. Cloud publication compares the existing object's digest and size.
      if (httpStatus !== 412) throw error;
    }
  } catch (error) {
    throw uploadFailure(error);
  } finally {
    transfer?.close();
    client?.destroy();
  }
}

export async function uploadCloudCapture(
  grant: CloudCaptureGrant,
  bytes: Uint8Array,
  options: { ca?: string; signal?: AbortSignal } = {},
): Promise<{ digest: string; size: number }> {
  await upload(grant, bytes, bytes.length, options);
  return { digest: createHash("sha256").update(bytes).digest("hex"), size: bytes.length };
}
export async function uploadCloudCaptureFile(
  grant: CloudCaptureGrant,
  path: string,
  receipt: { digest: string; size: number },
  options: { ca?: string; signal?: AbortSignal } = {},
): Promise<{ digest: string; size: number }> {
  try {
    options.signal?.throwIfAborted();
    const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    const hash = createHash("sha256");
    try {
      const stat = await handle.stat();
      if (
        !stat.isFile() ||
        stat.size !== receipt.size ||
        stat.size < 1 ||
        stat.size > MAX_CLOUD_ARCHIVE_BYTES
      )
        throw Error();
      const buffer = Buffer.alloc(65536);
      let offset = 0;
      while (offset < stat.size) {
        options.signal?.throwIfAborted();
        const { bytesRead } = await handle.read(
          buffer,
          0,
          Math.min(buffer.length, stat.size - offset),
          offset,
        );
        if (!bytesRead) throw Error();
        hash.update(buffer.subarray(0, bytesRead));
        offset += bytesRead;
      }
      if (hash.digest("hex") !== receipt.digest) throw Error();
    } finally {
      await handle.close();
    }
    // A fresh grant needs a fresh stream. A consumed stream cannot be replayed.
    if (Date.parse(grant.expiresAt) - Date.now() <= CLOUD_GRANT_MARGIN_MS) throw Error();
    const source = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    const body = source.createReadStream();
    try {
      await upload(grant, body, receipt.size, options);
    } finally {
      body.destroy();
      await source.close();
    }
    return receipt;
  } catch (error) {
    throw uploadFailure(error);
  }
}
