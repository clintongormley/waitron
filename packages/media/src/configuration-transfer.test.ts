import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { validateMediaConfiguration as validateMediaConfigurationRaw } from "./configuration-transfer.js";
import { samplePreparedImage } from "./testing/sample-image.js";
function validate(
  input: Parameters<typeof validateMediaConfigurationRaw>[0],
  contentLanguages: unknown = { defaultLanguage: "en", languages: ["en", "fr"] },
) {
  return validateMediaConfigurationRaw(input, { contentLanguages } as Parameters<
    typeof validateMediaConfigurationRaw
  >[1]);
}
const bytes = Buffer.from([0xff, 0xd8, 0xff, 1]);
const hash = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");
const defaults = {
  width: 8,
  height: 6,
  source_hash: null as string | null,
  focus_x: 5000,
  focus_y: 5000,
  zoom: 100,
  revision: 1,
  original_filename: null as string | null,
};
function tables() {
  return {
    media_images: [
      {
        ...defaults,
        original_hash: hash(bytes),
        id: "image-a",
        filename: `${createHash("sha256").update(bytes).digest("hex")}.jpg`,
        names: { en: "Bread" },
      },
    ],
    media_blobs: [{ hash: hash(bytes), format: "jpg", bytes: `\\x${bytes.toString("hex")}` }],
  };
}
/**
 * The shape a bundle really carries.
 *
 * `tables()` above stays readable — the metadata as objects — and this renders it the way
 * `exportConfigurationTables` does: `names` is one TEXT column holding JSON
 * (`packages/db/src/schema/columns.ts`), the export takes a raw `select *`, and nothing parses it on
 * the way into the bundle. A fixture in the object shape describes a bundle no venue
 * produces.
 */
function wire(input: ReturnType<typeof tables>) {
  return {
    ...input,
    media_images: input.media_images.map((image) => ({
      ...image,
      names: JSON.stringify(image.names),
    })),
  };
}

it("accepts image data written as \\x-prefixed hex with one matching metadata row", () => {
  expect(() => validate(wire(tables()))).not.toThrow();
  expect(() => validate({})).not.toThrow();
});

it("accepts canonical regional photo names alongside the main name", () => {
  const input = wire(tables());
  input.media_images[0]!.names = JSON.stringify({ en: "Bread", "en-GB": "Roll", "en-US": "Bun" });
  expect(() => validate(input)).not.toThrow();
});

it.each([{ fr: "Bread", "en-gb": "Roll" }, { "fr-FR": "Roll" }])(
  "refuses a noncanonical or regional-only photo names map %j",
  (names) => {
    const input = wire(tables());
    input.media_images[0]!.names = JSON.stringify(names);
    expect(() =>
      validate(input, { defaultLanguage: "fr", languages: ["fr", "en", "en-GB"] }),
    ).toThrow(refused);
  },
);

it("refuses metadata that is not the JSON text a raw read hands back", () => {
  // The object shape, which is what a reader assumes and what the engine never answers.
  const asObjects = tables();
  expect(() => validate(asObjects)).toThrow();
  // And text that is not JSON at all.
  const broken = wire(tables());
  broken.media_images[0]!.names = "{not json";
  expect(() => validate(broken)).toThrow();
});
it.each(["mismatch", "missing", "extra", "duplicate", "type", "hex", "oversize", "name"])(
  "refuses corrupt image data: %s",
  (kind) => {
    const input = tables();
    if (kind === "mismatch") input.media_images[0]!.filename = "0".repeat(64) + ".jpg";
    if (kind === "missing") input.media_blobs = [];
    if (kind === "extra") input.media_images = [];
    if (kind === "duplicate") input.media_blobs.push({ ...input.media_blobs[0]! });
    if (kind === "type") input.media_blobs[0]!.bytes = "\\x010203";
    if (kind === "hex") input.media_blobs[0]!.bytes = "\\xz123";
    if (kind === "oversize") input.media_blobs[0]!.bytes = "\\x" + "00".repeat(5 * 1024 * 1024 + 1);
    if (kind === "name") input.media_images[0]!.names.en = " ";
    expect(() => validate(wire(input))).toThrow();
  },
);

const otherBytes = Buffer.from([0xff, 0xd8, 0xff, 2]);
/** `tables()` plus a second, equally valid image, so a refusal can come from two rows together. */
function twoImages() {
  const input = tables();
  input.media_images.push({
    ...defaults,
    original_hash: hash(otherBytes),
    id: "image-b",
    filename: `${createHash("sha256").update(otherBytes).digest("hex")}.jpg`,
    names: { en: "Juice" },
  });
  input.media_blobs.push({
    hash: hash(otherBytes),
    format: "jpg",
    bytes: `\\x${otherBytes.toString("hex")}`,
  });
  return input;
}
const refused = expect.objectContaining({ code: "image.invalid_metadata" });

it.each([{ width: 0 }, { height: 6.5 }, { width: undefined }])(
  "refuses invalid photo dimensions %j",
  (dimensions) => {
    const input = wire(tables());
    Object.assign(input.media_images[0]!, dimensions);
    expect(() => validate(input)).toThrow(refused);
  },
);

