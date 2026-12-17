import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import type { ReactNode } from 'react';
import './globals.css';
import { SiteHeader } from '@/components/site-header';
import { TravellerShell } from '@/components/traveller-shell';
import { Providers } from './providers';

const dmSans = localFont({
  src: [
    { path: './fonts/dm-sans-400.woff', weight: '400', style: 'normal' },
    { path: './fonts/dm-sans-700.woff', weight: '700', style: 'normal' },
  ],
  variable: '--font-dm-sans',
  display: 'swap',
});

const lora = localFont({
  src: [{ path: './fonts/lora-400.woff', weight: '400', style: 'normal' }],
  variable: '--font-lora',
  display: 'swap',
});

export const metadata: Metadata = {
  title: { default: 'Hajjly — Your journey, together.', template: '%s · Hajjly' },
  description: 'Hajjly helps Nigerian pilgrims plan their Umrah together, with clear package details and a guided booking journey.',
};

export const viewport: Viewport = { themeColor: '#153e34', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-NG" data-scroll-behavior="smooth" className={`${dmSans.variable} ${lora.variable}`}>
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
        </Providers>
      </body>
    </html>
  );
}
