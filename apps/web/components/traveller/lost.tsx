import type { TripInfo } from '@hajjly/shared';
import { hotelOn, telLink } from '@/lib/traveller';

/** Everyone on this trip they can ring, guides first. */
export const callable = (info?: TripInfo | null) => [...(info?.guides ?? []).filter((g) => g.phone).map((g) => ({ name: g.name, phone: g.phone })), ...(info?.hajjlyPhone ? [{ name: 'Hajjly', phone: info.hajjlyPhone }] : [])];

/** A card to show a stranger: the way back to tonight's hotel, in Arabic. */
export function Lost({ info, day, onOkay }: { info?: TripInfo | null; day: number; onOkay: () => void }) {
  const hotel = info && hotelOn(info, day);
  return (
    <section className="tp-hero hb-harbour tp-lost ui-rise" aria-label="If you are lost">
      <div>
        <h2 className="text-[27px]">Stay where you are. Show this to someone in uniform.</h2>
        <p className="tp-arabic" lang="ar" dir="rtl">أنا تائه. من فضلك ساعدني في الوصول إلى فندقي.</p>
        <p>I’m lost. Please help me get to my hotel.</p>
        {hotel && <p className="tp-arabic" lang="ar" dir="rtl">{[hotel.nameArabic, hotel.addressArabic].filter(Boolean).join('، ')}</p>}
        {hotel && <p>{[hotel.name, hotel.address].filter(Boolean).join(', ')}</p>}
        <div className="tp-row">
          {callable(info).map((p) => <a key={p.name} href={telLink(p.phone)} className="tp-b">Call {p.name}</a>)}
          <button type="button" className="tp-link" onClick={onOkay}>I’m okay now</button>
        </div>
      </div>
    </section>
  );
}
