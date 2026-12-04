// `purpose: "any"` because the mark has no maskable safe zone.
export function buildManifest(themeColor: string) {
  return {
    name: "Waitron Point of Sale",
    short_name: "Waitron",
    start_url: "/pos/",
    scope: "/pos/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: themeColor,
    icons: [
      { src: "/pos/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/pos/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  };
}
