import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  distDir: process.env.COESO_NEXT_DIST_DIR || ".next",
  serverExternalPackages: ["@libsql/client", "libsql"],
  experimental: {
    serverActions: { bodySizeLimit: "25mb" },
  },
};

export default nextConfig;
