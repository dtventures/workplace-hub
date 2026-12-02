import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // node:sqlite is a Node built-in. pdfjs-dist loads its worker from its own folder, so it stays unbundled.
  serverExternalPackages: ["pdfjs-dist"],
};

export default nextConfig;
