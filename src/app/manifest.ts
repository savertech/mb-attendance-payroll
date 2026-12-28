import type { MetadataRoute } from "next";

// Web app manifest (/manifest.webmanifest): lets phones add MB Attendance to the home screen as an app
// (Android Chrome "Install app", iPhone Safari Share → Add to Home Screen). Needs HTTPS with a trusted certificate.
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "MB Attendance",
    short_name: "MB Attendance",
    description: "Multi-store attendance and payroll",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#f6f7f9",
    theme_color: "#ffffff",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    // The app itself: lets the sign-in page ask the phone whether it is already installed.
    related_applications: [{ platform: "webapp", url: "/manifest.webmanifest" }],
  };
}
