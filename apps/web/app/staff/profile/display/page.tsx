'use client';

import type { Preferences } from '@hajjly/shared';
import { LANGUAGES, TEXT_SIZES } from '@hajjly/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AgentProfileTabs } from '@/components/agent/ui';
import { PageHead, Panel } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { usePrefs } from '@/lib/prefs';
import { meQueryKey } from '@/lib/session';

const SIZE_LABELS: Record<Preferences['textSize'], string> = {
  NORMAL: 'Normal',
  LARGE: 'Large',
  LARGEST: 'Largest',
};

export default function StaffProfileDisplayPage() {
  const qc = useQueryClient();
  const prefs = usePrefs();

  const update = useMutation({
    mutationFn: (next: Preferences) => api('/me/preferences', { method: 'PUT', body: next }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: meQueryKey }),
  });

  const set = (patch: Partial<Preferences>) => update.mutate({ ...prefs, ...patch });

  return (
    <div className="tp-page">
      <PageHead title="Display and language">
        Adjust reading size, language and low-data mode for your workspace.
      </PageHead>

      <AgentProfileTabs />

      <div className="tp-two">
        <Panel title="Language">
          <div className="tp-pills" role="group" aria-label="Language">
            {LANGUAGES.map(([code, label]) => (
              <button key={code} type="button" aria-pressed={prefs.language === code} onClick={() => set({ language: code })}>
                {label}
              </button>
            ))}
          </div>
          <p className="tp-soft">Payment and refund terms always stay in English beside any translation.</p>
        </Panel>

        <Panel title="Text size">
          <div className="tp-pills" role="group" aria-label="Text size">
            {TEXT_SIZES.map((s) => (
              <button key={s} type="button" aria-pressed={prefs.textSize === s} onClick={() => set({ textSize: s })}>
                {SIZE_LABELS[s]}
              </button>
            ))}
          </div>
          <p className="tp-soft">Applies immediately across your agent workspace.</p>
        </Panel>

        <Panel title="Slow internet">
          <div className="tp-row justify-between">
            <div>
              <strong>Use less data</strong>
              <p className="tp-soft">Hide decorative photos when working on a slow connection.</p>
            </div>
            <button type="button" role="switch" aria-checked={prefs.lessData} className="tp-switch" onClick={() => set({ lessData: !prefs.lessData })}>
              <span />
            </button>
          </div>
        </Panel>

        <Panel title="Listen instead of read">
          <div className="tp-row justify-between">
            <div>
              <strong>Show a Listen button on messages</strong>
              <p className="tp-soft">Read long traveller messages aloud.</p>
            </div>
            <button type="button" role="switch" aria-checked={prefs.listen} className="tp-switch" onClick={() => set({ listen: !prefs.listen })}>
              <span />
            </button>
          </div>
        </Panel>
      </div>
    </div>
  );
}