it("accepts two valid images", () => {
  expect(() => validate(wire(twoImages()))).not.toThrow();
});

it("refuses a JPEG original named as a replacement", () => {
  const input = wire(tables());
  input.media_images[0]!.source_hash = hash(bytes);
  expect(() => validate(input)).toThrow(refused);
});
it("refuses a blob and filename relabelled to a format their bytes do not have", () => {
  const input = wire(tables());
  input.media_blobs[0]!.format = "png";
  input.media_images[0]!.filename = `${hash(bytes)}.png`;
  expect(() => validate(input)).toThrow(refused);
});

it("refuses a blob whose hash is not a string", () => {
  const input = wire(tables());
  (input.media_blobs[0] as Record<string, unknown>).hash = 42;
  expect(() => validate(input)).toThrow(refused);
});

it("refuses two byte rows with the same hash", () => {
  const input = wire(twoImages());
  input.media_blobs[1]!.hash = input.media_blobs[0]!.hash;
  expect(() => validate(input)).toThrow(refused);
});

it.each(["id", "filename"])("refuses an image whose %s is not a string", (column) => {
  const input = wire(tables());
  (input.media_images[0] as Record<string, unknown>)[column] = 42;
  expect(() => validate(input)).toThrow(refused);
});

it.each([
  ["no content-language policy", null],
  ["a default language that is not a string", { defaultLanguage: 42, languages: ["en"] }],
])("refuses a bundle with images and %s", (_case, contentLanguages) => {
  expect(() => validate(wire(tables()), contentLanguages)).toThrow(refused);
});

it.each(["und", "not a tag"])(
  "refuses a bundle with images whose default language is %s, as not a language",
  (defaultLanguage) => {
    expect(() => validate(wire(tables()), { defaultLanguage, languages: ["en"] })).toThrow(
      expect.objectContaining({ code: "content.language_invalid" }),
    );
  },
);

const replacement = await samplePreparedImage({ width: 31 });
function editedTables(): Record<string, Record<string, unknown>[]> {
  const input = wire(twoImages());
  return {
    media_blobs: [
      ...input.media_blobs,
      {
        hash: replacement.filename.slice(0, 64),
        format: "webp",
        bytes: `\\x${Buffer.from(replacement.bytes).toString("hex")}`,
      },
    ],
    media_images: input.media_images.map((image) => ({
      ...image,
      source_hash: replacement.filename.slice(0, 64),
      focus_x: 1000,
      focus_y: 8000,
      zoom: 225,
      revision: 2,
      original_filename: "dish.webp",
    })),
  };
}

it("accepts two edits sharing one immutable blob and an original-source edit", () => {
  const input = editedTables();
  expect(() => validate(input)).not.toThrow();
  input.media_images![0]!.source_hash = null;
  input.media_images![0]!.original_filename = null;
  expect(() => validate(input)).not.toThrow();
});

it.each([
  "blob-key",
  "blob-hash",
  "blob-type",
  "blob-missing-bytes",
  "blob-hex",
  "blob-oversize",
  "duplicate-blob",
  "dangling-source",
  "dangling-image",
  "focus-fraction",
  "focus-string",
  "focus-range",
  "zoom-range",
  "revision-zero",
  "revision-unsafe",
  "filename-type",
  "filename-control",
  "filename-long",
  "duplicate-image",
])("refuses edited configuration before writes: %s", (fault) => {
  const input = editedTables();
  const blob = input.media_blobs![2]!;
  const edit = input.media_images![0]!;
  if (fault === "blob-key") blob.hash = "A".repeat(64);
  if (fault === "blob-hash") {
    blob.hash = "a".repeat(64);
    for (const row of input.media_images!) row.source_hash = blob.hash;
  }
  if (fault === "blob-type") blob.bytes = "\\xffd8ff01";
  if (fault === "blob-missing-bytes") delete blob.bytes;
  if (fault === "blob-hex") blob.bytes = "\\xzz";
  if (fault === "blob-oversize") blob.bytes = "\\x" + "00".repeat(5 * 1024 * 1024 + 1);
  if (fault === "duplicate-blob") input.media_blobs!.push({ ...blob });
  if (fault === "dangling-source") edit.source_hash = "a".repeat(64);
  if (fault === "dangling-image") edit.original_hash = "a".repeat(64);
  if (fault === "focus-fraction") edit.focus_x = 0.5;
  if (fault === "focus-string") edit.focus_y = "5000";
  if (fault === "focus-range") edit.focus_x = 10001;
  if (fault === "zoom-range") edit.zoom = 99;
  if (fault === "revision-zero") edit.revision = 0;
  if (fault === "revision-unsafe") edit.revision = Number.MAX_SAFE_INTEGER + 1;
  if (fault === "filename-type") edit.original_filename = [];
  if (fault === "filename-control") edit.original_filename = "a\0b";
  if (fault === "filename-long") edit.original_filename = "a".repeat(256);
  if (fault === "duplicate-image") input.media_images!.push({ ...input.media_images![0]! });
  expect(() => validate(input)).toThrow(refused);
});

it("refuses a blob whose declared format differs from its bytes", () => {
  const input = wire(tables());
  input.media_blobs[0]!.format = "png";
  expect(() => validate(input)).toThrow(refused);
});
