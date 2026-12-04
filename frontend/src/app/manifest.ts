import type { MetadataRoute } from "next";

// Lets phones, tablets and computers add Kanvas Studio to the home screen or Dock and open it in its own window.
export const dynamic = "force-static";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Kanvas Studio",
    short_name: "Kanvas",
    description: "팀 업무를 칸반 보드와 AI로 정리하는 업무 보드",
    lang: "ko",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#fdfbfe",
    theme_color: "#fdfbfe",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
