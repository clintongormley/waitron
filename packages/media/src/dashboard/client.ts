import { invalidateMediaImages } from "@waitron/ui/src/live-media-image.js";
import type { ImageEditInput, ImageFraming } from "../framing.js";
import type { ListImagesOptions } from "../images.js";
import type { DashboardRequest, LiveData } from "@waitron/dashboard-kit";

export interface ImageMetadata {
  names: Record<string, string>;
}
export interface LibraryImage extends ImageMetadata {
  id: string;
  filename: string;
  createdAt: string;
  updatedAt: string;
  usageCount: number;
  framing: ImageFraming;
  revision: number;
  sourceFilename: string;
  originalFilename: string | null;
  width: number;
  height: number;
}
export type ImageUsage =
  | { kind: "section"; id: string; internalName: string; ownerMenuId: string }
  | { kind: "product"; id: string; menuId: string; name: string; active: boolean }
  | {
      kind: "variant";
      id: string;
      menuId: string;
      name: string;
      active: boolean;
      productActive: boolean;
    }
  | {
      kind: "menu_include";
      id: string;
      menuId: string;
      menuName: string;
      includedMenuName: string;
    }
  | { kind: "menu_version"; id: string; menuId: string; menuName: string; number: number }
  | {
      kind: "scheduled_menu_version";
      id: string;
      menuId: string;
      menuName: string;
      number: number;
      activatesAt: string;
    }
  | { kind: "department_receipt"; id: string; name: string; active: boolean }
  | { kind: "theme_logo"; id: string; name: string }
  | { kind: "customer_menu_style"; id: string; name: string };
export interface ImageQuery {
  search: string;
  language: string;
  sort: "relevance" | "date" | "name";
  direction?: "asc" | "desc";
  show?: ListImagesOptions["show"];
  offset: number;
  limit: number;
}
export class ImageApi {
  constructor(
    private readonly request: DashboardRequest,
    readonly liveData?: LiveData,
    private readonly passive = false,
  ) {}
  get background(): ImageApi {
    return new ImageApi(this.request, this.liveData, true);
  }
  listImages(
    query: ImageQuery,
  ): Promise<{ images: LibraryImage[]; total: number; unusedTotal: number }> {
    const params = new URLSearchParams(
      Object.entries(query)
        .filter(([, value]) => value !== undefined)
        .map(([key, value]) => [key, String(value)]),
    );
    return this.request(`/management-api/images?${params}`, "GET", undefined, {
      passive: this.passive,
    });
  }
  getImage(id: string): Promise<{ image: LibraryImage; uses: ImageUsage[] }> {
    return this.request(`/management-api/images/${encodeURIComponent(id)}`, "GET", undefined, {
      passive: this.passive,
    });
  }
  uploadImage(
    file: File,
    metadata: ImageMetadata,
  ): Promise<{ image: LibraryImage; created: boolean }> {
    const form = new FormData();
    form.set("file", file);
    form.set("names", JSON.stringify(metadata.names));
    return this.request("/management-api/images", "POST", form);
  }
  async updateImage(
    id: string,
    edit: ImageEditInput,
    file?: File,
  ): Promise<{ image: LibraryImage }> {
    if (!file) {
      const result = await this.request<{ image: LibraryImage }>(
        `/management-api/images/${encodeURIComponent(id)}`,
        "PATCH",
        edit,
      );
      invalidateMediaImages();
      return result;
    }
    const form = new FormData();
    form.set("file", file);
    form.set("names", JSON.stringify(edit.names));
    form.set("framing", JSON.stringify(edit.framing));
    form.set("expectedRevision", JSON.stringify(edit.expectedRevision));
    const result = await this.request<{ image: LibraryImage }>(
      `/management-api/images/${encodeURIComponent(id)}`,
      "PATCH",
      form,
    );
    invalidateMediaImages();
    return result;
  }
  deleteImage(id: string): Promise<{ deleted: boolean; uses: ImageUsage[] }> {
    return this.request(`/management-api/images/${encodeURIComponent(id)}`, "DELETE");
  }
}
