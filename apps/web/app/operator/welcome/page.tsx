'use client';

import type { OperatorHomeView } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { errorText, Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { useMe } from '@/lib/session';
import { toast } from '@/lib/toast';

export default function OperatorWelcomePage() {
  const me = useMe();
  const qc = useQueryClient();
  const [agreed, setAgreed] = useState(false);

  const home = useQuery({
    queryKey: ['operator', 'home'],
    queryFn: () => api<OperatorHomeView>('/operator/home'),
  });

  const accept = useMutation({
    mutationFn: () => api('/operator/agreement/accept', { method: 'POST' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['operator', 'home'] });
    },
    onError: (e) => toast.error(errorText(e)),
  });

  if (home.isLoading) return <Loading />;
  if (!home.data) return <p className="tp-soft">Could not load onboarding checklist.</p>;

  const op = home.data.operator;
  const remaining = [op.licenceChecked, op.bankConnected, op.mfaEnabled, !!op.agreementAcceptedAt].filter((x) => !x).length;
  const firstName = me.data?.firstName || 'there';

  return (
    <div className="tp-page">
      <PageHead title={`Welcome, ${firstName}`}>
        Four things to finish before {op.name} can offer trips on Hajjly.
      </PageHead>

      <div className="tp-two" style={{ '--l': '1.35fr', '--r': '0.9fr' } as React.CSSProperties}>
        <Panel title={remaining === 0 ? 'All set — ready to offer trips' : `${remaining} ${remaining === 1 ? 'thing' : 'things'} left`}>
          <div className="tp-list">
            <div className="tp-item">
              <div>
                <strong>Your licence</strong>
                <p className="tp-soft">
                  {op.licenceChecked
                    ? `Checked${op.licenceExpiresAt ? ` · Valid until ${formatDate(op.licenceExpiresAt)}` : ''}`
                    : 'Upload your NAHCON / tour operator licence in Business details.'}
                </p>
              </div>
              {op.licenceChecked ? <Tag tone="good">Done</Tag> : <Link href="/operator/business" className="tp-link">Update</Link>}
            </div>

            <div className="tp-item">
              <div>
                <strong>Your business bank account</strong>
                <p className="tp-soft">
                  {op.bankConnected
                    ? `${op.bankName ?? 'Bank account'}${op.bankAccountLast4 ? `, ending ${op.bankAccountLast4}` : ' connected'}`
                    : 'Ask Hajjly to connect your settlement subaccount.'}
                </p>
              </div>
              {op.bankConnected ? <Tag tone="good">Done</Tag> : <Link href="/operator/messages" className="tp-link">Message Hajjly</Link>}
            </div>

            <div className={op.mfaEnabled ? 'tp-item' : 'tp-item tp-hot'}>
              <div>
                <strong>Two-step sign-in</strong>
                <p className="tp-soft">
                  {op.mfaEnabled ? 'Turned on for your account.' : 'Required for all operators so traveller passports stay protected.'}
                </p>
              </div>
              {op.mfaEnabled ? (
                <Tag tone="good">Done</Tag>
              ) : (
                <Link href="/operator/business/security" className="tp-link">
                  Set it up
                </Link>
              )}
            </div>

            <div className={op.agreementAcceptedAt ? 'tp-item' : 'tp-item tp-hot'}>
              <div className="flex flex-col gap-3">
                <div>
                  <strong>The operator agreement</strong>
                  <p className="tp-soft">
                    {op.agreementAcceptedAt
                      ? `Accepted on ${formatDate(op.agreementAcceptedAt)}.`
                      : 'Covers payout timing, cancellation rules, document handling and traveller care.'}
                  </p>
                </div>
                {!op.agreementAcceptedAt && (
                  <>
                    <label className="tp-check">
                      <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
                      <span>I can sign for {op.name}, and I accept the Hajjly operator agreement.</span>
                    </label>
                    <div className="tp-row">
                      <button
                        type="button"
                        className="tp-b"
                        disabled={!agreed || accept.isPending}
                        onClick={() => accept.mutate()}
                      >
                        {accept.isPending ? 'Saving…' : 'Accept'}
                      </button>
                    </div>
                  </>
                )}
              </div>
              {op.agreementAcceptedAt && <Tag tone="good">Done</Tag>}
            </div>
          </div>

          {remaining === 0 && (
            <Link href="/operator/overview" className="tp-b">
              Go to your dashboard
            </Link>
          )}
        </Panel>

        <Panel title="What happens next">
          <p className="tp-soft">
            Once all four items are green, Hajjly activates your account and you can create reusable packages and propose departures for upcoming batches.
          </p>
          <p className="tp-soft">
            Need help with your licence or settlement account? Send us a note in Messages or email{' '}
            <a href="mailto:hello@hajjly.com" className="tp-link">
              hello@hajjly.com
            </a>
            .
          </p>
        </Panel>
      </div>
    </div>
  );
}
