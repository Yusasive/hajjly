import Link from 'next/link';
import { CONTACT_EMAIL, mailto } from '@/lib/site';
import { Logo } from './logo';

export function SiteFooter() {
  return (
    <footer className="hb-footer">
      <div className="hb-arms-dark hb-arms" aria-hidden="true" />
      <div className="hb-harbour">
        <div className="hb-in">
          <div className="hb-auto" style={{ '--min': '210px' } as React.CSSProperties}>
            <div className="hb-stack gap-[18px]">
              <Logo reversed width={168} />
              <p className="text-[#d5e1e4]">Umrah with people like you, through licensed operators.</p>
            </div>
            <nav aria-label="Travellers">
              <h2>Travellers</h2>
              <Link href="/cohorts">Cohorts</Link>
              <Link href="/how-it-works">How it works</Link>
              <Link href="/auth">Sign in or sign up</Link>
            </nav>
            <nav aria-label="Operators">
              <h2>Operators</h2>
              <Link href="/for-operators">Partner with us</Link>
              <Link href="/auth">Operator sign in</Link>
            </nav>
            <nav aria-label="Help">
              <h2>Help</h2>
              <Link href="/help">Support</Link>
              <Link href="/how-it-works#refunds">Refund terms</Link>
              <a href={mailto()}>{CONTACT_EMAIL}</a>
            </nav>
          </div>
          <p className="text-base text-[#b9cbd0]">© 2026 Hajjly. Not a savings, wallet or lending service.{/* ac10-disclaimer */}</p>
        </div>
      </div>
    </footer>
  );
}
