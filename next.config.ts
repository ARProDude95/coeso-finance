import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  distDir: process.env.COESO_NEXT_DIST_DIR || ".next",
  serverExternalPackages: [],
  experimental: {
    serverActions: { bodySizeLimit: "4mb" },
  },
};

export default nextConfig;
