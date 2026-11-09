import type { NextConfig } from 'next';
import { validateVercelFileMaintenanceEnvironment } from './lib/files/maintenance-env';
import { validateVercelAdminEnvironment } from './lib/supabase/admin-env';
import { getPublicSupabaseEnvironment, validateVercelCloudEnvironment } from './lib/supabase/env';

// Vercel must fail during configuration—not at the first user request—when its
// cloud identity boundary is absent or accidentally contains an elevated key.
validateVercelCloudEnvironment();
validateVercelAdminEnvironment();
validateVercelFileMaintenanceEnvironment();

const nextConfig: NextConfig = {
  serverExternalPackages: ['sharp'],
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
  // Strict mode stays on: it is the only thing that double-renders and
  // double-mounts in development, which is what catches render-time ref writes
  // and effects whose cleanup does not match their setup.
  reactStrictMode: true,
  compress: false,
  poweredByHeader: false,
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '*.supabase.co',
      },
    ],
  },
  experimental: {
    scrollRestoration: true,
  },
  async headers() {
    const isProd = process.env.NODE_ENV === 'production';
    const securityHeaders = [
      ...(isProd ? [{
        key: 'Strict-Transport-Security',
        value: 'max-age=63072000; includeSubDomains; preload'
      }] : []),
      {
        key: 'X-Content-Type-Options',
        value: 'nosniff'
      },
      {
        // Same origin only: the app frames its own media (the PDF preview),
        // never another site's, and nothing about it may be framed elsewhere.
        key: 'X-Frame-Options',
        value: 'SAMEORIGIN'
      },
      {
        key: 'Referrer-Policy',
        value: 'strict-origin-when-cross-origin'
      },
      {
        key: 'Permissions-Policy',
        value: 'camera=(), microphone=(), geolocation=()'
      }
    ];

    return [
      {
        source: '/(.*)',
        headers: securityHeaders
      }
    ];
  }
};

export default nextConfig;
