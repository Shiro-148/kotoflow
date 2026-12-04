import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@kotoflow/shared-types'],
};

export default nextConfig;
