'use client';

import type { OperatorCancelledView } from '@hajjly/shared';
import { formatMoney } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { errorText, Facts, Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { toast } from '@/lib/toast';

type TaskKey = 'flightsCancelled' | 'visaReceiptsSent' | 'fundsReturned';

export default function OperatorCancelledDeparturePage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ['operator', 'cancelled', id],
    queryFn: () => api<OperatorCancelledView>(`/operator/cohorts/${id}/cancelled`),
  });

  const mark = useMutation({
    mutationFn: ({ task, done }: { task: TaskKey; done: boolean }) =>
      api<OperatorCancelledView>(`/operator/cohorts/${id}/cancellation-tasks`, { method: 'POST', body: { task, done } }),
    onSuccess: (updated) => {
      qc.setQueryData(['operator', 'cancelled', id], updated);
    },
    onError: (e) => toast.error(errorText(e)),
  });

  if (query.isLoading) return <Loading />;
  if (!query.data) return <p className="tp-soft">Could not load cancellation details.</p>;

  const c = query.data;
  const tasks: { key: TaskKey; title: string; detail: string; doneAt: string | null }[] = [
    {
      key: 'flightsCancelled',
      title: 'Cancel the flights and hotels',
      detail: 'Release any provisional flight blocks and hotel room holds.',
      doneAt: c.checklist.flightsCancelledAt,
    },
    {
      key: 'visaReceiptsSent',
      title: 'Send your visa receipts',
      detail: 'If you already paid for any visas, send the receipts in Messages so they are deducted.',
      doneAt: c.checklist.visaReceiptsSentAt,
    },
    {
      key: 'fundsReturned',
      title: 'Send the money back',
      detail: `Return the settlement balance by ${formatDate(c.returnByDate)} using the verified bank details in your Hajjly message.`,
      doneAt: c.checklist.fundsReturnedAt,
    },
  ];

  return (
    <div className="tp-page">
      <PageHead title={`${c.cohortTitle} isn’t going ahead`}>
        Hajjly cancelled it on {formatDate(c.cancelledAt)}, because {c.fullyPaidCount} people were paid in full and it needed {c.minimumSize}.
      </PageHead>


      <div className="tp-two" style={{ '--l': '1.25fr', '--r': '0.95fr' } as React.CSSProperties}>
        <div className="flex flex-col gap-6">
          <Panel title="What we need from you">
            <div className="tp-list">
              {tasks.map((t) => (
                <div key={t.key} className={t.doneAt ? 'tp-item' : 'tp-item tp-hot'}>
                  <div>
                    <strong>{t.title}</strong>
                    <p className="tp-soft">{t.detail}</p>
                  </div>
                  {t.doneAt ? (
                    <Tag tone="good">Done</Tag>
                  ) : (
                    <button
                      type="button"
                      className="tp-b tp-dark"
                      disabled={mark.isPending}
                      onClick={() => mark.mutate({ task: t.key, done: true })}
                    >
                      Mark as done
                    </button>
                  )}
                </div>
              ))}
            </div>
          </Panel>

          <Panel title="What we’ve told travellers">
            <p className="tp-soft">
              Travellers have been notified that they can move their seat to another batch or receive a full refund. Please don’t contact travellers directly about refunds — Hajjly handles every refund and transfer.
            </p>
          </Panel>
        </div>

        <div className="flex flex-col gap-6">
          <Panel title="Money to send back">
            <Facts
              rows={[
                [`Paid to you, ${c.fullyPaidCount} seats`, formatMoney({ amountMinor: c.paidToOperatorMinor, currency: c.currency })],
                ['Visas you applied for', formatMoney({ amountMinor: c.visaCostsMinor, currency: c.currency })],
                ['By', formatDate(c.returnByDate)],
              ]}
              total={['To send back', formatMoney({ amountMinor: c.toSendBackMinor, currency: c.currency })]}
            />
            <p className="tp-soft">
              Only send funds to the Hajjly settlement account confirmed inside Messages. Never trust bank details sent over WhatsApp.
            </p>
            <Link href="/operator/payouts" className="tp-link">
              See payouts
            </Link>
          </Panel>

          <Panel title="Think it’s wrong?">
            <p className="tp-soft">Tell us before the first refund goes out.</p>
            <Link href="/operator/messages" className="tp-link">
              Message Hajjly
            </Link>
          </Panel>
        </div>
      </div>
    </div>
  );
}
