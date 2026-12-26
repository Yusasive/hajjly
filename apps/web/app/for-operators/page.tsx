import type { Metadata } from 'next';
import { CheckItem } from '@/components/brand/blocks';
import { EmailForm } from '@/components/brand/email-form';
import { PublicPage } from '@/components/brand/public-page';
import { SeatMeter } from '@/components/brand/seat-meter';

export const metadata: Metadata = {
  title: 'For operators',
  description: 'Fill your Umrah departures with ready-made groups and get their documents in one clean format.',
};

const TRAVELLERS = [
  ['Aisha', 'Visa processing', 'bg-[#0b3c49] text-[#fcfdfd]'],
  ['Ibrahim', 'Documents approved', 'bg-[#cfe0e4] text-[#0b3c49]'],
  ['Maryam', 'Photo needs fixing', 'bg-[#f9d9bd] text-[#06222a]'],
  ['Musa', 'Visa approved', 'bg-[#0b3c49] text-[#fcfdfd]'],
] as const;

const BENEFITS = [
  ['Publish a departure', 'Add your package, dates, seats and terms. We check it and put it live.'],
  ['See every booking', 'Who has paid, whose passport is missing and what stage each visa is at.'],
  ['Get paid directly', 'Each payment is split as it happens. Your share goes to your own account.'],
] as const;

const READY = ['Your current operator licence', 'A business bank account for settlement', 'One departure you’d like to fill', 'Your refund terms'];

export default function ForOperatorsPage() {
  return (
    <PublicPage>
      <section className="hb-apricot">
        <div className="hb-in hb-two pb-[clamp(54px,6.1vw,88px)] pt-20">
          <div className="hb-stack items-start gap-6">
            <h1 className="hb-h1" style={{ fontSize: 'clamp(42px, 5vw, 66px)' }}>More pilgrims, less paperwork</h1>
            <p className="hb-lede">Hajjly fills your departures with ready-made groups and hands you their documents in one clean format.</p>
            <a href="#apply" className="hb-btn hb-btn-lg hb-btn-night">
              Apply to partner
            </a>
          </div>
          <figure className="hb-panel hb-raised hb-stack gap-[18px] text-[#0b3c49]" aria-label="Example of an operator’s cohort view">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <p className="hb-serif text-[30px] leading-tight">Tech, August</p>
              <span>14 of 20 paid</span>
            </div>
            <SeatMeter capacity={20} seatsLeft={6} />
            <ul className="grid gap-2.5">
              {TRAVELLERS.map(([name, status, tone]) => (
                <li key={name} className="flex flex-wrap items-center justify-between gap-x-3.5 gap-y-1.5 rounded-2xl bg-[#eff4f5] px-5 py-4">
                  <span className="font-semibold">{name}</span>
                  <span className={`rounded-[10px] px-3.5 py-1 text-[17px] font-medium ${tone}`}>{status}</span>
                </li>
              ))}
            </ul>
          </figure>
        </div>
      </section>

      <section className="hb-in hb-section hb-two">
        <img className="hb-photo rounded-[28px]" src="/brand/operator.webp" alt="A travel operator smiling as he reads through a document at his desk" loading="lazy" style={{ aspectRatio: '1 / 1', objectPosition: '48% center' }} />
        <div className="hb-stack gap-11">
          {BENEFITS.map(([title, text]) => (
            <div key={title} className="hb-stack gap-3">
              <h2 className="hb-h3">{title}</h2>
              <p className="hb-soft">{text}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="apply" className="hb-mist hb-section">
        <div className="hb-in hb-two hb-two-start">
          <div className="hb-stack hb-big gap-6">
            <h2 className="hb-h2">Work with us</h2>
            <p className="hb-soft">We partner with licensed Hajj and Umrah operators. Before you apply, please have these ready:</p>
            <ul className="hb-checks">
              {READY.map((r) => (
                <CheckItem key={r}>{r}</CheckItem>
              ))}
            </ul>
          </div>
          <EmailForm subject="Partner operator application" submitLabel="Write application" className="hb-panel grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-5">
            <label className="hb-field">
              Company name
              <input className="hb-input" name="Company name" autoComplete="organization" placeholder="Al-Huda Travels" required />
            </label>
            <label className="hb-field">
              Licence number
              <input className="hb-input" name="Licence number" required />
            </label>
            <label className="hb-field">
              Your name
              <input className="hb-input" name="Your name" autoComplete="name" required />
            </label>
            <label className="hb-field">
              Work phone
              <input className="hb-input" name="Work phone" type="tel" autoComplete="tel" placeholder="0800 000 0000" required />
            </label>
            <label className="hb-field col-span-full">
              Work email
              <input className="hb-input" name="Work email" type="email" autoComplete="email" placeholder="you@company.com" required />
            </label>
          </EmailForm>
        </div>
      </section>
    </PublicPage>
  );
}
