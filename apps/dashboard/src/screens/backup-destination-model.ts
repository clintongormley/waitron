import { normalisePrefix } from "@waitron/shared";
import type { ArchiveChoice, BackupDestinationView, BackupStatusView } from "../api/backup-api.js";

export type BucketChoice = "none" | "custom-s3";

type HeldBucket = Extract<BackupDestinationView, { kind: "s3" }>;

export const SUGGESTED_FOLDER = "/var/lib/waitron/backups";

/** The fields of another bucket, as typed; `secretAccessKey` is write-only and never prefilled. */
export interface CustomBucket {
  endpoint: string;
  region: string;
  bucket: string;
  prefix: string;
  accessKeyId: string;
  secretAccessKey: string;
}

export const EMPTY_CUSTOM: CustomBucket = {
  endpoint: "",
  region: "",
  bucket: "",
  prefix: "",
  accessKeyId: "",
  secretAccessKey: "",
};

export function hasUnusableFolder(prefix: string): boolean {
  const root = normalisePrefix(prefix);
  return (
    root !== "" &&
    root
      .slice(0, -1)
      .split("/")
      .some((segment) => segment === "" || segment === "." || segment === "..")
  );
}

/** Where the server's `archiveNamespace` puts archives in a bucket. */
export function streamLocation(place: { bucket: string; prefix: string }): string {
  return `${place.bucket}/${normalisePrefix(place.prefix)}`;
}

export function heldBucket(status: BackupStatusView | undefined): HeldBucket | null {
  return status?.destinations.find((d): d is HeldBucket => d.kind === "s3") ?? null;
}

export interface BucketPlace {
  endpoint: string | null;
  region: string;
  bucket: string;
  prefix: string;
  accessKeyId: string;
}

function samePlace(a: BucketPlace, b: BucketPlace): boolean {
  return (
    a.endpoint === b.endpoint &&
    a.region === b.region &&
    a.bucket === b.bucket &&
    normalisePrefix(a.prefix) === normalisePrefix(b.prefix) &&
    a.accessKeyId === b.accessKeyId
  );
}

export function keepsHeldSecret(custom: CustomBucket, held: BucketPlace | null): boolean {
  return (
    held !== null &&
    samePlace(
      { ...held, endpoint: held.endpoint ?? "" },
      {
        endpoint: custom.endpoint.trim(),
        region: custom.region.trim(),
        bucket: custom.bucket.trim(),
        prefix: custom.prefix.trim(),
        accessKeyId: custom.accessKeyId.trim(),
      },
    )
  );
}

export function openingDestinations(status: BackupStatusView): {
  folderOn: boolean;
  folder: string;
  bucket: BucketChoice;
  custom: CustomBucket;
} {
  const stored = status.destinations.find((d) => d.kind === "local-fs");
  const held = heldBucket(status);
  const nowhere = stored === undefined && held === null && !status.cloud;
  const folderOn = stored !== undefined || nowhere;
  const folder = stored?.dir ?? (nowhere && !status.enabled ? SUGGESTED_FOLDER : "");
  if (held === null) return { folderOn, folder, bucket: "none", custom: { ...EMPTY_CUSTOM } };
  return {
    folderOn,
    folder,
    bucket: "custom-s3",
    custom: {
      endpoint: held.endpoint ?? "",
      region: held.region,
      bucket: held.bucket,
      prefix: held.prefix,
      accessKeyId: held.accessKeyId,
      secretAccessKey: "",
    },
  };
}

/** The folder, when on, is listed before the bucket. */
export function destinationsBody(
  folderOn: boolean,
  folder: string,
  bucket: BucketChoice,
  custom: CustomBucket,
): ArchiveChoice[] {
  const list: ArchiveChoice[] = folderOn ? [{ kind: "local-fs", dir: folder.trim() }] : [];
  if (bucket === "custom-s3") list.push(customBody(custom));
  return list;
}

function customBody(custom: CustomBucket): ArchiveChoice {
  const endpoint = custom.endpoint.trim();
  const prefix = custom.prefix.trim();
  return {
    kind: "custom-s3",
    ...(endpoint === "" ? {} : { endpoint }),
    region: custom.region.trim(),
    bucket: custom.bucket.trim(),
    ...(prefix === "" ? {} : { prefix }),
    accessKeyId: custom.accessKeyId.trim(),
    ...(custom.secretAccessKey === "" ? {} : { secretAccessKey: custom.secretAccessKey }),
  };
}
