import { WRONG_MASTER_KEY } from "./testing/master-key.js";
import { seriesWithNextNumber } from "@waitron/db/testing/seed.js";
import { readSettings, BUSINESS_DAY_SETTINGS } from "@waitron/db";
import { sql } from "drizzle-orm";
import { decodeMasterKeyCode } from "@waitron/shared";
import {
  archiveHost,
  bucketCommand,
  key,
  recordedRecoveryRows,
  recoveryInvoices,
  suite,
} from "../test/hour-recovery-host.js";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { expect, it } from "vitest";
import { invoiceSeries, openVenueDatabase } from "@waitron/db";
import { restoreFromArtifact } from "./restore.js";
import { previewRecoveryArchive } from "./recovery-backup-preview.js";
import { packSealedArchive } from "./testing/master-key-archive.js";
import { encryptArtifact } from "./artifact-cipher.js";
import { runRestore } from "./restore-command.js";
import { writeStreamRestore } from "./restore-stream.js";
import { createSelectedRecoveryPreparation } from "./recovery-preparation.js";

async function savedZone(timeZone: string) {
  await suite.db.run(
    sql`update settings set doc = json_set(doc, '$.timeZone', ${timeZone}) where module = 'business_day'`,
  );
}

it.each(["", "Not/A_Zone", "+02:00", "UTC"])(
  "retains the raw saved zone %j through real archive preview, preparation and placement",
  async (timeZone) => {
    await recoveryInvoices();
    await savedZone(timeZone);
    const preparing = archiveHost();
    await expect(preparing).resolves.toMatchObject({
      options: { selected: { fiscalSelection: { timeZone } } },
    });
    const f = await preparing;
    expect(f.options.selected.fiscalSelection).toEqual({
      country: "ES",
      fiscalTerritory: "ES-common",
      timeZone,
      module: "fiscal-verifactu",
    });
    const before = await recordedRecoveryRows(suite.db);
    const originalSeries = await suite.db.select(seriesWithNextNumber).from(invoiceSeries);
    await restoreFromArtifact({
      ...f.restore,
      modules: f.service.modules,
      withModuleOperations: f.service.runner(f.outcome.input),
    });
    const placed = await openVenueDatabase(f.roots.venueDir);
    try {
      const [venueDoc] = await readSettings(placed.venue, BUSINESS_DAY_SETTINGS).then(({ doc }) => [
        doc,
      ]);
      expect(venueDoc!.timeZone).toBe(timeZone);
      expect(await recordedRecoveryRows(placed.venue)).toEqual(before);
      const after = await placed.venue.select(seriesWithNextNumber).from(invoiceSeries);
      for (const row of originalSeries)
        expect(after.find((entry) => entry.id === row.id)).toEqual({
          ...row,
          retiredAt: expect.any(Date),
        });
      expect(
        after
          .filter((row) => row.retiredAt === null)
          .map(({ code, nextNumber }) => ({ code, nextNumber })),
      ).toEqual([
        { code: "A-0CNQT", nextNumber: 1 },
        { code: "FF-0CNQT", nextNumber: 1 },
        { code: "R-0CNQT", nextNumber: 1 },
        { code: "RF-0CNQT", nextNumber: 1 },
      ]);
    } finally {
      await placed.close();
    }
  },
);

it("retains an invalid zone through signed-pointer bucket preview, preparation and the restore command", async () => {
  const before = await recoveryInvoices();
  await savedZone("Not/A_Zone");
  const preparing = bucketCommand();
  await expect(preparing).resolves.toMatchObject({
    f: { options: { selected: { fiscalSelection: { timeZone: "Not/A_Zone" } } } },
  });
  const entry = await preparing;
  const output: string[] = [];
  expect(
    await runRestore({ ...entry.deps, out: (line) => output.push(line) }),
    output.join("\n"),
  ).toBe(0);
  expect(entry.failures).toEqual([]);
  const placed = await openVenueDatabase(entry.f.roots.venueDir);
  try {
    const [venueDoc] = await readSettings(placed.venue, BUSINESS_DAY_SETTINGS).then(({ doc }) => [
      doc,
    ]);
    expect(venueDoc!.timeZone).toBe("Not/A_Zone");
    expect(await recordedRecoveryRows(placed.venue)).toEqual(before);
    expect(
      (await placed.venue.select(seriesWithNextNumber).from(invoiceSeries))
        .filter((row) => row.retiredAt === null)
        .map(({ code, nextNumber }) => ({ code, nextNumber })),
    ).toEqual([
      { code: "A-0CNSP", nextNumber: 1 },
      { code: "FF-0CNSP", nextNumber: 1 },
      { code: "R-0CNSP", nextNumber: 1 },
      { code: "RF-0CNSP", nextNumber: 1 },
    ]);
  } finally {
    await placed.close();
  }
});

it.each(["archive", "stream"] as const)(
  "a wrong %s master key still refuses before placement with an invalid zone",
  async (kind) => {
    await savedZone("Not/A_Zone");
    const f = await archiveHost(kind);
    const destination = join(f.roots.venueDir, "venue.db");
    await suite.node.archiveTo(join(f.roots.venueDir, "node.db"));
    await writeFile(destination, "original destination");
    const service = createSelectedRecoveryPreparation({ ...f.options, secret: WRONG_MASTER_KEY });
    await expect(
      service.prepare({ action: "clock-challenge" }, { onBox: false }),
    ).rejects.toMatchObject({
      code: "promotion.break_glass_invalid",
    });
    const restore = {
      ...f.restore,
      modules: service.modules,
      withModuleOperations: service.runner(f.outcome.input),
    };
    await expect(
      kind === "archive"
        ? restoreFromArtifact(restore)
        : writeStreamRestore({ ...restore, databasePath: f.database, entries: f.entries }),
    ).rejects.toMatchObject({ code: "promotion.break_glass_invalid" });
    expect(await readFile(destination, "utf8")).toBe("original destination");
  },
);

it("an artifact naming an unknown recovery node still refuses before placement", async () => {
  const f = await archiveHost();
  await savedZone("Not/A_Zone");
  await suite.db.archiveTo(f.database);
  const entries = f.entries.map((entry) =>
    entry.name === "secrets/trading.env"
      ? {
          ...entry,
          bytes: Buffer.from(`WAITRON_NODE_ID=00000000-0000-4000-8000-000000000099\n`),
        }
      : entry,
  );
  const restore = {
    ...f.restore,
    artifact: encryptArtifact(
      packSealedArchive(
        [...entries, { name: "db.dump", bytes: await readFile(f.database) }],
        decodeMasterKeyCode(key.secret),
      ),
      "archive password",
    ),
  };
  const destination = join(f.roots.venueDir, "venue.db");
  await suite.node.archiveTo(join(f.roots.venueDir, "node.db"));
  await writeFile(destination, "original destination");
  await expect(previewRecoveryArchive(restore)).rejects.toMatchObject({
    code: "restore.identity_unknown",
  });
  await expect(
    restoreFromArtifact({
      ...restore,
      modules: f.service.modules,
      withModuleOperations: f.service.runner(f.outcome.input),
    }),
  ).rejects.toMatchObject({
    code: "restore.identity_unknown",
  });
  expect(await readFile(destination, "utf8")).toBe("original destination");
});
