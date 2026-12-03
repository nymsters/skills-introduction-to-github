import type { MetadataRoute } from "next";

// Lets phones "Add to Home Screen" with a proper name and icon.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Scripture Companion",
    short_name: "Scripture",
    description: "Explore the Bible in a live voice conversation with an AI study partner.",
    start_url: "/",
    display: "standalone",
    background_color: "#f4ecdc",
    theme_color: "#f4ecdc",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
