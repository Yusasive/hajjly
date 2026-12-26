import type { NextConfig } from 'next';

const apiOrigin = new URL(process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1').origin;
const isDev = process.env.NODE_ENV === 'development';

const csp = [
  "default-src 'self'",
  // Next.js needs inline scripts for hydration; Paystack checkout and Google Identity Services allowed.
  `script-src 'self' 'unsafe-inline' https://js.paystack.co https://accounts.google.com${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline' https://accounts.google.com https://fonts.googleapis.com",
  "img-src 'self' data: blob: https://*.cloudfront.net https://*.amazonaws.com",
  "font-src 'self' https://fonts.gstatic.com",
  `connect-src 'self' ${apiOrigin} https://*.amazonaws.com https://api.paystack.co https://accounts.google.com${isDev ? ' http://localhost:4566' : ''}`,
  "frame-src 'self' https://checkout.paystack.com https://accounts.google.com",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self' https://checkout.paystack.com",
].join('; ');

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ['@hajjly/ui'],
  // Pages folded into the rebranded public site.
  async redirects() {
    return [
      { source: '/faq', destination: '/help', permanent: false },
      { source: '/why-hajjly', destination: '/how-it-works', permanent: false },
    ];
  },
  async headers() {
    return [
      // Mail apps load these fonts from another origin.
      { source: '/brand/email/:path*', headers: [{ key: 'Access-Control-Allow-Origin', value: '*' }] },
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: csp },
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
    ];
  },
};

export default config;
