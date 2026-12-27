'use client';

import type { OperatorBusinessView } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { BusinessTabs } from '@/components/operator/ui';
import { Avatar } from '@/components/traveller/avatar';
import { errorText, Facts, Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useMe } from '@/lib/session';
import { toast } from '@/lib/toast';

export default function OperatorBusinessDetailsPage() {
  const me = useMe();
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ['operator', 'business'],
    queryFn: () => api<OperatorBusinessView>('/operator/business'),
  });

  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [about, setAbout] = useState('');

  useEffect(() => {
    if (query.data) {
      setName(query.data.name);
      setCity(query.data.city ?? '');
      setContactEmail(query.data.contactEmail);
      setContactPhone(query.data.contactPhone);
      setAbout(query.data.about ?? '');
    }
  }, [query.data]);

  const save = useMutation({
    mutationFn: () =>
      api<OperatorBusinessView>('/operator/business', {
        method: 'PATCH',
        body: { name, city, contactEmail, contactPhone, about },
      }),
    onSuccess: (updated) => {
      toast.success('Changes saved.');
      qc.setQueryData(['operator', 'business'], updated);
      void qc.invalidateQueries({ queryKey: ['operator', 'home'] });
    },
    onError: (e) => toast.error(errorText(e)),
  });

  if (query.isLoading) return <Loading />;
  if (!query.data) return <p className="tp-soft">Could not load business details.</p>;

  const b = query.data;
  const ownerName = [me.data?.firstName, me.data?.lastName].filter(Boolean).join(' ') || me.data?.email || 'Operator';

  return (
    <div className="tp-page">
      <PageHead title={b.name}>
        Keep your business profile, licence and settlement details up to date.
      </PageHead>

      <BusinessTabs />

      <div className="tp-two" style={{ '--l': '1.25fr', '--r': '0.95fr' } as React.CSSProperties}>
        <div className="flex flex-col gap-6">
          <Panel title="Business details">
            <div className="flex flex-col gap-2">
              <label htmlFor="biz-name">Business name</label>
              <input id="biz-name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="flex flex-col gap-2">
              <label htmlFor="biz-city">City</label>
              <input id="biz-city" value={city} onChange={(e) => setCity(e.target.value)} placeholder="e.g. Lagos" />
            </div>
            <div className="flex flex-col gap-2">
              <label htmlFor="biz-email">Work email</label>
              <input id="biz-email" type="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} />
            </div>
            <div className="flex flex-col gap-2">
              <label htmlFor="biz-phone">Work phone</label>
              <input id="biz-phone" value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} />
            </div>
            <div className="flex flex-col gap-2">
              <label htmlFor="biz-about">What travellers read about you</label>
              <textarea id="biz-about" rows={4} value={about} onChange={(e) => setAbout(e.target.value)} placeholder="Share your experience guiding Umrah and Hajj groups…" />
            </div>
            <button type="button" className="tp-b tp-dark" disabled={save.isPending} onClick={() => save.mutate()}>
              {save.isPending ? 'Saving…' : 'Save changes'}
            </button>
          </Panel>

          {me.data && (
            <Panel title={ownerName}>
              <div className="tp-row">
                <Avatar user={me.data} />
                <div>
                  <strong>{ownerName}</strong>
                  <p className="tp-soft">{me.data.email}</p>
                </div>
              </div>
            </Panel>
          )}
        </div>

        <div className="flex flex-col gap-6">
          <Panel title="Licence">
            <div className="tp-row justify-between">
              <strong>NAHCON / Tour operator licence</strong>
              <Tag tone={b.status === 'ACTIVE' ? 'good' : 'warn'}>{b.status === 'ACTIVE' ? 'Checked' : b.status}</Tag>
            </div>
            <Facts
              rows={[
                ['Licence number', b.licenceNumber],
                ['Valid until', b.licenceExpiresAt ? formatDate(b.licenceExpiresAt) : 'Not set'],
              ]}
            />
            <p className="tp-soft">We remind you 60 days before your licence expires so new departures aren’t paused.</p>
            <Link href="/operator/messages" className="tp-link">
              Send a renewed licence to Hajjly
            </Link>
          </Panel>

          <Panel title="Where you’re paid">
            <Facts
              rows={[
                ['Account name', b.name],
                ['Bank account', b.bankName ? `${b.bankName}${b.bankAccountLast4 ? `, ending ${b.bankAccountLast4}` : ''}` : b.paystackSubaccount ?? 'Not connected yet'],
              ]}
            />
            <Link href="/operator/messages" className="tp-link">
              Ask Hajjly to change account
            </Link>
          </Panel>
        </div>
      </div>
    </div>
  );
}
