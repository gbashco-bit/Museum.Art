import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Museum Map",
    short_name: "Museum Map",
    start_url: "/",
    display: "standalone",
    background_color: "#eef2ef",
    theme_color: "#1d4a3a",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
