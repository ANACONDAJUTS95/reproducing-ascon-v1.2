import type { Metadata, Viewport } from "next";
// IBM Plex, bundled from @fontsource (no font requests leave the site).
// Sans: 300 captions, 400 body, 600 emphasis, 700 headings. Mono: 400, 600.
import "@fontsource/ibm-plex-sans/latin-300.css";
import "@fontsource/ibm-plex-sans/latin-400.css";
import "@fontsource/ibm-plex-sans/latin-400-italic.css";
import "@fontsource/ibm-plex-sans/latin-600.css";
import "@fontsource/ibm-plex-sans/latin-700.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-600.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Reproducing Ascon v1.2 in TypeScript",
  description: "Interactive slides: an independent TypeScript reproduction of Ascon v1.2 and NIST SP 800-232 Ascon.",
};

export const viewport: Viewport = {
  themeColor: "#0b1020",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
