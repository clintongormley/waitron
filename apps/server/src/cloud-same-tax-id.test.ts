import { expect, it } from "vitest";
import { installationFixture } from "../test/cloud-installation-fixture.js";

const taxId = "B12345674";
const sameTaxIdBodies = [undefined, "", "B2"].map((letters) =>
  JSON.stringify({ servicesVersion: 2, sameTaxId: { taxId, letters } }),
);
const connected = () =>
  installationFixture(undefined, { emailConfiguration: true, sameTaxIdBodies });

it("asks without reserving letters and sends even an explicit choice of none", async () => {
  const f = await connected();
  try {
    await f.client.refresh();
    const venues = [
      { name: "Bar A", letters: "" },
      { name: null, letters: null },
    ];
    f.patch({ sameTaxId: venues });
    const before = f.requests.length;
    for (const letters of [undefined, "", "B2"])
      expect(await f.client.sameTaxId(taxId, letters)).toEqual(venues);
    expect(f.requests.slice(before).map((request) => request[7])).toEqual(sameTaxIdBodies);
    f.patch({ sameTaxId: [{ name: "Bar A", letters: 3 }] });
    expect(await f.client.sameTaxId(taxId)).toBeUndefined();
  } finally {
    await f.close();
  }
});

it("keeps the pass when an older Cloud refuses the question", async () => {
  const f = await connected();
  try {
    await f.client.refresh();
    f.fail("invalid_proof");
    expect(await f.client.sameTaxId(taxId)).toBeUndefined();
    f.fail("");
    f.patch({ sameTaxId: [] });
    const before = f.requests.length;
    expect(await f.client.sameTaxId(taxId)).toEqual([]);
    expect(f.requests.slice(before).map((request) => request[2])).toEqual(["configuration"]);
  } finally {
    await f.close();
  }
});

it("sends nothing before pairing", async () => {
  const f = await installationFixture(undefined, { unpaired: true });
  try {
    expect(await f.client.sameTaxId(taxId)).toBeUndefined();
    expect(f.requests).toEqual([]);
  } finally {
    await f.close();
  }
});

it("stops waiting for a silent Cloud after three seconds", async () => {
  const f = await connected();
  let release!: () => void;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  try {
    await f.client.refresh();
    f.delay(() => hold);
    const start = Date.now();
    expect(await f.client.sameTaxId(taxId)).toBeUndefined();
    expect(Date.now() - start).toBeGreaterThanOrEqual(2900);
  } finally {
    release();
    await f.close();
  }
}, 5000);
