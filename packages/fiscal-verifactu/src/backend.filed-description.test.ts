import { beforeEach, describe, expect, it } from "vitest";
import { recordSale } from "@waitron/core";
import { withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { saleId as brandSaleId } from "@waitron/shared";
import type { NodeId, SaleId, SeriesId } from "@waitron/shared";
import { TEST_MIGRATIONS } from "../test/migrations.js";
import { seedTaxpayerWithSif } from "../test/fixtures.js";
import { fixedVersionOf, saleInput, steadyClock } from "../test/write-path-fixtures.js";
import { VerifactuBackend } from "./backend.js";

let backend: VerifactuBackend;
let nodeId: NodeId;
let seriesId: SeriesId;

const suite = useVenueDb({ migrations: TEST_MIGRATIONS });

beforeEach(async () => {
  ({ nodeId, seriesId } = await seedTaxpayerWithSif(suite.db));
  backend = new VerifactuBackend({
    deploymentEnvironment: "production",
    clock: steadyClock,
    db: suite.db,
  });
});

async function sell(operationDescription: string): Promise<SaleId> {
  const { saleId } = await withTransaction(suite.db, (tx) =>
    recordSale(tx, backend, saleInput({ nodeId, seriesId, operationDescription })),
  );
  return saleId;
}

function filedDescription(saleId: SaleId) {
  return withTransaction(suite.db, (tx) => backend.filedOperationDescription(tx, saleId));
}

describe("filedOperationDescription", () => {
  it("answers the description the sale was filed with", async () => {
    const saleId = await sell("Restaurant service, terrace");
    expect(await filedDescription(saleId)).toBe("Restaurant service, terrace");
  });

  it("answers the latest description after each description fix", async () => {
    const saleId = await sell("Restaurant service, terrace");
    await fixedVersionOf(suite.db, nodeId, saleId, null, null, "Restaurant service, dining room");
    expect(await filedDescription(saleId)).toBe("Restaurant service, dining room");
    await fixedVersionOf(suite.db, nodeId, saleId, null, null, "Restaurant service, bar");
    expect(await filedDescription(saleId)).toBe("Restaurant service, bar");
  });

  it("answers the alta's description after the sale is voided", async () => {
    const saleId = await sell("Restaurant service, terrace");
    await withTransaction(suite.db, (tx) => backend.recordVoid(tx, saleId, "staff error", nodeId));
    expect(await filedDescription(saleId)).toBe("Restaurant service, terrace");
  });

  it("answers undefined for a sale with no alta", async () => {
    expect(
      await filedDescription(brandSaleId("00000000-0000-4000-8000-000000000000")),
    ).toBeUndefined();
  });
});
