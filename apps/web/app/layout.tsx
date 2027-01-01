import type { Metadata } from "next";
import { connection } from "next/server";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "@fontsource-variable/instrument-sans/wght.css";
import "@fontsource-variable/nunito/wght.css";
import "@fontsource-variable/source-serif-4/wght.css";
import "@fontsource-variable/source-serif-4/wght-italic.css";
import "react-mockframe/styles/mockframe-iphones.css";
import "react-mockframe/styles/mockframe-tablets.css";
import "./globals.css";
import { Nav } from "./components/Nav";
import { Footer } from "./components/Footer";
import { features } from "./features";
import { HOSTED, SITE_DESCRIPTION, SITE_NAME } from "./site";

export const metadata: Metadata = {
  title: { default: `${SITE_NAME} · Your channel, live while you sleep`, template: `%s · ${SITE_NAME}` },
  description: SITE_DESCRIPTION,
  // Browsers cache favicons by URL: raise v when the drawing changes.
  icons: { icon: [{ url: "/favicon.ico?v=2", sizes: "32x32" }, { url: "/icon.svg?v=2", type: "image/svg+xml" }] },
  openGraph: { title: SITE_NAME, description: SITE_DESCRIPTION, type: "website" },
};

/** Runs before the first paint: the visitor's saved choice, or else their system's. */
const pickTheme = `(function(){var t;try{t=localStorage.getItem("theme")}catch(e){}if(t!=="light"&&t!=="dark")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.setAttribute("data-theme",t)})()`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Feature switches (FEATURE_<NAME>) are read when a page is served, so a redeploy with new variables is enough.
  // A static export has no server and keeps what was set when it was built.
  if (HOSTED) await connection();
  const f = features();
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: pickTheme }} />
      </head>
      <body>
        <Nav hosted={HOSTED} accountsOpen={f.ACCOUNTS} />
        <main className="sheet">{children}</main>
        <Footer clips={f.AUTO_CLIPS} />
      </body>
    </html>
  );
}
