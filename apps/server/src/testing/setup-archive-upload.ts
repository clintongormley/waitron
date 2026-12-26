import { afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { receiveRestoreArchive } from "../drive-backup-files.js";
import type { ReceiveArchive } from "../setup-archive-upload.js";
import { createUploadedBackupStore, type UploadedBackupStore } from "../setup-uploaded-backup.js";
import { placeOnDrive, type DriveFile } from "./drive-file.js";

/** Uploads `bytes` under a name with no date and answers the `file` a page sends for it. */
export async function uploadTo(
  store: UploadedBackupStore,
  bytes: Uint8Array,
): Promise<{ uploaded: string }> {
  const request = new Request("https://box.test/", {
    method: "POST",
    body: Uint8Array.from(bytes),
  });
  return { uploaded: (await store.receive(request, "renamed.enc", async () => {})).id };
}

export type SetupArchiveReceiver = ReceiveArchive & {
  /** Places `bytes` on a drive this receiver reads, answering the `file` a request names. */
  onDrive(bytes: Uint8Array): Promise<DriveFile>;
  /** Uploads `bytes` to the box, answering the `file` a request names. */
  uploaded(bytes: Uint8Array): Promise<{ uploaded: string }>;
  /** The drives folder this test's receiver reads. */
  drivesRoot(): Promise<string>;
};

/** Setup's receiver over a drives folder of the test's own: a drive route takes a JSON body
 * naming a file {@link SetupArchiveReceiver.onDrive} placed or
 * {@link SetupArchiveReceiver.uploaded} sent; any other request is an upload. */
export function useSetupArchiveUpload(): SetupArchiveReceiver {
  let dir: Promise<string> | undefined;
  const testDir = () => (dir ??= mkdtemp(join(tmpdir(), "setup-route-archive-")));
  let store: UploadedBackupStore | undefined;
  const uploads = async () =>
    (store ??= createUploadedBackupStore(join(await testDir(), "uploads")));
  afterEach(async () => {
    const held = dir;
    dir = undefined;
    store = undefined;
    if (held !== undefined) await rm(await held, { recursive: true, force: true });
  });
  const drivesRoot = async () => join(await testDir(), "drives");
  const receive: ReceiveArchive = async (request, options) => {
    const staging = await mkdtemp(join(await testDir(), "staging-"));
    return receiveRestoreArchive(staging, await drivesRoot(), await uploads())(request, options);
  };
  return Object.assign(receive, {
    onDrive: async (bytes: Uint8Array) => placeOnDrive(await drivesRoot(), bytes),
    uploaded: async (bytes: Uint8Array) => uploadTo(await uploads(), bytes),
    drivesRoot,
  });
}
