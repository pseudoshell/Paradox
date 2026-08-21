import type { NextConfig } from 'next';
import { validateVercelFileMaintenanceEnvironment } from './lib/files/maintenance-env';
import { validateVercelAdminEnvironment } from './lib/supabase/admin-env';
import { validateVercelCloudEnvironment } from './lib/supabase/env';

// Vercel must fail during configuration—not at the first user request—when its
// cloud identity boundary is absent or accidentally contains an elevated key.
validateVercelCloudEnvironment();
validateVercelAdminEnvironment();
validateVercelFileMaintenanceEnvironment();

const nextConfig: NextConfig = {
  // Enable new features from Next.js 15.3
  turbopack: {
    rules: {
      '*.svg': {
        loaders: ['@svgr/webpack'],
        as: '*.js',
      },
    },
  },
  // Production optimizations
  // NOTE: compress MUST be false — Next.js compression buffers chunks before
  // sending them, which destroys chunked streaming for /api/chat and
  // /api/chat/research. The routes set their own Cache-Control/no-transform
  // headers, but framework-level gzip overrides those for local streams.
  reactStrictMode: false,
  compress: false,
  poweredByHeader: false,
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**',
      },
    ],
  },
  experimental: {
    scrollRestoration: true,
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline' https://api.fontshare.com https://fonts.googleapis.com; img-src 'self' blob: data: https:; font-src 'self' data: https://cdn.fontshare.com https://fonts.gstatic.com; connect-src 'self' https: wss: ws:; worker-src 'self' blob:; child-src 'self' blob:; frame-ancestors 'none';"
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff'
          },
          {
            key: 'X-Frame-Options',
            value: 'DENY'
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin'
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=()'
          }
        ]
      }
    ];
  }
};

export default nextConfig;
