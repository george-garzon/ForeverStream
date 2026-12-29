import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "@fontsource/newsreader/400.css";
import "@fontsource/newsreader/400-italic.css";
import "./globals.css";
import { Nav } from "./components/Nav";
import { Footer } from "./components/Footer";
import { SITE_DESCRIPTION, SITE_NAME } from "./site";

export const metadata: Metadata = {
  title: { default: `${SITE_NAME} · Your channel, live while you sleep`, template: `%s · ${SITE_NAME}` },
  description: SITE_DESCRIPTION,
  icons: { icon: "/icon.svg" },
  openGraph: { title: SITE_NAME, description: SITE_DESCRIPTION, type: "website" },
};

export const viewport: Viewport = { themeColor: "#f7f6f3" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body>
        <Nav />
        <main>{children}</main>
        <Footer />
      </body>
    </html>
  );
}
