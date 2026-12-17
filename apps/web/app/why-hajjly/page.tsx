import type { Metadata } from 'next';
import '../landing.css';
import { FinalCta, MarketingFooter, TrustStrip } from '@/components/marketing/footer';
import { LandingIcon } from '@/components/marketing/icons';

export const metadata: Metadata = {
  title: 'Why Hajjly',
  description: 'Curated cohorts, upfront total pricing, and licensed partner operators built for Nigerian Umrah pilgrims.',
};

export default function WhyHajjlyPage() {
  return (
    <div className="lp">
      <section className="lp-section">
        <div className="lp-wrap lp-story">
          <div className="lp-story-photo">
            <img src="/images/story-pilgrims.webp" alt="Pilgrims together in Madinah" />
            <div className="lp-story-photo-caption">
              <strong>The right company changes the journey.</strong>
              <span>Travel with peers who share your pace and values.</span>
            </div>
          </div>

          <div className="lp-story-content">
            <span className="lp-kicker">A different kind of pilgrimage booking</span>
            <h1>
              You focus on your worship.
              <br />
              We&apos;ll help with the rest.
            </h1>
            <p>
              Hajjly is designed around the reality of travelling from Nigeria: finding a group, understanding the total cost, and knowing where your application stands.
            </p>
            <div className="lp-reason">
              <div className="lp-reason-icon">
                <LandingIcon name="users" />
              </div>
              <div>
                <h3>People you can connect with</h3>
                <p>Join a curated group of professionals, students or an Open cohort.</p>
              </div>
            </div>
            <div className="lp-reason">
              <div className="lp-reason-icon">
                <LandingIcon name="receipt" />
              </div>
              <div>
                <h3>Know the cost before you commit</h3>
                <p>See package inclusions, the service fee and refund terms before paying.</p>
              </div>
            </div>
            <div className="lp-reason">
              <div className="lp-reason-icon">
                <LandingIcon name="shield" />
              </div>
              <div>
                <h3>Travel with accountable partners</h3>
                <p>Every departure runs through a licensed partner operator, with payment linked directly to your booking.</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="border-y border-[#e8ece4] bg-[#f5f7f1] py-8">
        <TrustStrip />
      </section>

      <div className="pt-16">
        <FinalCta />
      </div>
      <MarketingFooter />
    </div>
  );
}
