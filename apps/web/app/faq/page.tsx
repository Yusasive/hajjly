import type { Metadata } from 'next';
import Link from 'next/link';
import '../landing.css';
import { FinalCta, MarketingFooter } from '@/components/marketing/footer';

export const metadata: Metadata = {
  title: 'FAQ',
  description: 'Answers to the most common questions about booking Umrah cohorts, pricing, payments, and refunds with Hajjly.',
};

export default function FaqPage() {
  return (
    <div className="lp">
      <section className="lp-section">
        <div className="lp-wrap lp-faq-layout">
          <div>
            <span className="lp-kicker">Good to know</span>
            <h1>
              Before you
              <br />
              begin your journey.
            </h1>
            <p>Answers to the most common questions about booking Umrah with Hajjly.</p>
            <div className="flex flex-col items-start gap-2">
              <Link href="/cohorts" className="lp-inline-link">
                Explore available cohorts
              </Link>
              <Link href="/support" className="lp-inline-link">
                Still have a question? Contact support
              </Link>
            </div>
          </div>

          <div className="lp-accordions">
            <details open>
              <summary>
                What is a cohort?
                <span className="lp-plus" aria-hidden="true" />
              </summary>
              <p>
                A cohort is a fixed group of pilgrims travelling on the same departure. Some cohorts are built around shared communities or professions, while Open cohorts welcome everyone.
              </p>
            </details>
            <details>
              <summary>
                What is included in the package price?
                <span className="lp-plus" aria-hidden="true" />
              </summary>
              <p>
                Each departure lists its operator, flights, accommodation, ground transport and other included services. The total shown before payment includes the Hajjly service fee. Check the individual package for exact details.
              </p>
            </details>
            <details>
              <summary>
                How do payments work?
                <span className="lp-plus" aria-hidden="true" />
              </summary>
              {/* ac10-disclaimer */}
              <p>{/* ac10-disclaimer */}Payments are tied to a specific approved or held seat, processed through a licensed payment provider and settled to the operator according to the booking. Hajjly is not a savings app or wallet.</p>
            </details>
            <details>
              <summary>
                What if my cohort doesn&apos;t go ahead?
                <span className="lp-plus" aria-hidden="true" />
              </summary>
              <p>
                If a departure is cancelled or fails to reach its minimum paid group size, Hajjly&apos;s policy offers a full refund or a transfer to another cohort. Each operator&apos;s terms are shown before payment.
              </p>
            </details>
            <details>
              <summary>
                Can I join if this is my first Umrah?
                <span className="lp-plus" aria-hidden="true" />
              </summary>
              <p>
                Yes. Hajjly is designed for first-time and returning pilgrims, with clear application steps, group communication and guidance from your operator.
              </p>
            </details>
            <details>
              <summary>
                Will Hajj packages be available too?
                <span className="lp-plus" aria-hidden="true" />
              </summary>
              <p>
                Hajjly is starting with curated Umrah cohorts. Hajj cohorts are planned for a later phase once our pilot Umrah departures are complete.
              </p>
            </details>
          </div>
        </div>
      </section>

      <FinalCta />
      <MarketingFooter />
    </div>
  );
}
