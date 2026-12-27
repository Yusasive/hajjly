'use client';

import { Notice } from '@hajjly/ui';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { PackingList, Phone, SaveToPhone } from '@/components/traveller/phone-pack';
import { errorText, Loading, PageHead, Panel, SampleNote } from '@/components/traveller/ui';
import { dateRange } from '@/lib/format';
import { useBooking, useTrip } from '@/lib/traveller';

/** Everything they need at the airport and after, in one page that can be kept on the phone. */
export default function PackPage() {
  const { id } = useParams<{ id: string }>();
  const booking = useBooking(id);
  const trip = useTrip(id);
  if (trip.error && !trip.data) return <Notice tone="error">{errorText(trip.error, 'We couldn’t load your travel pack.')}</Notice>;
  const [b, t] = [booking.data, trip.data];
  if (!b || !t) return <Loading />;
  const info = t.info;
  const people = [...(info?.guides ?? []).map((g) => ({ name: g.name, phone: g.phone })), ...(info?.hajjlyPhone ? [{ name: 'Hajjly, day or night', phone: info.hajjlyPhone }] : []), ...(info?.emergencyPhone ? [{ name: 'Emergency services', phone: info.emergencyPhone }] : [])];
  return (
    <div className="tp-page">
      <PageHead title="Your travel pack">Everything for {dateRange(b.cohort.departureDate, b.cohort.returnDate, 'long')}, in one place.</PageHead>
      <SampleNote show={info?.sample} />
      <SaveToPhone bookingId={id} />
      <div className="tp-two">
        <PackingList trip={t} />
        <div>
          {!info && <Panel title="Flights and hotels"><p>These show here once your operator has confirmed them. We’ll keep them up to date.</p></Panel>}
          {info?.meetAt && <Panel title="Where to meet"><p>{info.meetAt}</p></Panel>}
          {!!info?.flights.length && (
            <Panel title="Flights">
              <ul className="tp-list">
                {info.flights.map((f) => <li key={f.route} className="tp-item"><div><strong className="font-semibold">{f.route}</strong><br />{[f.number, f.departs && `leaves ${f.departs}`, f.arrives && `lands ${f.arrives}`].filter(Boolean).join(', ')}</div></li>)}
              </ul>
              {info.bags && <p><strong className="font-semibold">Bags.</strong> {info.bags}</p>}
              <p className="tp-soft">Times are local to each airport.</p>
            </Panel>
          )}
          {!!info?.hotels.length && (
            <Panel title="Hotels">
              <ul className="tp-list">
                {info.hotels.map((h) => (
                  <li key={h.city + h.name} className="tp-item">
                    <div>
                      <strong className="font-semibold">{h.city}, {h.nights} {h.nights === 1 ? 'night' : 'nights'}: {h.name}</strong>
                      {h.address && <p>{h.address}</p>}
                      {(h.nameArabic || h.addressArabic) && <p className="tp-arabic text-[19px]" lang="ar" dir="rtl">{[h.nameArabic, h.addressArabic].filter(Boolean).join('، ')}</p>}
                    </div>
                    {h.phone && <Phone number={h.phone} label={h.name} />}
                  </li>
                ))}
              </ul>
            </Panel>
          )}
          {people.length > 0 && (
            <Panel title="People to call">
              <ul className="tp-list">{people.map((p) => <li key={p.name} className="tp-item"><strong className="font-semibold">{p.name}</strong><Phone number={p.phone} label={p.name} /></li>)}</ul>
            </Panel>
          )}
          {info?.insurer && (
            <Panel title="Travel insurance">
              <p><strong className="font-semibold">{info.insurer}</strong>{info.policyNumber && `, policy ${info.policyNumber}`}</p>
              {info.insurancePhone && <Phone number={info.insurancePhone} label="the insurance helpline" />}
            </Panel>
          )}
          <Panel title="If something goes wrong"><p>Who to call, what to do first, and a way to ask for help without internet.</p><Link href={`/bookings/${id}/help`} className="tp-link">Open the help page</Link></Panel>
          <Panel title="Learn the steps"><Link href={`/bookings/${id}/guide`} className="tp-b tp-pale">Open the Umrah guide</Link></Panel>
        </div>
      </div>
    </div>
  );
}
