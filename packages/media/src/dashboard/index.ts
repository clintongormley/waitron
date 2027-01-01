import { html } from "lit";
import type { DashboardContribution, DashboardFurtherScreen } from "@waitron/dashboard-kit";
import { ImageApi } from "./client.js";
import { MEDIA_STRINGS } from "./strings.js";
import { IMAGE_VIEW_QUERY } from "./image-library.js";
import "./image-picker.js";

export { photoHref } from "./image-address.js";
export { ImageApi } from "./client.js";
export type { LibraryImage, ImageMetadata, ImageUsage } from "./client.js";
export const MEDIA_DASHBOARD: DashboardContribution & DashboardFurtherScreen = {
  module: "media",
  screen: {
    id: "images",
    navLabelKey: "nav.images",
    group: "menu",
    order: 50,
    requiresPermission: "menu.manage",
    viewQueryKeys: Object.values(IMAGE_VIEW_QUERY),
  },
  strings: MEDIA_STRINGS,
  create(ctx) {
    const api = new ImageApi(ctx.request, ctx.liveData);
    return {
      render: () =>
        html`<dashboard-image-library
          .api=${api}
          .nameTranslations=${ctx.nameTranslations}
        ></dashboard-image-library>`,
    };
  },
};
