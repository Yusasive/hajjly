import Link from 'next/link';
import { BrandWordmark } from '../site-header';
import { LandingIcon } from './icons';

export function TrustStrip() {
  return (
    <div className="lp-wrap lp-trust-strip">
      <div>
        <LandingIcon name="shield" />
        <span>Licensed partner model</span>
      </div>
      <div>
        <LandingIcon name="receipt" />
        <span>Upfront total pricing</span>
      </div>
      <div>
        <LandingIcon name="lock" />
        <span>Booking-linked payments</span>
      </div>
      <div>
        <LandingIcon name="headphones" />
        <span>Guided journey</span>
      </div>
    </div>
  );
}

export function FinalCta() {
  return (
    <section className="lp-final-cta">
      <div className="lp-wrap lp-cta-inner">
        <div>
          <span className="lp-kicker">Start with intention</span>
          <h2>
            Make your next journey
            <br />a meaningful one.
          </h2>
          <p>Discover how travelling as a cohort can make the path to Umrah clearer.</p>
        </div>
        <Link className="lp-btn" href="/cohorts">
          Explore cohorts
        </Link>
      </div>
    </section>
  );
}

export function MarketingFooter() {
  return (
    <footer className="lp-footer">
      <div className="lp-wrap lp-footer-top">
        <div className="lp-footer-about">
          <BrandWordmark href="/" />
          <p>A clearer way to plan your Umrah and travel in good company.</p>
          <span className="lp-footer-note">For Nigerian pilgrims.</span>
        </div>

        <div>
          <h3>Explore</h3>
          <Link href="/cohorts">Umrah cohorts</Link>
          <Link href="/how-it-works">How it works</Link>
          <Link href="/why-hajjly">Why Hajjly</Link>
        </div>

        <div>
          <h3>Support</h3>
          <Link href="/faq">FAQs</Link>
          <Link href="/support">Help &amp; support</Link>
          <Link href="/auth">Sign in</Link>
        </div>

        <div>
          <h3>Account</h3>
          <Link href="/bookings">My bookings</Link>
          <Link href="/account">Profile &amp; settings</Link>
          <span>Hajj cohorts (coming later)</span>
        </div>
      </div>

      <div className="lp-wrap lp-footer-bottom">
        <span>© 2026 Hajjly. All rights reserved.</span>
        <span>Licensed partner model · Upfront pricing · Guided Umrah journeys</span>
      </div>
    </footer>
  );
}
