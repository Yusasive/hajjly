'use client';

import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Listen } from '@/components/traveller/listen';
import { PageHead, Panel, Pills } from '@/components/traveller/ui';
import { useTrip } from '@/lib/traveller';

const STEPS = [
  { name: 'Ihram', what: 'You enter a sacred state before you reach Makkah.', todo: ['Wash, and put on your ihram clothes. Men wear two plain white cloths. Women wear loose, modest clothes.', 'At the miqat, make your intention for Umrah.', 'Say the talbiyah, and keep saying it until you start tawaf.'], tip: 'Once you’re in ihram, don’t use perfume, cut your hair or nails, or argue. Your guide will tell you when you reach the miqat.' },
  { name: 'Tawaf', what: 'You walk around the Kaaba seven times.', todo: ['Make sure you have wudu.', 'Start level with the Black Stone, with the Kaaba on your left.', 'Walk around seven times. Pray in any language you like.'], tip: 'You don’t need to touch the Black Stone. Raise your hand towards it and keep walking. Wheelchairs are welcome.' },
  { name: 'Prayer', what: 'You pause to pray and drink Zamzam.', todo: ['Pray two rak‘ahs, behind Maqam Ibrahim if there’s room, or anywhere in the mosque.', 'Drink Zamzam water, and make du‘a.'], tip: 'It’s busy near the Maqam. Praying further back counts just the same.' },
  { name: 'Sa’i', what: 'You walk between Safa and Marwah, as Hajar did.', todo: ['Start at Safa.', 'Walk to Marwah. That’s one.', 'Walk back to Safa. That’s two. Finish the seventh at Marwah.'], tip: 'Take breaks if you need to. There’s a separate path for wheelchairs.' },
  { name: 'Finish', what: 'You cut your hair, and your Umrah is complete.', todo: ['Men shave their head or trim their hair.', 'Women trim about a fingertip’s length.', 'You can now leave ihram.'], tip: 'Wait for your guide before cutting your hair, so nobody finishes too early.' },
] as const;

/** Umrah in five steps, with a counter that survives the phone locking or the page closing. */
export default function GuidePage() {
  const { id } = useParams<{ id: string }>();
  const checkedBy = useTrip(id).data?.info?.guideCheckedBy;
  const [at, setAt] = useState(0);
  const step = STEPS[at]!;
  return (
    <div className="tp-page">
      <PageHead title="Umrah, step by step">Learn it at home, then follow it there.</PageHead>
      <nav aria-label="Steps"><Pills label="Steps of Umrah" options={STEPS.map((s, i) => [i, `${i + 1}. ${s.name}`] as const)} on={(i) => i === at} onPick={setAt} /></nav>
      <div className="tp-two" style={{ '--l': '1.25fr' } as React.CSSProperties}>
        <Panel title={step.name}>
          <p className="text-[21px]">{step.what}</p>
          <ol className="flex list-decimal flex-col gap-3 pl-6">{step.todo.map((t) => <li key={t}>{t}</li>)}</ol>
          <Listen always label={step.name} text={`${step.name}. ${step.what} ${step.todo.join(' ')}`} />
          <p className="tp-item"><span>{step.tip}</span></p>
          <div className="tp-row justify-between">
            {at > 0 ? <button type="button" className="tp-link" onClick={() => setAt(at - 1)}>Back</button> : <span />}
            {at < STEPS.length - 1 && <button type="button" className="tp-b tp-dark" onClick={() => setAt(at + 1)}>Next: {STEPS[at + 1]!.name}</button>}
          </div>
        </Panel>
        <div>
          {at === 0 && (
            <section className="tp-hero hb-harbour" aria-label="The talbiyah">
              <div>
                <h2 className="text-[27px]">The talbiyah</h2>
                <p className="tp-arabic text-[27px]" lang="ar" dir="rtl">لَبَّيْكَ اللَّهُمَّ لَبَّيْكَ، لَبَّيْكَ لَا شَرِيكَ لَكَ لَبَّيْكَ، إِنَّ الْحَمْدَ وَالنِّعْمَةَ لَكَ وَالْمُلْكَ، لَا شَرِيكَ لَكَ</p>
                <p lang="ar-Latn">Labbayk Allahumma labbayk, labbayk la sharika laka labbayk, inna al-hamda wa an-ni‘mata laka wa al-mulk, la sharika lak.</p>
                <p>“Here I am, O Allah, here I am. Here I am, You have no partner, here I am. All praise, grace and dominion belong to You. You have no partner.”</p>
              </div>
            </section>
          )}
          {at === 1 && <Counter key="tawaf" storage={`${id}-tawaf`} title="Count your rounds" next={(n) => `Finished round ${n + 1}`} />}
          {at === 3 && <Counter key="sai" storage={`${id}-sai`} title="Count your walks" next={(n) => `Reached ${n % 2 ? 'Safa' : 'Marwah'}`} />}
          <Panel title="Before you rely on this">
            <p>{checkedBy ? `Checked by ${checkedBy}. ` : 'A scholar hasn’t checked this guide yet. '}Schools of thought differ on some details, so ask your guide if you’ve learnt it another way.</p>
          </Panel>
        </div>
      </div>
    </div>
  );
}

function Counter({ storage, title, next }: { storage: string; title: string; next: (n: number) => string }) {
  const key = `hajjly-count-${storage}`;
  const [n, setN] = useState(0);
  useEffect(() => {
    try { setN(Math.min(7, Math.max(0, Number(localStorage.getItem(key)) || 0))); } catch { /* counting still works */ }
  }, [key]);
  const set = (v: number) => {
    setN(v);
    try { localStorage.setItem(key, String(v)); } catch { /* counting still works */ }
  };
  return (
    <section className="tp-hero hb-harbour" aria-label={title}>
      <div>
        <h2 className="text-[27px]">{title}</h2>
        <span className="tp-big" aria-live="polite">{n} of 7</span>
        <div className="tp-rounds w-full" aria-hidden="true">{[1, 2, 3, 4, 5, 6, 7].map((i) => <span key={i} className="hb-arch" data-on={i <= n || undefined}>{i <= n ? '✓' : i}</span>)}</div>
        <button type="button" className="tp-b w-full" disabled={n === 7} onClick={() => set(n + 1)}>{n === 7 ? 'All seven done' : next(n)}</button>
        <div className="tp-row">
          <button type="button" className="tp-link" disabled={n === 0} onClick={() => set(n - 1)}>Undo</button>
          <button type="button" className="tp-link" disabled={n === 0} onClick={() => set(0)}>Start again</button>
        </div>
      </div>
    </section>
  );
}
