'use client';

import { LANGUAGES, type Language, type MeResponse, type Preferences, type TextSize } from '@hajjly/shared';
import { Notice } from '@hajjly/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Photo } from '@/components/traveller/photo';
import { errorText, Loading, Panel, Pills } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { usePrefs } from '@/lib/prefs';
import { meQueryKey, useMe } from '@/lib/session';

const SAMPLE: Record<Language, string> = { en: 'The visa is approved.', ha: 'An amince da bizar.', yo: 'Wọ́n ti fọwọ́ sí físà náà.', ig: 'A nabatala visa ahụ.' };
const SIZES: [TextSize, string][] = [['NORMAL', 'Normal'], ['LARGE', 'Large'], ['LARGEST', 'Largest']];

/** Every choice applies as it is made, then saves. */
export default function DisplayPage() {
  const me = useMe();
  const prefs = usePrefs();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string>();
  const latest = useRef(0);
  if (!me.data) return <Loading />;

  const set = async (change: Partial<Preferences>) => {
    const before = queryClient.getQueryData<MeResponse>(meQueryKey)!;
    const preferences = { ...prefs, ...change };
    const turn = ++latest.current;
    setError(undefined);
    queryClient.setQueryData(meQueryKey, { ...before, preferences });
    try {
      const saved = await api<MeResponse>('/me/preferences', { method: 'PUT', body: preferences });
      if (turn === latest.current) queryClient.setQueryData(meQueryKey, saved);
    } catch (err) {
      if (turn === latest.current) queryClient.setQueryData(meQueryKey, before);
      setError(errorText(err, 'We couldn’t save that. Try again.'));
    }
  };
  const toggle = (key: 'lessData' | 'listen', label: string) => (
    <div className="tp-row justify-between">
      <span id={`${key}-label`} className="font-semibold">{label}</span>
      <button type="button" role="switch" aria-checked={prefs[key]} aria-labelledby={`${key}-label`} className="tp-switch" onClick={() => void set({ [key]: !prefs[key] })}><span /></button>
    </div>
  );

  return (
    <>
      {error && <Notice tone="error">{error}</Notice>}
      <div className="tp-two">
        <Panel title="Language">
          <Pills label="Language" options={LANGUAGES} on={(v) => v === prefs.language} onPick={(language) => void set({ language })} />
          <p lang={prefs.language} className="text-[23px]">{SAMPLE[prefs.language]}</p>
          <p>Menus and main headings switch to this language. Everything else is still in English for now, including emails, messages and the payment and refund terms.</p>
        </Panel>
        <Panel title="Text size">
          <Pills label="Text size" options={SIZES} on={(v) => v === prefs.textSize} onPick={(textSize) => void set({ textSize })} />
          <p>This page changes as you choose, so you can see what suits you.</p>
        </Panel>
        <Panel title="Slow internet">
          {toggle('lessData', 'Use less data')}
          <Photo className="tp-photo" src="/brand/madinah.webp" alt="The Prophet’s Mosque in Madinah" />
          <p>Hides photos. Papers and passports only load when you open them.</p>
        </Panel>
        <Panel title="Listen instead of read">
          {toggle('listen', 'Show a Listen button on messages')}
          <p>Your phone reads our messages aloud, in English. The Umrah guide always has a Listen button.</p>
        </Panel>
      </div>
    </>
  );
}
