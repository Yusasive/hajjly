import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHero, Question } from '@/components/brand/blocks';
import { EmailForm } from '@/components/brand/email-form';
import { PublicPage } from '@/components/brand/public-page';
import { CONTACT_EMAIL, mailto } from '@/lib/site';

export const metadata: Metadata = {
  title: 'Support',
  description: 'Answers about booking, paying, signing in, documents, visas and travelling with your Hajjly cohort.',
};

/** Public help. Signed-in travellers message their agent at /support. */
export default function HelpPage() {
  return (
    <PublicPage>
      <PageHero title="How can we help?" image="/brand/support.webp" alt="A smiling woman in a headscarf and headset, working at a laptop">
        Most answers are below. If yours isn’t, write to us and a person will reply.
      </PageHero>

      <div className="hb-in hb-two hb-two-start hb-wide-left pb-[clamp(69px,7.8vw,112px)] pt-[clamp(54px,6.1vw,88px)]">
        <div className="hb-stack gap-16">
          <section className="hb-faq">
            <h2 className="hb-h2-sm pb-2">Booking and paying</h2>
            <Question q="How long is my seat held?" open>
              Usually 48 hours in an open cohort, and 72 hours from when we approve you in a community cohort. Your cohort’s page shows the exact time, and we’ll remind you before it runs out.
            </Question>
            <Question q="How can I pay?">By card, bank transfer or USSD through our licensed payment provider. Never send money to a personal account.</Question>
            <Question q="Is there a fee if I pay late?">No. If you miss your first payment, the held seat opens up to someone else. If you miss a later one, you move to another batch and everything you’ve paid moves with you. You pay the difference if the new trip costs more.</Question>
            <Question q="What’s included in the price?">Each cohort’s page lists what its operator includes, such as flights, hotels and transport. The total already has our service fee in it, shown on its own line.</Question>
          </section>

          <section className="hb-faq">
            <h2 className="hb-h2-sm pb-2">Signing in</h2>
            <Question q="How do I sign in?">Continue with Google, or enter your email address and type in the six-digit code we send you. There’s no password to create or remember.</Question>
            <Question q="What does Hajjly get from Google?">Your name, email address and profile photo. We can’t read your email or see your password.</Question>
            <Question q="My code hasn’t arrived">Check that the email address is right and look in your spam folder, then ask for a new one. We’ll never ask you for your code.</Question>
          </section>

          <section className="hb-faq">
            <h2 className="hb-h2-sm pb-2">Documents and visa</h2>
            <Question q="What does “needs fixing” mean?">Something in that document won’t be accepted, such as a blurred photo. The reason is shown beside it, and you can upload a new one.</Question>
            <Question q="How long do you keep my passport scan?">We delete identity documents 90 days after your cohort returns, unless you have an open refund or support case.</Question>
            <Question q="What if my visa is refused?">You’re refunded the package price less what the operator has already spent, as set out in the terms you agreed.</Question>
          </section>

          <section className="hb-faq">
            <h2 className="hb-h2-sm pb-2">Travelling together</h2>
            <Question q="How do I meet my cohort?">Once your seat is confirmed you can say hello on your dashboard. If you ask to join the WhatsApp group, the invite opens when your visa is approved.</Question>
            <Question q="Can I move to another cohort?">Yes, if there’s a seat and your visa hasn’t been applied for. You can do it from Payments on your dashboard, or message us.</Question>
            <Question q="Can I join if this is my first Umrah?">Yes. Cohorts are for first-time and returning pilgrims alike.</Question>
          </section>
        </div>

        <aside id="write" aria-label="Contact" className="hb-stack gap-5 rounded-[28px] bg-[#e6edee] p-8">
          <h2 className="hb-h2-sm">Write to us</h2>
          <EmailForm subject="Question for Hajjly" submitLabel="Write message" className="hb-stack gap-5">
            <label className="hb-field">
              Your name
              <input className="hb-input" name="Your name" autoComplete="name" required />
            </label>
            <label className="hb-field">
              Phone or email
              <input className="hb-input" name="Phone or email" required />
            </label>
            <label className="hb-field">
              Your message
              <textarea className="hb-input" name="Message" rows={5} required />
            </label>
          </EmailForm>
          <p className="text-[17px]">
            Or email{' '}
            <a href={mailto()} className="underline [overflow-wrap:anywhere]">
              {CONTACT_EMAIL}
            </a>
          </p>
          <p className="text-[17px]">
            Already booked?{' '}
            <Link href="/support" className="underline">
              Message your agent
            </Link>
          </p>
        </aside>
      </div>
    </PublicPage>
  );
}
