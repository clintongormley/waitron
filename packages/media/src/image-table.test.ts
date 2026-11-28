import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { CORE_MIGRATIONS } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

const photo = (digit: string) => `${digit.repeat(64)}.jpg`;

async function imageExists(filename: string): Promise<boolean> {
  const rows = await suite.db.execute(sql`select 1 from media_images where filename = ${filename}`);
  return rows.rows.length === 1;
}

it("has no alt text or labels columns", async () => {
  const columns = await suite.db.execute<{ name: string }>(
    sql`select name from pragma_table_info('media_images') order by cid`,
  );
  expect(columns.rows.map((column) => column.name)).toEqual([
    "id",
    "filename",
    "names",
    "created_at",
    "updated_at",
    "original_hash",
    "source_hash",
    "focus_x",
    "focus_y",
    "zoom",
    "revision",
    "original_filename",
    "width",
    "height",
  ]);
});

it("keeps the table's indexes", async () => {
  const indexes = await suite.db.execute<{ name: string }>(sql`
    select name from sqlite_master
    where type = 'index' and tbl_name = 'media_images' and name not glob 'sqlite_*'
    order by name`);
  expect(indexes.rows.map((index) => index.name)).toEqual([
    "media_images_date_idx",
    "media_images_filename_key",
    "media_images_original_hash_idx",
    "media_images_source_hash_idx",
  ]);
});

it("refuses names that are not an object, and accepts names that are", async () => {
  const insert = async (filename: string, names: string): Promise<void> => {
    await suite.db.execute(
      sql`insert into media_blobs(hash,format,bytes) values (${filename.slice(0, 64)},'jpg',x'1234')`,
    );
    await suite.db.execute(sql`
      insert into media_images (id, filename, names, original_hash, created_at, updated_at, width, height)
      values (${filename}, ${filename}, ${names}, ${filename.slice(0, 64)}, '2026-10-01T00:00:00.000Z', '2026-10-01T00:00:00.000Z', 8, 6)`);
  };
  await expect(insert(photo("a"), "[]")).rejects.toMatchObject({
    message: expect.stringContaining("media_images_names_ck"),
  });
  await insert(photo("b"), "{}");
  expect(await imageExists(photo("b"))).toBe(true);
});

it("refuses nonpositive or fractional photo dimensions", async () => {
  const filename = photo("a");
  await suite.db.execute(
    sql`insert into media_blobs(hash,format,bytes) values (${filename.slice(0, 64)},'jpg',x'1234')`,
  );
  const insert = (width: number, height: number) =>
    suite.db.execute(sql`
    insert into media_images (id, filename, names, original_hash, created_at, updated_at, width, height)
    values (${filename}, ${filename}, '{}', ${filename.slice(0, 64)}, '2026-10-01T00:00:00.000Z', '2026-10-01T00:00:00.000Z', ${width}, ${height})`);
  expect(() => insert(0, 6)).toThrow("media_images_width_ck");
  expect(() => insert(8, 6.5)).toThrow("media_images_height_ck");
  insert(8, 6);
  expect(await imageExists(filename)).toBe(true);
});
