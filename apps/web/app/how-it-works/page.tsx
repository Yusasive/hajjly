import type { Metadata } from 'next';
import Link from 'next/link';
import { CheckItem, PageHero, UsualRefundTerms } from '@/components/brand/blocks';
import { PublicPage } from '@/components/brand/public-page';

export const metadata: Metadata = {
  title: 'How it works',
  description: 'Eight steps from signing in to travelling together, the papers to have ready, and the usual refund terms.',
};

const STEPS: { title: string; text: string; note?: string; accent?: boolean }[] = [
  { title: 'Sign in without a password', text: 'Use Google, or get a code by email. Then tell us your name, your profession and your city.' },
  { title: 'Choose a cohort', text: 'Compare dates, communities and seats left. Read the price and terms in full.' },
  { title: 'Reserve or apply', text: 'Open cohorts: reserve now. Community cohorts: send a short application.', note: 'Usually held for 48 hours, or 72 after approval', accent: true },
  { title: 'Pay for your seat', text: 'Agree the terms, then pay all at once or in instalments, with no interest. Your first payment confirms your seat, and every payment gets a receipt.' },
  { title: 'Add your documents', text: 'Work through a checklist. Each item shows as received, approved or needs fixing, with the reason.' },
  { title: 'Follow your visa', text: 'Submitted, under review, with the operator, visa processing, approved.', note: 'Updates by SMS and email' },
  { title: 'Meet your group', text: 'Join your cohort’s WhatsApp group and get your itinerary and briefing.' },
  { title: 'Travel together', text: 'Fly, perform Umrah and come home with people you know.', accent: true },
];

const PAPERS = ['International passport, data page', 'Recent passport photograph, white background', 'Yellow fever card', 'Meningitis (ACYW) certificate', 'National Identification Number', 'Next of kin details'];

export default function HowItWorksPage() {
  return (
    <PublicPage>
      <PageHero title="How your Umrah comes together" image="/brand/wing.webp" alt="A wing above the clouds at sunrise, seen from a plane window" position="44% center">
        Eight steps, with someone from Hajjly beside you for all of them.
      </PageHero>

      <section className="hb-in hb-section">
        <ol className="hb-auto" style={{ '--min': '480px', gap: '56px 72px' } as React.CSSProperties}>
          {STEPS.map((s, i) => (
            <li key={s.title} className="hb-step">
              <div aria-hidden="true" className={`hb-step-num${s.accent ? ' hb-step-accent' : ''}`}>
                <svg width="88" height="104" viewBox="0 0 88 104">
                  <path d="M4 104V54C4 28 24 16 44 2C64 16 84 28 84 54V104Z" fill="currentColor" />
                </svg>
                <span>{i + 1}</span>
              </div>
              <div className="hb-stack gap-2 pt-3.5">
                <h2 className="hb-h3">{s.title}</h2>
                <p className="hb-big hb-soft">{s.text}</p>
                {s.note && <p className="text-[17px] font-medium">{s.note}</p>}
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="hb-mist hb-section">
        <div className="hb-in hb-two">
          <div className="hb-stack hb-big gap-5">
            <h2 className="hb-h2">Papers to have ready</h2>
            <p className="hb-soft">Your operator may add or remove items. You’ll see the exact list for your cohort.</p>
            <p className="font-medium">Your passport must be valid for at least six months after you return.</p>
          </div>
          <ul className="hb-panel hb-checks hb-big">
            {PAPERS.map((p) => (
              <CheckItem key={p}>{p}</CheckItem>
            ))}
          </ul>
        </div>
      </section>

      <section id="refunds" className="hb-in hb-section">
        <div className="hb-two hb-two-start hb-wide-right">
          <div className="hb-stack gap-[18px]">
            <h2 className="hb-h2">Refunds, in plain words</h2>
            <p className="hb-big hb-soft">Each package carries its own schedule. You’ll see it before you pay. These are the usual terms.</p>
          </div>
          <UsualRefundTerms />
        </div>
        <div className="flex justify-center pt-[72px]">
          <Link href="/cohorts" className="hb-btn hb-btn-lg hb-btn-apricot">
            Find a cohort
          </Link>
        </div>
      </section>
    </PublicPage>
  );
}
