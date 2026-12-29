import type { CustomerMenuPhotoSize, PublicGuestMenu } from "@waitron/shared";

export interface PreparedMenuAppearance {
  scheme: "light" | "dark";
  logoImage?: string;
  fontHashes?: string[];
  uppercaseNames?: boolean;
  dishLines?: boolean;
  tokens: Readonly<Record<string, string>>;
}

export interface CustomerMenuSnapshot {
  address: string;
  order?: {
    place: string;
    label: string;
    departmentId?: string;
    venueName?: string;
    environment?: "production" | "preproduction";
    visit?: boolean;
    tablePay?: boolean;
  };
  defaultLanguage: string;
  photos: CustomerMenuPhotoSize;
  menu: PublicGuestMenu;
  photoUrls: Record<string, { list: string; detail: string }>;
  logoUrl?: string;
  fontUrls?: Record<string, string>;
  appearance?: PreparedMenuAppearance;
  cloudOrigin?: string;
}
