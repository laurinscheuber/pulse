import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'standalone',
  serverExternalPackages: ['better-sqlite3', 'nodemailer'],
  poweredByHeader: false,
  reactStrictMode: true,
};

export default nextConfig;
