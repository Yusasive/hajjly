'use client';

import type { AdminPrivacyView } from '@hajjly/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { AdminPeopleTabs } from '@/components/admin/ui';
import { errorText, Loading, PageHead, Panel, Tag } from '@/components/traveller/ui';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { toast } from '@/lib/toast';

export default function AdminPrivacyPage() {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: ['staff', 'admin', 'privacy'],
    queryFn: () => api<AdminPrivacyView>('/staff/admin/privacy'),
  });

  const closeAccount = useMutation({
    mutationFn: (userId: string) => api(`/staff/admin/privacy/close/${userId}`, { method: 'POST' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['staff', 'admin', 'privacy'] });
      toast.success('Account closed and personal data anonymised.');
    },
    onError: (e) => toast.error(errorText(e)),
  });

  if (query.isLoading) return <Loading />;
  const data = query.data;
  if (!data) return <p className="tp-soft">Could not load privacy dashboard.</p>;

  return (
    <div className="tp-page">
      <PageHead title="Privacy">
        Account deletion requests, unusual document access alerts and data retention rules.
      </PageHead>

      <AdminPeopleTabs />

      <div className="tp-two">
        <Panel title="What people have asked for">
          {data.closeRequests.length === 0 ? (
            <p className="tp-soft">No pending account deletion or NDPR requests.</p>
          ) : (
            <div className="tp-list">
              {data.closeRequests.map((u) => (
                <div key={u.userId} className="tp-item tp-hot">
                  <div>
                    <strong>{u.name}</strong>
                    <p className="tp-soft">
                      {u.email} · Requested {formatDate(u.requestedAt)}
                    </p>
                  </div>
                  <div className="tp-row">
                    <Tag tone="warn">Delete account</Tag>
                    <button
                      type="button"
                      className="tp-b tp-dark"
                      disabled={closeAccount.isPending}
                      onClick={() => closeAccount.mutate(u.userId)}
                    >
                      Complete closure
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel title="Something unusual">
          {data.anomalies.length === 0 ? (
            <p className="tp-soft">No unusual document access volume detected in the last 24 hours.</p>
          ) : (
            <div className="tp-list">
              {data.anomalies.map((a) => (
                <div key={a.id} className="tp-item tp-hot">
                  <div>
                    <strong>{a.summary}</strong>
                    <p className="tp-soft">{a.detail}</p>
                  </div>
                  <Link href="/staff/audit" className="tp-link">
                    Audit log
                  </Link>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      <Panel title="What we keep, and for how long">
        <ul className="tp-dots">
          <li>Passports, visa scans and support needs are automatically deleted {data.retentionDays} days after the departure returns.</li>
          <li>Every document view, manifest download and break-glass reveal is permanently recorded in the immutable audit log.</li>
          <li>Financial payment and refund records are retained for statutory accounting periods without storing card numbers.</li>
        </ul>
      </Panel>
    </div>
  );
}
