'use client';

import { CONSENT_VERSIONS, type AgreedTrip, type AgreementsView, type DataExportResponse } from '@hajjly/shared';
import { Button, Notice } from '@hajjly/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { Fragment, useState } from 'react';
import { SimpleMarkdown } from '@/components/simple-markdown';
import { errorText, Loading, Panel } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDateTime, longDate, naira } from '@/lib/format';
import { meQueryKey } from '@/lib/session';
import { toast } from '@/lib/toast';

const KEY = ['me', 'agreements'];

/** The exact words they accepted, and everything they can still change. */
export default function AgreedPage() {
  const queryClient = useQueryClient();
  const agreed = useQuery({ queryKey: KEY, queryFn: () => api<AgreementsView>('/me/agreements') });
  const [busy, setBusy] = useState(false);
  if (agreed.error) return <Notice tone="error">{errorText(agreed.error, 'We couldn’t load this. Refresh the page to try again.')}</Notice>;
  const a = agreed.data;
  if (!a) return <Loading />;

  const run = async (job: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await job();
      await queryClient.invalidateQueries({ queryKey: KEY });
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  const change = (key: unknown[], path: string, method: string, body?: object) => () => run(async () => {
    await api(path, { method, body });
    await queryClient.invalidateQueries({ queryKey: key });
  });
  const copy = () => run(async () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(await api<DataExportResponse>('/me/export'), null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `hajjly-my-data-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  });
  const several = a.trips.length > 1;
  const about = (t: AgreedTrip, text: string) => (several ? `${text} ${t.title}.` : text);

  return (
    <div className="tp-two" style={{ '--l': '1.25fr' } as React.CSSProperties}>
      <div>
        <Panel title="Terms you accepted">
          {a.trips.length === 0 && <p>Nothing yet. When you pay for a seat, the exact terms you accept stay here.</p>}
          {a.trips.map((t) => <Terms key={t.bookingId} trip={t} several={several} />)}
          {a.privacy && <div className="tp-item"><div><strong className="font-semibold">Privacy notice, version {a.privacy.version}</strong><br /><span className="tp-soft">{formatDateTime(a.privacy.acceptedAt)}</span></div></div>}
          {a.trips.length > 0 && <p>If we change our terms, your trip keeps the ones you accepted.</p>}
        </Panel>
      </div>
      <div>
        <Panel title="Your choices">
          <ul className="tp-list">
            {a.trips.map((t) => (
              <Fragment key={t.bookingId}>
                {t.sharesNeeds !== null && <Choice title="Share my support needs" on={t.sharesNeeds} text={about(t, t.sharesNeeds ? 'With your operator, your guides and Hajjly. You can change it or take it back.' : 'Nothing shared.')} busy={busy} href={`/account/support?booking=${t.bookingId}`} />}
                {t.sharesNumber !== null && <Choice title="Let the group see my number" on={t.sharesNumber} text={about(t, t.sharesNumber ? 'In the WhatsApp group, once you join. If you’ve joined, leave it in WhatsApp too.' : 'You haven’t asked to join the WhatsApp group.')} busy={busy} off={change(['booking', t.bookingId, 'group'], `/bookings/${t.bookingId}/group`, 'DELETE')} href={`/bookings/${t.bookingId}/group`} />}
                {t.reviewShared !== null && <Choice title="Use my review on the website" on={t.reviewShared} text={about(t, t.reviewShared ? 'With your first name.' : 'We keep it to ourselves.')} busy={busy} off={change(['booking', t.bookingId, 'feedback'], `/bookings/${t.bookingId}/feedback`, 'PATCH', { mayShare: false })} turnOn={change(['booking', t.bookingId, 'feedback'], `/bookings/${t.bookingId}/feedback`, 'PATCH', { mayShare: true })} />}
              </Fragment>
            ))}
            <Choice title="Email me about new trips" on={a.newTripsByEmail} text={a.newTripsByEmail ? 'A few times a year.' : 'We only email you about your own trip.'} busy={busy} off={change([...meQueryKey], '/me/consents', 'POST', { type: 'MARKETING', version: CONSENT_VERSIONS.MARKETING, granted: false })} turnOn={change([...meQueryKey], '/me/consents', 'POST', { type: 'MARKETING', version: CONSENT_VERSIONS.MARKETING, granted: true })} />
          </ul>
        </Panel>
        <Panel title="Your data">
          <Button className="tp-pale" disabled={busy} onClick={copy}>Download a copy of my data</Button>
          {a.closingAskedAt ? (
            <>
              <p>You asked us to close your account on {formatDateTime(a.closingAskedAt)}. Someone at Hajjly will write to you about it. We have to keep some records, like receipts, by law.</p>
              <button type="button" className="tp-link" disabled={busy} onClick={() => run(() => api('/me/close-account', { method: 'DELETE' }))}>Undo</button>
            </>
          ) : a.hasSeat ? <p>You can’t close your account while you have a seat. Give up the seat first, or wait until you’re home.</p> : (
            <button type="button" className="tp-link" disabled={busy} onClick={() => run(() => api('/me/close-account', { method: 'POST' }))}>Close my account</button>
          )}
        </Panel>
        <Panel title="Who holds your money"><p>A licensed payment company takes each payment and sends the package price to your operator. Hajjly never holds it.</p></Panel>
      </div>
    </div>
  );
}

function Terms({ trip: t, several }: { trip: AgreedTrip; several: boolean }) {
  return (
    <div className="flex flex-col gap-3">
      {several && <h3>{t.title}</h3>}
      <details className="tp-item"><summary><strong className="font-semibold">Traveller terms, version {t.termsVersion}</strong><br /><span className="tp-soft">{formatDateTime(t.acceptedAt)}</span></summary><div className="tp-terms" tabIndex={0} role="region" aria-label={`Terms for ${t.title}`}><SimpleMarkdown source={t.terms} /></div></details>
      <details className="tp-item"><summary><strong className="font-semibold">Refund terms</strong><br /><span className="tp-soft">{formatDateTime(t.acceptedAt)}</span></summary><ul className="tp-dots">{t.refundTerms.map((l) => <li key={l}>{l}</li>)}</ul></details>
      {t.plan.length > 0 && (
        <details className="tp-item">
          <summary><strong className="font-semibold">{t.plan.length === 1 ? 'One payment' : `Payment plan of ${t.plan.length} payments`}</strong>{t.planChosenAt && <><br /><span className="tp-soft">{formatDateTime(t.planChosenAt)}</span></>}</summary>
          <ul className="tp-dots">{t.plan.map((p) => <li key={p.dueDate}>{naira(p.amount)} by {longDate(p.dueDate)}</li>)}</ul>
        </details>
      )}
    </div>
  );
}

/** Anything that takes more than a yes or a no is changed on its own page. */
function Choice({ title, text, on, busy, off, turnOn, href }: { title: string; text: string; on: boolean; busy: boolean; off?: () => void; turnOn?: () => void; href?: string }) {
  return (
    <li className="tp-item">
      <div><strong className="font-semibold">{title}</strong><br /><span className="tp-soft">{text}</span></div>
      {(on ? off : turnOn) ? <button type="button" role="switch" aria-checked={on} aria-label={title} className="tp-yesno" disabled={busy} onClick={on ? off : turnOn}>{on ? 'Yes' : 'No'}</button> : <Link href={href!} className="tp-link" aria-label={`Change: ${title}`}>Change</Link>}
    </li>
  );
}
