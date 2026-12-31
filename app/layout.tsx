import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "leaflet/dist/leaflet.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Museum Map",
  description: "Keep the things you liked in museums, with something to read about each one.",
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "Museum Map" },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#1d4a3a" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://api.fontshare.com" />
        <link
          rel="stylesheet"
          href="https://api.fontshare.com/v2/css?f[]=erode@500,600&f[]=general-sans@400,500,600&display=swap"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
