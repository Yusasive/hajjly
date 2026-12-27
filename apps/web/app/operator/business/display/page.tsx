'use client';

import type { OperatorBusinessView, Preferences } from '@hajjly/shared';
import { LANGUAGES, TEXT_SIZES } from '@hajjly/shared';
import { useQuery } from '@tanstack/react-query';
import { BusinessTabs } from '@/components/operator/ui';
import { PageHead, Panel } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { usePrefs, useSetPrefs } from '@/lib/prefs';

const SAMPLE_BY_LANG: Record<Preferences['language'], string> = {
  en: 'The visa is approved.',
  ha: 'An amince da bizar.',
  yo: 'Wọ́n ti fọwọ́ sí físà náà.',
  ig: 'A nabatala visa ahụ.',
};

const SIZE_LABELS: Record<Preferences['textSize'], string> = {
  NORMAL: 'Normal',
  LARGE: 'Large',
  LARGEST: 'Largest',
};

export default function OperatorDisplayPage() {
  const prefs = usePrefs();
  const set = useSetPrefs();
  const business = useQuery({ queryKey: ['operator', 'business'], queryFn: () => api<OperatorBusinessView>('/operator/business') });


  return (
    <div className="tp-page">
      <PageHead title={business.data?.name ?? 'Display and language'}>
        Make Hajjly comfortable to read on your phone or computer.
      </PageHead>

      <BusinessTabs />

      <div className="tp-two">
        <Panel title="Language">
          <div className="tp-pills" role="group" aria-label="Language">
            {LANGUAGES.map(([code, label]) => (
              <button key={code} type="button" aria-pressed={prefs.language === code} onClick={() => void set({ language: code })}>
                {label}
              </button>
            ))}
          </div>
          <div className="tp-item">
            <strong lang={prefs.language}>{SAMPLE_BY_LANG[prefs.language]}</strong>
          </div>
          <p className="tp-soft">The menu and some headings switch to this language. Everything else is still in English for now, including emails, messages and terms.</p>
        </Panel>

        <Panel title="Text size">
          <div className="tp-pills" role="group" aria-label="Text size">
            {TEXT_SIZES.map((s) => (
              <button key={s} type="button" aria-pressed={prefs.textSize === s} onClick={() => void set({ textSize: s })}>
                {SIZE_LABELS[s]}
              </button>
            ))}
          </div>
          <p className="tp-soft">Changes take effect immediately across your operator workspace.</p>
        </Panel>

        <Panel title="Listen instead of read">
          <div className="tp-row justify-between">
            <div>
              <strong id="listen-label">Show a Listen button on messages</strong>
              <p className="tp-soft">Your phone or computer reads Hajjly’s messages aloud, in English.</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={prefs.listen}
              aria-labelledby="listen-label"
              className="tp-switch"
              onClick={() => void set({ listen: !prefs.listen })}
            >
              <span />
            </button>
          </div>
        </Panel>
      </div>
    </div>
  );
}
