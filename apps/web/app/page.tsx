import { COMMUNITY_TAGS, type BatchView, type CohortSummary, type Page } from '@hajjly/shared';
import Link from 'next/link';
import { BatchPicker } from '@/components/brand/batch-picker';
import { Question } from '@/components/brand/blocks';
import { PaymentPlanner } from '@/components/brand/payment-planner';
import { PublicPage } from '@/components/brand/public-page';
import { CohortCard } from '@/components/cohort-card';
import { cohortName, COMMUNITY_LABELS, longDate, money, monthName } from '@/lib/format';
import { serverGet } from '@/lib/server-api';

export const revalidate = 60;

const PROMISES = [
  ['Your kind of people', 'Every departure is a fixed group with a community at its heart: tech, medicine, campus, or open to all.'],
  ['Pay at your own pace', 'Pay for your seat at once, or split it into instalments that finish before your batch closes.'],
  ['No interest, ever', 'Splitting the price costs nothing extra beyond the payment provider’s charge, and you see that before you pay.'],
] as const;

const STEPS = [
  ['Pick a batch and cohort', 'Choose when to go and who to go with, and see how many seats are left.'],
  ['Hold your seat', 'Reserve in an open cohort, or send a short application to join a community one.'],
  ['Pay your way', 'Pay at once or in instalments. We work out the dates and email you before each one.'],
  ['Follow and fly', 'Add your documents, start your visa while you’re still paying, then meet your group and travel together.'],
] as const;

const MOVE = [
  ['A payment is missed', 'bg-[#c9d8db]'],
  ['You move here, same cohort', 'bg-[#e27d26] text-[#06222a]'],
  ['Next in line', 'bg-[#0b3c49] text-[#fcfdfd]'],
] as const;

const REMINDERS = [
  ['7 days before', 'A heads-up with the amount and the date.'],
  ['3 days before', 'A nudge, with a link to pay.'],
  ['1 day before', 'A last reminder, so nothing slips.'],
] as const;

