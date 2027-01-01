import type { ContentTranslationContribution } from "@waitron/module";

/** Image names as another module would contribute them, from the candidates given. */
export function contributedImages(
  candidates: ContentTranslationContribution["candidates"],
  extra: Partial<ContentTranslationContribution> = {},
): ContentTranslationContribution {
  return {
    kind: "image",
    permission: "menu.manage",
    href: "/images",
    candidates,
    writeNames: async () => {},
    ...extra,
  };
}
