'use client';

import type { CohortAdminView } from '@hajjly/shared';
import { LANGUAGES } from '@hajjly/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { errorText, Loading, PageHead, Panel } from '@/components/traveller/ui';
import { api } from '@/lib/api';

export default function StaffHelpApplyPage() {
  const cohorts = useQuery({
    queryKey: ['staff', 'cohorts', 'OPEN'],
    queryFn: () => api<CohortAdminView[]>('/staff/cohorts?status=OPEN'),
  });

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [cohortId, setCohortId] = useState('');
  const [work, setWork] = useState('');
  const [why, setWhy] = useState('');
  const [language, setLanguage] = useState<'en' | 'ha' | 'yo' | 'ig'>('en');
  const [confirmed, setConfirmed] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<string>();

  const list = cohorts.data ?? [];
  const chosenCohort = cohortId || list[0]?.id || '';

  const submit = useMutation({
    mutationFn: () =>
      api('/staff/applications/assisted', {
        method: 'POST',
        body: { fullName, email, cohortId: chosenCohort, work, why, language, confirmedWithTraveller: true },
      }),
    onSuccess: () => {
      setErr(undefined);
      setDone(true);
      setFullName('');
      setEmail('');
      setWork('');
      setWhy('');
      setConfirmed(false);
    },
    onError: (e) => setErr(errorText(e)),
  });

  if (cohorts.isLoading) return <Loading />;

  return (
    <div className="tp-page">
      <PageHead title="Help someone apply">
        For parents, elders or anyone who’d rather talk it through. You fill it in and they say yes to it.
      </PageHead>

      <div className="tp-two" style={{ '--l': '1.25fr', '--r': '0.9fr' } as React.CSSProperties}>
        <Panel title="About them">
          <div className="flex flex-col gap-2">
            <label htmlFor="ap-name">Name, as in their passport</label>
            <input id="ap-name" value={fullName} onChange={(e) => { setFullName(e.target.value); setDone(false); }} />
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor="ap-email">Their email</label>
            <input id="ap-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor="ap-trip">Which trip?</label>
            <select id="ap-trip" value={chosenCohort} onChange={(e) => setCohortId(e.target.value)}>
              {list.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor="ap-work">What work do they do, or what do they study?</label>
            <input id="ap-work" value={work} onChange={(e) => setWork(e.target.value)} />
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor="ap-why">Why this trip?</label>
            <textarea id="ap-why" rows={3} value={why} onChange={(e) => setWhy(e.target.value)} />
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor="ap-lang">Language for their emails</label>
            <select id="ap-lang" value={language} onChange={(e) => setLanguage(e.target.value as 'en' | 'ha' | 'yo' | 'ig')}>
              {LANGUAGES.map(([code, label]) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <label className="tp-check">
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
            <span>They asked me to help, and I’ve read this back to them.</span>
          </label>
          {err && <p className="tp-error">{err}</p>}
          {done && <p className="font-medium text-[#0b3c49]">Application created and emailed to them to confirm.</p>}
          <button
            type="button"
            className="tp-b w-full"
            disabled={!confirmed || !fullName.trim() || !email.trim() || !chosenCohort || submit.isPending}
            onClick={() => submit.mutate()}
          >
            {submit.isPending ? 'Sending…' : 'Email it to them to confirm'}
          </button>
        </Panel>

        <div className="flex flex-col gap-6">
          <Panel title="Things you never do">
            <ul className="tp-dots">
              <li>Never use your own email address or phone number.</li>
              <li>Never ask for their bank card details or sign-in code.</li>
              <li>Never submit an application without reading every answer back to them.</li>
            </ul>
          </Panel>
          <Panel title="To keep it fair">
            <p className="tp-soft">
              Because you helped fill this in, another Hajjly agent reviews and decides on the application so every decision stays fair.
            </p>
          </Panel>
          <Panel title="Older travellers">
            <p className="tp-soft">
              Once their seat is paid, remind them they can share mobility, wheelchair or medicine needs privately on their dashboard.
            </p>
          </Panel>
        </div>
      </div>
    </div>
  );
}