/** Server-rendered home page backed by live cohorts from the API. */
export default async function HomePage() {
  // One year's batches, as set by an admin. Empty until some are, or when the API is unreachable.
  const batches = ((await serverGet<BatchView[]>('/batches')) ?? []).slice(0, 3);
  const today = new Date().toISOString().slice(0, 10);
  const [soonest, ...pages] = await Promise.all([
    serverGet<Page<CohortSummary>>('/cohorts?limit=3&hasSeats=true'),
    ...batches.map((b) => serverGet<Page<CohortSummary>>(`/cohorts?limit=3&batch=${b.id}`)),
  ]);
  const byBatch = pages.map((p) => p?.items ?? []);
  const firstWithCohorts = byBatch.findIndex((items) => items.length > 0);
  // Never hide seats people can book today just because they leave outside a batch.
  const sooner = firstWithCohorts === -1 ? (soonest?.items ?? []) : [];
  const example = byBatch[firstWithCohorts]?.[0] ?? sooner[0];

  return (
    <PublicPage>
      <section className="hb-harbour">
        <div className="hb-in hb-hero hb-hero-home">
          <div className="hb-hero-copy">
            <h1 className="hb-h1">
              Go with people
              <br />
              like you
            </h1>
            <p className="hb-lede hb-lede-home">Book your Umrah in a small cohort of peers. Pay at once or in instalments, with no interest, and follow every step to the day you fly.</p>
            <form action="/cohorts" className="hb-finder">
              <label>
                Batch
                <select name="batch" defaultValue="">
                  <option value="">Any batch</option>
                  {batches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}, {monthName(b.month, false)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Travel with
                <select name="community" defaultValue="">
                  <option value="">Any community</option>
                  {COMMUNITY_TAGS.map((t) => (
                    <option key={t} value={t}>
                      {COMMUNITY_LABELS[t]}
                    </option>
                  ))}
                </select>
              </label>
              <button className="hb-btn hb-btn-lg hb-btn-apricot">Find a cohort</button>
            </form>
          </div>
          <div className="hb-hero-pair">
            <img className="hb-photo hb-arch" src="/brand/hero-prayer.webp" alt="Two friends in kaftans praying side by side on prayer mats" style={{ aspectRatio: '87 / 100' }} />
            <img className="hb-photo hb-arch" src="/brand/hero-madinah.webp" alt="The shaded courtyard of the Prophet’s Mosque in Madinah" style={{ aspectRatio: '62 / 100', objectPosition: 'center 60%' }} />
          </div>
        </div>
        <div className="hb-arms" aria-hidden="true" />
        <div className="h-7 bg-[#0b3c49]" aria-hidden="true" />
      </section>

      <section className="hb-in py-[clamp(54px,6.1vw,88px)]">
        <div className="hb-auto" style={{ gap: 48 }}>
          {PROMISES.map(([title, text]) => (
            <div key={title} className="hb-stack gap-3">
              <h2 className="hb-h3">{title}</h2>
              <p className="hb-soft">{text}</p>
            </div>
          ))}
        </div>
      </section>

      {batches.length > 0 && (
        <section className="hb-in pb-[clamp(69px,7.8vw,112px)]">
          <PaymentPlanner batches={batches} today={today} />
        </section>
      )}

      <section className="hb-mist py-[clamp(59px,6.7vw,96px)]">
        <div className="hb-in hb-stack gap-8">
          <div className="hb-head">
            <div className="hb-stack max-w-[720px] gap-3.5">
              <h2 className="hb-h2">Three batches a year</h2>
              <p className="hb-big hb-soft">Pick when you want to go, then the people you want to go with. The same cohorts travel in every batch.</p>
            </div>
            <Link href="/cohorts" className="hb-link">
              See every cohort
            </Link>
          </div>
          {batches.length > 0 ? (
            <BatchPicker
              batches={batches}
              initial={Math.max(0, firstWithCohorts)}
              panels={batches.map((b, i) =>
                byBatch[i]!.length > 0 ? (
                  <div key={b.id} className="hb-cards">
                    {byBatch[i]!.map((c) => (
                      <CohortCard key={c.id} cohort={c} headingLevel="h3" payBy={longDate(b.finalPaymentDate, false)} />
                    ))}
                  </div>
                ) : (
                  <div key={b.id} className="hb-panel hb-stack items-start gap-3">
                    <h3 className="hb-h3">{b.name} cohorts are on the way</h3>
                    <p className="hb-soft">Seats for {monthName(b.month)} aren’t open yet. Tell us who you’d like to travel with and we’ll write back.</p>
                    <Link href="/help#write" className="hb-btn mt-2">
                      Write to us
                    </Link>
                  </div>
                ),
              )}
            />
          ) : (
            sooner.length === 0 && (
              <div className="hb-panel hb-stack items-start gap-3">
                <h3 className="hb-h3">New departures are on the way</h3>
                <p className="hb-soft">There are no cohorts to show right now. Tell us when you hope to travel and we’ll write back.</p>
                <Link href="/help#write" className="hb-btn mt-2">
                  Write to us
                </Link>
              </div>
            )
          )}
          {sooner.length > 0 && (
            <div className="hb-stack gap-6 pt-6">
              <h3 className="hb-h3">Seats you can book now</h3>
              <div className="hb-cards">
                {sooner.map((c) => (
                  <CohortCard key={c.id} cohort={c} headingLevel="h3" />
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="hb-in hb-stack gap-10 pt-[clamp(69px,7.8vw,112px)]">
        <h2 className="hb-h2">Two cities, one group</h2>
        <div className="hb-cities">
          <figure>
            <img className="hb-photo" src="/brand/makkah.webp" alt="Hands raised in prayer before the Kaaba in Makkah" loading="lazy" />
            <figcaption>
              <span className="hb-serif text-[28px] leading-tight">Makkah</span>
              <span className="hb-soft">Perform Umrah with your guide, with free time built into every day.</span>
            </figcaption>
          </figure>
          <figure>
            <img className="hb-photo" src="/brand/madinah.webp" alt="Worshippers under the great umbrellas at the Prophet’s Mosque in Madinah" loading="lazy" style={{ objectPosition: '72% 60%' }} />
            <figcaption>
              <span className="hb-serif text-[28px] leading-tight">Madinah</span>
              <span className="hb-soft">Pray at the Prophet’s Mosque and visit the historic sites.</span>
            </figcaption>
          </figure>
        </div>
      </section>

      <section className="hb-in hb-section hb-two">
        <div className="hb-stack items-start gap-[22px]">
          <h2 className="hb-h2">No surprises after you pay</h2>
          <p className="hb-big hb-soft">Every payment goes towards one seat, in one cohort, through a licensed payment provider. You get a receipt each time, and you can always see what’s left.</p>
          <p className="hb-big hb-soft">If a cohort does not reach its minimum size, you choose: the full price of your seat back, or a free move to another one.</p>
          <Link href="/how-it-works#refunds" className="hb-link">
            Read the refund terms
          </Link>
        </div>
        <div className="hb-panel hb-raised hb-stack hb-big gap-[18px]">
          <h3 className="hb-label">{example ? `${cohortName(example.communityTag)} cohort, 1 seat` : 'What you see before you pay'}</h3>
          <div className="hb-row">
            <span>Package price</span>
            <span>{example ? money(example.price.packagePrice) : 'Set by the operator'}</span>
          </div>
          <div className="hb-row">
            <span>Hajjly service fee</span>
            <span>{example ? money(example.price.serviceFee) : 'On its own line'}</span>
          </div>
          <div className="hb-row">
            <span>Interest</span>
            <span>₦0</span>
          </div>
          <div className="hb-row hb-total">
            <span>You pay</span>
            <span>{example ? money(example.price.total) : 'One total'}</span>
          </div>
          <p className="hb-soft text-[17px]">The total is the same whether you pay once or ten times. Only the payment provider’s charge is added to each payment, and Hajjly takes none of it.</p>
        </div>
      </section>

      <section className="hb-mist">
        <div className="hb-in hb-stack gap-14 py-[clamp(64px,7.2vw,104px)]">
          <div className="hb-two" style={{ '--right': '1.15fr' } as React.CSSProperties}>
            <div className="hb-stack gap-5">
              <h2 className="hb-h2">What if you miss a payment?</h2>
              <p className="hb-big hb-soft">If a payment doesn’t arrive by its date, we move you to the next batch of the same cohort, as long as there’s a spot. What you’ve already paid moves with you.</p>
              <p className="hb-big hb-soft">If the next batch is full, you choose another one with a spot. If your new batch costs more, you pay the difference. If it costs less, you get the difference back. And if no batch suits you, the refund terms apply.</p>
              <p className="hb-big hb-soft">Something serious come up? Write to us before the date. We can sometimes give extra time, for a genuine reason and only if the batch’s plans allow it.</p>
            </div>
            {batches.length > 1 && (
              <ol aria-label={`Moving from ${batches[0]!.name} to ${batches[1]!.name}`} className="hb-move">
                {MOVE.slice(0, batches.length).map(([text, colours], i) => (
                  <li key={text}>
                    <div className={`hb-arch ${colours}`}>
                      <span className="hb-serif text-[clamp(20px,2.4vw,30px)] leading-[1.15]">{batches[i]!.name}</span>
                      <span className="text-base">{monthName(batches[i]!.month, false)}</span>
                    </div>
                    <span className={i === 1 ? 'font-semibold' : undefined}>{text}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
          <div className="hb-stack gap-5">
            <h3 className="hb-label">We’ll email you before every payment</h3>
            <ul className="hb-auto" style={{ '--min': '260px', gap: 16 } as React.CSSProperties}>
              {REMINDERS.map(([when, what]) => (
                <li key={when} className="hb-stack gap-1.5 rounded-[20px] bg-[#fcfdfd] px-6 py-[22px]">
                  <span className="hb-serif text-[26px] leading-tight">{when}</span>
                  <span className="hb-soft">{what}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section className="hb-harbour py-[clamp(64px,7.2vw,104px)]">
        <div className="hb-in hb-stack gap-14">
          <div className="hb-head">
            <h2 className="hb-h2">From first look to take-off</h2>
            <Link href="/how-it-works" className="hb-link">
              See the full journey
            </Link>
          </div>
          <ol className="hb-auto" style={{ '--min': '240px' } as React.CSSProperties}>
            {STEPS.map(([title, text], i) => (
              <li key={title} className="hb-stack gap-3">
                <span className="hb-serif text-[56px] leading-none text-[#f2a35e]" aria-hidden="true">
                  {i + 1}
                </span>
                <h3 className="hb-label">{title}</h3>
                <p className="text-[#d5e1e4]">{text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="hb-in pb-10 pt-[clamp(69px,7.8vw,112px)]">
        <div className="hb-apricot hb-two hb-wide-left rounded-[32px] p-[clamp(32px,5vw,64px)]">
          <div className="hb-stack gap-3.5">
            <h2 className="hb-h2">Run Umrah departures?</h2>
            <p className="hb-big max-w-[560px]">Fill your seats sooner with travellers who can pay in instalments, see bookings as they come in, and download one clean manifest instead of chasing passports on WhatsApp.</p>
          </div>
          <div>
            <Link href="/for-operators" className="hb-btn hb-btn-lg hb-btn-night">
              Become a partner operator
            </Link>
          </div>
        </div>
      </section>

      <section className="hb-in hb-two hb-two-start hb-wide-right pb-[clamp(69px,7.8vw,112px)] pt-[clamp(54px,6.1vw,88px)]">
        <div className="hb-stack items-start gap-4">
          <h2 className="hb-h2">Good questions</h2>
          <Link href="/help" className="hb-link">
            Ask us something else
          </Link>
        </div>
        <div className="hb-faq">
          <Question q="Can I save towards Umrah with Hajjly?" open>
            No. Hajjly isn’t a savings company. You choose a real seat first, and every instalment pays towards that seat.{/* ac10-disclaimer */}
          </Question>
          <Question q="Is there interest if I pay in instalments?">No. The price stays the same however many payments you choose. The only extra is the payment provider’s charge on each payment, shown before you pay. The payment company keeps that charge, so it can’t be refunded. Hajjly takes none of it.</Question>
          <Question q="What happens if I miss a payment?">You move to the next batch of the same cohort, or choose another if that one is full. If it costs more, you pay the difference; if it costs less, you get the difference back. We’ll email you 7, 3 and 1 day before each payment so it doesn’t come as a surprise.</Question>
          <Question q="What happens if my cohort doesn’t fill?">If it misses its minimum size by the payment deadline, you get the full price of your seat back or move to another cohort for free.</Question>
          <Question q="Who sees my passport?">Only you, the Hajjly staff who check documents and the operator you booked with. Other travellers never see it.</Question>
          <Question q="Do I have to belong to a community?">No. Open cohorts are for everyone, and you can reserve a seat without applying.</Question>
        </div>
      </section>
    </PublicPage>
  );
}
