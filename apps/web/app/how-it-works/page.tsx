import type { Metadata } from 'next';
import '../landing.css';
import { FinalCta, MarketingFooter } from '@/components/marketing/footer';
import { LandingIcon } from '@/components/marketing/icons';
import { TrackerShowcase } from '@/components/marketing/tracker-preview';

export const metadata: Metadata = {
  title: 'How it works',
  description: 'Four clear steps from finding your Umrah cohort to departing together, with live application tracking.',
};

export default function HowItWorksPage() {
  return (
    <div className="lp">
      <section className="lp-how lp-section">
        <div className="lp-wrap">
          <div className="lp-section-intro lp-centered">
            <span className="lp-kicker">From intention to departure</span>
            <h1>Four steps. A clearer journey.</h1>
            <p>Less uncertainty about the logistics. More time to prepare your heart for the sacred trip.</p>
          </div>

          <div className="lp-steps">
            <article>
              <div className="lp-step-icon">
                <LandingIcon name="users" />
              </div>
              <div className="lp-step-number">STEP 1</div>
              <h3>Find your cohort</h3>
              <p>Explore groups by community, dates and budget with package details and total cost up front.</p>
            </article>
            <article>
              <div className="lp-step-icon">
                <LandingIcon name="ticket" />
              </div>
              <div className="lp-step-number">STEP 2</div>
              <h3>Reserve or apply</h3>
              <p>Reserve an Open cohort or apply to join a community group, then complete payment once confirmed.</p>
            </article>
            <article>
              <div className="lp-step-icon">
                <LandingIcon name="file" />
              </div>
              <div className="lp-step-number">STEP 3</div>
              <h3>Get your documents ready</h3>
              <p>Upload the required documents through your checklist and track every review and visa stage.</p>
            </article>
            <article>
              <div className="lp-step-icon">
                <LandingIcon name="plane" />
              </div>
              <div className="lp-step-number">STEP 4</div>
              <h3>Travel together</h3>
              <p>Connect with your cohort, get travel guidance from your operator and depart together.</p>
            </article>
          </div>
        </div>
      </section>

      <TrackerShowcase />
      <div className="pt-16">
        <FinalCta />
      </div>
      <MarketingFooter />
    </div>
  );
}
