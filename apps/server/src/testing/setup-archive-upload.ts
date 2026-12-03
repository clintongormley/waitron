import { afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { receiveRestoreArchive } from "../drive-backup-files.js";
import type { ReceiveArchive } from "../setup-archive-upload.js";
import { placeOnDrive, type DriveFile } from "./drive-file.js";

export type SetupArchiveReceiver = ReceiveArchive & {
  /** Places `bytes` on a drive this receiver reads, answering the `file` a request names. */
  onDrive(bytes: Uint8Array): Promise<DriveFile>;
  /** The drives folder this test's receiver reads. */
  drivesRoot(): Promise<string>;
};

/** Setup's receiver over a drives folder of the test's own: a drive route takes a JSON body
 * naming a file {@link SetupArchiveReceiver.onDrive} placed; any other request is an upload. */
export function useSetupArchiveUpload(): SetupArchiveReceiver {
  let dir: Promise<string> | undefined;
  const testDir = () => (dir ??= mkdtemp(join(tmpdir(), "setup-route-archive-")));
  afterEach(async () => {
    const held = dir;
    dir = undefined;
    if (held !== undefined) await rm(await held, { recursive: true, force: true });
  });
  const drivesRoot = async () => join(await testDir(), "drives");
  const receive: ReceiveArchive = async (request, options) => {
    const staging = await mkdtemp(join(await testDir(), "staging-"));
    return receiveRestoreArchive(staging, await drivesRoot())(request, options);
  };
  return Object.assign(receive, {
    onDrive: async (bytes: Uint8Array) => placeOnDrive(await drivesRoot(), bytes),
    drivesRoot,
  });
}
