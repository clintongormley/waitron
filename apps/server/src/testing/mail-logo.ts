import { withTransaction, type Database } from "@waitron/db";
import { uploadImage } from "@waitron/media";
import { samplePreparedImage } from "@waitron/media/testing/sample-image.js";
import { putThemeInUse } from "./theme-logo.js";

export async function setMailLogo(db: Database) {
  const source = await samplePreparedImage({ width: 100, height: 40 });
  const { image } = await withTransaction(db, (tx) =>
    uploadImage(tx, { image: source, names: { es: "Logo", en: "Logo" } }),
  );
  await putThemeInUse(db, { light: image.filename });
}
