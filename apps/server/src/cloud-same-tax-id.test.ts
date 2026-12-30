import { expect, it } from "vitest";
import { refuseGoLive } from "./go-live-refused.js";
import { runCloudConnectionForTest } from "./testing/cloud-connection-job.js";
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

it("reports live letters on regular contact, retries a missing answer and then stops", async () => {
  const f = await installationFixture(undefined, {
    unpaired: true,
    emailConfiguration: true,
    sameTaxIdBodies,
  });
  const controller = new AbortController();
  const attempts = () => f.requests.filter((v) => v[7] === sameTaxIdBodies[2]).length;
  const counts: number[] = [];
  const errors: unknown[] = [];
  try {
    await runCloudConnectionForTest({
      connection: f.client,
      isPrimary: () => true,
      live: true,
      onError: (error) => errors.push(error),
      liveVenue: async () => {
        if (counts.length === 1) refuseGoLive("business_day_waiting");
        return { taxId, letters: "B2" };
      },
      signal: controller.signal,
      sleep: async () => {
        counts.push(attempts());
        if (counts.length === 1) {
          await f.client.start();
          f.approve();
          const { requestId } = await f.client.check();
          await f.client.complete(
            {
              requestId: requestId!,
              organisationId: f.organisationId,
              legalBusinessId: f.legalBusinessId,
            },
            async () => {},
          );
        }
        if (counts.length === 3) f.patch({ sameTaxId: [] });
        if (counts.length === 5) controller.abort();
      },
    });
    expect(counts).toEqual([0, 0, 1, 2, 2]);
    expect(errors).toEqual([]);
    expect((await f.client.status()).installation?.state).toBe("active");
  } finally {
    await f.close();
  }
});

it("Preparation makes regular contact without reserving letters", async () => {
  const f = await connected();
  const controller = new AbortController();
  try {
    await runCloudConnectionForTest({
      connection: f.client,
      isPrimary: () => true,
      live: false,
      liveVenue: async () => ({ taxId, letters: "" }),
      signal: controller.signal,
      sleep: async () => controller.abort(),
    });
    expect((await f.client.status()).installation?.state).toBe("active");
    expect(f.requests.map((v) => v[7])).not.toContain(sameTaxIdBodies[1]);
  } finally {
    await f.close();
  }
});

it("stops a pending report when the box stops, keeping the connection", async () => {
  const f = await connected();
  const controller = new AbortController();
  let release!: () => void;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  try {
    await f.client.refresh();
    f.delay(() => {
      controller.abort();
      return hold;
    });
    const start = Date.now();
    expect(await f.client.sameTaxId(taxId, "B2", controller.signal)).toBeUndefined();
    expect(controller.signal.aborted).toBe(true);
    expect(Date.now() - start).toBeLessThan(2500);
    expect((await f.client.status()).installation?.state).toBe("active");
  } finally {
    release();
    await f.close();
  }
}, 5000);
