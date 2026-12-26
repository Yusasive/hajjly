import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PublicPage } from '@/components/brand/public-page';
import { PayFor } from './pay-for';

export const metadata: Metadata = { title: 'Help someone get to Umrah', robots: { index: false, follow: false }, referrer: 'no-referrer' };

export default function PayForPage() {
  return <PublicPage><Suspense><PayFor /></Suspense></PublicPage>;
}
