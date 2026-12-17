import type { Metadata, Viewport } from 'next';
import { Fraunces, Inter } from 'next/font/google';
import Link from 'next/link';
import type { ReactNode } from 'react';
import './globals.css';
import { NoticeBell } from '@/components/notice-bell';
import { Providers } from './providers';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' });
const fraunces = Fraunces({ subsets: ['latin'], variable: '--font-fraunces', display: 'swap', weight: ['500', '600'] });

export const metadata: Metadata = {
  title: { default: 'Hajjly: Umrah with people like you', template: '%s · Hajjly' },
  description: 'Book Umrah with a curated cohort of peers through licensed operators. Clear prices, clear terms, every step visible.',
};

export const viewport: Viewport = { themeColor: '#1f5a45', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-NG" className={`${inter.variable} ${fraunces.variable}`}>
      <body className="min-h-dvh">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-pine focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
        >
          Skip to main content
        </a>
        <Providers>
          <header className="border-b border-ink/10">
            <div className="mx-auto flex max-w-5xl items-center justify-between px-5 py-4">
              <Link href="/" className="font-serif text-2xl font-semibold text-pine">
                Hajjly
              </Link>
              <nav aria-label="Primary" className="flex items-center gap-5 text-sm font-medium text-ink/70">
                <Link href="/cohorts" className="hover:text-ink">Cohorts</Link>
                <Link href="/bookings" className="hover:text-ink">Bookings</Link>
                <Link href="/support" className="hover:text-ink">Help</Link>
                <Link href="/account" className="hover:text-ink">Account</Link>
                <NoticeBell />
              </nav>
            </div>
          </header>
          <main id="main-content">{children}</main>
        </Providers>
      </body>
    </html>
  );
}
