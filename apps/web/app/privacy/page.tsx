import Link from 'next/link';
import { PublicPage } from '@/components/brand/public-page';

export const metadata = {
  title: 'Privacy notice — Hajjly',
  description: 'How Hajjly collects, protects, and deletes your personal data under Nigeria’s Data Protection Act (NDPA).',
};

export default function PrivacyPage() {
  return (
    <PublicPage>
      <div className="mx-auto max-w-3xl px-6 py-16 space-y-8">
        <header className="space-y-3">
          <p className="text-xs font-semibold uppercase tracking-widest text-[var(--accent)]">Privacy &amp; NDPA</p>
          <h1 className="text-3xl font-semibold tracking-tight text-[var(--ink)]">How Hajjly protects your data</h1>
          <p className="text-sm text-[var(--ink-soft)]">
            We collect only the information needed to hold your seat, issue visas through your licensed operator, and support you safely during your pilgrimage.
          </p>
        </header>

        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-[var(--ink)]">1. What we collect</h2>
          <p className="text-sm leading-relaxed text-[var(--ink-soft)]">
            Your contact details, travel profile, payment records (without storing raw card numbers), and required travel documents such as your passport data page and next-of-kin contact.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-[var(--ink)]">2. Who can see your documents</h2>
          <p className="text-sm leading-relaxed text-[var(--ink-soft)]">
            Passport scans, medical or accessibility needs, and visa files are encrypted at rest and shared only with your assigned licensed operator once your seat is confirmed, and with authorised Hajjly staff. Every view is logged in an immutable audit trail.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-[var(--ink)]">3. Automatic deletion &amp; your rights</h2>
          <p className="text-sm leading-relaxed text-[var(--ink-soft)]">
            Travel documents and support needs are automatically deleted 90 days after your departure returns. You may export your data or request account closure at any time from your account settings under Nigeria’s Data Protection Act (NDPA).
          </p>
        </section>

        <div className="pt-4">
          <Link href="/onboarding" className="text-sm font-semibold underline text-[var(--ink)]">
            Back to onboarding
          </Link>
        </div>
      </div>
    </PublicPage>
  );
}
