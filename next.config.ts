import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  typedRoutes: true,
  images: {
    formats: ["image/avif", "image/webp"]
  }
};

export default nextConfig;
