import type { NextConfig } from "next";

const staticExport = Boolean(process.env.STATIC_EXPORT);

const nextConfig: NextConfig = {
  output: staticExport ? "export" : "standalone",
  // A static export has no server, so it leaves out API routes (route.ts). The page hides the sales form too.
  pageExtensions: staticExport ? ["tsx"] : ["tsx", "ts"],
  poweredByHeader: false,
};

export default nextConfig;
