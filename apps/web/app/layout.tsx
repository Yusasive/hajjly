import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import type { ReactNode } from 'react';
import './globals.css';
import { Toaster } from '@/components/toaster';
import { SiteHeader } from '@/components/site-header';
import { TravellerShell } from '@/components/traveller-shell';
import { Providers } from './providers';

const dmSans = localFont({
  src: [
    { path: './fonts/dm-sans-400.woff', weight: '400', style: 'normal' },
    { path: './fonts/dm-sans-700.woff', weight: '700', style: 'normal' },
  ],
  variable: '--font-dm-sans',
  preload: false,
  display: 'swap',
});

const lora = localFont({
  src: [{ path: './fonts/lora-400.woff', weight: '400', style: 'normal' }],
  variable: '--font-lora',
  preload: false,
  display: 'swap',
});

/* Brand fonts. The -ext files hold the naira sign and Yoruba/Hausa letters, fetched only when used. */
const outfit = localFont({ src: './fonts/outfit-latin.woff2', weight: '100 900', variable: '--font-outfit', display: 'swap' });
const outfitExt = localFont({
  src: './fonts/outfit-latin-ext.woff2',
  weight: '100 900',
  variable: '--font-outfit-ext',
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  declarations: [{ prop: 'unicode-range', value: 'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF' }],
});
const youngSerif = localFont({ src: './fonts/young-serif-latin.woff2', weight: '400', variable: '--font-young-serif', display: 'swap', adjustFontFallback: 'Times New Roman' });
const youngSerifExt = localFont({
  src: './fonts/young-serif-latin-ext.woff2',
  weight: '400',
  variable: '--font-young-serif-ext',
  display: 'swap',
  preload: false,
  adjustFontFallback: false,
  declarations: [{ prop: 'unicode-range', value: 'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF' }],
});

const FONT_VARIABLES = [dmSans, lora, outfit, outfitExt, youngSerif, youngSerifExt].map((f) => f.variable).join(' ');

export const metadata: Metadata = {
  title: { default: 'Hajjly: go with people like you', template: '%s · Hajjly' },
  description: 'Book your Umrah in a small cohort of peers. See the full price first, hold your seat, and follow your application to the day you fly.',
};

export const viewport: Viewport = { themeColor: '#0B3C49', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-NG" data-scroll-behavior="smooth" className={FONT_VARIABLES}>
      <body className="min-h-dvh">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-pine focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
        >
          Skip to main content
        </a>
        <Providers>
          <SiteHeader />
          <main id="main-content">
            <TravellerShell>{children}</TravellerShell>
          </main>
          <Toaster />
        </Providers>
      </body>
    </html>
  );
}
