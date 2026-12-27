'use client';

import type { AdminMailFailuresView } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AdminSetupTabs } from '@/components/admin/ui';
import { errorText, Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { toast } from '@/lib/toast';

export default function AdminMailFailuresPage() {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ['staff', 'admin', 'mail-failures'],
    queryFn: () => api<AdminMailFailuresView>('/staff/admin/mail-failures'),
  });

  const retry = useMutation({
    mutationFn: (id: string) => api(`/staff/admin/mail-failures/${id}/retry`, { method: 'POST' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['staff', 'admin', 'mail-failures'] });
      toast.success('Queued for retry.');
    },
    onError: (e) => toast.error(errorText(e)),
  });

  if (query.isLoading) return <Loading />;
  const data = query.data;
  if (!data) return <p className="tp-soft">Could not load email delivery report.</p>;

  return (
    <div className="tp-page">
      <PageHead title="Emails that didn’t arrive">
        Catch bounced payment reminders early so nobody loses a seat because of a typo or full inbox.
      </PageHead>

      <AdminSetupTabs />

      <section className="tp-kpi-strip hb-harbour">
        <div>
          <small>Sent this week</small>
          <strong className="tp-big text-[#fcfdfd]">{data.sentThisWeek}</strong>
        </div>
        <div>
          <small>Arrived</small>
          <strong className="tp-big text-[#fcfdfd]">{data.arrived}</strong>
        </div>
        <div>
          <small>Didn’t arrive</small>
          <strong className="tp-big text-[#e27d26]">{data.failed}</strong>
        </div>
      </section>

      <Panel title="Who missed one">
        {data.items.length === 0 ? (
          <p className="tp-soft">Every email sent recently arrived cleanly.</p>
        ) : (
          <div className="tp-list">
            {data.items.map((m) => (
              <div key={m.id} className="tp-item tp-hot">
                <div>
                  <strong>
                    {m.recipient} · {m.subject}
                  </strong>
                  <p className="tp-soft">
                    {m.error} · {formatDate(m.createdAt)}
                  </p>
                </div>
                <div className="tp-row">
                  <Tag tone="warn">Failed</Tag>
                  <button type="button" className="tp-b tp-ghost" disabled={retry.isPending} onClick={() => retry.mutate(m.id)}>
                    Retry
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
