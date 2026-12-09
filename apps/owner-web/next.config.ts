import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // contracts is a workspace package compiled to CommonJS; let Next bundle it like app code
  transpilePackages: ['@wholesaleos/contracts'],
  // The floating dev badge overlaps the sidebar user menu in screenshots
  devIndicators: false,
  // Do not let `next dev` write AGENTS.md / upgrade notes into the repo
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
