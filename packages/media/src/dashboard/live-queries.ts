import { PHOTO_HOLDERS } from "../photo-holders.js";

export const QUERY_DEPENDENCIES = {
  images: [
    ...new Set([
      "media_images",
      "settings.venue",
      ...PHOTO_HOLDERS.flatMap((holder) => [
        holder.table,
        ...("alsoReads" in holder ? holder.alsoReads : []),
      ]),
    ]),
  ],
} as const;
