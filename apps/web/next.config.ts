import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: process.env.STATIC_EXPORT ? "export" : "standalone",
  poweredByHeader: false,
};

export default nextConfig;
