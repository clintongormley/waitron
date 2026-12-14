// `purpose: "any"` because the mark has no maskable safe zone.
export function buildManifest(themeColor: string) {
  return {
    name: "Waitron",
    short_name: "Waitron",
    start_url: "/app/",
    scope: "/app/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: themeColor,
    icons: [
      { src: "/app/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/app/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  };
}
